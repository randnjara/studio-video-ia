"use client";

import { Clapperboard, Download, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { GENRES_PLAN, type GenrePlan } from "@/lib/clip-types";
import type { Avancement } from "@/lib/video-du-plan";
import { BoutonAction, Choix } from "../action-combat/champs";
import { horloge } from "../animation-voix/onde";
import { actualiserEssais } from "../projets/[id]/clips/actions";
import { annulerClip, reessayerClip, refairePlanClip, supprimerClip } from "./actions";

const ETAPES: Record<string, string> = {
  "clip-analyse": "Écoute de la chanson",
  "clip-texte": "Écriture des plans",
  "clip-images": "Création des images de départ",
  "clip-charge": "Chargement du moteur",
  "clip-plans": "Création des plans",
  "clip-montage": "Montage sur la chanson",
};

type PlanFait = { url: string | null; genre: GenrePlan; debut: number; duree: number; texte: string };
export type ResultatClip = {
  id: string;
  titre: string;
  date: string;
  etat: "attente" | "en_cours" | "prete" | "echec" | "annulee" | "non_partie";
  url: string | null; // dernière version finie, même pendant une retouche
  version: string;
  duree: number;
  plans: PlanFait[];
  erreur: string | null;
};

export function ResultatsClip({ resultats }: { resultats: ResultatClip[] }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [avancements, setAvancements] = useState<Record<string, Avancement>>({});
  const cle = resultats.filter((r) => r.etat === "en_cours").map((r) => r.id).join(",");
  const attente = resultats.some((r) => r.etat === "attente");

  // Le PC avance tout seul : la page ne demande des nouvelles que si elle est regardée (calcul du site limité)
  useEffect(() => {
    if (!cle) return;
    let actif = true;
    const ids = cle.split(",");
    const tour = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await Promise.all(ids.map((id) => actualiserEssais(id).catch(() => null)));
      if (!actif) return;
      setAvancements((avant) => ({ ...avant, ...Object.fromEntries(r.flatMap((x, i) => { const a = x && Object.values(x.avancements ?? {})[0]; return a ? [[ids[i], a]] : []; })) }));
      if (r.some((x) => x && x.restants === 0)) router.refresh();
    };
    tour();
    const boucle = setInterval(tour, 15_000);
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
    <section className="flex flex-col gap-3" aria-label="Vos clips">
      <h2 className="text-lg font-semibold">Vos clips</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {resultats.map((r) => {
          const tourne = r.etat === "en_cours" || r.etat === "attente";
          const deplie = ouvert === r.id;
          return (
            <div key={r.id} className={`carte flex min-w-0 flex-col gap-2 p-3 ${deplie ? "lg:col-span-2" : ""}`}>
              {r.url ? <video src={r.url} controls playsInline preload="metadata" className="max-h-[60vh] w-full rounded-xl bg-black" /> : null}
              {r.etat === "prete" && r.url ? null : (
                <div className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-xl bg-surface-2/50 p-4 text-center text-sm">
                  {tourne ? (
                    <EnCours a={avancements[r.id]} />
                  ) : r.etat === "non_partie" ? (
                    <span className="text-alerte">L&apos;envoi a été coupé. Supprimez ce clip, puis envoyez-le de nouveau.</span>
                  ) : (
                    <>
                      <span className={r.etat === "echec" ? "text-alerte" : "text-sourdine"}>{r.etat === "echec" ? `Échec${r.erreur ? ` : ${r.erreur}` : ""}` : "Clip annulé."}</span>
                      <BoutonAction action={() => reessayerClip(r.id)} className="bouton px-3 py-1.5" titre="Réessayer : les plans déjà faits sont gardés">
                        <RotateCcw className="size-4" aria-hidden /> Réessayer
                      </BoutonAction>
                    </>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-24 flex-1 truncate font-medium">{r.titre}</span>
                <span className="shrink-0 text-xs text-sourdine">
                  {r.duree ? `${horloge(r.duree)} · ` : ""}
                  {new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                </span>
                {r.plans.length ? (
                  <button type="button" className="bouton-discret px-2 py-1 text-xs" aria-expanded={deplie} onClick={() => setOuvert(deplie ? null : r.id)}>
                    <Clapperboard className="size-4" aria-hidden /> Plans ({r.plans.filter((p) => p.url).length}/{r.plans.length})
                  </button>
                ) : null}
                {r.url ? (
                  <a href={r.url} download className="bouton-discret px-2 py-1" title="Télécharger" aria-label="Télécharger">
                    <Download className="size-4" aria-hidden />
                  </a>
                ) : null}
                {tourne ? (
                  <BoutonAction action={() => annulerClip(r.id)} question="Arrêter ce clip ?" className="bouton-discret px-2 py-1 text-xs" titre="Annuler ce clip">
                    <X className="size-4" aria-hidden /> Annuler
                  </BoutonAction>
                ) : null}
                <BoutonAction action={() => supprimerClip(r.id)} question={tourne ? "Arrêter et supprimer ce clip ?" : "Supprimer ce clip ? (il va dans la corbeille des projets)"} className="bouton-discret px-2 py-1 text-alerte" titre="Supprimer ce clip">
                  <Trash2 className="size-4" aria-hidden />
                </BoutonAction>
              </div>
              {deplie ? <Plans key={r.version} r={r} modifiable={!tourne && Boolean(r.url)} /> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// Chaque plan : sa vidéo, ce qui s'y passe, le refaire seul (le reste du clip est gardé)
function Plans({ r, modifiable }: { r: ResultatClip; modifiable: boolean }) {
  const [demandes, setDemandes] = useState<Record<number, string>>({});
  const [genres, setGenres] = useState<Record<number, string>>({});
  return (
    <div className="grid gap-3 border-t border-ligne pt-3 md:grid-cols-2 xl:grid-cols-3">
      {r.plans.map((p, k) => (
        <div key={k} className="flex min-w-0 flex-col gap-2 rounded-xl border border-ligne p-2">
          {p.url ? <video src={p.url} controls playsInline preload="none" className="aspect-video w-full rounded-lg bg-black" /> : <div className="flex aspect-video items-center justify-center rounded-lg bg-surface-2/50 text-xs text-sourdine">Pas encore fait</div>}
          <span className="text-xs font-medium">
            {k + 1}. {GENRES_PLAN[p.genre]} · à {horloge(p.debut)} · {p.duree.toFixed(1)} s
          </span>
          <p className="line-clamp-3 text-xs text-sourdine" title={p.texte}>{p.texte}</p>
          {modifiable ? (
            <div className="mt-auto flex flex-col gap-2">
              <textarea rows={2} className="champ resize-y text-sm" aria-label={`Nouvelle idée pour le plan ${k + 1}`} placeholder="Nouvelle idée (vide : la même, un autre essai)" value={demandes[k] ?? ""} onChange={(e) => setDemandes({ ...demandes, [k]: e.target.value })} />
              <div className="flex items-end gap-2">
                <Choix titre="Type" valeur={genres[k] ?? p.genre} changer={(v) => setGenres({ ...genres, [k]: v })} options={Object.entries(GENRES_PLAN).filter(([g]) => g === "chant" || p.duree <= 5.3 || g === p.genre)} />
                <BoutonAction action={() => refairePlanClip(r.id, k, demandes[k] ?? "", genres[k] ?? p.genre)} question={`Refaire le plan ${k + 1} ? Les autres plans sont gardés.`} className="bouton-discret px-3 py-2 text-sm" titre={`Refaire le plan ${k + 1}`}>
                  <RefreshCw className="size-4" aria-hidden /> Refaire
                </BoutonAction>
              </div>
            </div>
          ) : null}
        </div>
      ))}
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
      <span className="text-sourdine">{!a ? "Envoi au PC…" : a.enFile ? "En attente de son tour…" : `${ETAPES[a.etape ?? ""] ?? "Création du clip"}…`}</span>
      <span className="text-xs text-sourdine">Vous pouvez fermer cette page : le PC continue.</span>
    </div>
  );
}
