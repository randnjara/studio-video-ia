"use client";

import { Brush, Download, FastForward, RotateCcw, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Avancement } from "@/lib/video-du-plan";
import { actualiserEssais } from "../projets/[id]/clips/actions";
import { Assemblage } from "../lipsync/assemblage";
import { Retouches, type SequenceFaite } from "./retouches";
import { annulerAnimation, reessayerAnimation, supprimerAnimation } from "./actions";

const ETAPES: Record<string, string> = {
  "animation-attend": "Attend la fin de la vidéo d'avant",
  "animation-texte": "Lecture de l'image et des mouvements",
  "animation-charge": "Chargement du moteur",
  "animation-clip": "Création des mouvements",
  "animation-zone": "Correction de la zone peinte",
  "animation-bouche": "La bouche suit la voix",
};

export type ResultatAnimation = {
  id: string;
  titre: string;
  date: string;
  etat: "attente" | "en_cours" | "prete" | "echec" | "annulee" | "non_partie";
  // Dernière version finie, même pendant une retouche
  url: string | null;
  // Change à chaque retouche : un montage qui contient la vidéo est alors refait
  version: string;
  // Ce qu'il faut pour la continuer (null : impossible)
  suite: { format: string; resolution: string; fps: string; image: string | null } | null;
  importee: boolean;
  sequences: SequenceFaite[];
  erreur: string | null;
};

export function ResultatsAnimation({ resultats, continuer }: { resultats: ResultatAnimation[]; continuer?: (r: ResultatAnimation) => void }) {
  const router = useRouter();
  const [ouverte, setOuverte] = useState<string | null>(null);
  // Vidéos cochées pour être assemblées, dans l'ordre où elles ont été cochées
  const [cochees, setCochees] = useState<string[]>([]);
  const cocher = (id: string) => setCochees((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const pretes = new Map(resultats.filter((r) => r.url).map((r) => [r.id, r]));
  const aAssembler = cochees.flatMap((id) => pretes.get(id) ?? []);
  const choisie = resultats.find((r) => r.id === ouverte && r.url && r.sequences.length && r.etat !== "en_cours");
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
      {pretes.size >= 2 ? (
        <p className="text-sm text-sourdine">Cochez les vidéos à mettre bout à bout : elles s&apos;assemblent toutes seules.</p>
      ) : null}
      <Assemblage choisies={aAssembler.map((r) => ({ id: r.version, titre: r.titre, url: r.url! }))} nom="animation-voix-montage" />
      {choisie ? <Retouches key={choisie.id + choisie.url} id={choisie.id} titre={choisie.titre} importee={choisie.importee} sequences={choisie.sequences} fermer={() => setOuverte(null)} /> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {resultats.map((r) => {
          const tourne = r.etat === "en_cours" || r.etat === "attente";
          return (
            <div key={r.id} className="carte flex min-w-0 flex-col gap-2 p-3">
              {r.url ? (
                <video src={r.url} controls playsInline className="max-h-[60vh] w-full rounded-xl bg-black" />
              ) : null}
              {r.etat === "prete" && r.url ? null : (
                <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-xl bg-surface-2/50 p-4 text-center text-sm">
                  {tourne ? (
                    <EnCours a={avancements[r.id]} />
                  ) : r.etat === "non_partie" ? (
                    <span className="text-alerte">L&apos;envoi a été coupé. Supprimez cette vidéo, puis envoyez-la de nouveau.</span>
                  ) : (
                    <>
                      <span className={r.etat === "echec" ? "text-alerte" : "text-sourdine"}>
                        {r.etat === "echec" ? `Échec${r.erreur ? ` : ${r.erreur}` : ""}` : "Vidéo annulée."}
                      </span>
                      <Bouton action={() => reessayerAnimation(r.id)} className="bouton px-3 py-1.5" titre="Réessayer">
                        <RotateCcw className="size-4" aria-hidden /> Réessayer
                      </Bouton>
                    </>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {r.url ? (
                  <label className="flex shrink-0 cursor-pointer items-center gap-1" title="Assembler cette vidéo avec d'autres">
                    <input type="checkbox" className="size-4" aria-label={`Assembler ${r.titre}`} checked={cochees.includes(r.id)} onChange={() => cocher(r.id)} />
                    {cochees.includes(r.id) ? <span className="text-xs font-bold tabular-nums">{aAssembler.findIndex((c) => c.id === r.id) + 1}</span> : null}
                  </label>
                ) : null}
                <span className="min-w-24 flex-1 truncate font-medium">{r.titre}</span>
                <span className="shrink-0 text-xs text-sourdine">{new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>
                {r.suite && continuer ? (
                  <button type="button" className="bouton-discret flex shrink-0 items-center gap-1 px-2 py-1 text-xs" title="La vidéo suivante repart de la fin de celle-ci : les gestes s'enchaînent" onClick={() => continuer(r)}>
                    <FastForward className="size-4" aria-hidden /> Continuer
                  </button>
                ) : null}
                {r.url && r.sequences.length && !tourne ? (
                  <button type="button" className="bouton-discret px-2 py-1 text-xs" aria-expanded={ouverte === r.id} onClick={() => setOuverte(ouverte === r.id ? null : r.id)}>
                    <Brush className="size-4" aria-hidden /> Retoucher
                  </button>
                ) : null}
                {r.url ? (
                  <a href={r.url} download className="bouton-discret px-2 py-1" title="Télécharger" aria-label="Télécharger">
                    <Download className="size-4" aria-hidden />
                  </a>
                ) : null}
                {tourne ? (
                  <Bouton action={() => annulerAnimation(r.id)} question="Arrêter cette vidéo ?" className="bouton-discret px-2 py-1 text-xs" titre="Annuler cette vidéo">
                    <X className="size-4" aria-hidden /> Annuler
                  </Bouton>
                ) : null}
                <Bouton
                  action={() => supprimerAnimation(r.id)}
                  question={tourne ? "Arrêter et supprimer cette vidéo ?" : "Supprimer cette vidéo ? (elle va dans la corbeille des projets)"}
                  className="bouton-discret px-2 py-1 text-alerte"
                  titre="Supprimer cette vidéo"
                >
                  <Trash2 className="size-4" aria-hidden />
                </Bouton>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EnCours({ a }: { a?: Avancement }) {
  const pct = a && !a.enFile ? a.pct : null;
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <span className="text-3xl font-bold tabular-nums">{pct !== null ? `${Math.round(pct)} %` : "…"}</span>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className={`degrade h-full rounded-full transition-all duration-700 ${pct === null ? "w-1/4 animate-pulse" : ""}`}
          style={pct !== null ? { width: `${Math.max(3, Math.min(100, pct))}%` } : undefined}
        />
      </div>
      <span className="text-sourdine">{!a ? "Envoi au PC…" : a.enFile ? "En attente de son tour…" : `${ETAPES[a.etape ?? ""] ?? "Création de la vidéo"}…`}</span>
    </div>
  );
}

function Bouton({ action, question, className, titre, children }: { action: () => Promise<{ ok: true } | { erreur: string }>; question?: string; className: string; titre: string; children: React.ReactNode }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <button
      type="button"
      className={`${className} flex shrink-0 items-center gap-1`}
      title={titre}
      aria-label={titre}
      disabled={enCours}
      onClick={() => {
        if (question && !confirm(question)) return;
        demarrer(async () => {
          const r = await action().catch(() => ({ erreur: "Le site n'a pas répondu. Réessayez dans un instant." }));
          if ("erreur" in r) alert(r.erreur);
          router.refresh();
        });
      }}
    >
      {children}
    </button>
  );
}
