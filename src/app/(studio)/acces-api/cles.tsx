"use client";

import { Check, Copy, KeyRound, Loader2, Unplug } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type Cle = { id: string; nom: string; cree: number; dernier: number | null; coupee: number | null; videos: number; en_cours: number };
const date = (s: number | null) => (s ? new Date(s * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais");

async function appel(corps?: object) {
  const r = await fetch("/api/cles", corps ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) } : { cache: "no-store" });
  const d = await r.json().catch(() => ({ erreur: "Le site n'a pas répondu. Réessayez dans un instant." }));
  if (d.erreur) throw new Error(d.erreur);
  return d;
}

const exemple = (adresse: string) => `import time, requests

API = "${adresse}"
CLE = {"Authorization": "Bearer VOTRE_CLE"}

def deposer(fichier):
    with open(fichier, "rb") as f:
        r = requests.post(f"{API}/fichiers", headers=CLE, data=f)
    r.raise_for_status()
    return r.json()["id"]

# Une photo et une histoire : le studio choisit le reste. Autres types : lipsync, combat, animation-voix, clip-musical,
# interview, film-long, montage, voix, changer-voix. Tous leurs champs : GET {API}/options
r = requests.post(f"{API}/videos", headers=CLE, json={
    "type": "creation", "images": [deposer("photo.jpg")], "texte": "Ce qui se passe dans la vidéo"})
if r.status_code != 202:
    raise SystemExit(r.json()["detail"])  # ce qu'il faut corriger
video = r.json()["id"]

while True:
    etat = requests.get(f"{API}/videos/{video}", headers=CLE).json()
    if etat["statut"] not in ("attente", "preparation", "en_cours"):
        break
    time.sleep(20)

if etat["statut"] == "terminee":
    open("video.mp4", "wb").write(requests.get(f"{API}/videos/{video}/fichier", headers=CLE).content)
else:
    print(etat)`;

function Copier({ texte }: { texte: string }) {
  const [fait, setFait] = useState(false);
  return (
    <button type="button" className="bouton-discret px-2 py-1 text-xs" onClick={() => navigator.clipboard.writeText(texte).then(() => setFait(true), () => alert("Copie impossible : sélectionnez le texte."))}>
      {fait ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {fait ? "Copié" : "Copier"}
    </button>
  );
}

export function Cles() {
  const [cles, setCles] = useState<Cle[] | null>(null);
  const [adresse, setAdresse] = useState("");
  const [nom, setNom] = useState("");
  const [neuve, setNeuve] = useState<{ nom: string; cle: string } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  const lire = useCallback(
    () => appel().then((d) => { setCles(d.cles); setAdresse(d.adresse); setErreur(null); }, (x) => setErreur(x.message)),
    [],
  );
  useEffect(() => void lire(), [lire]);

  async function faire(corps: object) {
    setOccupe(true);
    try {
      const d = await appel(corps);
      if (d.cle) {
        setNeuve({ nom: d.nom, cle: d.cle });
        setNom("");
      }
      await lire();
    } catch (x) {
      setErreur(x instanceof Error ? x.message : "Erreur inattendue.");
    }
    setOccupe(false);
  }

  return (
    <div className="flex flex-col gap-4">
      {erreur ? <p className="message-erreur" role="alert">{erreur}</p> : null}
      <form
        className="carte flex flex-wrap items-end gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (nom.trim()) void faire({ nom });
        }}
      >
        <label className="block min-w-48 flex-1">
          <span className="etiquette">Nom du programme</span>
          <input className="champ" maxLength={80} value={nom} onChange={(e) => setNom(e.target.value)} />
        </label>
        <button type="submit" className="bouton" disabled={occupe || !nom.trim()}>
          {occupe ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <KeyRound className="size-4" aria-hidden />} Créer une clé
        </button>
      </form>
      {neuve ? (
        <div className="carte flex flex-col gap-2 p-4" role="status">
          <p className="text-sm">
            Clé de « {neuve.nom} ». <strong>Copiez-la maintenant : elle ne sera plus jamais montrée.</strong> Gardez-la secrète.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg bg-surface-2 p-2 text-sm break-all">{neuve.cle}</code>
            <Copier texte={neuve.cle} />
          </div>
        </div>
      ) : null}
      {cles?.length ? (
        <ul className="carte divide-y divide-ligne">
          {cles.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 p-3">
              <span className="min-w-32 flex-1 font-medium">{c.nom}</span>
              <span className="text-xs text-sourdine">
                {c.videos} vidéo{c.videos > 1 ? "s" : ""}{c.en_cours ? ` (${c.en_cours} en cours)` : ""} · dernier usage : {date(c.dernier)}
              </span>
              {c.coupee ? (
                <span className="text-xs text-alerte">Coupée le {date(c.coupee)}</span>
              ) : (
                <button type="button" className="bouton-discret px-2 py-1 text-xs text-alerte" disabled={occupe} onClick={() => confirm(`Couper la clé de « ${c.nom} » ? Ce programme ne pourra plus rien demander.`) && void faire({ couper: c.id })}>
                  <Unplug className="size-4" aria-hidden /> Couper
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : cles ? <p className="text-sm text-sourdine">Aucun programme n&apos;a encore de clé.</p> : null}
      {adresse ? (
        <div className="carte flex min-w-0 flex-col gap-2 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Exemple en Python</h2>
            <Copier texte={exemple(adresse)} />
          </div>
          <pre className="overflow-x-auto rounded-lg bg-surface-2 p-3 text-xs">{exemple(adresse)}</pre>
          <p className="text-xs text-sourdine">Une demande suit le même chemin que dans les menus du studio, et y apparaît aussi. Elle attend que le studio n&apos;ait plus rien en cours ; le PC en fait une à la fois.</p>
        </div>
      ) : null}
    </div>
  );
}
