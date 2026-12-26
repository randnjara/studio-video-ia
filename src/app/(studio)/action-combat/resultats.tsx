"use client";

import { Clapperboard, Download, FastForward, Gauge, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CADENCES_COMBAT, MOTEURS_COMBAT, RESOLUTIONS_COMBAT, VITESSES } from "@/lib/combat-types";
import type { Avancement } from "@/lib/video-du-plan";
import { actualiserEssais } from "../projets/[id]/clips/actions";
import { annulerCombat, reessayerCombat, retoucherCombat, supprimerCombat } from "./actions";
import { BoutonAction, Choix } from "./champs";
import { Diagnostic } from "./diagnostic";

const ETAPES: Record<string, string> = {
  "combat-texte": "Écriture de la chorégraphie",
  "combat-charge": "Chargement du moteur",
  "combat-image": "Création de l'image de départ",
  "combat-clips": "Création des séquences",
  "combat-montage": "Montage et sons",
};

export type SequenceFaite = { url: string | null; texte: string; duree: number; vitesse: number; moteur: string; secours: string | null; coupe: boolean; seed: number | null };
export type ResultatCombat = {
  id: string;
  titre: string;
  date: string;
  etat: "attente" | "en_cours" | "prete" | "echec" | "annulee" | "non_partie";
  url: string | null; // dernière version finie, même pendant une retouche
  version: string;
  image: string | null; // dernière image, pour continuer la vidéo
  format: string;
  fps: number;
  resolution: string;
  bruitage: boolean;
  gestes: boolean;
  duree: number;
  sequences: SequenceFaite[];
  erreur: string | null;
};

export function ResultatsCombat({ resultats, continuer }: { resultats: ResultatCombat[]; continuer: (r: ResultatCombat) => void }) {
  const router = useRouter();
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [diagnostic, setDiagnostic] = useState<string | null>(null);
  const [avancements, setAvancements] = useState<Record<string, Avancement>>({});
  const cle = resultats.filter((r) => r.etat === "en_cours").map((r) => r.id).join(",");
  const attente = resultats.some((r) => r.etat === "attente");

  useEffect(() => {
    if (!cle) return;
    let actif = true;
    const ids = cle.split(",");
    const tour = async () => {
      const r = await Promise.all(ids.map((id) => actualiserEssais(id).catch(() => null)));
      if (!actif) return;
      setAvancements((avant) => {
        const suite = { ...avant };
        r.forEach((x, i) => {
          const a = x && Object.values(x.avancements ?? {})[0];
          if (a) suite[ids[i]] = a;
        });
        return suite;
      });
      if (r.some((x) => x && x.restants === 0)) router.refresh();
    };
    tour();
    const boucle = setInterval(tour, 6_000);
    return () => {
      actif = false;
      clearInterval(boucle);
    };
  }, [cle, router]);

  useEffect(() => {
    if (!attente) return;
    const boucle = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(boucle);
  }, [attente, router]);

  if (!resultats.length) return null;
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Vos vidéos</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {resultats.map((r) => {
          const tourne = r.etat === "en_cours" || r.etat === "attente";
          const deplie = ouverte === r.id;
          return (
            <div key={r.id} className={`carte flex min-w-0 flex-col gap-2 p-3 ${deplie || diagnostic === r.id ? "lg:col-span-2" : ""}`}>
              {r.url ? <video src={r.url} controls playsInline className="max-h-[60vh] w-full rounded-xl bg-black" /> : null}
              {r.etat === "prete" && r.url ? null : (
                <div className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-xl bg-surface-2/50 p-4 text-center text-sm">
                  {tourne ? (
                    <EnCours a={avancements[r.id]} />
                  ) : r.etat === "non_partie" ? (
                    <span className="text-alerte">L&apos;envoi a été coupé. Supprimez cette vidéo, puis envoyez-la de nouveau.</span>
                  ) : (
                    <>
                      <span className={r.etat === "echec" ? "text-alerte" : "text-sourdine"}>{r.etat === "echec" ? `Échec${r.erreur ? ` : ${r.erreur}` : ""}` : "Vidéo annulée."}</span>
                      <BoutonAction action={() => reessayerCombat(r.id)} className="bouton px-3 py-1.5" titre="Réessayer">
                        <RotateCcw className="size-4" aria-hidden /> Réessayer
                      </BoutonAction>
                    </>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-24 flex-1 truncate font-medium">{r.titre}</span>
                <span className="shrink-0 text-xs text-sourdine">
                  {r.duree ? `${r.duree.toFixed(1)} s · ` : ""}
                  {new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                </span>
                {r.sequences.some((s) => s.url || s.texte) ? (
                  <button type="button" className="bouton-discret px-2 py-1 text-xs" aria-expanded={deplie} onClick={() => setOuverte(deplie ? null : r.id)}>
                    <Clapperboard className="size-4" aria-hidden /> Séquences
                  </button>
                ) : null}
                {r.sequences.some((s) => s.url) ? (
                  <button type="button" className="bouton-discret px-2 py-1 text-xs" aria-expanded={diagnostic === r.id} title="Ce que chaque moteur a vraiment reçu et rendu" onClick={() => setDiagnostic(diagnostic === r.id ? null : r.id)}>
                    <Gauge className="size-4" aria-hidden /> Diagnostic
                  </button>
                ) : null}
                {r.url && r.image ? (
                  <button type="button" className="bouton-discret px-2 py-1 text-xs" title="La vidéo suivante part de la dernière image de celle-ci" onClick={() => continuer(r)}>
                    <FastForward className="size-4" aria-hidden /> Continuer
                  </button>
                ) : null}
                {r.url ? (
                  <a href={r.url} download className="bouton-discret px-2 py-1" title="Télécharger" aria-label="Télécharger">
                    <Download className="size-4" aria-hidden />
                  </a>
                ) : null}
                {tourne ? (
                  <BoutonAction action={() => annulerCombat(r.id)} question="Arrêter cette vidéo ?" className="bouton-discret px-2 py-1 text-xs" titre="Annuler cette vidéo">
                    <X className="size-4" aria-hidden /> Annuler
                  </BoutonAction>
                ) : null}
                <BoutonAction action={() => supprimerCombat(r.id)} question={tourne ? "Arrêter et supprimer cette vidéo ?" : "Supprimer cette vidéo ? (elle va dans la corbeille des projets)"} className="bouton-discret px-2 py-1 text-alerte" titre="Supprimer cette vidéo">
                  <Trash2 className="size-4" aria-hidden />
                </BoutonAction>
              </div>
              {deplie ? <Sequences key={r.version} r={r} modifiable={!tourne && Boolean(r.url)} /> : null}
              {diagnostic === r.id ? <Diagnostic key={`d${r.version}`} id={r.id} /> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Chaque séquence : son film, son texte, la refaire seule ; puis le montage (vitesses, cadence, taille, bruits) sans rien recalculer
function Sequences({ r, modifiable }: { r: ResultatCombat; modifiable: boolean }) {
  const [vitesses, setVitesses] = useState(r.sequences.map((s) => String(s.vitesse)));
  const [fps, setFps] = useState(String(r.fps));
  const [resolution, setResolution] = useState(r.resolution);
  const [bruitage, setBruitage] = useState(r.bruitage);
  const [demandes, setDemandes] = useState<Record<number, string>>({});
  const [moteurs, setMoteurs] = useState<Record<number, string>>({});
  return (
    <div className="flex flex-col gap-3 border-t border-ligne pt-3">
      {r.sequences.map((s, k) => (
        <div key={k} className="grid gap-3 rounded-xl border border-ligne p-2 sm:grid-cols-[16rem_1fr]">
          <div className="flex flex-col gap-1">
            {s.url ? <video src={s.url} controls playsInline preload="metadata" className="aspect-video w-full rounded-lg bg-black" /> : <div className="flex aspect-video items-center justify-center rounded-lg bg-surface-2/50 text-xs text-sourdine">Pas encore faite</div>}
            <span className="text-xs text-sourdine">
              {k + 1}. {s.moteur} · {s.duree.toFixed(1)} s{s.coupe ? " · nouveau plan" : ""}
              {s.url ? (
                <a href={s.url} download className="ml-2 underline">
                  Télécharger
                </a>
              ) : null}
            </span>
            {s.secours ? <span className="text-xs text-alerte">Moteur de secours utilisé. Le premier a dit : {s.secours}</span> : null}
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-xs text-sourdine">{s.texte}</p>
            {modifiable ? (
              <>
                <textarea rows={2} className="champ resize-y text-sm" aria-label={`Nouvelle demande pour la séquence ${k + 1}`} placeholder="Nouvelle demande (vide : le même texte, un autre tirage)" value={demandes[k] ?? ""} onChange={(e) => setDemandes({ ...demandes, [k]: e.target.value })} />
                <div className="flex flex-wrap items-end gap-2">
                  <Choix titre="Vitesse au montage" valeur={vitesses[k]} changer={(v) => setVitesses(vitesses.map((x, i) => (i === k ? v : x)))} options={[...new Set([...VITESSES, s.vitesse])].sort((a, b) => a - b).map((v) => [String(v), `×${v}`])} />
                  <Choix titre="Moteur" valeur={moteurs[k] ?? "auto"} changer={(v) => setMoteurs({ ...moteurs, [k]: v })} options={[["auto", "Le même"], ...Object.entries(MOTEURS_COMBAT).filter(([id]) => id !== "auto" && (r.gestes || (id !== "animate" && id !== "vace"))).map(([id, m]) => [id, m.nom] as const)]} />
                  <BoutonAction action={() => retoucherCombat(r.id, { type: "refaire", clip: k, demande: demandes[k] ?? "", moteur: moteurs[k] })} question={`Refaire la séquence ${k + 1} ?`} className="bouton-discret px-3 py-2 text-sm" titre={`Refaire la séquence ${k + 1}`}>
                    <RefreshCw className="size-4" aria-hidden /> Refaire
                  </BoutonAction>
                </div>
              </>
            ) : null}
          </div>
        </div>
      ))}
      {modifiable ? (
        <div className="flex flex-wrap items-end gap-3">
          <Choix titre="Résolution" valeur={resolution} changer={setResolution} options={RESOLUTIONS_COMBAT.map((x) => [x, x])} />
          <Choix titre="FPS" valeur={fps} changer={setFps} options={CADENCES_COMBAT.map((c) => [String(c), `${c} FPS`])} />
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" className="size-4" checked={bruitage} onChange={(e) => setBruitage(e.target.checked)} /> Bruits de coups
          </label>
          <BoutonAction action={() => retoucherCombat(r.id, { type: "remonter", vitesses: vitesses.map(Number), fps: Number(fps), resolution, bruitage })} className="bouton" titre="Refaire le montage seulement">
            <Clapperboard className="size-4" aria-hidden /> Refaire le montage
          </BoutonAction>
        </div>
      ) : null}
    </div>
  );
}

function EnCours({ a }: { a?: Avancement }) {
  const pct = a && !a.enFile ? a.pct : null;
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <span className="text-3xl font-bold tabular-nums">{pct !== null ? `${Math.round(pct)} %` : "…"}</span>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div className={`degrade h-full rounded-full transition-all duration-700 ${pct === null ? "w-1/4 animate-pulse" : ""}`} style={pct !== null ? { width: `${Math.max(3, Math.min(100, pct))}%` } : undefined} />
      </div>
      <span className="text-sourdine">{!a ? "Envoi au PC…" : a.enFile ? "En attente de son tour…" : `${ETAPES[a.etape ?? ""] ?? "Création de la vidéo"}…`}</span>
    </div>
  );
}
