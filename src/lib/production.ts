import type { SupabaseClient } from "@supabase/supabase-js";
import { LIEN_TRAVAIL_S, aRenvoyer, pcInjoignable } from "@/lib/reprise";
import { promptLtx } from "@/lib/prompt-ltx";
import { arreterAnimation, avancementAnimation, avancerAnimation } from "@/lib/animation-voix";
import { arreterClip, avancementClip, avancerClip } from "@/lib/clip-musical";
import { arreterCombat, avancementCombat, avancerCombat } from "@/lib/combat-studio";
import { ENVOI, OBJETS, depuisEnvoi, estAnimation, estClipMusical, estCombatStudio, estEnvoi, estObjets, estOmni, estTravail, marqueEnvoi } from "@/lib/envoi";
import { arreterOmni, avancementOmni, avancerOmni } from "@/lib/omni";
import { avecMouvement } from "@/lib/categories";
import { journaliser } from "@/lib/journal";
import { type EtatFile, attente, lireEtatFile } from "@/lib/file-attente";
import { type Reference, referencesCitees } from "@/lib/photos";
import { SERVEURS_LOCAUX, modeLocal, parleEnUnePasse } from "@/lib/gpu-local";
import { aRegarder } from "@/lib/ordre-file";
import { NOUVELLE_SCENE } from "@/lib/serie";
import { PLAN_PARLE, celuiQuiParle, OBJET_TENU, cheminSansObjets, dureeParlee } from "@/lib/scenario";
import { COUPE, deLAtelier } from "@/lib/interview-types";
import { arreterObjets, avancementObjets, avancerObjets, erreurObjets, prendObjets } from "@/lib/objets-lipsync";
import { GESTES_ECRITS, GESTES_LIBRES, GESTES_LONGS, duMenuLipsync, gestesEcrits } from "@/lib/gestes";
import { type EssaiDuPlan, type PartieDialogue, clipADoubler, clipAParler, departDuLipsync, partiesDuDialogue } from "@/lib/source-lipsync";
import { suivreCreations } from "@/lib/voix-serveur";
import { MOTEURS, type Moteur, type Resolution, annulerJob, estMoteur, estResolution, lancerGeneration, lireStatut, serveurManquant } from "@/lib/runpod";

// Outils côté serveur partagés par les pages Plans, Clips et Montage.

export const BUCKET = "medias";

// Liens temporaires (1 h) pour afficher les photos et vidéos privées, en une seule requête
export async function signerLiens(supabase: SupabaseClient, chemins: (string | null | undefined)[]) {
  const uniques = [...new Set(chemins.filter((c): c is string => Boolean(c)))];
  const liens = new Map<string, string>();
  if (uniques.length === 0) return liens;
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(uniques, LIEN_TRAVAIL_S);
  for (const s of data ?? []) if (s.path && s.signedUrl) liens.set(s.path, s.signedUrl);
  return liens;
}

// Le statut affiché sur la liste des projets suit l'avancement réel
export async function majStatutProjet(supabase: SupabaseClient, projectId: string) {
  const [{ data: projet }, { count }, { data: montages }] = await Promise.all([
    supabase.from("projects").select("status").eq("id", projectId).single(),
    supabase.from("scenes").select("id", { count: "exact", head: true }).eq("project_id", projectId),
    supabase.from("montages").select("status").eq("project_id", projectId),
  ]);
  if (!projet || projet.status === "livre" || projet.status === "archive") return;
  const statuts = (montages ?? []).map((m) => m.status);
  const statut = statuts.includes("valide")
    ? "valide"
    : statuts.includes("a_valider")
      ? "a_valider"
      : statuts.length > 0
        ? "montage"
        : (count ?? 0) > 0
          ? "production"
          : "scenario";
  if (statut !== projet.status) await supabase.from("projects").update({ status: statut }).eq("id", projectId);
}

// Un projet tout neuf passe en « production » dès son premier plan (une seule requête)
export async function marquerEnProduction(supabase: SupabaseClient, projectId: string) {
  await supabase.from("projects").update({ status: "production" }).eq("id", projectId).eq("status", "scenario");
}

// Ajouté à chaque consigne de mouvement : le visage et la tenue ne doivent pas changer pendant l'animation
// MAMAN 2 : en enchaînant les clips, le visage rajeunissait et changeait (yeux, couleur des cheveux). Wan ne voit que
// la première image et le texte : la fiche de chaque personnage cité est donc redite dans chaque consigne.
const STABILITE =
  "Same person, same face and clothing throughout, natural and lively human movements, natural blinking and breathing, no morphing, no jump of position. Keep the face identical to the first frame: same apparent age, wrinkles, skin tone, eye colour, hair colour and hairstyle; never rejuvenate, beautify or change ethnicity.";

// Personnages cités dans la photo du plan : « Personnage MAMA : … » (description de sa référence) pour la consigne,
// et leurs photos pour le moteur « Visage fidèle »
async function fichesPersonnages(supabase: SupabaseClient, projectId: string) {
  const { data } = await supabase.from("film_refs").select("id, nom, genre, description, image_path").eq("project_id", projectId);
  const refs = ((data ?? []) as Reference[]).filter((r) => r.genre === "personnage");
  const cites = (description: string) => referencesCitees(description, refs).filter((r) => r.genre === "personnage");
  const texte = (description: string) =>
    cites(description)
      .filter((r) => r.description?.trim())
      .map((r) => `Character ${r.nom} (must stay exactly the same in every frame): ${r.description.trim().replace(/[.\s]+$/, "")}.`)
      .join(" ");
  return Object.assign(texte, { photos: (description: string) => cites(description).map((r) => r.image_path) });
}

// Serveur d'un moteur : aucun pour le service tout prêt, le serveur VACE pour « Visage fidèle », le serveur InfiniteTalk
// pour le lip-sync, sinon le serveur vidéo
export function serveurDuMoteur(moteur: string, etat: Pick<EtatFile, "serveurVideo" | "serveurVace" | "serveurLipsync">) {
  if (moteur === "qualite") return undefined;
  if (moteur === "fidele-480") return etat.serveurVace ?? undefined;
  if (moteur === "lipsync") return etat.serveurLipsync ?? undefined;
  if (moteur === "ltx-720") return SERVEURS_LOCAUX.ltx;
  return etat.serveurVideo ?? undefined;
}

// Moteurs qui passent par la file (la page Clips les envoie) : ils ont besoin d'informations lues au moment de l'envoi
const PAR_LA_FILE: Moteur[] = ["fidele-480", "lipsync"];

const resolutionDe = (moteur: Moteur) =>
  moteur === "ltx-720" ? "1080p" : moteur === "eco-720" || moteur === "qualite" ? "720p" : "480p";

// Lip-sync : la bouche suit la voix off, la consigne du tableau ne décrit que gestes, regard et caméra
// Montage du 2 décembre : personnage figé, mains posées presque tout le film. On demande donc le langage du corps d'une
// vraie conversation (mains, tête, épaules), en plus du geste principal du tableau.
const CORPS_PARLE = GESTES_LIBRES;
// Visage tourné vers la caméra (face ou 3/4) : de profil, la bouche refaite d'après la voix se voit à peine
const VISAGE_PARLE =
  "The person who speaks keeps the face towards the camera, front or three-quarter, never in profile, the mouth clearly visible; anyone listening keeps the mouth closed and reacts with the face.";
const PAROLE = `The person speaks, the mouth clearly articulates every syllable of the voice, expressive face. ${VISAGE_PARLE} ${CORPS_PARLE}`;
// Menu « Lip-sync » avec des gestes écrits : ces gestes seuls (voir gestes.ts)
const PAROLE_GESTES_ECRITS = PAROLE.replace(CORPS_PARLE, GESTES_ECRITS);

// Autres moteurs, sur un plan qui a son morceau de voix off : ils n'entendent pas la voix, la bouche est donc animée
// par le texte (elle parle pendant tout le plan, calé sur la réplique audio ; pas mot à mot comme le lip-sync)
const PAROLE_TEXTE =
  `The person is talking the whole time, mouth clearly opening and closing as if saying the words, natural jaw movement, expressive face. ${VISAGE_PARLE} ${CORPS_PARLE}`;

// LTX : drone, vue du dessus, caméra qui tourne à 360° = image retournée, floue, visages et vêtements qui changent
// (essai du 15/12/2026). Ces phrases de caméra sont retirées ; l'action demandée (coups, chutes, sons) reste entière.
const CAMERA_FOLLE = /drone|overhead|aerial|bird'?s[- ]eye|top[- ]down|high[- ]angle|crane|rises? (in)?to|360|orbit|rotat\w* around|circl\w* (around|above)|spins? around|descend\w* from|switch to a/i;
// Minutage écrit pour plus long que le clip (« 8-10s: … ») : LTX y caserait tout et sauterait d'un lieu à l'autre.
// Les morceaux qui commencent après la fin du clip sont retirés.
function couperMinutage(texte: string, duree: number): string {
  const marque = /(?:\*\*)?\b(\d{1,2})\s*(?:s|sec|seconds?)?\s*[-–]\s*\d{1,2}\s*(?:s|sec|seconds?)\b\s*:?(?:\*\*)?\s*:?/gi;
  const reperes = [...texte.matchAll(marque)];
  if (!reperes.length) return texte;
  let sortie = texte.slice(0, reperes[0].index);
  reperes.forEach((r, i) => {
    const fin = i + 1 < reperes.length ? reperes[i + 1].index : texte.length;
    if (Number(r[1]) < duree) sortie += texte.slice(r.index, fin);
  });
  return sortie;
}

export function cameraCalmeLtx(texte: string, duree = 6): string {
  return couperMinutage(texte, duree)
    .split(/(?<=[.!?])\s+|\s+(?=- )|\s+(?=\*\*)/)
    .filter((phrase) => !CAMERA_FOLLE.test(phrase))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

// LTX, plan d'action avec paroles : la voix du studio est mêlée au son du clip ; à l'image, la bouche s'ouvre sur les cris
const CRIS_ACTION =
  "The characters shout their lines angrily during the action, mouths opening wide on each shout. Sound: impacts, quick footsteps, effort breaths, natural ambience, no music.";

const consigneVideo = (consigne: string, fiches: string, lipsync = false, parle = false, gestesSeuls = false) =>
  [`${consigne.trim().replace(/[.\s]+$/, "")}.`, lipsync ? (gestesSeuls ? PAROLE_GESTES_ECRITS : PAROLE) : parle ? PAROLE_TEXTE : "", fiches, STABILITE]
    .filter(Boolean)
    .join(" ");

// Menu « Lip-sync », gestes très longs : les phrases du studio d'abord, les gestes à la fin (voir GESTES_LONGS)
const consigneLongue = (consigne: string, fiches: string, gestesSeuls: boolean) =>
  [gestesSeuls ? PAROLE_GESTES_ECRITS.replace("described above", "described at the end") : PAROLE, fiches, STABILITE, consigne.trim()].filter(Boolean).join(" ");

// Un plan parle à l'image s'il a son morceau de voix off (découpé pour lui) et une réplique
const parleAlImage = (morceau: MorceauVoix | undefined, voix: unknown) => Boolean(morceau && String(voix ?? "").trim());

// Morceau de voix off d'un plan, prêt pour le lip-sync (découpé : un fichier et une durée)
export type MorceauVoix = { id: string; scene_id: string; audio_path: string; debut_s: number | null; fin_s: number | null; duration_s: number | null };

export async function morceauxVoix(supabase: SupabaseClient, sceneIds: string[]) {
  const parPlan = new Map<string, MorceauVoix>();
  if (sceneIds.length === 0) return parPlan;
  const { data } = await supabase
    .from("voice_clips")
    .select("id, scene_id, audio_path, debut_s, fin_s, duration_s, created_at")
    .in("scene_id", sceneIds)
    .neq("audio_path", "")
    .not("duration_s", "is", null)
    .order("created_at", { ascending: false });
  for (const m of (data ?? []) as MorceauVoix[]) if (!parPlan.has(m.scene_id)) parPlan.set(m.scene_id, m);
  return parPlan;
}

// Colonnes d'un clip lip-sync : le son qui guide la bouche, et sa place dans la voix off entière
const champsLipsync = (m: MorceauVoix) => ({
  voice_clip_id: m.id,
  audio_path: m.audio_path,
  audio_debut_s: m.debut_s,
  audio_fin_s: m.fin_s ?? (m.debut_s !== null && m.duration_s !== null ? Number(m.debut_s) + Number(m.duration_s) : null),
  video_muette: true,
});
const dureeMorceau = (m: MorceauVoix) => Number(m.duration_s) || Number(m.fin_s) - Number(m.debut_s) || 5;

// Photo de départ d'un clip. Prise unique, dans toutes les catégories : chaque clip part de la dernière image du clip
// précédent (celui validé, sinon le dernier réussi), sur tout le film, même quand le plan continu change.
// « attendre » : le clip précédent est encore en cours, celui-ci partira après lui.
// « rate » : le clip précédent, envoyé dans le même lot (« lot » : sa date), a échoué. Celui-ci ne part pas de la photo
// du plan à la place : le raccord serait cassé et la génération payée pour rien.
// Sans clip précédent réussi (ou avec le service « Qualité max », qui ne rend pas cette image) : la photo du plan.
// Lip-sync : toujours la photo du plan. En partant de la dernière image du clip précédent, les petites dérives du modèle
// (visage, couleurs, décor) s'additionnaient d'un plan à l'autre : au 20e plan, ce n'était plus la même personne.
// « consigne » : la consigne de mouvement à envoyer (avec le mouvement de caméra d'un changement de cadrage).
// Toutes les colonnes sont lues : sans la migration 0016, on garde simplement la photo du plan.
// « ligne » : le plan déjà lu en entier (évite une lecture par clip dans la file d'attente).
type LignePlan = {
  id: string;
  project_id: string;
  position: number;
  motion_prompt: string;
  cadrage?: string | null;
  duration_s?: number | string | null;
  plan_continu?: number | null;
  image_path?: string | null;
};
export async function photoDeDepart(
  supabase: SupabaseClient,
  sceneId: string,
  photoDuPlan: string,
  ligne?: LignePlan,
  lot?: string,
  moteur?: string,
): Promise<{ chemin: string; consigne: string } | "attendre" | "rate"> {
  const plan = ligne ?? ((await supabase.from("scenes").select("*").eq("id", sceneId).single()).data as LignePlan | null);
  const consigne = plan?.motion_prompt ?? "";
  const seule = { chemin: photoDuPlan, consigne };
  if (!plan || moteur === "lipsync") return seule;
  // Nouvelle scène demandée par le texte (autre lieu, autre moment) : coupe, la vidéo part de sa propre image faite avec
  // les mêmes personnes. Elle attend cette image ; ratée, la vidéo continue simplement depuis la vidéo d'avant.
  if ((plan as { intention?: string | null }).intention === NOUVELLE_SCENE) {
    const { data: photo } = await supabase
      .from("photos")
      .select("status, image_path")
      .eq("scene_id", plan.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (photo?.status === "en_cours") return "attendre";
    if (photo?.status === "terminee" && photo.image_path) return { chemin: photo.image_path, consigne };
  }
  // Atelier « Interview » : changement de caméra. La vidéo part de la photo de la personne, ou de l'image créée pour cette
  // caméra (portée par une séquence, partagée par les autres) ; elle attend cette image.
  const intention = (plan as { intention?: string | null }).intention ?? "";
  if (intention.startsWith(COUPE)) {
    const porteuse = intention.slice(COUPE.length + 1);
    if (!porteuse) return seule;
    const { data: photos } = await supabase.from("photos").select("status, image_path").eq("scene_id", porteuse).order("created_at", { ascending: false });
    const prete = photos?.find((p) => p.status === "terminee" && p.image_path);
    if (photos?.[0]?.status === "en_cours") return "attendre";
    return prete ? { chemin: prete.image_path!, consigne } : "rate";
  }
  // Film long, plan serré sur celui qui parle : son image, faite par le réalisateur quand le plan large d'avant est fini
  if (celuiQuiParle(intention)) {
    const { data: photos } = await supabase.from("photos").select("image_path").eq("scene_id", plan.id).eq("status", "terminee").order("created_at", { ascending: false }).limit(1);
    return photos?.[0]?.image_path ? { chemin: photos[0].image_path, consigne } : "attendre";
  }
  // Les plans serrés sont des coupes : le plan large suivant reprend à la fin du plan large d'avant
  const { data: prec } = await supabase
    .from("scenes")
    .select("*, takes!takes_scene_id_fkey(*)")
    .eq("project_id", plan.project_id)
    .lt("position", plan.position)
    .not("intention", "like", `${PLAN_PARLE}:%`)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!prec) return seule;
  // Variantes de « Création rapide » (même photo, même consigne) : chacune part de la photo, sans attendre l'autre
  // (pas pour les clips d'une même prise continue : la suite d'une longue vidéo modèle, par exemple)
  const memePrise = plan.plan_continu != null && prec.plan_continu === plan.plan_continu;
  if (!memePrise && prec.image_path === photoDuPlan && prec.motion_prompt === plan.motion_prompt) return seule;
  type Essai ={ id: string; status: string; created_at: string; last_frame_path?: string | null };
  const essais = ((prec.takes ?? []) as Essai[]).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const avecImage = essais.filter((t) => t.status === "terminee" && t.last_frame_path);
  const choisi = avecImage.find((t) => t.id === prec.validated_take_id) ?? avecImage[0];
  if (choisi)
    return {
      chemin: choisi.last_frame_path!,
      consigne: avecMouvement(consigne, prec.cadrage, plan.cadrage, Number(plan.duration_s) || 5),
    };
  if (essais.some((t) => t.status === "en_cours")) return "attendre";
  // Plan d'avant avec des paroles mais encore sans essai : sa vidéo qui parle est en train d'être posée (une par appel,
  // après les vidéos muettes). Sans cette attente, les plans 6, 8… partaient de la photo avant les plans 1 à 5 (16/12).
  const paroles = String((prec as { voiceover_text?: string | null }).voiceover_text ?? "").trim();
  if (essais.length === 0 && paroles && lot && Date.now() - Date.parse(lot) < 20 * 60 * 1000) return "attendre";
  if (lot && essais[0]?.created_at === lot && ["echouee", "annulee"].includes(essais[0].status)) return "rate";
  return seule;
}

// LTX : la photo où les personnes ont leur vraie apparence (visage, vêtements, chaussures), rappelée à chaque clip
// enchaîné. C'est la photo d'origine ; après une nouvelle scène demandée par le texte (autre lieu, autres vêtements),
// c'est l'image de cette scène. Rien quand le plan a sa propre photo, différente de celle du plan d'avant.
async function photoDesPersonnes(supabase: SupabaseClient, plan: LignePlan): Promise<string | undefined> {
  const { data } = await supabase
    .from("scenes")
    .select("id, intention, image_path, position")
    .eq("project_id", plan.project_id)
    .lte("position", plan.position)
    .order("position", { ascending: false });
  const suite = data ?? [];
  if (suite.length < 2 || suite[1].image_path !== plan.image_path) return undefined;
  for (const s of suite) {
    if (s.image_path !== plan.image_path) break;
    if (s.intention !== NOUVELLE_SCENE) continue;
    const { data: photo } = await supabase
      .from("photos")
      .select("image_path")
      .eq("scene_id", s.id)
      .eq("status", "terminee")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (photo?.image_path) return photo.image_path;
  }
  return plan.image_path ?? undefined;
}

// Lien d'envoi de la dernière image d'un clip, rangée à côté de sa vidéo (seulement pour notre serveur)
async function lienDernierePhoto(supabase: SupabaseClient, projectId: string, essaiId: string) {
  const chemin = `${projectId}/essais/${essaiId}-fin.jpg`;
  const { data } = await supabase.storage.from(BUCKET).createSignedUploadUrl(chemin, { upsert: true });
  return data ? { chemin, uploadUrl: data.signedUrl } : undefined;
}

type Plan = {
  id: string;
  motion_prompt: string;
  image_path: string | null;
  consent_confirmed: boolean;
  duration_s: number;
  status: string;
};

// Lance une génération pour un plan déjà chargé. Renvoie un code d'erreur, ou null si c'est parti.
export async function lancerPlan(
  supabase: SupabaseClient,
  auteurId: string,
  plan: Plan & LignePlan,
  format: string,
  moteur: Moteur,
) {
  if (!plan.image_path) return "sans-photo";
  if (!plan.motion_prompt) return "sans-prompt";
  if (!plan.consent_confirmed) return "sans-accord";

  // Lip-sync : le plan doit avoir son morceau de voix off (bouton « Découper la voix off »)
  // Autres moteurs : le morceau donne la durée exacte de la réplique et fait parler la personne (bouche par le texte)
  const morceau = (await morceauxVoix(supabase, [plan.id])).get(plan.id);
  if (moteur === "lipsync" && !morceau) return "sans-voix";

  const duree = morceau ? dureeMorceau(morceau) : Number(plan.duration_s) || 5;
  const seed = Math.floor(Math.random() * 2_000_000_000);

  // Le coût estimé est compté tout de suite, pour que le plafond du mois bloque à temps
  const { data: essai, error } = await supabase
    .from("takes")
    .insert({
      scene_id: plan.id,
      status: "en_cours",
      seed,
      cost_usd: (MOTEURS[moteur].prix5s * duree) / 5,
      moteur,
      resolution: resolutionDe(moteur),
      created_by: auteurId,
      ...(morceau && moteur === "lipsync" ? champsLipsync(morceau) : {}),
    })
    .select("id")
    .single();
  if (error || !essai) return error?.code === "P0001" ? "budget" : "essai";
  await remplacerEssaisRates(supabase, [plan.id], [essai.id]);

  // « Visage fidèle » (photos des personnages, serveur VACE) et le lip-sync (morceau de voix off, serveur InfiniteTalk)
  // passent par la file : la page Clips les envoie dans les 10 s
  if (PAR_LA_FILE.includes(moteur)) {
    if (plan.status !== "validee") await supabase.from("scenes").update({ status: "en_generation" }).eq("id", plan.id);
    await journaliser(supabase, auteurId, "generation", "essai", essai.id, { scene_id: plan.id });
    return null;
  }

  try {
    // Prise unique : la dernière image du clip précédent ; s'il est encore en cours, la photo du plan
    const depart = await photoDeDepart(supabase, plan.id, plan.image_path, plan);
    const { data: signee, error: errSigne } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(typeof depart === "string" ? plan.image_path : depart.chemin, LIEN_TRAVAIL_S);
    if (errSigne || !signee) throw new Error("Photo introuvable dans le stockage.");

    // La vidéo sera rangée à côté des photos du projet ; notre serveur l'y dépose lui-même
    const projet = plan.image_path.split("/")[0];
    const videoPath = `${projet}/essais/${essai.id}.mp4`;
    let uploadUrl = "";
    if (moteur !== "qualite") {
      const { data: envoi, error: errEnvoi } = await supabase.storage
        .from(BUCKET)
        .createSignedUploadUrl(videoPath, { upsert: true });
      if (errEnvoi || !envoi) throw new Error("Impossible de préparer l'envoi de la vidéo.");
      uploadUrl = envoi.signedUrl;
    }

    const jobId = await lancerGeneration({
      moteur,
      prompt: consigneVideo(
        typeof depart === "string" ? plan.motion_prompt : depart.consigne,
        (await fichesPersonnages(supabase, plan.project_id))(String((plan as { image_description?: string }).image_description ?? "")),
        false,
        parleAlImage(morceau, (plan as { voiceover_text?: string }).voiceover_text),
      ),
      imageUrl: signee.signedUrl,
      format,
      duree,
      seed,
      videoPath,
      uploadUrl,
      dernierePhoto: moteur !== "qualite" ? await lienDernierePhoto(supabase, projet, essai.id) : undefined,
    });
    await Promise.all([
      supabase.from("takes").update({ runpod_job_id: jobId }).eq("id", essai.id),
      plan.status === "validee"
        ? null
        : supabase.from("scenes").update({ status: "en_generation" }).eq("id", plan.id),
    ]);
  } catch (e) {
    await supabase
      .from("takes")
      .update({
        status: "echouee",
        cost_usd: 0,
        error: e instanceof Error ? e.message : String(e),
        finished_at: new Date().toISOString(),
      })
      .eq("id", essai.id);
  }
  await journaliser(supabase, auteurId, "generation", "essai", essai.id, { scene_id: plan.id });
  return null;
}

// Envoi en lot par une file d'attente : Cloudflare limite chaque requête à 50 appels extérieurs, et lancer
// 34 vidéos d'un coup en demandait plus de 250. La demande inscrit les essais (sans numéro RunPod) ;
// chaque actualisation de la page en envoie quelques-uns et suit les autres.
const ENVOIS_PAR_APPEL = 3;
const SUIVIS_PAR_APPEL = 4;
const ENVOI_MAX_MS = 3 * 60 * 1000;
// En prise unique, les clips partent un par un (chacun attend la dernière image du précédent) : 40 clips peuvent
// attendre leur tour plus de 2 h, l'attente permise est donc longue
// Sur le PC du studio (plus lent, rien n'est facturé), un lot de lip-sync de 56 plans dure toute une nuit : 24 h
const ATTENTE_MAX_MS = (modeLocal() ? 7 * 24 : 6) * 60 * 60 * 1000;
// Annulations chez RunPod par clic sur « Arrêter le lot » (limite d'appels de Cloudflare) : au-delà, recliquer
export const ANNULATIONS_PAR_APPEL = 30;

// Essai arrêté par « Arrêter le lot » : sa raison sert à le retrouver pour « Reprendre le lot »
export const ARRETE_A_LA_DEMANDE = "Arrêté à la demande.";

// Un plan relancé (Regénérer, Envoyer la sélection, Reprendre le lot) reprend la place de ses essais jamais aboutis
// (échoués ou arrêtés, sans vidéo) : pas d'« Essai 2 » à côté d'un « Essai 1 » vide. Retirés seulement une fois le
// nouvel essai inscrit (le plafond du mois peut refuser l'inscription). Les vidéos réussies restent.
async function remplacerEssaisRates(supabase: SupabaseClient, sceneIds: string[], nouveaux: string[]) {
  if (sceneIds.length === 0 || nouveaux.length === 0) return;
  await supabase
    .from("takes")
    .delete()
    .in("scene_id", sceneIds)
    .in("status", ["echouee", "annulee"])
    .is("video_path", null)
    .not("id", "in", `(${nouveaux.join(",")})`);
}

// Plans du projet arrêtés par « Arrêter le lot » et pas relancés depuis : leur dernier essai est celui arrêté
export async function plansArretes(supabase: SupabaseClient, projectId: string) {
  const { data } = await supabase
    .from("scenes")
    .select("id, takes!takes_scene_id_fkey(status, error, moteur, created_at)")
    .eq("project_id", projectId);
  type E = { status: string; error: string | null; moteur: string | null; created_at: string };
  return (data ?? []).flatMap((s) => {
    const dernier = ((s.takes ?? []) as E[]).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return dernier?.status === "annulee" && dernier.error === ARRETE_A_LA_DEMANDE
      ? [{ sceneId: s.id as string, moteur: (estMoteur(dernier.moteur) ? dernier.moteur : "qualite") as Moteur }]
      : [];
  });
}

// « Reprendre le lot » : remet dans la file, avec leur moteur, les plans arrêtés par « Arrêter le lot »
export async function reprendreLotArrete(supabase: SupabaseClient, auteurId: string, projectId: string) {
  const arretes = await plansArretes(supabase, projectId);
  if (arretes.length === 0) return { inscrits: 0, erreur: null as string | null };
  const { data: scenes } = await supabase
    .from("scenes")
    .select("*")
    .in(
      "id",
      arretes.map((a) => a.sceneId),
    );
  let inscrits = 0;
  let erreur: string | null = null;
  for (const moteur of [...new Set(arretes.map((a) => a.moteur))]) {
    const ids = new Set(arretes.filter((a) => a.moteur === moteur).map((a) => a.sceneId));
    const r = await demanderEssais(supabase, auteurId, projectId, ((scenes ?? []) as Plan[]).filter((s) => ids.has(s.id)), moteur);
    inscrits += r.inscrits;
    erreur ??= r.erreur;
  }
  return { inscrits, erreur };
}

// Inscrit un essai par plan dans la file (un seul appel). Renvoie le nombre inscrit, ou un code d'erreur.
// Contrôle du mouvement : vidéo modèle du plan (« <projet>/mouvements/<plan>.mp4 »), sinon celle du projet
// (« <projet>/mouvements/projet.mp4 », création rapide). Rangée dans le stockage : aucune colonne de plus.
export const cheminVideoModele = (projectId: string, sceneId: string | null) =>
  `${projectId}/mouvements/${sceneId ?? "projet"}.mp4`;
async function videoModele(supabase: SupabaseClient, projectId: string, sceneId: string) {
  const { data: fichiers } = await supabase.storage.from(BUCKET).list(`${projectId}/mouvements`, { limit: 1000 });
  const noms = new Set((fichiers ?? []).map((f) => f.name));
  const nom = noms.has(`${sceneId}.mp4`) ? `${sceneId}.mp4` : noms.has("projet.mp4") ? "projet.mp4" : null;
  if (!nom) return undefined;
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(`${projectId}/mouvements/${nom}`, LIEN_TRAVAIL_S);
  return data?.signedUrl ? { url: data.signedUrl, duPlan: nom !== "projet.mp4" } : undefined;
}

export async function demanderEssais(
  supabase: SupabaseClient,
  auteurId: string,
  projectId: string,
  plans: Plan[],
  moteur: Moteur,
  choix?: ChoixRapide,
): Promise<{ inscrits: number; erreur: string | null }> {
  // Morceaux de voix off : la durée exacte de chaque réplique (tous les moteurs) et le son du lip-sync
  const morceaux = await morceauxVoix(supabase, plans.map((p) => p.id));
  const lipsync = moteur === "lipsync";
  // Lip-sync : seuls les plans qui ont leur morceau de voix off partent
  const prets = plans.filter((p) => p.image_path && p.motion_prompt && p.consent_confirmed && (!lipsync || morceaux.has(p.id)));
  if (prets.length === 0) return { inscrits: 0, erreur: lipsync ? "sans-voix" : "selection-vide" };
  const { data: inseres, error } = await supabase.from("takes").insert(
    prets.map((plan) => {
      const morceau = morceaux.get(plan.id);
      const duree = (!lipsync && choix?.duree) || (morceau ? dureeMorceau(morceau) : Number(plan.duration_s) || 5);
      return {
        ...(morceau && lipsync ? champsLipsync(morceau) : {}),
        scene_id: plan.id,
        status: "en_cours",
        seed: Math.floor(Math.random() * 2_000_000_000),
        // Le coût estimé est compté tout de suite, pour que le plafond du mois bloque à temps
        cost_usd: (MOTEURS[moteur].prix5s * duree) / 5,
        moteur,
        resolution: choix?.resolution ?? resolutionDe(moteur),
        created_by: auteurId,
        ...(choix && Object.keys(choix).length ? { controle: choix } : {}),
      };
    }),
  ).select("id");
  if (error) return { inscrits: 0, erreur: error.code === "P0001" ? "budget" : "essai" };
  await remplacerEssaisRates(
    supabase,
    prets.map((p) => p.id),
    (inseres ?? []).map((e) => e.id),
  );
  await Promise.all([
    supabase
      .from("scenes")
      .update({ status: "en_generation" })
      .in(
        "id",
        prets.map((p) => p.id),
      )
      .neq("status", "validee"),
    journaliser(supabase, auteurId, "generation", "projet", projectId, { nombre: prets.length, moteur }),
  ]);
  return { inscrits: prets.length, erreur: null };
}

export type EssaiEnCours = {
  id: string;
  scene_id: string;
  runpod_job_id: string | null;
  moteur: Moteur;
  sceneValidee: boolean;
  created_at: string;
};

async function echecEssai(supabase: SupabaseClient, essai: EssaiEnCours, erreur: string) {
  // RunPod ne facture pas les générations ratées
  await supabase
    .from("takes")
    .update({ status: "echouee", cost_usd: 0, error: erreur, finished_at: new Date().toISOString() })
    .eq("id", essai.id)
    .eq("status", "en_cours");
  if (!essai.sceneValidee) {
    // Le plan revient « à valider » s'il a déjà une autre vidéo réussie, sinon « brouillon »
    const { count } = await supabase
      .from("takes")
      .select("id", { count: "exact", head: true })
      .eq("scene_id", essai.scene_id)
      .eq("status", "terminee");
    await supabase
      .from("scenes")
      .update({ status: count ? "a_valider" : "brouillon" })
      .eq("id", essai.scene_id);
  }
}

// « Création rapide » : choix de l'utilisateur noté dans takes.controle à l'inscription (sans migration ; la
// validation du clip remplace ensuite cette valeur). mouvement : « normal » (rapide, 4 étapes) ou « fort » (lent).
// Page Plans : résolution de sortie (480p, 720p, 1080p) et durée imposée (5, 8 ou 10 s, au lieu de celle du plan).
export type ChoixRapide = { mouvement?: "fort" | "normal"; finale?: "1080p"; resolution?: Resolution; duree?: number };
function choixRapide(controle: unknown): Omit<ChoixRapide, "duree"> {
  const c = (controle && typeof controle === "object" ? controle : {}) as Record<string, unknown>;
  return {
    ...(c.mouvement === "fort" || c.mouvement === "normal" ? { mouvement: c.mouvement } : {}),
    ...(c.finale === "1080p" ? { finale: "1080p" as const } : {}),
    ...(estResolution(c.resolution) ? { resolution: c.resolution } : {}),
  };
}
// Durée imposée à l'envoi (page Plans) : 5, 8 ou 10 s
export function dureeChoisie(controle: unknown): number | undefined {
  const d = Number((controle && typeof controle === "object" ? (controle as Record<string, unknown>) : {}).duree);
  return [5, 8, 10].includes(d) ? d : undefined;
}

// Son d'un clip lip-sync, lu à l'envoi. video_muette = false : « Création rapide » avec paroles.
type SonLipsync = {
  id: string;
  audio_path: string | null;
  audio_debut_s: number | null;
  audio_fin_s: number | null;
  video_muette?: boolean | null;
  voice_clip_id?: string | null;
};

// Voix d'une parole de « Création rapide » : créée en même temps que le clip d'action. Prête : elle est notée sur le
// morceau de voix du plan et sur le clip lip-sync (« son » est complété). Sinon « attendre », ou l'erreur de la voix.
async function voixDeLaParole(
  supabase: SupabaseClient,
  projectId: string,
  son: SonLipsync,
  suivi: { voixSuivies: boolean },
): Promise<"attendre" | { erreur: string } | { ok: true; parties?: PartieDialogue[] }> {
  if (!son.voice_clip_id) return { erreur: "Ce clip n'a pas de voix." };
  const { data: morceau } = await supabase.from("voice_clips").select("voix_creation_id").eq("id", son.voice_clip_id).maybeSingle();
  if (!morceau?.voix_creation_id) return { erreur: "La voix de ce clip a été supprimée." };
  const lire = () =>
    supabase.from("voix_creations").select("status, audio_path, duree_s, error, reglages").eq("id", morceau.voix_creation_id).maybeSingle();
  let { data: voix } = await lire();
  // Une seule fois par actualisation : demander au serveur voix où en sont les voix du projet
  if (voix?.status === "en_cours" && !suivi.voixSuivies) {
    suivi.voixSuivies = true;
    await suivreCreations(supabase, projectId).catch(() => undefined);
    voix = (await lire()).data;
  }
  if (!voix) return { erreur: "La voix de ce clip a été supprimée." };
  if (voix.status === "en_cours") return "attendre";
  if (voix.status !== "terminee" || !voix.audio_path) return { erreur: `La voix n'a pas pu être créée${voix.error ? ` : ${voix.error}` : "."}` };
  const parties = partiesDuDialogue((voix.reglages as { segments?: unknown } | null)?.segments);
  if (son.audio_path) return { ok: true, parties };
  const duree = Math.max(0.5, Number(voix.duree_s) || 5);
  await Promise.all([
    supabase.from("voice_clips").update({ audio_path: voix.audio_path, debut_s: 0, fin_s: duree, duration_s: duree }).eq("id", son.voice_clip_id),
    supabase.from("takes").update({ audio_path: voix.audio_path, audio_debut_s: 0, audio_fin_s: duree }).eq("id", son.id),
  ]);
  Object.assign(son, { audio_path: voix.audio_path, audio_debut_s: 0, audio_fin_s: duree });
  return { ok: true, parties };
}


// « Création rapide » avec paroles : un clip lip-sync par plan, inscrit tout de suite avec le clip d'action. Il part
// quand le clip d'action et la voix sont prêts ; la bouche est posée sur le clip d'action et la vidéo sort avec la voix.
export async function demanderParoles(
  supabase: SupabaseClient,
  auteurId: string,
  morceaux: { sceneId: string; voiceClipId: string }[],
  choix?: ChoixRapide,
): Promise<string | null> {
  const { error } = await supabase.from("takes").insert(
    morceaux.map((m) => ({
      scene_id: m.sceneId,
      status: "en_cours",
      seed: Math.floor(Math.random() * 2_000_000_000),
      cost_usd: MOTEURS.lipsync.prix5s,
      moteur: "lipsync",
      resolution: choix?.resolution ?? resolutionDe("lipsync"),
      created_by: auteurId,
      voice_clip_id: m.voiceClipId,
      video_muette: false,
      ...(choix && Object.keys(choix).length ? { controle: choix } : {}),
    })),
  );
  return error ? (error.code === "P0001" ? "budget" : "essai") : null;
}

// Envoie à RunPod quelques essais en attente
async function envoyerEssais(supabase: SupabaseClient, projectId: string, enAttente: EssaiEnCours[], etat: EtatFile) {
  if (enAttente.length === 0) return;
  const lipsync = enAttente.filter((e) => e.moteur === "lipsync").map((e) => e.id);
  // Clips qui sortent avec une voix : lip-sync, et LTX quand la personne parle pendant l'action (voix mêlée au son du clip)
  const avecVoix = enAttente.filter((e) => e.moteur === "lipsync" || e.moteur === "ltx-720").map((e) => e.id);
  const scenesIds = [...new Set(enAttente.map((e) => e.scene_id))];
  const [{ data: projet }, { data: scenes }, fiches, { data: sons }, morceaux, { data: choix }] = await Promise.all([
    supabase.from("projects").select("aspect_ratio, title").eq("id", projectId).single(),
    supabase
      .from("scenes")
      // Toutes les colonnes : le cadrage et le plan continu sont lus si la migration 0016 est passée
      .select("*")
      .in("id", scenesIds),
    fichesPersonnages(supabase, projectId),
    // Lip-sync : le morceau de voix off inscrit avec chaque clip
    avecVoix.length
      ? supabase.from("takes").select("id, audio_path, audio_debut_s, audio_fin_s, video_muette, voice_clip_id").in("id", avecVoix)
      : Promise.resolve({ data: [] as SonLipsync[] }),
    // Autres moteurs : la réplique audio de chaque plan (durée exacte, et la personne parle à l'image)
    morceauxVoix(supabase, scenesIds),
    // Choix de « Création rapide » notés sur l'essai (vitesse, 1080p) : voir ChoixRapide
    supabase.from("takes").select("id, controle").in("id", enAttente.map((e) => e.id)),
  ]);
  // Lip-sync : les clips « Visage fidèle » des plans, à doubler (voir source-lipsync.ts). Tant qu'un clip VACE du projet
  // est en calcul, les lip-sync attendent : le PC charge un seul modèle à la fois (5 à 7 min pour en changer), on fait
  // donc tous les clips VACE, puis tous les lip-sync.
  const [{ data: clipsVace }, { count: vaceEnCours }] = lipsync.length
    ? await Promise.all([
        // Tous les clips des plans : « Création rapide » pose la parole sur un clip rapide (voir clipAParler)
        supabase.from("takes").select("id, scene_id, moteur, status, video_path, created_at").in("scene_id", scenesIds),
        supabase
          .from("takes")
          .select("id, scenes!takes_scene_id_fkey!inner(project_id)", { count: "exact", head: true })
          .eq("moteur", "fidele-480")
          .eq("status", "en_cours")
          .eq("scenes.project_id", projectId),
      ])
    : [{ data: [] as (EssaiDuPlan & { scene_id: string })[] }, { count: 0 }];
  // Prise unique : un clip attend la fin du précédent. On range la file dans l'ordre du film (voir ordre-file.ts), même
  // entre lots différents, et on regarde un peu plus loin dans la file (pas plus loin que le double : Cloudflare limite
  // le nombre d'appels par requête).
  const place = (e: EssaiEnCours) => scenes?.find((s) => s.id === e.scene_id)?.position ?? 0;
  const regardes = aRegarder(enAttente, place, vaceEnCours ?? 0, ENVOIS_PAR_APPEL * 2);
  let envoyes = 0;
  const suivi = { voixSuivies: false };
  for (const essai of regardes) {
    if (envoyes >= ENVOIS_PAR_APPEL) break;
    const plan = scenes?.find((s) => s.id === essai.scene_id);
    // LongCat : la vidéo qui parle part de la photo (ou de la dernière image du plan précédent, comme un clip d'action)
    const unePasse = essai.moteur === "lipsync" && parleEnUnePasse(serveurDuMoteur("lipsync", etat));
    const depart = plan?.image_path
      ? await photoDeDepart(supabase, plan.id, plan.image_path, plan, essai.created_at, unePasse ? "longcat" : essai.moteur)
      : null;
    if (depart === "attendre") continue; // reste dans la file, sans numéro RunPod
    // « Création rapide » avec paroles : clip qui sort avec sa voix (video_muette = false), bouche posée sur le clip d'action
    // LTX : seulement le clip d'action parlée (video_muette = false) porte une voix ; un clip LTX ordinaire n'en a pas
    const trouve = (sons as SonLipsync[] | null)?.find((s) => s.id === essai.id);
    const sonEssai =
      essai.moteur === "lipsync" || (essai.moteur === "ltx-720" && trouve?.video_muette === false) ? trouve : undefined;
    const parle = sonEssai?.video_muette === false;
    const clipsDuPlan = ((clipsVace ?? []) as (EssaiDuPlan & { scene_id: string })[]).filter((c) => c.scene_id === plan?.id);
    const source =
      essai.moteur === "lipsync" && plan && !unePasse
        ? (vaceEnCours ?? 0) > 0
          ? "attendre"
          : parle
            ? clipAParler(clipsDuPlan, plan.validated_take_id)
            : clipADoubler(clipsDuPlan, plan.validated_take_id)
        : null;
    if (source === "attendre") continue;
    if (essai.moteur === "lipsync" && parle && !source && !unePasse) {
      await echecEssai(supabase, essai, "Le clip d'action a échoué : la parole n'a rien sur quoi se poser. Relancez la vidéo.");
      continue;
    }
    // Paroles : la voix est créée en même temps que le clip d'action ; on attend qu'elle soit prête. Dialogue à deux :
    // les répliques de chaque personne (« parties »), pour poser sa bouche à elle au bon moment.
    let parties: PartieDialogue[] | undefined;
    if (parle && sonEssai) {
      const voix = await voixDeLaParole(supabase, projectId, sonEssai, suivi);
      if (voix === "attendre") continue;
      if ("erreur" in voix) {
        await echecEssai(supabase, essai, voix.erreur);
        continue;
      }
      parties = voix.parties;
    }
    // Lip-sync doublé sur VACE : il part de la dernière image du lip-sync du plan précédent (raccord exact). Pas pour
    // les paroles de « Création rapide » : chaque variante est indépendante.
    const departLipsync = source && plan && !parle ? await departDuPlanPrecedent(supabase, plan as LignePlan) : null;
    if (departLipsync === "attendre") continue;
    if (depart === "rate") {
      await echecEssai(supabase, essai, String(plan?.intention ?? "").startsWith(COUPE) ? "L'image de cette caméra n'a pas pu être créée : refaites l'image, puis cette vidéo." : "Le clip précédent a échoué : celui-ci n'est pas parti, pour garder le raccord. Relancez le précédent, puis celui-ci.");
      continue;
    }
    // Menu « Lip-sync », « prends la boîte bleue » : la vidéo se fait objet par objet (voir objets-lipsync.ts)
    if (unePasse && parle && modeLocal() && depart && plan && duMenuLipsync(projet?.title) && prendObjets(depart.consigne, (choix ?? []).find((c) => c.id === essai.id)?.controle)) {
      await supabase.from("takes").update({ runpod_job_id: OBJETS }).eq("id", essai.id).is("runpod_job_id", null);
      envoyes++;
      continue;
    }
    const { data: pris } = await supabase
      .from("takes")
      .update({ runpod_job_id: marqueEnvoi() })
      .eq("id", essai.id)
      .is("runpod_job_id", null)
      .select("id, seed")
      .maybeSingle();
    if (!pris) continue; // déjà pris par une autre actualisation
    envoyes++;
    try {
      if (!plan?.image_path || !depart) throw new Error("Photo introuvable dans le stockage.");
      const serveur = serveurDuMoteur(essai.moteur, etat);
      if (essai.moteur !== "qualite" && !serveur) throw new Error(serveurManquant(essai.moteur));
      const son = sonEssai;
      if (essai.moteur === "lipsync" && !son?.audio_path) throw new Error("Ce plan n'a pas de morceau de voix off : découpez la voix off.");
      // Lip-sync : la vidéo dure exactement le morceau de voix (le serveur la recale à l'image près)
      const morceau = plan ? morceaux.get(plan.id) : undefined;
      const controle = (choix ?? []).find((c) => c.id === essai.id)?.controle;
      // Durée choisie dans « Plans » : le clip d'action la prend ; le lip-sync garde celle du clip qu'il double
      const dureeVoulue = dureeChoisie(controle);
      const dureeSon = son ? Math.max(0.5, Number(son.audio_fin_s) - Number(son.audio_debut_s)) || 0 : 0;
      // Atelier « Interview » : l'image muette dure la voix qui passe dessus, avec un peu de marge pour ne pas couper le dernier mot
      const atelier = deLAtelier(plan.intention);
      const dureeBrute = atelier && essai.moteur === "ltx-720" && dureeSon
        ? dureeSon + 0.35
        : essai.moteur === "lipsync" && dureeSon && celuiQuiParle(plan.intention)
        ? dureeParlee(dureeSon)
        : unePasse
        ? Math.max(dureeSon || Number(plan.duration_s) || 5, dureeVoulue ?? 0)
        : essai.moteur === "ltx-720" && dureeSon
        ? // Action parlée : le clip dure au moins toute la voix (10 s au plus)
          Math.min(10, Math.max(dureeVoulue ?? (Number(plan.duration_s) || 5), Math.ceil(dureeSon)))
        : dureeVoulue && essai.moteur !== "lipsync"
        ? dureeVoulue
        : son
        ? Math.max(0.5, Number(son.audio_fin_s) - Number(son.audio_debut_s)) || Number(plan.duration_s) || 5
        : morceau
          ? dureeMorceau(morceau)
          : Number(plan.duration_s) || 5;
      // LTX-2.3 garde visages et décor jusqu'à ~6 s ; au-delà la caméra s'emballe et les visages se perdent (essai du
      // 15/12/2026 en 10 s) : un clip LTX dure 6 s au plus, la vidéo suivante enchaîne depuis sa dernière image.
      const duree = essai.moteur === "ltx-720" ? Math.min(6, dureeBrute) : dureeBrute;
      // La vidéo sera rangée à côté des photos du projet ; notre serveur l'y dépose lui-même
      const videoPath = `${projectId}/essais/${essai.id}.mp4`;
      const notreServeur = essai.moteur !== "qualite";
      // « Visage fidèle » : photos des personnages cités, sinon la photo du plan 1 (le bon visage)
      const visages =
        essai.moteur === "fidele-480"
          ? (() => {
              const photos = fiches.photos(String(plan.image_description ?? ""));
              return photos.length ? photos : [plan.image_path];
            })()
          : [];
      const [{ data: signee, error: errSigne }, envoi, dernierePhoto, { data: liensVisages }, lienSon, lienSource, lienDepart] = await Promise.all([
        supabase.storage.from(BUCKET).createSignedUrl(depart.chemin, LIEN_TRAVAIL_S),
        notreServeur ? supabase.storage.from(BUCKET).createSignedUploadUrl(videoPath, { upsert: true }) : Promise.resolve(null),
        notreServeur ? lienDernierePhoto(supabase, projectId, essai.id) : Promise.resolve(undefined),
        visages.length ? supabase.storage.from(BUCKET).createSignedUrls(visages, LIEN_TRAVAIL_S) : Promise.resolve({ data: [] }),
        son?.audio_path ? supabase.storage.from(BUCKET).createSignedUrl(son.audio_path, LIEN_TRAVAIL_S) : Promise.resolve(null),
        source ? supabase.storage.from(BUCKET).createSignedUrl(source.chemin, LIEN_TRAVAIL_S) : Promise.resolve(null),
        departLipsync ? supabase.storage.from(BUCKET).createSignedUrl(departLipsync.chemin, LIEN_TRAVAIL_S) : Promise.resolve(null),
      ]);
      if (source && !lienSource?.data?.signedUrl) throw new Error("Clip Visage fidèle introuvable dans le stockage.");
      const modele = essai.moteur === "fidele-480" ? await videoModele(supabase, projectId, plan.id) : undefined;
      const poseUrl = modele?.url;
      // Vidéo modèle du projet découpée en clips qui s'enchaînent (création rapide) : le clip n° k en recopie la k-ième part
      const poseDebut = modele && !modele.duPlan && plan.plan_continu != null ? (Number(plan.position) - 1) * duree : 0;
      // Clip enchaîné : la photo d'origine du plan, pour que les couleurs ne dérivent pas de clip en clip
      const personnes = essai.moteur === "ltx-720" ? await photoDesPersonnes(supabase, plan) : undefined;
      const ancre = personnes ?? plan.image_path;
      // Film long : la fin d'un plan est coupée avant que quelqu'un ne tourne le dos, le plan suivant part de là
      const finDeFace =
        essai.moteur === "ltx-720" && Boolean((await supabase.from("film_parties").select("id").eq("projet_id", projectId).limit(1)).data?.length);
      // Film long : la même image sans les objets pris pendant la scène, quand elle existe (voir cheminSansObjets)
      const sansObjets =
        personnes && notreServeur && /\/photos\/depart-\d+\.jpg$/.test(personnes)
          ? (await supabase.storage.from(BUCKET).createSignedUrl(cheminSansObjets(personnes), LIEN_TRAVAIL_S)).data?.signedUrl
          : undefined;
      const ancreUrl =
        notreServeur && depart.chemin !== ancre
          ? sansObjets ?? ((await supabase.storage.from(BUCKET).createSignedUrl(ancre, LIEN_TRAVAIL_S)).data?.signedUrl ?? undefined)
          : undefined;
      const referenceUrls = (liensVisages ?? []).map((l) => l.signedUrl).filter((u): u is string => Boolean(u));
      if (errSigne || !signee) throw new Error("Photo introuvable dans le stockage.");
      if (envoi && (envoi.error || !envoi.data)) throw new Error("Impossible de préparer l'envoi de la vidéo.");
      if (son && !lienSon?.data?.signedUrl) throw new Error("Morceau de voix off introuvable dans le stockage.");
      const jobId = await lancerGeneration({
        moteur: essai.moteur,
        prompt:
          essai.moteur === "ltx-720"
            ? // L'action seule (voir prompt-ltx.ts) ; avec voix, la personne crie pendant l'action
              promptLtx(cameraCalmeLtx(depart.consigne, Math.min(6, dureeBrute)), fiches(String(plan.image_description ?? ""))) +
              (parle && !atelier ? ` ${CRIS_ACTION}` : "")
            : essai.moteur === "lipsync" && duMenuLipsync(projet?.title) && depart.consigne.length > GESTES_LONGS
              ? consigneLongue(depart.consigne, fiches(String(plan.image_description ?? "")), atelier || gestesEcrits(depart.consigne))
              : consigneVideo(
                depart.consigne,
                fiches(String(plan.image_description ?? "")),
                essai.moteur === "lipsync",
                parleAlImage(morceau, plan.voiceover_text),
                atelier || depart.consigne.includes(OBJET_TENU) || (duMenuLipsync(projet?.title) && gestesEcrits(depart.consigne)),
              ),
        imageUrl: signee.signedUrl,
        format: projet?.aspect_ratio ?? "16:9",
        duree,
        seed: Number(pris.seed),
        videoPath,
        uploadUrl: envoi?.data?.signedUrl ?? "",
        dernierePhoto,
        ancreUrl,
        garderPersonnes: Boolean(personnes && ancreUrl),
        finDeFace,
        referenceUrls,
        audioUrl: lienSon?.data?.signedUrl,
        sourceVideoUrl: lienSource?.data?.signedUrl,
        visage: quiParle((plan as { qui_parle?: string | null }).qui_parle),
        departUrl: lienDepart?.data?.signedUrl,
        poseUrl,
        poseDebut,
        avecSon: parle,
        parties,
        ...choixRapide(controle),
        garderDureeSource: essai.moteur === "lipsync" && Boolean(dureeVoulue),
        serveur,
      });
      // Le numéro du travail est noté sur l'essai, avec quelques reprises : une coupure réseau à ce moment laissait
      // l'essai « en envoi », compté en échec 3 min plus tard, alors que le PC calculait sa vidéo (plan 6 perdu)
      let gardee: { id: string }[] | null = null;
      let erreurNote: string | null = null;
      for (let reprise = 0; reprise < 4; reprise++) {
        const r = await supabase.from("takes").update({ runpod_job_id: jobId }).eq("id", essai.id).eq("status", "en_cours").select("id");
        if (!r.error) {
          gardee = r.data;
          erreurNote = null;
          break;
        }
        erreurNote = r.error.message;
        await new Promise((ok) => setTimeout(ok, 1500 * (reprise + 1)));
      }
      // Toujours pas noté : l'essai reste « en envoi » ; le suivi le retrouvera par le chemin de sa vidéo
      if (erreurNote) continue;
      // Lot arrêté pendant l'envoi : la vidéo ne doit pas tourner (et être facturée) sans personne pour la suivre
      if (gardee?.length === 0) await annulerJob(essai.moteur, jobId, serveur);
    } catch (e) {
      const erreur = e instanceof Error ? e.message : String(e);
      // PC éteint ou en train de redémarrer : l'essai reste dans la file et repart dès que le PC répond
      if (modeLocal() && pcInjoignable(erreur)) {
        await supabase.from("takes").update({ runpod_job_id: null }).eq("id", essai.id).eq("status", "en_cours").like("runpod_job_id", `${ENVOI}%`);
        return;
      }
      await echecEssai(supabase, essai, erreur.slice(0, 500));
    }
  }
}

// Les essais à suivre à chaque actualisation, les plus anciens d'abord : RunPod traite sa file dans l'ordre, ce sont
// eux qui finissent en premier. En pause, on regarde aussi les plus récents, encore dans la file de RunPod, pour les
// y reprendre.
export function aSuivre<T extends { created_at: string }>(parties: T[], nombre: number, pause: boolean) {
  const tries = [...parties].sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!pause) return tries.slice(0, nombre);
  return [...new Set([...tries.slice(0, nombre), ...tries.slice(-nombre)])];
}

// Essai resté « en envoi » : le travail est peut-être parti quand même (le numéro n'a pas pu être noté). Le journal des
// travaux le retrouve par le chemin de la vidéo ; l'essai reprend alors son numéro et sera suivi normalement.
async function retrouverEnvoi(supabase: SupabaseClient, projectId: string, essai: EssaiEnCours) {
  const { data } = await supabase
    .from("travaux_serveur")
    .select("runpod_job_id")
    .eq("details->>video", `${projectId}/essais/${essai.id}.mp4`)
    .not("runpod_job_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.runpod_job_id) return false;
  const { data: repris } = await supabase
    .from("takes")
    .update({ runpod_job_id: data.runpod_job_id })
    .eq("id", essai.id)
    .like("runpod_job_id", `${ENVOI}%`)
    .eq("status", "en_cours")
    .select("id");
  return Boolean(repris?.length);
}

// Menu « Lip-sync », vidéo où la personne prend un objet : un pas de plus. Rien à prendre (ou étape ratée) : l'essai retourne
// dans la file et la vidéo ordinaire est faite. Renvoie 1 quand la vidéo est rangée.
async function suivreObjets(supabase: SupabaseClient, projectId: string, essai: EssaiEnCours, avancements?: Record<string, { pct: number | null; etape: string | null; enFile: boolean }>) {
  const { data } = await supabase
    .from("takes")
    .select("controle, seed, audio_path, audio_debut_s, audio_fin_s, voice_clips(voix_creations(voix(langue))), scenes!takes_scene_id_fkey(image_path, motion_prompt, projects(aspect_ratio))")
    .eq("id", essai.id)
    .maybeSingle();
  if (!data) return 0;
  const plan = data.scenes as unknown as { image_path: string | null; motion_prompt: string | null; projects: { aspect_ratio: string | null } | null } | null;
  const duree = Number(data.audio_fin_s) - Number(data.audio_debut_s);
  const chemin = `${projectId}/essais/${essai.id}.mp4`;
  const langue = (data.voice_clips as unknown as { voix_creations: { voix: { langue: string | null } | null } | null } | null)?.voix_creations?.voix?.langue ?? "";
  const r =
    plan?.image_path && data.audio_path && duree > 0
      ? await avancerObjets(supabase, projectId, {
          takeId: essai.id, controle: data.controle, gestes: String(plan.motion_prompt ?? ""), photo: plan.image_path, voix: data.audio_path, langue: langue.slice(0, 2).toLowerCase(),
          format: plan.projects?.aspect_ratio ?? "16:9", duree, seed: Number(data.seed ?? 1), video: chemin,
        })
      : null;
  if (r === "attendre") {
    if (avancements) avancements[essai.id] = { ...avancementObjets(data.controle), enFile: false };
    return 0;
  }
  if (r === null) {
    // Photo ou voix illisible : noté, pour que l'essai ne revienne pas ici sans fin
    if (!plan?.image_path || !data.audio_path || !(duree > 0))
      await supabase.from("takes").update({ controle: { ...((data.controle ?? {}) as object), objets: { v: 0, etape: "rate", debut: Date.now(), erreur: "photo ou voix introuvable." } } }).eq("id", essai.id);
    await supabase.from("takes").update({ runpod_job_id: null }).eq("id", essai.id).eq("runpod_job_id", OBJETS).eq("status", "en_cours");
    return 0;
  }
  await supabase.from("takes").update({ status: "terminee", video_path: chemin, finished_at: new Date().toISOString() }).eq("id", essai.id).eq("status", "en_cours");
  if (!essai.sceneValidee) await supabase.from("scenes").update({ status: "a_valider" }).eq("id", essai.scene_id);
  return 1;
}

// Menu « Animation & Voix » : un pas de plus (texte, clips Wan, bouche). Renvoie 1 quand la vidéo est rangée ou en échec.
async function suivreAnimation(supabase: SupabaseClient, projectId: string, essai: EssaiEnCours, avancements?: Record<string, { pct: number | null; etape: string | null; enFile: boolean }>) {
  const { data } = await supabase.from("takes").select("controle").eq("id", essai.id).maybeSingle();
  if (!data) return 0;
  const chemin = `${projectId}/essais/${essai.id}.mp4`;
  try {
    if ((await avancerAnimation(supabase, projectId, { takeId: essai.id, controle: data.controle, video: chemin })) === "attendre") {
      if (avancements) avancements[essai.id] = avancementAnimation(data.controle);
      return 0;
    }
  } catch (x) {
    await arreterAnimation(data.controle);
    await echecEssai(supabase, essai, x instanceof Error ? x.message : String(x));
    return 1;
  }
  await supabase.from("takes").update({ status: "terminee", video_path: chemin, finished_at: new Date().toISOString() }).eq("id", essai.id).eq("status", "en_cours");
  await supabase.from("scenes").update({ status: "a_valider" }).eq("id", essai.scene_id);
  return 1;
}

// Menu « Action & Combat Studio » : un pas de plus (textes, image, séquences, montage). Renvoie 1 quand la vidéo est rangée ou en échec.
async function suivreCombat(supabase: SupabaseClient, projectId: string, essai: EssaiEnCours, avancements?: Record<string, { pct: number | null; etape: string | null; enFile: boolean }>) {
  const { data } = await supabase.from("takes").select("controle").eq("id", essai.id).maybeSingle();
  if (!data) return 0;
  const chemin = `${projectId}/essais/${essai.id}.mp4`;
  try {
    if ((await avancerCombat(supabase, projectId, { takeId: essai.id, controle: data.controle, video: chemin })) === "attendre") {
      if (avancements) avancements[essai.id] = avancementCombat(data.controle);
      return 0;
    }
  } catch (x) {
    await arreterCombat(data.controle);
    await echecEssai(supabase, essai, x instanceof Error ? x.message : String(x));
    return 1;
  }
  await supabase.from("takes").update({ status: "terminee", video_path: chemin, finished_at: new Date().toISOString() }).eq("id", essai.id).eq("status", "en_cours");
  await supabase.from("scenes").update({ status: "a_valider" }).eq("id", essai.scene_id);
  return 1;
}

// Menu « Clip musical » : un pas de plus (chanson, textes, images, plans, montage). Renvoie 1 quand la vidéo est rangée ou en échec.
async function suivreClip(supabase: SupabaseClient, projectId: string, essai: EssaiEnCours, avancements?: Record<string, { pct: number | null; etape: string | null; enFile: boolean }>) {
  const { data } = await supabase.from("takes").select("controle").eq("id", essai.id).maybeSingle();
  if (!data) return 0;
  const chemin = `${projectId}/essais/${essai.id}.mp4`;
  try {
    if ((await avancerClip(supabase, projectId, { takeId: essai.id, controle: data.controle, video: chemin })) === "attendre") {
      if (avancements) avancements[essai.id] = avancementClip(data.controle);
      return 0;
    }
  } catch (x) {
    await arreterClip(data.controle);
    await echecEssai(supabase, essai, x instanceof Error ? x.message : String(x));
    return 1;
  }
  await supabase.from("takes").update({ status: "terminee", video_path: chemin, finished_at: new Date().toISOString() }).eq("id", essai.id).eq("status", "en_cours");
  await supabase.from("scenes").update({ status: "a_valider" }).eq("id", essai.scene_id);
  return 1;
}

// Menu « Omni Reference » : un pas de plus (images lues, scènes, images de départ, contrôle, vidéos, montage). Renvoie 1 quand la vidéo est rangée ou en échec.
async function suivreOmni(supabase: SupabaseClient, projectId: string, essai: EssaiEnCours, avancements?: Record<string, { pct: number | null; etape: string | null; enFile: boolean }>) {
  const { data } = await supabase.from("takes").select("controle").eq("id", essai.id).maybeSingle();
  if (!data) return 0;
  const chemin = `${projectId}/essais/${essai.id}.mp4`;
  try {
    if ((await avancerOmni(supabase, projectId, { takeId: essai.id, controle: data.controle, video: chemin })) === "attendre") {
      if (avancements) avancements[essai.id] = avancementOmni(data.controle);
      return 0;
    }
  } catch (x) {
    await arreterOmni(data.controle);
    await echecEssai(supabase, essai, x instanceof Error ? x.message : String(x));
    return 1;
  }
  await supabase.from("takes").update({ status: "terminee", video_path: chemin, finished_at: new Date().toISOString() }).eq("id", essai.id).eq("status", "en_cours");
  await supabase.from("scenes").update({ status: "a_valider" }).eq("id", essai.scene_id);
  return 1;
}

// Envoie les essais en attente, demande à RunPod où en sont les autres et range les vidéos terminées.
// « envoyer » est faux pendant l'affichage de la page (déjà beaucoup d'appels) : l'envoi se fait par l'actualisation.
// En pause (ou serveur arrêté), rien ne part et les vidéos pas encore commencées reviennent dans la file.
// Renvoie le nombre d'essais encore en cours.
export async function suivreEssais(
  supabase: SupabaseClient,
  projectId: string,
  essais: EssaiEnCours[],
  envoyer = true,
  etatLu?: EtatFile,
  // Rempli au passage : où en est le calcul de chaque essai suivi (anneau de pourcentage des plans)
  avancements?: Record<string, { pct: number | null; etape: string | null; enFile: boolean }>,
) {
  if (essais.length === 0) return 0;
  const etat = etatLu ?? (await lireEtatFile(supabase, projectId));
  const age = (e: EssaiEnCours) => attente(etat, e.created_at, e.scene_id);
  const bloque = (e: EssaiEnCours) =>
    etat.enPause || etat.plansEnPause.includes(e.scene_id) || (etat.serveurArrete && e.moteur !== "qualite");
  const serveurDe = (e: EssaiEnCours) => serveurDuMoteur(e.moteur, etat);
  let finis = 0;

  // Coupé pendant l'envoi ou jamais envoyé (page fermée) : en échec, pour être relancé. En pause, l'attente est voulue.
  const perdus = essais.filter(
    (e) =>
      (estEnvoi(e.runpod_job_id) && depuisEnvoi(e.runpod_job_id, age(e)) > ENVOI_MAX_MS) ||
      (!e.runpod_job_id && !bloque(e) && age(e) > ATTENTE_MAX_MS),
  );
  for (const e of perdus) {
    if (estEnvoi(e.runpod_job_id) && (await retrouverEnvoi(supabase, projectId, e))) continue;
    // Coupure pendant l'envoi : il retourne dans la file au lieu de passer en échec
    if (modeLocal() && e.runpod_job_id && age(e) <= ATTENTE_MAX_MS) {
      await supabase.from("takes").update({ runpod_job_id: null }).eq("id", e.id).eq("runpod_job_id", e.runpod_job_id).eq("status", "en_cours");
      continue;
    }
    await echecEssai(supabase, e, e.runpod_job_id ? "Le lancement a été interrompu. Relancez ce plan." : "Vidéo jamais envoyée (page fermée). Relancez ce plan.");
    finis++;
  }
  if (envoyer)
    await envoyerEssais(
      supabase,
      projectId,
      essais.filter((e) => !e.runpod_job_id && !bloque(e) && age(e) <= ATTENTE_MAX_MS).sort((a, b) => a.created_at.localeCompare(b.created_at)),
      etat,
    );

  for (const e of essais.filter((e) => estObjets(e.runpod_job_id) && !bloque(e)).slice(0, 2)) finis += await suivreObjets(supabase, projectId, e, avancements).catch(() => 0);

  for (const e of essais.filter((e) => estAnimation(e.runpod_job_id) && !bloque(e)).slice(0, 2)) finis += await suivreAnimation(supabase, projectId, e, avancements).catch(() => 0);

  for (const e of essais.filter((e) => estCombatStudio(e.runpod_job_id) && !bloque(e)).slice(0, 2)) finis += await suivreCombat(supabase, projectId, e, avancements).catch(() => 0);

  for (const e of essais.filter((e) => estClipMusical(e.runpod_job_id) && !bloque(e)).slice(0, 2)) finis += await suivreClip(supabase, projectId, e, avancements).catch(() => 0);
  for (const e of essais.filter((e) => estOmni(e.runpod_job_id) && !bloque(e)).slice(0, 2)) finis += await suivreOmni(supabase, projectId, e, avancements).catch(() => 0);

  // Remet un essai dans notre file (sans numéro RunPod), s'il n'a pas changé entre-temps
  const remettreEnFile = (essai: EssaiEnCours) =>
    supabase.from("takes").update({ runpod_job_id: null }).eq("id", essai.id).eq("runpod_job_id", essai.runpod_job_id!).eq("status", "en_cours");

  const parties = aSuivre(
    essais.filter((e) => estTravail(e.runpod_job_id)),
    SUIVIS_PAR_APPEL,
    essais.some(bloque),
  );
  const resultats = await Promise.all(
    parties.map(async (essai) => {
      let statut;
      try {
        statut = await lireStatut(essai.moteur, essai.runpod_job_id!, serveurDe(essai));
      } catch {
        return 0;
      }
      if (statut.etat === "en_cours") {
        if (avancements) avancements[essai.id] = { pct: statut.pct ?? null, etape: statut.etape ?? null, enFile: statut.enFile };
        // En pause : pas encore commencé chez RunPod, on le reprend pour qu'il ne parte pas
        if (statut.enFile && bloque(essai)) {
          await annulerJob(essai.moteur, essai.runpod_job_id!, serveurDe(essai));
          await remettreEnFile(essai);
        }
        return 0;
      }

      if (statut.etat === "echouee") {
        // Annulé par la pause ou l'arrêt du serveur : il repartira à la reprise
        if (statut.annulee && bloque(essai)) {
          await remettreEnFile(essai);
          return 0;
        }
        // Longue coupure : le même essai est renvoyé avec des liens neufs
        if (aRenvoyer(statut.erreur)) {
          await remettreEnFile(essai);
          return 0;
        }
        // LTX raté (carte pleine, erreur du modèle…) : le même clip repart tout seul avec Wan, sans rien demander
        if (essai.moteur === "ltx-720") {
          const { data: repris } = await supabase
            .from("takes")
            // Wan ne mêle pas de voix : le clip redevient muet, la voix passe alors par le montage
            .update({ moteur: "eco-720", resolution: "720p", runpod_job_id: null, video_muette: true, error: `LTX : ${statut.erreur}`.slice(0, 500) })
            .eq("id", essai.id)
            .eq("runpod_job_id", essai.runpod_job_id!)
            .eq("status", "en_cours")
            .select("id");
          if (repris?.length) return 0;
        }
        await echecEssai(supabase, essai, statut.erreur);
        return 1;
      }
      const chemin = `${projectId}/essais/${essai.id}.mp4`;
      if (statut.videoPath) {
        // Notre serveur a déjà déposé la vidéo : on vérifie seulement que c'est bien le chemin prévu
        if (statut.videoPath !== chemin) return 0;
      } else if (statut.videoUrl) {
        const video = await fetch(statut.videoUrl);
        if (!video.ok) return 0;
        const { error } = await supabase.storage
          .from(BUCKET)
          .upload(chemin, await video.arrayBuffer(), { contentType: "video/mp4", upsert: true });
        if (error) return 0;
      } else return 0;
      // La personne devait prendre un objet, et n'a pas pu : la vidéo ordinaire est donnée, avec la raison
      const objet = essai.moteur === "lipsync" && modeLocal() ? erreurObjets((await supabase.from("takes").select("controle").eq("id", essai.id).maybeSingle()).data?.controle) : null;
      const fin = {
        status: "terminee",
        ...(objet ? { error: `L'objet n'a pas pu être pris : ${objet}`.slice(0, 500) } : {}),
        video_path: chemin,
        gpu_seconds: statut.secondes,
        ...(statut.coutUsd !== null ? { cost_usd: statut.coutUsd } : {}),
        finished_at: new Date().toISOString(),
      };
      const garder = (champs: Record<string, unknown>) =>
        supabase.from("takes").update(champs).eq("id", essai.id).eq("status", "en_cours");
      // Dernière image gardée pour le clip suivant ; sans la migration 0016, la vidéo seule
      const enregistre = statut.dernierePhoto?.startsWith(`${projectId}/essais/`)
        ? await garder({ ...fin, last_frame_path: statut.dernierePhoto })
        : null;
      if (!enregistre || enregistre.error) await garder(fin);
      if (!essai.sceneValidee) await supabase.from("scenes").update({ status: "a_valider" }).eq("id", essai.scene_id);
      return 1;
    }),
  );
  return essais.length - finis - resultats.reduce<number>((n, r) => n + r, 0);
}

// « Arrêter le lot » : annule chez RunPod les vidéos parties et retire de la file celles qui attendaient
// (rien n'est facturé). Les vidéos déjà terminées restent. Renvoie le nombre arrêté et ceux à arrêter au clic suivant.
export async function arreterEssais(supabase: SupabaseClient, projectId: string, sceneId?: string) {
  let requete = supabase
    .from("takes")
    .select("id, scene_id, runpod_job_id, moteur, controle, scenes!takes_scene_id_fkey!inner(project_id, status)")
    .eq("status", "en_cours")
    .eq("scenes.project_id", projectId);
  // « Annuler » d'un plan : seulement ses vidéos
  if (sceneId) requete = requete.eq("scene_id", sceneId);
  const [{ data }, etat] = await Promise.all([
    requete,
    lireEtatFile(supabase, projectId),
  ]);
  const essais = data ?? [];
  const parties = essais.filter((e) => estTravail(e.runpod_job_id));
  const annulees = parties.slice(0, ANNULATIONS_PAR_APPEL);
  const restants = parties.slice(ANNULATIONS_PAR_APPEL).map((e) => e.id);
  await Promise.all(
    annulees.map((e) =>
      annulerJob(e.moteur as Moteur, e.runpod_job_id!, serveurDuMoteur(e.moteur, etat)),
    ),
  );
  const arretes = essais.filter((e) => !restants.includes(e.id));
  if (arretes.length === 0) return { arretes: 0, restants: restants.length };
  await supabase
    .from("takes")
    .update({ status: "annulee", cost_usd: 0, error: ARRETE_A_LA_DEMANDE, finished_at: new Date().toISOString() })
    .in(
      "id",
      arretes.map((e) => e.id),
    )
    .eq("status", "en_cours");

  await Promise.all(arretes.flatMap((e) => [arreterObjets(e.controle), arreterAnimation(e.controle), arreterCombat(e.controle), arreterClip(e.controle), arreterOmni(e.controle)]));

  // Les plans reviennent « à valider » s'ils ont déjà une vidéo réussie, sinon « brouillon »
  const encore = new Set(essais.filter((e) => restants.includes(e.id)).map((e) => e.scene_id));
  const plans = [...new Set(arretes.map((e) => e.scene_id))].filter((id) => !encore.has(id));
  if (plans.length > 0) {
    const { data: reussis } = await supabase.from("takes").select("scene_id").in("scene_id", plans).eq("status", "terminee");
    const avecVideo = new Set((reussis ?? []).map((t) => t.scene_id));
    await Promise.all(
      [
        { status: "a_valider", ids: plans.filter((id) => avecVideo.has(id)) },
        { status: "brouillon", ids: plans.filter((id) => !avecVideo.has(id)) },
      ]
        .filter((g) => g.ids.length > 0)
        .map((g) => supabase.from("scenes").update({ status: g.status }).in("id", g.ids).eq("status", "en_generation")),
    );
  }
  return { arretes: arretes.length, restants: restants.length };
}

// « gauche » / « droite » : la personne qui parle quand la photo du plan en montre plusieurs ; sinon null
export const quiParle = (v: string | null | undefined): "gauche" | "droite" | null => (v === "gauche" || v === "droite" ? v : null);

async function departDuPlanPrecedent(supabase: SupabaseClient, plan: LignePlan) {
  const { data: prec } = await supabase
    .from("scenes")
    .select("validated_take_id, takes!takes_scene_id_fkey(id, moteur, status, video_path, created_at, last_frame_path)")
    .eq("project_id", plan.project_id)
    .lt("position", plan.position)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!prec) return null;
  return departDuLipsync((prec.takes ?? []) as Parameters<typeof departDuLipsync>[0], prec.validated_take_id);
}
