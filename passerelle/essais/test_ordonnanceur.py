"""Partage de la carte (deux places, lots) : décisions de la passerelle, sans Docker ni carte graphique.
Lancement : python passerelle/essais/test_ordonnanceur.py"""

import os
import sys
import tempfile

os.environ.update(PASSERELLE_SIMULATION="1", PASSERELLE_DONNEES=tempfile.mkdtemp(prefix="ordo-"), CAPACITE_VRAM_GO="48",
                  LOT_MAX_MIN="20", MARGE_VRAM_GO="2")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import passerelle as p  # noqa: E402

MIN = 60_000
echecs = []


def verifier(nom, obtenu, attendu):
    ok = obtenu == attendu
    print("OK   " if ok else "ECHEC", nom, "" if ok else f"(obtenu {obtenu}, attendu {attendu})")
    if not ok:
        echecs.append(nom)


T = 100 * MIN
# Pics : LongCat et la photo laissent la place à la voix ; LTX non ; la musique est plus grosse
p.PICS.update({"longcat": 36, "worker": 30, "ltx": 44, "voix": 6, "musique": 9})

# Lots : le moteur chargé garde la carte
verifier("lot : LTX chargé passe avant un LongCat plus ancien (attente < 20 min)",
         p.groupe_suivant([("longcat", T - 5 * MIN), ("ltx", T - 2 * MIN)], "ltx", T), ("ltx", T - 2 * MIN))
verifier("lot : au-delà de 20 min d'attente, le plus ancien passe",
         p.groupe_suivant([("longcat", T - 25 * MIN), ("ltx", T - 2 * MIN)], "ltx", T), ("longcat", T - 25 * MIN))
verifier("sans moteur chargé : le plus ancien", p.groupe_suivant([("longcat", 1), ("ltx", 2)], None, T), ("longcat", 1))

# Deux places
verifier("voix à côté de LongCat qui calcule",
         p.decider([], [("voix", T)], {"lourd"}, "longcat", None, T), (None, "voix"))
verifier("musique à côté de LongCat (36 + 9 + 2 <= 48)",
         p.decider([], [("musique", T)], {"lourd"}, "longcat", None, T), (None, "musique"))
verifier("voix attend la fin d'un calcul LTX (44 + 6 + 2 > 48)",
         p.decider([], [("voix", T)], {"lourd"}, "ltx", None, T), (None, None))
verifier("LTX chargé au repos sans autre vidéo : la voix passe (LTX sera arrêté)",
         p.decider([], [("voix", T)], set(), "ltx", None, T), (None, "voix"))
verifier("lot LTX : la voix récente attend que les vidéos LTX en file passent",
         p.decider([("ltx", T - 1 * MIN)], [("voix", T - 30_000)], set(), "ltx", None, T), ("ltx", None))
verifier("lot LTX : une voix qui attend depuis 20 min passe",
         p.decider([("ltx", T - 1 * MIN)], [("voix", T - 21 * MIN)], set(), "ltx", None, T), (None, "voix"))
verifier("LongCat et voix démarrent ensemble",
         p.decider([("longcat", T)], [("voix", T)], set(), None, None, T), ("longcat", "voix"))
verifier("LTX attend la fin d'une voix qui calcule (ne tient pas à côté)",
         p.decider([("ltx", T)], [], {"leger"}, None, "voix", T), (None, None))
verifier("LongCat démarre pendant qu'une voix calcule",
         p.decider([("longcat", T)], [], {"leger"}, None, "voix", T), ("longcat", None))
verifier("rien en file : rien", p.decider([], [], set(), "ltx", "voix", T), (None, None))

# Pic inconnu : prudence (comme avant, l'un après l'autre)
p.PICS.pop("ltx")
verifier("pic LTX jamais mesuré : pas côte à côte", p.ensemble_possible("ltx", {"voix"}), False)
p.noter_pic("ltx", 41.3)
verifier("pic noté puis relu", p.besoin("ltx"), 41.3)
p.noter_pic("ltx", 30)
verifier("un pic plus bas ne remplace pas le plus haut", p.besoin("ltx"), 41.3)

print()
print("TOUT EST BON" if not echecs else f"{len(echecs)} ECHEC(S) : {echecs}")
sys.exit(1 if echecs else 0)
