"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { type DiagnosticCombat, type TravailDiagnostic, lireDiagnostic } from "./actions";

type Objet = Record<string, unknown>;
const dire = (v: unknown): string => (v === null || v === undefined || v === "" ? "—" : typeof v === "boolean" ? (v ? "oui" : "non") : typeof v === "object" ? JSON.stringify(v) : String(v));

function Tableau({ titre, lignes }: { titre: string; lignes: (readonly [string, unknown])[] }) {
  return (
    <div className="min-w-0">
      <h4 className="text-sm font-semibold">{titre}</h4>
      <dl className="mt-1 grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-3 gap-y-0.5 text-xs">
        {lignes.map(([nom, v]) => (
          <div key={nom} className="contents">
            <dt className="text-sourdine">{nom}</dt>
            <dd className="min-w-0 break-words tabular-nums">{dire(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Json({ titre, valeur }: { titre: string; valeur: unknown }) {
  return (
    <details>
      <summary className="cursor-pointer text-xs underline">{titre}</summary>
      <pre className="mt-1 max-h-80 overflow-auto rounded-lg bg-surface-2/50 p-2 text-[11px]">{JSON.stringify(valeur, null, 1)}</pre>
    </details>
  );
}

const CHOIX = [["intensite", "Intensité"], ["vitesse", "Vitesse"], ["duree", "Durée (s)"], ["fps", "FPS"], ["resolution", "Résolution"], ["format", "Format"], ["moteur", "Moteur"], ["qualite", "Qualité"], ["seed", "Seed"], ["camera", "Caméra"]] as const;

function Sequence({ k, s }: { k: number; s: DiagnosticCombat["sequences"][number] }) {
  const t = s.travail;
  if (!t) return <p className="text-xs text-sourdine">Séquence {k + 1} : calcul introuvable sur le PC.</p>;
  const f = (t.rendu?.fiche ?? null) as Objet | null;
  const autres = Object.fromEntries(Object.entries(t.recu).filter(([c]) => c !== "prompt" && c !== "negative_prompt"));
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-ligne p-2">
      <span className="text-sm font-semibold">
        Séquence {k + 1} · {s.moteur}
      </span>
      <Tableau titre="Prompt positif reçu par le moteur" lignes={[["Texte", t.recu.prompt]]} />
      <Tableau
        titre="Prompt négatif reçu par le moteur"
        lignes={[["Texte", t.recu.negative_prompt], ["Lu par le modèle", !f ? null : f.negatif_lu ? "oui" : "non : ce réglage du moteur travaille sans guidage, le texte négatif n'a pas d'effet"]]}
      />
      {f ? (
        <Tableau
          titre="Calcul des images"
          lignes={[
            ["Rythme (intensité)", `×${dire(f.rythme)}`], ["Images calculées", f.images], ["FPS natif du modèle", f.ips_natif], ["FPS de la séquence", f.ips_sortie], ["Durée de la séquence", `${dire(f.duree)} s`],
            ["Taille", `${dire(f.largeur)}×${dire(f.hauteur)}`], ["Étapes", f.etapes], ["Guidage", f.guidage], ["Planificateur", f.planificateur], ["Décalage (shift)", f.decalage], ["Temps de calcul", t.calcul_s === null ? null : `${t.calcul_s} s`],
          ]}
        />
      ) : (
        <p className="text-xs text-sourdine">Séquence calculée avant le mode diagnostic : seules les valeurs envoyées sont connues.</p>
      )}
      <Json titre="Paramètres transmis au serveur du moteur" valeur={autres} />
      {t.rendu?.workflow ? <Json titre="Workflow ComfyUI exécuté (JSON)" valeur={t.rendu.workflow} /> : <p className="text-xs text-sourdine">Ce moteur ne passe pas par ComfyUI : il n&apos;a pas de workflow.</p>}
    </div>
  );
}

function Montage({ t }: { t: TravailDiagnostic }) {
  const r = t.rendu ?? {};
  const s = (Array.isArray(r.sequences) ? r.sequences : []) as Objet[];
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-ligne p-2">
      <Tableau
        titre="Post-traitement et export"
        lignes={[
          ["FPS final", r.fps], ["Images finales", r.images], ["Durée réelle", `${dire(r.duree)} s`], ["Taille", r.taille], ["Bruits de coups", t.recu.bruitage], ["Coups placés (s)", (r.coups as unknown[] | undefined)?.join(", ")],
          ...s.map((x, k) => [`Séquence ${k + 1}`, `lue à ×${dire(x.vitesse)} : ${dire(x.images)} images à ${dire(x.ips)} FPS → ${dire(x.images_montees)} images, dont ${dire(x.images_interpolees)} interpolées (fluidité, sans changer la vitesse), ${dire(x.duree)} s`] as const),
        ]}
      />
      <Json titre="Paramètres transmis au montage" valeur={t.recu} />
    </div>
  );
}

export function Diagnostic({ id }: { id: string }) {
  const [d, setD] = useState<DiagnosticCombat | { erreur: string } | null>(null);
  useEffect(() => {
    let actif = true;
    lireDiagnostic(id).catch(() => ({ erreur: "Le site n'a pas répondu." })).then((r) => actif && setD(r));
    return () => {
      actif = false;
    };
  }, [id]);
  if (!d) return <p className="border-t border-ligne pt-3 text-sm text-sourdine">Lecture du diagnostic…</p>;
  if ("erreur" in d) return <p className="border-t border-ligne pt-3 text-sm text-alerte">{d.erreur}</p>;
  return <VueDiagnostic id={id} d={d} />;
}

export function VueDiagnostic({ id, d }: { id: string; d: DiagnosticCombat }) {
  return (
    <div className="flex flex-col gap-3 border-t border-ligne pt-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Tableau titre="Choisi dans la page" lignes={d.choix ? CHOIX.map(([c, nom]) => [nom, d.choix![c]]) : [["", "Vidéo créée avant le mode diagnostic"]]} />
        <Tableau titre="Reçu par le serveur" lignes={CHOIX.map(([c, nom]) => [nom, c === "intensite" ? `${dire(d.reglages[c])} (${dire(d.reglages.intensite_nom)})` : d.reglages[c]])} />
      </div>
      {d.sequences.map((s, k) => (
        <Sequence key={k} k={k} s={s} />
      ))}
      {d.montage ? <Montage t={d.montage} /> : null}
      <a className="bouton-discret flex items-center gap-1 self-start px-3 py-1.5 text-sm" download={`diagnostic-${id.slice(0, 8)}.json`} href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(d, null, 1))}`}>
        <Download className="size-4" aria-hidden /> Télécharger le diagnostic (JSON)
      </a>
    </div>
  );
}
