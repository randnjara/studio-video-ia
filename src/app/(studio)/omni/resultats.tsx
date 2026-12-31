"use client";

import { Clapperboard, Download, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MOTEURS_OMNI, type MoteurOmni, ROLES, type Role } from "@/lib/omni-types";
import type { Avancement } from "@/lib/video-du-plan";
import { BoutonAction, Choix, Nombre } from "../action-combat/champs";
import { horloge } from "../animation-voix/onde";
import { actualiserEssais } from "../projets/[id]/clips/actions";
import { annulerOmni, changerRoles, reessayerOmni, refaireScene, supprimerOmni } from "./actions";

const ETAPES: Record<string, string> = {
  "omni-analyse": "Lecture de vos images",
  "omni-texte": "Écriture des scènes",
  "omni-references": "Préparation des lieux et des personnes",
  "omni-images": "Images de départ des scènes",
  "omni-controle": "Contrôle des images",
  "omni-charge": "Chargement du moteur",
  "omni-scenes": "Création des scènes",
  "omni-controle-fin": "Contrôle des scènes",
  "omni-montage": "Assemblage",
};

type SceneFaite = {
  duree: number; moteur: string; utilise: string | null; image: string | null; url: string | null; texte: string; references: string[]; defauts: string[]; verifiee: boolean;
};
type RefVue = { id: string; creee: boolean; role: string | null; nom: string; url: string | null };
export type ResultatOmni = {
  id: string;
  titre: string;
  date: string;
  etat: "attente" | "en_cours" | "prete" | "echec" | "annulee" | "non_partie";
  url: string | null; // dernière version finie, même pendant une retouche
  version: string;
  refs: RefVue[];
  scenes: SceneFaite[];
  erreur: string | null;
};

export function ResultatsOmni({ resultats }: { resultats: ResultatOmni[] }) {
  const router = useRouter();
  const vues = useRef("");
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
      const etapes = r.map((x) => (x && Object.values(x.avancements ?? {})[0]?.etape) || "").join();
      // Étape suivante : ce qui vient d'être fait (images, scènes) s'affiche
      if (r.some((x) => x && x.restants === 0) || (vues.current && vues.current !== etapes)) router.refresh();
      vues.current = etapes;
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
    <section className="flex flex-col gap-3" aria-label="Vos vidéos">
      <h2 className="text-lg font-semibold">Vos vidéos</h2>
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
                    <span className="text-alerte">L&apos;envoi a été coupé. Supprimez cette vidéo, puis envoyez-la de nouveau.</span>
                  ) : (
                    <>
                      <span className={r.etat === "echec" ? "text-alerte" : "text-sourdine"}>{r.etat === "echec" ? `Échec${r.erreur ? ` : ${r.erreur}` : ""}` : "Vidéo annulée."}</span>
                      <BoutonAction action={() => reessayerOmni(r.id)} className="bouton px-3 py-1.5" titre="Réessayer : ce qui est fait est gardé">
                        <RotateCcw className="size-4" aria-hidden /> Réessayer
                      </BoutonAction>
                    </>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-24 flex-1 truncate font-medium">{r.titre}</span>
                <span className="shrink-0 text-xs text-sourdine">
                  {r.scenes.length ? `${horloge(r.scenes.reduce((t, x) => t + x.duree, 0))} · ` : ""}
                  {new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                </span>
                {r.refs.length ? (
                  <button type="button" className="bouton-discret px-2 py-1 text-xs" aria-expanded={deplie} onClick={() => setOuvert(deplie ? null : r.id)}>
                    <Clapperboard className="size-4" aria-hidden /> Scènes ({r.scenes.filter((x) => x.url).length}/{r.scenes.length})
                  </button>
                ) : null}
                {r.url ? (
                  <a href={r.url} download className="bouton-discret px-2 py-1" title="Télécharger" aria-label="Télécharger">
                    <Download className="size-4" aria-hidden />
                  </a>
                ) : null}
                {tourne ? (
                  <BoutonAction action={() => annulerOmni(r.id)} question="Arrêter cette vidéo ?" className="bouton-discret px-2 py-1 text-xs" titre="Annuler cette vidéo">
                    <X className="size-4" aria-hidden /> Annuler
                  </BoutonAction>
                ) : null}
                <BoutonAction action={() => supprimerOmni(r.id)} question={tourne ? "Arrêter et supprimer cette vidéo ?" : "Supprimer cette vidéo ? (elle va dans la corbeille des projets)"} className="bouton-discret px-2 py-1 text-alerte" titre="Supprimer cette vidéo">
                  <Trash2 className="size-4" aria-hidden />
                </BoutonAction>
              </div>
              {deplie ? <Detail key={r.version} r={r} modifiable={!tourne && r.scenes.every((x) => x.texte)} /> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// Les images et leur rôle (corrigeable), puis chaque scène : son image, sa vidéo, ce que le contrôle a vu, la refaire seule
function Detail({ r, modifiable }: { r: ResultatOmni; modifiable: boolean }) {
  const [roles, setRoles] = useState<Record<string, string>>({});
  const nom = (id: string) => (id.startsWith("N") ? `créé ${id}` : `@Image${id}`);
  const change = r.refs.some((x) => roles[x.id] && roles[x.id] !== x.role);
  return (
    <div className="flex flex-col gap-4 border-t border-ligne pt-3">
      <div className="flex flex-wrap gap-3">
        {r.refs.map((x) => (
          <div key={x.id} className="flex w-32 flex-col gap-1 text-xs">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {x.url ? <img src={x.url} alt={nom(x.id)} loading="lazy" className="h-24 w-full rounded-lg bg-black/30 object-contain" /> : <div className="flex h-24 items-center justify-center rounded-lg bg-surface-2/50 text-sourdine">Pas encore créé</div>}
            <span className="font-medium">{nom(x.id)}</span>
            {x.creee || !modifiable ? (
              <span className="text-sourdine">{x.role ? ROLES[x.role as Role] : "À reconnaître"}</span>
            ) : (
              <select className="champ px-1! py-1! text-xs" aria-label={`Rôle de ${nom(x.id)}`} value={roles[x.id] ?? x.role ?? ""} onChange={(e) => setRoles({ ...roles, [x.id]: e.target.value })}>
                {x.role ? null : <option value="">À reconnaître</option>}
                {Object.entries(ROLES).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            )}
            <span className="line-clamp-2 text-sourdine" title={x.nom}>{x.nom}</span>
          </div>
        ))}
      </div>
      {modifiable && change ? (
        <BoutonAction action={() => changerRoles(r.id, roles)} question="Réécrire et refaire toutes les scènes avec ces rôles ?" className="bouton self-start px-3 py-1.5 text-sm" titre="Refaire avec ces rôles">
          <RefreshCw className="size-4" aria-hidden /> Refaire avec ces rôles
        </BoutonAction>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {r.scenes.map((x, k) => (
          <Scene key={k} id={r.id} k={k} x={x} nom={nom} modifiable={modifiable} />
        ))}
      </div>
    </div>
  );
}

function Scene({ id, k, x, nom, modifiable }: { id: string; k: number; x: SceneFaite; nom: (id: string) => string; modifiable: boolean }) {
  const [demande, setDemande] = useState("");
  const [duree, setDuree] = useState(String(x.duree));
  const [moteur, setMoteur] = useState(x.moteur);
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-ligne p-2">
      {x.url ? (
        <video src={x.url} poster={x.image ?? undefined} controls playsInline preload="none" className="aspect-video w-full rounded-lg bg-black" />
      ) : x.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={x.image} alt={`Image de départ de la scène ${k + 1}`} loading="lazy" className="aspect-video w-full rounded-lg bg-black object-contain" />
      ) : (
        <div className="flex aspect-video items-center justify-center rounded-lg bg-surface-2/50 text-xs text-sourdine">Pas encore faite</div>
      )}
      <span className="text-xs font-medium">
        Scène {k + 1} · {x.duree} s{x.utilise ? ` · ${MOTEURS_OMNI[x.utilise as MoteurOmni]}` : ""}
      </span>
      {x.references.length ? <span className="text-xs text-sourdine">{x.references.map(nom).join(", ")}</span> : null}
      <p className="line-clamp-3 text-xs text-sourdine" title={x.texte}>{x.texte}</p>
      {x.defauts.length ? <p className="text-xs text-alerte">À vérifier : {x.defauts.join(" ; ")}</p> : x.url ? <p className="text-xs text-sourdine">{x.verifiee ? "Contrôle automatique : rien vu d'anormal (il ne voit pas tout)." : "Contrôle automatique non fait."}</p> : null}
      {modifiable ? (
        <div className="mt-auto flex flex-col gap-2">
          <textarea rows={2} className="champ resize-y text-sm" aria-label={`Nouvelle idée pour la scène ${k + 1}`} placeholder="Nouvelle idée (vide : la même, un autre essai)" value={demande} onChange={(e) => setDemande(e.target.value)} />
          <div className="flex items-end gap-2">
            <div className="w-16 shrink-0"><Nombre titre="Durée" valeur={duree} changer={setDuree} /></div>
            <div className="min-w-0 flex-1"><Choix titre="Moteur" valeur={moteur} changer={setMoteur} options={Object.entries(MOTEURS_OMNI)} /></div>
            <BoutonAction action={() => refaireScene(id, k, { demande, duree, moteur })} question={`Refaire la scène ${k + 1} ? Les autres sont gardées, sauf si un objet doit changer de place.`} className="bouton-discret px-3 py-2 text-sm" titre={`Refaire la scène ${k + 1}`}>
              <RefreshCw className="size-4" aria-hidden />
            </BoutonAction>
          </div>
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
      <span className="text-xs text-sourdine">Vous pouvez fermer cette page : le PC continue.</span>
    </div>
  );
}
