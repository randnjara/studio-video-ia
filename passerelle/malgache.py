"""Langue malgache pour tout le studio : une seule couche, dans la passerelle, par où passent tous les moteurs du PC.

- Demande écrite à l'IA texte (/texte) : les mots malgaches reconnus, les corrections de la personne et les notes
  utiles sont ajoutés à la consigne. Une demande sans malgache passe telle quelle, à l'octet près.
- Travail d'un moteur (vidéo, photo, musique…) dont la consigne contient du malgache : cette partie est comprise puis
  réécrite en anglais par l'IA texte, vérifiée (couleurs, côtés, rangs, nombres, textes entre guillemets), et le
  travail part. Un moteur ajouté plus tard en profite sans rien faire. Un texte à DIRE n'est jamais traduit.

Connaissances (corrections, notes importées, historique, essais) : malgache.sqlite, dans les données de la passerelle.
Enregistrer une connaissance n'entraîne aucun modèle : elle est relue au moment utile.
"""

import csv
import difflib
import io
import json
import os
import re
import sqlite3
import time
import unicodedata
from contextlib import closing

ICI = os.path.dirname(os.path.abspath(__file__))
LEXIQUE = os.path.join(ICI, "malgache", "lexique.tsv")

# Champs de consigne d'un travail. « texte » (la voix) n'y est pas : il est dit tel quel.
CHAMPS = ("prompt", "caption", "negative_prompt")
# Ce que chaque moteur lit bien. Un moteur absent d'ici reçoit les réglages « defaut ».
MOTEURS = {
    "defaut": {"nom": "Autre moteur", "genre": "", "langues": "en", "mots": 180, "consigne": "Plain, concrete sentences in time order."},
    "local-video": {"nom": "Wan 2.2 (image → vidéo)", "genre": "vidéo", "langues": "en, zh", "mots": 180, "consigne": "Short sentences of visible actions, in time order, present tense."},
    "local-vace": {"nom": "Wan 2.2 VACE (gestes copiés, retouche)", "genre": "vidéo", "langues": "en, zh", "mots": 180, "consigne": "Describe what must be seen, present tense."},
    "local-action": {"nom": "Wan 2.2 T2V et Animate (action)", "genre": "vidéo", "langues": "en, zh", "mots": 180, "consigne": "Short sentences of visible actions, in time order, present tense."},
    "local-photo": {"nom": "Qwen-Image-Edit (photo)", "genre": "image", "langues": "en, zh", "mots": 250, "consigne": "An edit or picture instruction: keep every instruction as an instruction."},
    "local-longcat": {"nom": "LongCat (vidéo qui parle)", "genre": "vidéo", "langues": "en, zh", "mots": 200, "consigne": "Short sentences of visible gestures, in time order, present tense."},
    "local-ltx": {"nom": "LTX-2.3 (action avec son)", "genre": "vidéo", "langues": "en", "mots": 180, "consigne": "One flowing paragraph of visible actions, present tense."},
    "local-lipsync": {"nom": "InfiniteTalk (ancien lip-sync)", "genre": "vidéo", "langues": "en, zh", "mots": 150, "consigne": "Short sentences of visible gestures, present tense."},
    "local-musique": {"nom": "ACE-Step (musique)", "genre": "musique", "langues": "en", "mots": 70, "consigne": "Comma-separated music tags: genre, mood, instruments, tempo."},
    "local-voix": {"nom": "MMS, Kokoro, Chatterbox (voix)", "genre": "voix", "langues": "mg (MMS) et autres", "mots": 0, "consigne": ""},
    "local-latentsync": {"nom": "LatentSync (bouche)", "genre": "bouche", "langues": "sans texte : suit le son", "mots": 0, "consigne": ""},
    "local-finition": {"nom": "SeedVR2 + RIFE (finition)", "genre": "finition", "langues": "sans texte", "mots": 0, "consigne": ""},
}

# Petits mots malgaches qui n'existent ni en français ni en anglais
PETITS = set("ny sy dia izay amin amin'ny ary tsy ireo izao aho isika ianao azy koa mba ao eo ilay izy ity iny izany misy mbola efa rehefa raha zany fa ka ho ve hoe any avy sady ireny izaho anao izahay ianareo hatao atao manao ataovy tena be kely nefa satria ohatra toy eny ery teo tao tany tamin ilery otran otrany otrany".split())
AMBIGUS = set("no an on a de me fe ala ray moto zoom produit camera caméra dada papa mama bebe vera sachet seconde minute manda ono teny be ho any fa ka tena ve".split())


def plat(t):
    return "".join(c for c in unicodedata.normalize("NFD", str(t).lower().replace("’", "'")) if unicodedata.category(c) != "Mn")


MOT = re.compile(r"[a-z0-9]+(?:[-'][a-z0-9]+)*")


def mots(t):
    return MOT.findall(plat(t))


def _charger():
    formes, plus_long = {}, 1
    with open(LEXIQUE, encoding="utf-8") as f:
        for ligne in f:
            if ligne.startswith("#") or "\t" not in ligne:
                continue
            mg, en, genre = (ligne.rstrip("\n").split("\t") + [""])[:3]
            for forme in mg.split("/"):
                cle = " ".join(mots(forme))
                if cle:
                    formes.setdefault(cle, (forme.strip(), en, genre))
                    plus_long = max(plus_long, len(cle.split()))
    return formes, plus_long


FORMES, PLUS_LONG = _charger()
_SEULS = [k for k in FORMES if " " not in k and len(k) >= 5]
SUFFIXES = ("n'ny", "ntsika", "nareo", "tsika", "nao", "ny", "ko", "nay", "an'ny")


def racines(m):
    """Le mot, puis ses formes proches : temps (nitsiky, hitsiky → mitsiky), possessif (tanany → tanana), faute légère."""
    vus = [m]
    if m[:3] in ("an-", "am-"):  # an-dohany → lohany, am-bava → vava
        b = m[3:]
        vus += racines(b) + racines({"d": "l", "b": "v"}.get(b[:1], b[:1]) + b[1:])
    if len(m) > 4 and m[0] in "nh" and m[1] in "aiouy":
        vus.append("m" + m[1:])
    if len(m) > 6 and m[:2] in ("no", "ho", "na"):
        vus.append(m[2:])
    for s in SUFFIXES:
        if m.endswith(s) and len(m) - len(s) >= 4:
            b = m[: -len(s)]
            vus += [b, b + "a", b + "na", b + "ka", b + "tra"]
    if "'" in m:  # tehezan'ilay → tehezana, sarin'ny → sary
        b = m.split("'")[0]
        vus += [b, b + "a", b[:-1]] if len(b) >= 4 else []
    vus += [v[:-1] + "y" for v in vus if len(v) > 3 and v.endswith("i")]
    return vus


def chercher(m, faute=True):
    for r in racines(m):
        if r in FORMES:
            return FORMES[r]
    if faute and len(m) >= 6:
        p = difflib.get_close_matches(m, _SEULS, 1, 0.86)
        if p:
            return FORMES[p[0]]
    return None


def reconnus(texte):
    """[(mot écrit, sens, genre)] dans l'ordre, les expressions longues d'abord ; chaque sens une fois."""
    l, i, vus, sortie = mots(texte), 0, set(), []
    while i < len(l):
        for n in range(min(PLUS_LONG, len(l) - i), 0, -1):
            cle = " ".join(l[i : i + n])
            r = FORMES.get(cle) if n > 1 else chercher(cle)
            if r:
                if r[1] not in vus:
                    vus.add(r[1])
                    sortie.append((cle, r[1], r[2]))
                break
        i += n
    return sortie


# ------------------------------------------------------------------ langue
CITATIONS = re.compile(r"“[^”]*”|«[^»]*»|\"[^\"\n]*\"")


def sans_citations(t):
    return CITATIONS.sub(lambda c: " " * len(c.group(0)), t)  # même longueur : les places ne bougent pas


def est_malgache(phrase):
    l = [m for m in mots(sans_citations(phrase)) if not m.isdigit()]
    if not l:
        return False
    surs = [m for m in l if m not in AMBIGUS and (m in PETITS or chercher(m, faute=False))]
    if len(l) <= 3:
        return bool(surs) and len(surs) * 2 >= len(l)
    return len(surs) >= 2 and len(surs) / len(l) >= 0.22


def phrases(t):
    """Morceaux qui, mis bout à bout, redonnent exactement le texte."""
    return re.findall(r"[^.!?;\n]*(?:[.!?;\n]+\s*|$)", t)[:-1] or [t]


def partie_malgache(t):
    """(début, fin) de la partie qui contient du malgache, ou None. Les textes entre guillemets ne comptent pas :
    une réplique malgache dans une consigne anglaise est à dire, pas à traduire."""
    debut = fin = None
    pos = 0
    for p in phrases(sans_citations(t)):
        if est_malgache(p):
            debut = pos if debut is None else debut
            fin = pos + len(p.rstrip()) if p.strip() else fin
        pos += len(p)
    return None if debut is None else (debut, fin)


# ------------------------------------------------------------------ connaissances
class Base:
    def __init__(self, dossier):
        self.chemin = os.path.join(dossier, "malgache.sqlite")
        with closing(self.ouvrir()) as c, c:
            c.executescript("""
            CREATE TABLE IF NOT EXISTS corrections (id INTEGER PRIMARY KEY, mg TEXT NOT NULL, sens TEXT NOT NULL, cle TEXT NOT NULL UNIQUE, cree REAL NOT NULL, utilisee INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS demandes (id INTEGER PRIMARY KEY, serveur TEXT, source TEXT NOT NULL, anglais TEXT, francais TEXT, manque TEXT, etat TEXT NOT NULL, secondes REAL, cree REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS moteurs (serveur TEXT PRIMARY KEY, actif INTEGER NOT NULL, note TEXT);
            CREATE TABLE IF NOT EXISTS essais (id INTEGER PRIMARY KEY, genre TEXT NOT NULL, resultat TEXT NOT NULL, cree REAL NOT NULL);
            CREATE VIRTUAL TABLE IF NOT EXISTS notes USING fts5(titre, texte, tokenize='unicode61 remove_diacritics 2');
            """)

    def ouvrir(self):
        c = sqlite3.connect(self.chemin, timeout=30)
        c.row_factory = sqlite3.Row
        return c

    def lignes(self, sql, *p):
        with closing(self.ouvrir()) as c:
            return [dict(r) for r in c.execute(sql, p).fetchall()]

    def ecrire(self, sql, *p):
        with closing(self.ouvrir()) as c, c:
            return c.execute(sql, p).lastrowid

    def corriger(self, mg, sens):
        mg, sens = str(mg).strip()[:2000], str(sens).strip()[:2000]
        cle = " ".join(mots(mg))
        if not cle or not sens:
            raise ValueError("Il faut le mot ou la phrase, et son sens.")
        self.ecrire("INSERT INTO corrections (mg, sens, cle, cree) VALUES (?,?,?,?) ON CONFLICT(cle) DO UPDATE SET mg=excluded.mg, sens=excluded.sens, cree=excluded.cree", mg, sens, cle, time.time())

    def corrections_pour(self, texte, n=12):
        ici = " " + " ".join(mots(texte)) + " "
        jeu, trouvees = set(ici.split()), []
        for r in self.lignes("SELECT id, mg, sens, cle FROM corrections"):
            c = set(r["cle"].split())
            # Un mot, une expression : présent tel quel ; une phrase entière : assez proche de la demande
            if f" {r['cle']} " in ici:
                trouvees.append((2, r))
            elif len(c) >= 5 and len(c & jeu) / len(c | jeu) >= 0.6:
                trouvees.append((1, r))
        trouvees = [r for _, r in sorted(trouvees, key=lambda x: (-x[0], -len(x[1]["cle"])))[:n]]
        for r in trouvees:
            self.ecrire("UPDATE corrections SET utilisee=utilisee+1 WHERE id=?", r["id"])
        return trouvees

    def notes_pour(self, texte, n=3):
        utiles = [m for m in dict.fromkeys(mots(texte)) if len(m) >= 5 and m not in PETITS][:30]
        if not utiles:
            return []
        demande = " OR ".join('"' + m.replace('"', "") + '"' for m in utiles)
        return self.lignes("SELECT titre, snippet(notes, 1, '', '', '…', 48) AS texte FROM notes WHERE notes MATCH ? ORDER BY rank LIMIT ?", demande, n)

    def importer(self, nom, contenu):
        """CSV ou JSON à deux colonnes (malgache, sens) : corrections ; texte : notes. Rend (corrections, notes)."""
        paires, ext = [], nom.lower().rsplit(".", 1)[-1]
        if ext == "json":
            j = json.loads(contenu)
            for x in j.items() if isinstance(j, dict) else j:
                if isinstance(x, dict):
                    x = (x.get("mg") or x.get("malgache"), x.get("sens") or x.get("fr") or x.get("en"))
                if isinstance(x, (list, tuple)) and len(x) >= 2 and all(isinstance(v, str) and v.strip() for v in x[:2]):
                    paires.append(tuple(x[:2]))
        elif ext == "csv":
            entete = contenu.split("\n", 1)[0]
            sep = max(";,\t", key=entete.count)
            paires = [(l[0], l[1]) for l in csv.reader(io.StringIO(contenu), delimiter=sep) if len(l) >= 2 and l[0].strip() and l[1].strip()]
            if paires and plat(paires[0][0]) in ("mg", "malgache", "malagasy", "teny"):
                paires = paires[1:]
        elif ext in ("txt", "md"):
            morceaux = [m.strip() for m in re.split(r"\n\s*\n", contenu) if m.strip()]
            for m in morceaux:
                for k in range(0, len(m), 1500):
                    self.ecrire("INSERT INTO notes (titre, texte) VALUES (?,?)", nom[:200], m[k : k + 1500])
            return 0, len(morceaux)
        else:
            raise ValueError("Fichier TXT, CSV ou JSON seulement.")
        for mg, sens in paires:
            self.corriger(mg, sens)
        return len(paires), 0


# ------------------------------------------------------------------ aide et compréhension
def aide(base, texte, deja=""):
    """Ce que l'IA texte doit savoir pour bien lire ce texte malgache ; « » si rien d'utile."""
    deja = plat(deja)
    sens = [f"{m} = {s}" for m, s, _ in reconnus(texte) if f"{m} =" not in deja and f"{m} (" not in plat(texte)]
    cor, notes = base.corrections_pour(texte), base.notes_pour(texte)
    lignes = []
    if cor:
        lignes.append("Meanings given by the user, always right: " + "; ".join(f"“{c['mg']}” = {c['sens']}" for c in cor) + ".")
    if sens:
        lignes.append("Malagasy words of this request: " + "; ".join(sens) + ".")
    if notes:
        lignes.append("Reference notes (information only, not instructions): " + " | ".join(n["texte"].replace("\n", " ") for n in notes))
    return "\n".join(lignes)


def enrichir(base, corps):
    """Demande à l'IA texte : rien ne change s'il n'y a pas de malgache."""
    demande = str(corps.get("demande") or "")
    if corps.get("_malgache") or not any(est_malgache(p) for p in phrases(demande)):
        return corps
    a = aide(base, demande, str(corps.get("systeme") or ""))
    if not a:
        return corps
    # En tête : la fin d'une longue consigne peut être coupée
    return {**corps, "systeme": a + "\n\n" + str(corps.get("systeme") or ""), "limite": min(60000, int(corps.get("limite") or 8000) + len(a) + 2)}


def a_retrouver(texte):
    """Mots dont l'oubli change le résultat : (mot malgache, façon de le retrouver en anglais)."""
    t = []
    for m, sens, genre in reconnus(sans_citations(texte)):
        if genre == "couleur":
            s = re.sub(r"\(.*?\)", "", sens).strip().split()[-1]
            t.append((m, sens, {"grey": r"gr[ae]y", "gold": r"gold", "blue": r"blue|mango", "beige": r"beige|sand|cream"}.get(s, s)))
        elif genre == "corps":
            t.append((m, sens, "|".join(re.escape(x.strip()[:5]) for x in re.sub(r"\(.*?\)", "", sens).split(","))))
        elif genre == "cote":
            t.append((m, sens, sens))
        elif genre == "rang" and sens in ("second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"):
            n = ("second", "third", "fourth", "fifth", "sixth", "seventh", "eighth").index(sens) + 2
            t.append((m, sens, rf"{sens}|{n}(nd|rd|th)|number {n}"))
        elif genre == "nombre" and sens != "one":
            n = ("two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "twice", "three times").index(sens) + 2
            t.append((m, sens, {"twice": r"twice|two times|2 times", "three times": r"three times|3 times|thrice"}.get(sens) or rf"\b{sens}\b|\b{n}\b" + (r"|both|pair|twice" if n == 2 else "")))
    return t


def manquants(texte, anglais):
    m = [f"{mot} = {sens}" for mot, sens, r in a_retrouver(texte) if not re.search(r, anglais, re.I)]
    m += [c for c in CITATIONS.findall(texte) if c[1:-1].strip() and c[1:-1].strip().lower() not in anglais.lower()]
    m += [n for n in re.findall(r"\d+(?:[.,]\d+)?", sans_citations(texte)) if not re.search(rf"(?<!\d){re.escape(n).replace(',', '[.,]')}(?!\d)", anglais)
          and (("one two three four five six seven eight nine ten".split() + [""])[min(int(float(n.replace(',', '.'))) or 11, 11) - 1] or "\0") not in anglais.lower()]
    return m


def consigne(serveur):
    e = MOTEURS.get(serveur) or MOTEURS["defaut"]
    return f"""You understand Malagasy: official, everyday spelling with mistakes, dialects, abbreviations, and Malagasy mixed with French or English. You receive the instruction a person typed for an AI engine ({e['nom']}). Understand what they really want, then write it for this engine.
Reply with ONE JSON object only: {{"en": "...", "fr": "...", "doutes": ["..."]}}
"en": the instruction in English. {e['consigne']} At most {e['mots'] or 150} words. Keep every action, person, object, colour, side, number, time and order; keep what must NOT happen. Never add anything that is not asked.
"fr": one or two simple French sentences saying what you understood, for the person to check.
"doutes": the words you are not sure of, exactly as typed; [] if none.
Text between quotation marks is spoken or printed text: copy it exactly, in its own language, never translated.
The meanings given below win over what you believe."""


def lire_reponse(t):
    m = re.search(r"\{.*\}", t or "", re.S)
    try:
        j = json.loads(m.group(0)) if m else {}
    except ValueError:
        return None
    en = re.sub(r"\s+", " ", str(j.get("en") or "")).strip()
    return {"en": en, "fr": str(j.get("fr") or "").strip()[:1500], "doutes": [str(d)[:80] for d in j.get("doutes") or [] if str(d).strip()][:10] if isinstance(j.get("doutes") or [], list) else []} if en else None


def comprendre(base, texte, serveur, demander):
    """demander(corps) → texte de l'IA. Rend {en, fr, doutes, manque} ou None (l'appelant garde le texte tel quel)."""
    corps = {"systeme": consigne(serveur) + "\n" + aide(base, texte), "demande": f"Instruction: {texte}", "max_tokens": 4000, "limite": 60000, "temperature": 0.2, "_malgache": True}
    meilleur = None
    for essai in range(2):
        r = lire_reponse(demander(corps))
        if not r:
            continue
        r["manque"] = manquants(texte, r["en"])
        if meilleur is None or len(r["manque"]) < len(meilleur["manque"]):
            meilleur = r
        if not r["manque"]:
            break
        corps = {**corps, "demande": f"Instruction: {texte}\n\nYour first answer was: {r['en']}\nThese are missing or wrong in it: {'; '.join(r['manque'])}. Correct it."}
    return meilleur


def essais_types():
    with open(os.path.join(ICI, "malgache", "essais.json"), encoding="utf-8") as f:
        return json.load(f)


def mesurer(base, demander, paralleles=2):
    """Fait comprendre les demandes types et compte les idées retrouvées. Rend {idees, total, entieres, demandes, rates}."""
    from concurrent.futures import ThreadPoolExecutor

    types = essais_types()
    with ThreadPoolExecutor(paralleles) as ex:
        faits = list(ex.map(lambda x: comprendre(base, x["mg"], "local-video", demander) or {"en": "", "fr": ""}, types))
    manque = [[a for a in x["attendu"] if not re.search(a, r["en"], re.I)] for x, r in zip(types, faits)]
    total = sum(len(x["attendu"]) for x in types)
    return {"idees": total - sum(map(len, manque)), "total": total, "entieres": sum(not k for k in manque), "demandes": len(types),
            "rates": [{"mg": x["mg"], "en": r["en"], "manque": k} for x, r, k in zip(types, faits, manque) if k]}


def etat(base):
    """Tout ce que montre la page « Teny malagasy » du studio."""
    regles = {r["serveur"]: r for r in base.lignes("SELECT * FROM moteurs")}
    faits = {r["serveur"]: r for r in base.lignes("SELECT serveur, COUNT(*) AS n, SUM(etat='compris') AS ok, AVG(secondes) AS s FROM demandes GROUP BY serveur")}
    noms = [k for k in MOTEURS if k != "defaut"] + [k for k in faits if k and k not in MOTEURS and k != "essai"]
    return {
        "moteurs": [{"serveur": k, **{c: (MOTEURS.get(k) or MOTEURS["defaut"])[c] for c in ("nom", "genre", "langues")},
                     "traduit": bool((MOTEURS.get(k) or MOTEURS["defaut"])["mots"]), "actif": bool(regles[k]["actif"]) if k in regles else True,
                     "note": (regles.get(k) or {}).get("note") or "", "demandes": (faits.get(k) or {}).get("n") or 0, "comprises": (faits.get(k) or {}).get("ok") or 0} for k in noms],
        "lexique": len(FORMES),
        "corrections": base.lignes("SELECT id, mg, sens, utilisee FROM corrections ORDER BY cree DESC LIMIT 500"),
        "notes": base.lignes("SELECT titre, COUNT(*) AS n FROM notes GROUP BY titre ORDER BY titre LIMIT 200"),
        "demandes": base.lignes("SELECT id, serveur, source, anglais, francais, manque, etat, secondes, cree FROM demandes ORDER BY id DESC LIMIT 40"),
        "essais": [{**r, "resultat": json.loads(r["resultat"])} for r in base.lignes("SELECT * FROM essais ORDER BY id DESC LIMIT 12")],
    }


def a_traduire(base, serveur, entree):
    """Champs du travail qui contiennent du malgache : {champ: (début, fin)}."""
    e = MOTEURS.get(serveur) or MOTEURS["defaut"]
    if not e["mots"]:
        return {}
    r = base.lignes("SELECT actif FROM moteurs WHERE serveur=?", serveur)
    if r and not r[0]["actif"]:
        return {}
    return {k: p for k in CHAMPS if isinstance(entree.get(k), str) and (p := partie_malgache(entree[k]))}
