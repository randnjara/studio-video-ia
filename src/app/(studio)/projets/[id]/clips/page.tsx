import { estTravail } from "@/lib/envoi";
import Link from "next/link";
import { Clapperboard, Pause, Play, RotateCcw, Scissors, Trash2, X } from "lucide-react";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { CONTROLES_CLIP, STATUTS_PLAN, couleurStatut } from "@/lib/libelles";
import { ARRETE_A_LA_DEMANDE, signerLiens, suivreEssais } from "@/lib/production";
import { modeLocal } from "@/lib/gpu-local";
import { type Moteur, endpointLipsync, estMoteur, moteurParDefaut } from "@/lib/runpod";
import { lireEtatFile } from "@/lib/file-attente";
import { requireProfile } from "@/lib/session";
import { ControleFile } from "../controle-file";
import { annulerPlan, mettrePlanEnPause, reprendrePlan } from "../file-actions";
import { refaireFilm, refuserClips, regenerer, retirerValidation, supprimerClip, validerClip } from "./actions";
import { lireFilm } from "@/lib/film";
import { SuiviEssais } from "./suivi-essais";
import { FriseTravail } from "@/components/frise-travail";
import { lienTelechargement } from "@/lib/telechargement";
import { essaiMontre, videosDuPlan } from "@/lib/video-du-plan";
import { AnneauPlan } from "./anneau-plan";

type Essai = {
  id: string;
  status: "en_attente" | "en_cours" | "terminee" | "echouee" | "annulee";
  runpod_job_id: string | null;
  moteur: string;
  video_path: string | null;
  cost_usd: number | null;
  error: string | null;
  controle: unknown;
  created_at: string;
};

type Plan = {
  id: string;
  position: number;
  image_path: string | null;
  voiceover_text: string;
  status: string;
  validated_take_id: string | null;
  takes: Essai[];
  voice_clips: { audio_path: string; duration_s: number | null }[];
};

const ERREURS: Record<string, string> = {
  plan: "Plan introuvable.",
  "sans-photo": "Ce plan n'a pas de photo : complétez-le dans « Plans ».",
  "sans-prompt": "Ce plan n'a pas de mouvement : complétez-le dans « Plans ».",
  "sans-accord": "L'accord des personnes photographiées n'est pas coché : voyez « Plans ».",
  "sans-voix": "Ce plan n'a pas encore son morceau de voix off : cliquez « Découper la voix off » dans « Plans ».",
  budget: "Une limite de calcul du mois bloque la génération. Le responsable peut la retirer dans « Équipe ».",
  essai: "La génération n'a pas pu démarrer. Réessayez.",
  "serveur-arrete":
    "Le serveur vidéo est arrêté : rien n'est parti. Cliquez d'abord sur « Redémarrer le serveur » (en haut de cette page ou dans « Équipe »), puis regénérez.",
};

const FILTRES = [
  { cle: "a_valider", libelle: "À valider" },
  { cle: "en_cours", libelle: "En génération" },
  { cle: "validee", libelle: "Validés" },
  { cle: "tous", libelle: "Tous" },
] as const;

const SELECT =
  "id, position, image_path, voiceover_text, status, validated_take_id, takes!takes_scene_id_fkey(id, status, runpod_job_id, moteur, video_path, cost_usd, error, controle, created_at), voice_clips!voice_clips_scene_id_fkey(audio_path, duration_s)";

const moteurDe = (t: Essai): Moteur => (estMoteur(t.moteur) ? t.moteur : "qualite");

// Points notés à la validation (anciens clips : grille où tout était coché, donc rien à améliorer)
function aAmeliorer(controle: unknown): string[] {
  const c = controle as { a_ameliorer?: string[]; note?: string } | null;
  return [...(c?.a_ameliorer ?? []).map((k) => CONTROLES_CLIP[k] ?? k), ...(c?.note ? [c.note] : [])];
}

export default async function PageClips({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, profile } = await requireProfile();

  const lire = () =>
    supabase
      .from("scenes")
      .select(SELECT)
      .eq("project_id", id)
      .order("position")
      .order("created_at", { referencedTable: "takes", ascending: false });

  const [premiere, defaut, etat, lipsync, film] = await Promise.all([lire(), moteurParDefaut(), lireEtatFile(supabase, id), endpointLipsync(), lireFilm(supabase, id)]);
  let plans = (premiere.data ?? []) as Plan[];

  // Range d'abord les vidéos qui ont fini pendant que la page était fermée (seulement s'il y en a en cours)
  const enCoursAvant = plans.flatMap((p) =>
    p.takes
      .filter((t) => t.status === "en_cours")
      .map((t) => ({
        id: t.id,
        scene_id: p.id,
        runpod_job_id: t.runpod_job_id,
        moteur: moteurDe(t),
        sceneValidee: p.status === "validee",
        created_at: t.created_at,
      })),
  );
  if (enCoursAvant.length > 0) {
    const restants = await suivreEssais(supabase, id, enCoursAvant, false, etat);
    if (restants < enCoursAvant.length) plans = ((await lire()).data ?? []) as Plan[];
  }

  const avecClips = plans.filter((p) => p.takes.length > 0);
  const sansClip = plans.length - avecClips.length;
  const enCours = plans.reduce((n, p) => n + p.takes.filter((t) => t.status === "en_cours").length, 0);
  // Plans arrêtés par « Arrêter le lot » et pas relancés (essais du plus récent au plus ancien)
  const arretes = plans.filter((p) => p.takes[0]?.status === "annulee" && p.takes[0].error === ARRETE_A_LA_DEMANDE).length;
  const compte = {
    a_valider: avecClips.filter((p) => p.status === "a_valider").length,
    en_cours: avecClips.filter((p) => p.takes.some((t) => t.status === "en_cours")).length,
    validee: avecClips.filter((p) => p.status === "validee").length,
    tous: avecClips.length,
  };
  const filtre = (FILTRES.find((f) => f.cle === sp.filtre)?.cle ?? (compte.a_valider > 0 ? "a_valider" : "tous")) as keyof typeof compte;
  const affiches = avecClips.filter((p) =>
    filtre === "tous" ? true : filtre === "en_cours" ? p.takes.some((t) => t.status === "en_cours") : p.status === filtre,
  );

  const liens = await signerLiens(
    supabase,
    affiches.flatMap((p) => [p.image_path, ...p.takes.map((t) => t.video_path)]),
  );

  return (
    <div className="flex flex-col gap-6">
      {sp.erreur && ERREURS[sp.erreur] && <p className="message-erreur">{ERREURS[sp.erreur]}</p>}
      {sp.lances && (
        <p className="message-ok">
          {sp.lances} clip{Number(sp.lances) > 1 ? "s envoyés" : " envoyé"} à la génération.
          {sp.ignores ? ` ${sp.ignores} plan(s) n'ont pas pu partir (photo, mouvement ou accord manquant, ou plafond atteint).` : ""}
        </p>
      )}
      {sp.valide && (
        <p className="message-ok">
          Clip validé. Il est maintenant disponible dans <Link href={`/projets/${id}/montage`} className="underline">Montage</Link>.
        </p>
      )}
      {sp.film && (
        <p className={sp.film === "lance" ? "message-ok" : "message-erreur"}>
          {sp.film === "lance" ? "Le PC refait le film : il apparaît ici dans une à deux minutes (actualisez la page)." : sp.film}
        </p>
      )}
      {/* Film fini : toutes les vidéos bout à bout avec les voix, fait par le PC dès la dernière vidéo terminée */}
      {(film || (enCours === 0 && plans.some((p) => p.takes.some((t) => t.status === "terminee")))) && (
        <section className="carte flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">🎬 Film fini</h2>
            <div className="flex items-center gap-3 text-sm">
              {film && (
                <a href={lienTelechargement(film.url, "film")} download className="lien">
                  ⬇ Télécharger le film
                </a>
              )}
              <form action={refaireFilm.bind(null, id)}>
                <BoutonEnvoi className="bouton-discret px-3 py-1 text-sm">{film ? "↻ Refaire le film" : "Faire le film"}</BoutonEnvoi>
              </form>
            </div>
          </div>
          {film ? (
            <video src={film.url} controls playsInline preload="metadata" className="max-h-[60vh] w-full rounded-xl bg-black object-contain" />
          ) : (
            <p className="text-sm text-sourdine">Le film se fait tout seul sur le PC quand la dernière vidéo est finie (une à deux minutes), ou avec « Faire le film ». Actualisez la page pour le voir.</p>
          )}
          <p className="text-xs text-sourdine">
            Toutes les vidéos bout à bout, dans l&apos;ordre, avec les voix (la vidéo qui parle passe avant la muette). Pour couper, ajouter
            musique ou transitions : <Link href={`/projets/${id}/montage`} className="underline">Montage</Link>.
          </p>
        </section>
      )}
      <SuiviEssais projectId={id} enCours={enCours} enPause={etat.enPause || etat.serveurArrete} />
      <ControleFile
        projectId={id}
        onglet="clips"
        enCours={enCours}
        enPause={etat.enPause}
        serveurArrete={etat.serveurArrete}
        arretAuto={etat.arretAuto}
        serveurExiste={Boolean(etat.serveurVideo)}
        responsable={profile.role === "responsable"}
        sp={sp}
        arretes={arretes}
        parPlan
      />

      <div className="flex flex-wrap items-center gap-2">
        {FILTRES.map((f) => (
          <Link
            key={f.cle}
            href={`/projets/${id}/clips?filtre=${f.cle}`}
            className={`rounded-full px-3 py-1 text-sm font-semibold ${
              filtre === f.cle ? "bg-accent text-accent-texte" : "bg-surface-2 text-sourdine hover:text-encre"
            }`}
          >
            {f.libelle} ({compte[f.cle]})
          </Link>
        ))}
      </div>

      {sansClip > 0 && (
        <p className="text-sm text-sourdine">
          {sansClip} plan{sansClip > 1 ? "s n'ont" : " n'a"} pas encore été envoyé{sansClip > 1 ? "s" : ""} à la génération :{" "}
          <Link href={`/projets/${id}/plans`} className="lien">
            les choisir dans Plans
          </Link>
          .
        </p>
      )}

      {affiches.length === 0 ? (
        <p className="carte text-sm text-sourdine">
          {avecClips.length === 0
            ? "Aucun clip pour l'instant. Dans « Plans », cochez les plans à transformer en vidéo et cliquez sur « Envoyer la sélection »."
            : "Rien dans ce filtre."}
        </p>
      ) : (
        affiches.map((plan) => {
          const n = plans.indexOf(plan) + 1;
          const photo = plan.image_path ? liens.get(plan.image_path) : undefined;
          const tourne = plan.takes.some((t) => t.status === "en_cours");
          const precedent = plan.takes[0] ? moteurDe(plan.takes[0]) : defaut;
          // Serveur local : « Qualité max » (service de RunPod) n'est plus proposé, le clip repart sur le moteur par défaut
          const prochainMoteur = precedent === "qualite" && modeLocal() ? defaut : precedent;
          // Lip-sync : seulement si le plan a son morceau de voix off découpé
          const aSaVoix = plan.voice_clips.some((v) => v.audio_path && v.duration_s !== null);
          return (
            <section key={plan.id} id={`plan-${plan.id}`} className="carte flex scroll-mt-24 flex-col gap-4 !p-4">
              <div className="flex flex-wrap items-center gap-4">
                {photo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo} alt="" className="h-16 w-28 rounded-lg object-cover shadow" />
                )}
                <h2 className="text-2xl font-bold">Plan {n}</h2>
                <span className={`pastille !px-3 !py-1 !text-sm ${couleurStatut(plan.status)}`}>{STATUTS_PLAN[plan.status] ?? plan.status}</span>
                <p className="min-w-0 flex-1 truncate text-sm text-sourdine" title={plan.voiceover_text ?? undefined}>
                  {plan.voiceover_text}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <form action={regenerer.bind(null, id, plan.id)}>
                    <BoutonEnvoi
                      className="bouton-discret rounded-xl px-4 py-2 text-sm"
                      enCours="Lancement…"
                      disabled={tourne}
                      confirmer="Générer un nouveau clip ?"
                    >
                      <RotateCcw className="size-4" aria-hidden /> Régénérer{prochainMoteur === "lipsync" ? " (lip-sync)" : ""}
                    </BoutonEnvoi>
                  </form>
                  {/* Toujours visible, même quand le dernier essai était déjà en lip-sync */}
                  {lipsync &&
                    (aSaVoix ? (
                      <form action={regenerer.bind(null, id, plan.id)}>
                        <input type="hidden" name="moteur" value="lipsync" />
                        <BoutonEnvoi
                          className="bouton-discret rounded-xl px-4 py-2 text-sm"
                          enCours="Lancement…"
                          disabled={tourne}
                          confirmer={`Générer ce plan en lip-sync (la bouche suit la voix off) ?`}
                        >
                          🗣 Lip-sync
                        </BoutonEnvoi>
                      </form>
                    ) : (
                      <Link href={`/projets/${id}/plans#voix-off`} className="bouton-discret rounded-xl px-4 py-2 text-sm">
                        <Scissors className="size-4" aria-hidden /> Découper la voix off
                      </Link>
                    ))}
                  {plan.status !== "refusee" && (
                    <form action={refuserClips.bind(null, id, plan.id)}>
                      <BoutonEnvoi
                        className="bouton-danger rounded-xl border border-alerte/60 px-4 py-2"
                        enCours="…"
                        confirmer="Aucun clip ne convient ? Le plan repart dans « Plans » pour être modifié."
                      >
                        <Trash2 className="size-4" aria-hidden /> Refuser, à modifier
                      </BoutonEnvoi>
                    </form>
                  )}
                </div>
              </div>
              {sp.plan === plan.id && sp.erreur && ERREURS[sp.erreur] && (
                <p className="message-erreur" role="alert">
                  {ERREURS[sp.erreur]}
                </p>
              )}

              <div className="flex flex-col gap-4">
                {videosDuPlan(plan.takes).map((etapes, k, toutes) => {
                  // Une vidéo = le mouvement puis la bouche (lip-sync), lancés ensemble : une seule carte, comme PixVerse
                  const t = essaiMontre(etapes);
                  const video = t.video_path ? liens.get(t.video_path) : undefined;
                  const choisi = etapes.some((e) => plan.validated_take_id === e.id);
                  const tourneIci = etapes.some((e) => e.status === "en_cours");
                  return (
                    <div
                      key={t.id}
                      className={`grid gap-5 rounded-xl border p-4 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] ${choisi ? "border-succes bg-succes-doux" : "border-ligne bg-surface-2/40"}`}
                    >
                      <div className="min-w-0">
                        {video ? (
                          <video src={video} controls loop playsInline preload="metadata" className="aspect-video w-full rounded-xl bg-black object-contain" />
                        ) : photo ? (
                          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={photo} alt="" className={`size-full object-cover ${tourneIci ? "" : "opacity-50"}`} />
                            {tourneIci && (
                              <span className="absolute inset-0 m-auto flex size-16 items-center justify-center rounded-full bg-black/60">
                                <Play className="size-8 fill-white text-white" aria-hidden />
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="aspect-video w-full rounded-xl bg-surface-2" />
                        )}
                      </div>
                      <div className="flex min-w-0 flex-col gap-3">
                      <p className="flex items-center gap-3 text-xl font-bold">
                        <Clapperboard className="size-7" aria-hidden />
                        Vidéo {toutes.length - k}
                        {choisi && <span className="pastille bg-succes text-surface">✓ Validé</span>}
                      </p>
                      {tourneIci && <AnneauPlan etapes={etapes} />}
                      {tourneIci && (
                        <div className="flex flex-wrap gap-3">
                          {etat.enPause || etat.plansEnPause.includes(plan.id) ? (
                            <form action={reprendrePlan.bind(null, id, plan.id)}>
                              <BoutonEnvoi className="bouton min-w-36 rounded-xl px-5 py-2.5" enCours="…">
                                <Play className="size-5 fill-current" aria-hidden /> Reprendre
                              </BoutonEnvoi>
                            </form>
                          ) : (
                            <form action={mettrePlanEnPause.bind(null, id, plan.id)}>
                              <BoutonEnvoi className="bouton-discret min-w-36 rounded-xl px-5 py-2.5" enCours="…">
                                <Pause className="size-5 fill-current" aria-hidden /> Pause
                              </BoutonEnvoi>
                            </form>
                          )}
                          <form action={annulerPlan.bind(null, id, plan.id)}>
                            <BoutonEnvoi
                              className="bouton-danger min-w-36 rounded-xl border border-alerte/70 px-5 py-2.5 text-base"
                              enCours="Annulation…"
                              confirmer="Annuler cette vidéo ? Elle s'arrête sans être facturée ; « Regénérer » la relance quand vous voulez."
                            >
                              <X className="size-5" aria-hidden /> Annuler
                            </BoutonEnvoi>
                          </form>
                        </div>
                      )}
                      {tourneIci && etapes.map((e) =>
                        e.status === "en_cours" && estTravail(e.runpod_job_id) ? (
                          <details key={e.id} className="mt-1 text-xs">
                            <summary className="cursor-pointer text-sourdine">🧾 Suivi du serveur</summary>
                            <FriseTravail jobId={e.runpod_job_id} compacte />
                          </details>
                        ) : null,
                      )}
                      {!tourneIci && estTravail(t.runpod_job_id) && (
                        <details className="mt-1 text-xs">
                          <summary className="cursor-pointer text-sourdine">🧾 Suivi du serveur</summary>
                          <FriseTravail jobId={t.runpod_job_id} />
                        </details>
                      )}
                      {!tourneIci && t.status === "annulee" && <p className="text-sm text-sourdine">Arrêté (non facturé).</p>}
                      {!tourneIci && t.status === "echouee" && (
                        <p className="text-sm text-alerte">Échec (non facturé) : {t.error ?? "erreur inconnue"}</p>
                      )}
                      {!tourneIci && etapes[1] && t !== etapes[1] && (
                        <p className="mb-1 text-xs text-alerte">
                          La bouche n&apos;a pas pu être animée ({etapes[1].error ?? "arrêtée"}) : voici la vidéo sans lip-sync.
                        </p>
                      )}
                      {aAmeliorer(t.controle).length > 0 && (
                        <p className="mt-2 text-xs text-sourdine">À améliorer : {aAmeliorer(t.controle).join(" · ")}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                        {video &&
                          (choisi ? (
                            <form action={retirerValidation.bind(null, id, plan.id)}>
                              <BoutonEnvoi className="bouton-discret px-3 py-1" enCours="…">
                                Retirer la validation
                              </BoutonEnvoi>
                            </form>
                          ) : (
                            <details className="w-full">
                              <summary className="bouton inline-flex cursor-pointer list-none px-3 py-1 [&::-webkit-details-marker]:hidden">
                                ✓ Valider…
                              </summary>
                              {/* Points à améliorer la prochaine fois : facultatifs, le clip peut être validé sans rien cocher */}
                              <form action={validerClip.bind(null, id, plan.id, t.id)} className="mt-2 flex flex-col gap-1.5 rounded-md bg-surface-2 p-3">
                                <p className="text-xs text-sourdine">
                                  À améliorer la prochaine fois (facultatif) : cochez ce qui ne va pas encore.
                                </p>
                                {Object.entries(CONTROLES_CLIP).map(([cle, libelle]) => (
                                  <label key={cle} className="flex items-start gap-2 text-sm">
                                    <input type="checkbox" name={cle} className="mt-1" />
                                    {libelle}
                                  </label>
                                ))}
                                <input name="note" placeholder="Autre remarque (facultatif)" className="champ mt-1 text-sm" maxLength={500} />
                                <div className="mt-1">
                                  <BoutonEnvoi className="bouton px-3 py-1" enCours="Validation…">
                                    ✓ Valider ce clip
                                  </BoutonEnvoi>
                                </div>
                              </form>
                            </details>
                          ))}
                        {video && (
                          <a href={lienTelechargement(video, `plan-${plan.position}`)} download className="lien">
                            Télécharger
                          </a>
                        )}
                        {!tourneIci && (
                          <form action={supprimerClip.bind(null, id, plan.id, t.id)} className="ml-auto">
                            {etapes.map((e) => (
                              <input key={e.id} type="hidden" name="etape" value={e.id} />
                            ))}
                            <BoutonEnvoi className="bouton-danger px-2 py-1" enCours="…" confirmer="Supprimer cette vidéo ?">
                              Supprimer
                            </BoutonEnvoi>
                          </form>
                        )}
                      </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
