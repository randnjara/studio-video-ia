"use client";

import { Download, FastForward, Gamepad2, Images, LayoutGrid, List, PencilLine, Play, RefreshCw, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import type { Avancement } from "@/lib/video-du-plan";
import { actualiserEssais } from "../projets/[id]/clips/actions";
import { Assemblage } from "../lipsync/assemblage";
import { horloge } from "./onde";
import { JeuEcran } from "./jeu-ecran";
import { Retouches, type SequenceFaite } from "./retouches";
import { annulerAnimation, reessayerAnimation, supprimerAnimation } from "./actions";

const ETAPES: Record<string, string> = {
  "animation-attend": "Attend la fin de la vidéo d'avant",
  "animation-texte": "Lecture de l'image et des mouvements",
  "animation-charge": "Chargement du moteur",
  "animation-clip": "Création des mouvements",
  "animation-zone": "Correction de la zone peinte",
  "animation-bouche": "La bouche suit la voix",
  "animation-ecran": "Le jeu est posé sur l'écran",
  "animation-musique": "La musique de fond est posée",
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
  // Un jeu est montré sur l'écran ; « avant » : la vidéo sans lui
  jeu: { avant: string | null } | null;
  // Séquences où l'arrière-plan fixe n'a pas pu être posé, et pourquoi
  fondLibre: string[];
  ecranLibre: string[];
  jeuLibre: string | null;
  erreur: string | null;
};

const sansAccent = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// « voir » : montre la vidéo dans l'aperçu (absent : elle se lit ici)
export function ResultatsAnimation({ resultats, vue, voir, continuer }: { resultats: ResultatAnimation[]; vue: string | null; voir?: (id: string) => void; continuer?: (r: ResultatAnimation) => void }) {
  const router = useRouter();
  const [enListe, setEnListe] = useState(false);
  const [cherche, setCherche] = useState("");
  const [actualise, actualiser] = useTransition();
  const montrees = resultats.filter((r) => sansAccent(r.titre).includes(sansAccent(cherche.trim())));
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [jeuDe, setJeuDe] = useState<string | null>(null);
  const avecJeu = resultats.find((r) => r.id === jeuDe && r.url && r.etat !== "en_cours");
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
  const M = "flex items-center justify-center p-1.5 transition";
  return (
    <section className="panneau flex flex-col gap-2.5 p-3 md:px-4" aria-label="Vos vidéos">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="tuile tuile-chaude" aria-hidden>
          <Images className="size-[18px]" />
        </span>
        <h2 className="text-2xl">Vos vidéos</h2>
        <p className="mr-auto text-sm">{pretes.size >= 2 ? "Cochez les vidéos à mettre bout à bout : elles s'assemblent toutes seules." : ""}</p>
        <div className="flex overflow-hidden rounded-lg border border-ligne bg-surface-2/60">
          {([[false, LayoutGrid, "Vignettes"], [true, List, "Liste"]] as const).map(([l, Icone, nom]) => (
            <button key={nom} type="button" aria-pressed={enListe === l} title={nom} aria-label={nom} onClick={() => setEnListe(l)} className={`${M} px-2.5 ${enListe === l ? "bg-linear-to-b from-[#ff9a1f] to-[#e0641a] text-white" : ""}`}>
              <Icone className="size-5" aria-hidden />
            </button>
          ))}
        </div>
        <label className="relative w-full sm:w-52">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-5 -translate-y-1/2" aria-hidden />
          <input type="search" className="champ py-1! pl-10! text-[15px]!" placeholder="Rechercher…" aria-label="Rechercher une vidéo" value={cherche} onChange={(e) => setCherche(e.target.value)} />
        </label>
        <button type="button" className={`bouton-discret p-1.5!`} title="Actualiser" aria-label="Actualiser" disabled={actualise} onClick={() => actualiser(() => router.refresh())}>
          <RefreshCw className={`size-5 ${actualise ? "animate-spin" : ""}`} aria-hidden />
        </button>
      </div>
      <Assemblage choisies={aAssembler.map((r) => ({ id: r.version, titre: r.titre, url: r.url! }))} nom="animation-voix-montage" />
      {choisie ? <Retouches key={choisie.id + choisie.url} id={choisie.id} titre={choisie.titre} importee={choisie.importee} sequences={choisie.sequences} fermer={() => setOuverte(null)} /> : null}
      {avecJeu ? <JeuEcran key={`jeu-${avecJeu.id}-${avecJeu.version}`} id={avecJeu.id} titre={avecJeu.titre} url={avecJeu.jeu?.avant ?? avecJeu.url!} pose={Boolean(avecJeu.jeu)} fermer={() => setJeuDe(null)} /> : null}
      {montrees.length ? null : <p className="text-sm text-sourdine">Aucune vidéo ne porte ce nom.</p>}
      <div className={`grid gap-3 ${enListe ? "" : "md:grid-cols-2 2xl:grid-cols-3"}`}>
        {montrees.map((r) => {
          const tourne = r.etat === "en_cours" || r.etat === "attente";
          return (
            <article key={r.id} className={`flex min-w-0 flex-col gap-2 rounded-xl border-[1.5px] bg-surface-2/30 p-1.5 ${vue === r.id ? "border-accent" : "border-ligne"}`}>
              <div className="flex min-w-0 gap-3">
                {r.url ? (
                  <div className="relative h-[90px] w-[132px] shrink-0">
                    <Vignette url={r.url} version={r.version} titre={r.titre} voir={voir ? () => voir(r.id) : undefined} />
                    <label className="absolute top-1 left-1 flex cursor-pointer items-center gap-1 rounded bg-black/60 p-0.5 text-white" title="Assembler cette vidéo avec d'autres">
                      <input type="checkbox" className="size-4" aria-label={`Assembler ${r.titre}`} checked={cochees.includes(r.id)} onChange={() => cocher(r.id)} />
                      {cochees.includes(r.id) ? <span className="pr-1 text-xs font-bold tabular-nums">{aAssembler.findIndex((c) => c.id === r.id) + 1}</span> : null}
                    </label>
                  </div>
                ) : null}
                <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="min-w-28 flex-1">
                      <span className="block truncate text-sm font-semibold" title={r.titre}>{r.titre}</span>
                      <span className="block text-sm">{new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>
                    </div>
                    {r.suite && continuer ? (
                      <button type="button" className="bouton shrink-0 gap-1.5! rounded-lg! px-2.5! py-1! text-sm" title="La vidéo suivante repart de la fin de celle-ci : les gestes s'enchaînent" onClick={() => continuer(r)}>
                        <FastForward className="size-4" aria-hidden /> Continuer
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {r.url && r.sequences.length && !tourne ? (
                      <button type="button" className="bouton-discret flex-1 px-2! py-1! text-sm" aria-expanded={ouverte === r.id} onClick={() => { setJeuDe(null); setOuverte(ouverte === r.id ? null : r.id); }}>
                        <PencilLine className="size-4" aria-hidden /> Retoucher
                      </button>
                    ) : null}
                    {r.url && !tourne ? (
                      <button type="button" className="bouton-discret px-2! py-1! text-sm" aria-expanded={jeuDe === r.id} title="Montrer un vrai jeu sur l'écran ou le plateau de cette vidéo" onClick={() => { setOuverte(null); setJeuDe(jeuDe === r.id ? null : r.id); }}>
                        <Gamepad2 className="size-4" aria-hidden /> Jeu
                      </button>
                    ) : null}
                    {r.url ? (
                      <a href={r.url} download className="bouton-discret px-3.5! py-1.5!" title="Télécharger" aria-label="Télécharger">
                        <Download className="size-[18px]" aria-hidden />
                      </a>
                    ) : null}
                    {tourne ? (
                      <Bouton action={() => annulerAnimation(r.id)} question="Arrêter cette vidéo ?" className="bouton-discret px-2! py-1! text-sm" titre="Annuler cette vidéo">
                        <X className="size-4" aria-hidden /> Annuler
                      </Bouton>
                    ) : null}
                    <Bouton
                      action={() => supprimerAnimation(r.id)}
                      question={tourne ? "Arrêter et supprimer cette vidéo ?" : "Supprimer cette vidéo ? (elle va dans la corbeille des projets)"}
                      className="bouton-discret px-3.5! py-1.5!"
                      titre="Supprimer cette vidéo"
                    >
                      <Trash2 className="size-[18px]" aria-hidden />
                    </Bouton>
                  </div>
                </div>
              </div>
              {r.etat === "prete" && r.url ? null : (
                <div className="flex flex-col items-center justify-center gap-2 rounded-lg bg-surface-2/50 p-3 text-center text-sm">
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
              {r.jeuLibre ? <p className="text-xs text-alerte">{r.jeuLibre} Le bouton « Jeu » permet de choisir les coups.</p> : null}
              {r.ecranLibre.length ? <p className="text-xs text-alerte">L&apos;écran n&apos;a pas pu répondre, il reste comme Wan l&apos;a fait. {r.ecranLibre.join(" ; ")}.</p> : null}
              {r.fondLibre.length ? <p className="text-xs text-alerte">Arrière-plan fixe non posé, il reste comme Wan l&apos;a fait. {r.fondLibre.join(" ; ")}.</p> : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Vignette({ url, version, titre, voir }: { url: string; version: string; titre: string; voir?: () => void }) {
  // Même vidéo, lien renouvelé : l'image ne se recharge pas
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const src = useMemo(() => `${url}#t=0.1`, [version]);
  const [d, setD] = useState<number | null>(null);
  if (!voir) return <video src={src} controls playsInline preload="metadata" className="size-full rounded-lg bg-black object-contain" />;
  return (
    <button type="button" onClick={voir} className="group relative size-full overflow-hidden rounded-lg bg-black" title="Voir dans l'aperçu" aria-label={`Voir ${titre} dans l'aperçu`}>
      <video src={src} muted playsInline preload="metadata" className="size-full object-contain" onLoadedMetadata={(e) => setD(e.currentTarget.duration)} />
      <span className="absolute inset-0 m-auto flex size-9 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
        <Play className="size-5 fill-current" aria-hidden />
      </span>
      {d ? <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1.5 text-sm text-white tabular-nums">{horloge(Math.round(d))}</span> : null}
    </button>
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
