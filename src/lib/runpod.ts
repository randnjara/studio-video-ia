import { estCombat } from "@/lib/combat";
import { vitesseLtx } from "@/lib/prompt-ltx";
import { mouvementFort } from "@/lib/risques";
import "server-only";
import { cache } from "react";
import { getClient } from "@/lib/session";
import {
  SERVEURS_LOCAUX,
  TRAVAIL_RUNPOD_OUBLIE,
  baseServeur,
  jetonServeur,
  modeLocal,
  prixSeconde,
  prixSecondeLocal,
  travailRunPodOublie,
} from "@/lib/gpu-local";
import { LIBELLES_TYPES, lireEtatRunPod, projetDuTravail, typeDuTravail } from "@/lib/travaux-etapes";

// Deux façons de générer une vidéo avec le modèle Wan 2.2 (image → vidéo) :
// - « qualite » : le service tout prêt de RunPod (Public Endpoint), 720p, environ 0,30 $ le clip de 5 s ;
// - « eco-480 » / « eco-720 » : notre propre serveur RunPod (dossier worker/), même modèle en version
//   rapide (4 étapes), facturé à la seconde de GPU. Disponible dès que le serveur est créé
//   (bouton dans « Équipe », identifiant gardé dans la table reglages) ;
// - « fidele-480 » : Wan 2.2 VACE sur un serveur à part. Il part de la même photo de départ (la dernière image du clip
//   précédent) et regarde en plus la photo du personnage pendant tout le clip : le visage ne dérive plus d'un clip
//   enchaîné à l'autre (MAMAN 2). Disponible dès que ce serveur est créé ;
// - « lipsync » : InfiniteTalk (Wan 2.1 image → vidéo + son) sur un serveur à part (dossier worker-lipsync/). Il reçoit la
//   photo de départ et le morceau de voix off du plan : la bouche suit exactement la voix. La vidéo sort muette (25 images/s,
//   autant d'images que la voix en demande) ; au montage, la voix off d'origine reste sur sa propre piste.
const PUBLIC = "https://api.runpod.ai/v2/wan-2-2-i2v-720";

// - « ltx-720 » : LTX-2.3 (Lightricks) sur le PC seulement, ajouté à côté de Wan pour l'action : 24 images/s faites d'un coup
//   (pas d'images inventées entre deux) et le son du clip (coups, pas, souffle, décor).
export type Moteur = "qualite" | "eco-480" | "eco-720" | "fidele-480" | "lipsync" | "ltx-720";

// Prix estimés d'un clip de 5 s, comptés tout de suite pour que le plafond du mois bloque à temps.
// Pour notre serveur, le coût réel est recalculé ensuite à partir du temps de GPU.
// Serveur local (GPU_LOCAL_URL) : électricité seulement, d'après un temps de calcul prudent par clip de 5 s sur la carte du PC.
const local5s = (secondes: number) => Math.round(secondes * prixSecondeLocal() * 10000) / 10000;
const LOCAL = modeLocal();
export const MOTEURS: Record<Moteur, { libelle: string; prix5s: number }> = {
  "eco-480": { libelle: "Économique 480p", prix5s: LOCAL ? local5s(180) : 0.05 },
  "eco-720": { libelle: "Économique 720p", prix5s: LOCAL ? local5s(420) : 0.12 },
  "fidele-480": { libelle: "Visage fidèle 480p", prix5s: LOCAL ? local5s(300) : 0.08 },
  lipsync: { libelle: "Vidéo qui parle (lip-sync)", prix5s: LOCAL ? local5s(600) : 0.12 },
  "ltx-720": { libelle: "Action + son 1080p", prix5s: local5s(200) },
  qualite: { libelle: "Qualité max 720p", prix5s: 0.3 },
};

export const PRIX_ESTIME_5S_USD = MOTEURS.qualite.prix5s;

// Prix d'une seconde de GPU sur notre serveur (80 Go, A100 par défaut), à ajuster si on change de carte
// Tarif d'une H100 80 Go (la plus chère des cartes autorisées) : l'estimation par clip reste prudente
// En mode local : électricité du PC (GPU_LOCAL_PRIX_SECONDE, src/lib/gpu-local.ts)
const PRIX_SECONDE_GPU = prixSeconde(Number(process.env.RUNPOD_PRIX_SECONDE ?? 0.00116));

export const CLE_ENDPOINT = "runpod_endpoint_id";
export const CLE_VOLUME = "runpod_volume";
// Serveur dédié aux photos de départ (Qwen-Image-Edit en cache). Sans lui, les photos passent par le serveur vidéo.
export const CLE_ENDPOINT_PHOTO = "runpod_endpoint_photo";

// Identifiant de notre serveur RunPod (lu une fois par affichage)
// En mode local, les serveurs sont toujours ceux de la passerelle : les identifiants RunPod restent dans reglages, prêts
// pour le retour à RunPod (retirer GPU_LOCAL_URL).
export const endpointEco = cache(async (): Promise<string | null> => {
  if (modeLocal()) return SERVEURS_LOCAUX.video;
  if (process.env.RUNPOD_ENDPOINT_ID) return process.env.RUNPOD_ENDPOINT_ID;
  const supabase = await getClient();
  const { data } = await supabase.from("reglages").select("valeur").eq("cle", CLE_ENDPOINT).maybeSingle();
  return data?.valeur || null;
});

// Serveur du studio voix (dossier worker-voix/), sur une petite carte graphique
export const CLE_ENDPOINT_VOIX = "runpod_endpoint_voix";
export const endpointVoix = cache(async (): Promise<string | null> => {
  if (modeLocal()) return SERVEURS_LOCAUX.voix;
  const supabase = await getClient();
  const { data } = await supabase.from("reglages").select("valeur").eq("cle", CLE_ENDPOINT_VOIX).maybeSingle();
  return data?.valeur || null;
});

// Serveur Wan 2.2 VACE (moteur « fidele-480 »), avec son modèle dans le cache de RunPod
export const CLE_ENDPOINT_VACE = "runpod_endpoint_vace";
export const endpointVace = cache(async (): Promise<string | null> => {
  if (modeLocal()) return SERVEURS_LOCAUX.vace;
  const supabase = await getClient();
  const { data } = await supabase.from("reglages").select("valeur").eq("cle", CLE_ENDPOINT_VACE).maybeSingle();
  return data?.valeur || null;
});

// Serveur lip-sync (InfiniteTalk), dossier worker-lipsync/ : moteur « lipsync »
export const CLE_ENDPOINT_LIPSYNC = "runpod_endpoint_lipsync";
export const endpointLipsync = cache(async (): Promise<string | null> => {
  if (modeLocal()) return SERVEURS_LOCAUX.lipsync;
  const supabase = await getClient();
  const { data } = await supabase.from("reglages").select("valeur").eq("cle", CLE_ENDPOINT_LIPSYNC).maybeSingle();
  return data?.valeur || null;
});

// Serveur à utiliser pour un moteur (aucun pour le service tout prêt)
export async function endpointDuMoteur(moteur: Moteur): Promise<string | null> {
  if (moteur === "qualite") return null;
  if (moteur === "fidele-480") return endpointVace();
  if (moteur === "lipsync") return endpointLipsync();
  if (moteur === "ltx-720") return modeLocal() ? SERVEURS_LOCAUX.ltx : null;
  return endpointEco();
}

export const endpointPhoto = cache(async (): Promise<string | null> => {
  if (modeLocal()) return SERVEURS_LOCAUX.photo;
  const supabase = await getClient();
  const { data } = await supabase.from("reglages").select("valeur").eq("cle", CLE_ENDPOINT_PHOTO).maybeSingle();
  return data?.valeur || (await endpointEco());
});

export async function moteursDisponibles(): Promise<Moteur[]> {
  const [eco, vace, lipsync] = await Promise.all([endpointEco(), endpointVace(), endpointLipsync()]);
  // Le service tout prêt (« qualite ») est chez RunPod : absent en mode local
  const tous: Moteur[] = modeLocal() ? ["eco-480", "eco-720"] : eco ? ["eco-480", "eco-720", "qualite"] : ["qualite"];
  // Visage fidèle en premier : c'est le choix par défaut du menu, le visage ne dérive plus d'un clip à l'autre.
  // Le lip-sync vient en dernier : il ne part que pour les plans qui ont leur morceau de voix off.
  // LTX (PC seulement) après Wan : jamais choisi par défaut, seulement quand on le demande
  return [
    ...(vace ? (["fidele-480"] as Moteur[]) : []),
    ...tous,
    ...(modeLocal() ? (["ltx-720"] as Moteur[]) : []),
    ...(lipsync ? (["lipsync"] as Moteur[]) : []),
  ];
}

export async function moteurParDefaut(): Promise<Moteur> {
  return (await moteursDisponibles())[0];
}

export function estMoteur(valeur: unknown): valeur is Moteur {
  return typeof valeur === "string" && valeur in MOTEURS;
}

const TAILLES: Record<string, string> = {
  "16:9": "1280*720",
  "9:16": "720*1280",
  "1:1": "960*960",
};

// Le modèle comprend surtout l'anglais
// Plans d'action : le mouvement vif est voulu ; ce qui rate, ce sont les membres qui disparaissent ou se mélangent
export const PROMPT_NEGATIF_ACTION =
  "blurry, distorted, text, watermark, deformed face, deformed hands, extra fingers, extra limbs, missing limbs, disappearing arms, disappearing legs, merged bodies, fused bodies, limbs passing through bodies, floating, frozen pose, static frame, slow motion, morphing face, changing clothes, flickering, low quality, ghosting, double exposure, afterimages, smeared limbs, washed out colors, person changing into another person, changing gender";

export const PROMPT_NEGATIF =
  "blurry, distorted, text, watermark, deformed face, deformed hands, extra fingers, static frame, oversaturated, low quality, morphing face, shifting facial features, changing hair colour, younger face, flickering, jitter, sudden movements, fast hand movements, motion blur, blurry hands";

// Vidéos qui parlent (pub du 16/12) : chaque plan part de la dernière image du précédent, et la caméra s'avançait un peu à
// chaque plan : la tête montait jusqu'à sortir du cadre. Cadre fixe, tête entière avec de l'air au-dessus.
export const CADRE_PAROLE =
  "Locked-off static camera with the exact same framing from the first to the last frame: no zoom in, no push in, no tilt. The whole head and hair always stay fully inside the frame, with clear space above the head.";
const NEGATIF_PAROLE = `${PROMPT_NEGATIF}, head cut off, cropped head, top of the head out of frame, forehead cut by the frame edge, camera zoom in, camera push in, camera tilting down`;

// Limites données à RunPod avec chaque travail, qui s'appliquent même si personne n'a la page ouverte :
// « executionTimeout » coupe un calcul commencé qui ne finit pas, « ttl » abandonne un travail resté trop longtemps
// chez RunPod (file comprise). Une vidéo d'un lot peut attendre son tour longtemps, d'où un ttl large.
const POLICE_PHOTO = { executionTimeout: 10 * 60 * 1000, ttl: 30 * 60 * 1000 };
const POLICE_VIDEO = { executionTimeout: 20 * 60 * 1000, ttl: 3 * 60 * 60 * 1000 };
// Le PC du studio calcule moins vite qu'une carte RunPod (un lip-sync de 10 s : environ 20 min, chargement du modèle en
// plus) et ne coûte rien à l'heure : on lui laisse 2 h avant de couper un calcul
const POLICE_VIDEO_LOCAL = { executionTimeout: 2 * 60 * 60 * 1000, ttl: 12 * 60 * 60 * 1000 };

// Jeton des appels de travaux (/run, /status…) : celui de la passerelle locale en mode local, sinon la clé RunPod
export function cle() {
  return jetonServeur();
}

// Clé de l'API de gestion de RunPod (création de serveurs, facturation) : jamais utilisée en mode local
export function cleRunPod() {
  const k = process.env.RUNPOD_API_KEY;
  if (!k) throw new Error("La clé RunPod n'est pas encore configurée (RUNPOD_API_KEY dans Cloudflare).");
  return k;
}

// « photo » : notre serveur des photos de départ ; « voix » : celui du studio voix
type Cible = Moteur | "photo" | "voix";

// « serveur » : identifiant déjà lu, pour ne pas relire la base à chaque appel (Cloudflare limite le nombre
// d'appels extérieurs par requête)
async function base(moteur: Cible, serveur?: string) {
  if (moteur === "qualite") {
    if (modeLocal()) throw new Error("« Qualité max » est un service de RunPod : choisissez un autre moteur avec le serveur local.");
    return PUBLIC;
  }
  const id =
    serveur ??
    (moteur === "photo" ? await endpointPhoto() : moteur === "voix" ? await endpointVoix() : await endpointDuMoteur(moteur));
  if (!id) throw new Error(serveurManquant(moteur));
  return baseServeur(id);
}

export function serveurManquant(moteur: string) {
  if (moteur === "voix") return "Le serveur voix n'est pas encore créé (voir « Équipe »).";
  if (moteur === "fidele-480") return "Le serveur « Visage fidèle » n'est pas encore créé (voir « Équipe »).";
  if (moteur === "lipsync") return "Le serveur lip-sync n'est pas encore créé (voir « Équipe »).";
  return "Le serveur local n'est pas prêt (voir « Équipe »).";
}

async function appel(moteur: Cible, chemin: string, init?: RequestInit, serveur?: string, dejaRelance = false) {
  const url = await base(moteur, serveur);
  const res = await fetch(`${url}${chemin}`, {
    ...init,
    headers: { Authorization: `Bearer ${cle()}`, "Content-Type": "application/json" },
  });
  const texte = await res.text();
  // Serveur mis à 0 machine en dehors du studio (console RunPod, ancien arrêt) alors que le studio le croit allumé :
  // on lui rend 2 machines et on renvoie une fois, au lieu d'un échec « Endpoint is paused »
  if (res.status === 409 && /paused/i.test(texte) && chemin === "/run" && moteur !== "qualite" && !dejaRelance && !modeLocal()) {
    await rallumer(url.split("/").pop()!);
    return appel(moteur, chemin, init, serveur, true);
  }
  if (!res.ok) throw new Error(`${modeLocal() ? "Le serveur local" : "RunPod"} a répondu ${res.status} : ${texte.slice(0, 200)}`);
  const data = JSON.parse(texte);
  // Historique : chaque travail envoyé, chaque nouvelle du serveur et chaque annulation sont notés (sans jamais bloquer)
  await noterAuJournal(moteur, chemin, init, url.split("/").pop()!, data).catch(() => undefined);
  return data;
}

// Suivi des travaux serveur (table travaux_serveur, migration 0020) : un appel à la base par envoi et par suivi.
// Sans la migration, rien n'est noté et tout fonctionne comme avant.
async function noterAuJournal(moteur: Cible, chemin: string, init: RequestInit | undefined, serveur: string, data: Record<string, unknown>) {
  const supabase = await getClient();
  if (chemin === "/run") {
    const corps = JSON.parse(String(init?.body ?? "{}")) as { input?: Record<string, unknown> };
    const input = corps.input ?? {};
    const type = typeDuTravail(moteur, input);
    await supabase.rpc("ouvrir_travail", {
      p_project: projetDuTravail(input),
      p_type: type,
      p_serveur: serveur,
      p_job: String(data.id),
      p_message: LIBELLES_TYPES[type] ?? type,
      // « video » : chemin de la vidéo (contient le numéro de l'essai), pour retrouver le travail si l'essai n'a pas pu
      // noter son numéro (coupure réseau juste après l'envoi : voir retrouverEnvoi dans production.ts)
      p_details: {
        moteur,
        mode: input.mode ?? input.moteur ?? null,
        resolution: input.resolution ?? null,
        duree: input.duration ?? null,
        video: input.video_path ?? null,
      },
    });
    return;
  }
  const job = chemin.match(/^\/(status|cancel)\/(.+)$/);
  if (!job) return;
  const id = decodeURIComponent(job[2]);
  const n = job[1] === "cancel" ? { etape: "annule" as const, message: "Annulé depuis le studio", progression: null } : lireEtatRunPod(data);
  const sortie = data.output as { cost?: unknown } | undefined;
  const secondes = "secondes" in n ? (n.secondes ?? null) : null;
  const cout =
    moteur === "qualite"
      ? Number.isFinite(Number(sortie?.cost)) ? Number(sortie?.cost) : null
      : secondes !== null ? Math.round(secondes * (moteur === "voix" ? PRIX_SECONDE_VOIX : PRIX_SECONDE_GPU) * 10000) / 10000 : null;
  await supabase.rpc("noter_travail", {
    p_job: id,
    p_etape: n.etape,
    p_message: n.message,
    p_progression: n.progression,
    p_erreur: "erreur" in n ? (n.erreur ?? null) : null,
    p_erreur_detail: "erreurDetail" in n ? (n.erreurDetail ?? null) : null,
    p_cout: n.etape === "termine" ? cout : null,
    p_secondes: secondes,
  });
}

async function rallumer(id: string) {
  // Le PC n'a pas de nombre de machines à remettre
  if (modeLocal()) return;
  const supabase = await getClient();
  const { data } = await supabase.from("reglages").select("valeur").eq("cle", "runpod_arret").maybeSingle();
  if (data?.valeur && JSON.parse(data.valeur)?.arrete)
    throw new Error("Le serveur est arrêté : cliquez sur « Redémarrer le serveur » avant d'envoyer.");
  const res = await fetch(`https://rest.runpod.io/v1/endpoints/${id}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${cleRunPod()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ workersMax: 2 }),
  });
  if (!res.ok) throw new Error(`RunPod (rallumage du serveur) : ${res.status} ${(await res.text()).slice(0, 200)}`);
}

// Finitions faites par notre serveur sur la même carte, juste après le clip (worker/amelioration.py) : couleurs gardées
// sur celles de la première image (la dérive ne passe plus au clip suivant), RIFE 16 → 32 images/s, Real-ESRGAN.
// En 720p, pas d'agrandissement (le clip passerait en 1440p, lourd et lent) ; en 480p, le clip sort en 960p.
// « 1080p » (Création rapide) : le clip 720p est agrandi ×1,5 par Real-ESRGAN.
const finitionsDe = (moteur: Moteur, finale?: "1080p", resolution?: Resolution) => ({
  couleurs: 0.5,
  fluidite: true,
  // Visages restaurés (GFPGAN, worker/visages.py) : 60 % restauré, 40 % du clip, pour garder la ressemblance
  visages: 0.6,
  nettete:
    resolution && resolution !== "480p"
      ? // Résolution choisie dans « Plans » : la vidéo sort à cette hauteur (720 ou 1080 lignes)
        moteur === "eco-720"
        ? resolution === "1080p"
          ? 1.5
          : 0
        : resolution === "1080p"
          ? 2.25
          : 1.5
      : moteur === "eco-720"
        ? finale === "1080p"
          ? 1.5
          : 0
        : 2,
});

// Au-delà de 5 s, un clip calculé directement en 720p ne tient pas dans les 48 Go de la carte (« CUDA out of memory »,
// essayé à 10 s : même en découpant les calculs, il faudrait sortir un expert de la carte et le calcul devient très lent).
// Ces clips sont faits en 480p puis agrandis par Real-ESRGAN : même durée, sortie en 720p ou 1080p, bien plus rapide.
export const tropLong720 = (duree: number) => duree > 5.5;

// Résolution de sortie choisie par l'utilisateur (page Plans, Création rapide)
export type Resolution = "480p" | "720p" | "1080p";
export const estResolution = (v: unknown): v is Resolution => v === "480p" || v === "720p" || v === "1080p";

export async function lancerGeneration(p: {
  moteur: Moteur;
  prompt: string;
  imageUrl: string;
  format: string;
  duree: number;
  seed: number;
  // Notre serveur dépose lui-même la vidéo dans le stockage, à ce chemin, grâce à ce lien d'envoi
  videoPath: string;
  uploadUrl: string;
  // Plan continu : notre serveur dépose aussi la dernière image du clip, photo de départ du clip suivant
  dernierePhoto?: { chemin: string; uploadUrl: string };
  // Clip enchaîné (départ = dernière image du clip d'avant) : photo d'origine du plan, sur laquelle les couleurs sont calées
  ancreUrl?: string;
  finDeFace?: boolean; // LTX, film long : le clip est coupé avant qu'une personne ne tourne le dos
  garderPersonnes?: boolean; // LTX : ancreUrl montre les mêmes personnes, rappelée pendant tout le clip
  // « Visage fidèle » : photos des personnages cités, regardées pendant tout le clip
  referenceUrls?: string[];
  // Lip-sync : le morceau de voix off (WAV 16 kHz mono) qui guide la bouche ; « duree » est alors sa durée exacte
  audioUrl?: string;
  // Lip-sync sur un clip « Visage fidèle » : le clip à doubler (sinon le lip-sync part de la photo)
  sourceVideoUrl?: string;
  // Plusieurs personnes à l'image : celle qui parle (le lip-sync ne fait bouger que sa bouche)
  visage?: "gauche" | "droite" | null;
  // Lip-sync doublé sur VACE : dernière image du lip-sync du plan précédent, où ce plan doit commencer
  departUrl?: string;
  // Contrôle du mouvement (« Visage fidèle ») : vidéo modèle dont les gestes sont recopiés (squelettes DWPose)
  poseUrl?: string;
  // Vidéo modèle longue, découpée en clips qui s'enchaînent : seconde où ce clip commence à en recopier les gestes
  poseDebut?: number;
  // « Création rapide » avec paroles : la bouche est posée sur le clip d'action, qui garde sa durée, et la vidéo sort
  // avec la voix (au lieu d'une vidéo muette pour le montage)
  avecSon?: boolean;
  // Dialogue à deux dans le même plan : la bouche de chaque personne (côté de l'image) sur ses répliques (secondes)
  parties?: { visage: "gauche" | "droite" | null; segments: [number, number][] }[];
  // Choix fait dans « Création rapide » : mouvement fort ou non (sinon deviné sur le prompt), et sortie en 1080p
  mouvement?: "fort" | "normal";
  finale?: "1080p";
  // Résolution choisie (page Plans) : hauteur de la vidéo finie. Lip-sync en 720p ou 1080p : InfiniteTalk en 720p, et
  // sur un clip source seule la bouche est posée (le clip garde sa résolution au lieu de redescendre en 480p)
  resolution?: Resolution;
  // Durée choisie plus longue que la voix : la voix est complétée par du silence, le clip source garde toute sa durée
  garderDureeSource?: boolean;
  serveur?: string;
}): Promise<string> {
  const lipsyncHaut = p.moteur === "lipsync" && p.resolution !== undefined && p.resolution !== "480p";
  const input =
    p.moteur === "lipsync"
      ? {
          mode: "lipsync",
          prompt: `${p.prompt.trim()} ${CADRE_PAROLE}`,
          image_url: p.imageUrl,
          audio_url: p.audioUrl,
          ...(p.sourceVideoUrl ? { source_video_url: p.sourceVideoUrl } : {}),
          ...(p.visage ? { visage: p.visage } : {}),
          ...(p.departUrl ? { depart_url: p.departUrl } : {}),
          ...(p.avecSon ? { avec_son: true, garder_duree_source: true } : {}),
          ...(p.parties?.length ? { parties: p.parties } : {}),
          ...(p.garderDureeSource && p.sourceVideoUrl ? { garder_duree_source: true } : {}),
          ...(lipsyncHaut && p.sourceVideoUrl ? { bouche_seule: true } : {}),
          negative_prompt: NEGATIF_PAROLE,
          // InfiniteTalk toujours en 480p : en 720p, il manquait de mémoire (« CUDA out of memory »). En 720p / 1080p,
          // seule sa bouche est posée sur le clip (bouche_seule), qui garde sa résolution.
          resolution: "480p",
          format: p.format,
          duration: p.duree,
          seed: p.seed,
          video_path: p.videoPath,
          upload_url: p.uploadUrl,
          ...(p.dernierePhoto ? { last_frame_path: p.dernierePhoto.chemin, last_frame_upload_url: p.dernierePhoto.uploadUrl } : {}),
        }
      : p.moteur === "qualite"
      ? {
          prompt: p.prompt,
          image: p.imageUrl,
          negative_prompt: PROMPT_NEGATIF,
          size: TAILLES[p.format] ?? TAILLES["16:9"],
          duration: p.duree,
          num_inference_steps: 30,
          guidance: 5,
          flow_shift: 5,
          seed: p.seed,
          enable_prompt_optimization: false,
          enable_safety_checker: true,
        }
      : {
          prompt: p.prompt,
          image_url: p.imageUrl,
          negative_prompt: mouvementFort(p.prompt) ? PROMPT_NEGATIF_ACTION : PROMPT_NEGATIF,
          resolution: p.moteur === "ltx-720" ? "1080p" : p.moteur === "eco-720" && !tropLong720(p.duree) ? "720p" : "480p",
          format: p.format,
          duration: p.duree,
          seed: p.seed,
          video_path: p.videoPath,
          upload_url: p.uploadUrl,
          ...(p.dernierePhoto ? { last_frame_path: p.dernierePhoto.chemin, last_frame_upload_url: p.dernierePhoto.uploadUrl } : {}),
          ...(p.ancreUrl && p.moteur !== "fidele-480" ? { ancre_url: p.ancreUrl } : {}),
          ...(p.moteur === "ltx-720" && p.ancreUrl && p.garderPersonnes ? { garder_personnes: true } : {}),
          ...(p.moteur === "ltx-720" && p.finDeFace && !p.audioUrl ? { fin_de_face: true } : {}),
          ...(p.moteur === "fidele-480" ? { mode: "vace", reference_urls: p.referenceUrls ?? [] } : {}),
          ...(p.moteur === "ltx-720" && vitesseLtx(p.prompt, p.duree, Boolean(p.audioUrl)) > 1
            ? { vitesse: vitesseLtx(p.prompt, p.duree, Boolean(p.audioUrl)), combat: estCombat(p.prompt) }
            : {}),
          // LTX : voix du studio (paroles du plan) mêlée au son du clip
          ...(p.moteur === "ltx-720" && p.audioUrl ? { voix_url: p.audioUrl } : {}),
          ...(p.moteur === "fidele-480" && p.poseUrl ? { pose_url: p.poseUrl, ...(p.poseDebut ? { pose_debut: p.poseDebut } : {}) } : {}),
          // Combat, course, danse… : le serveur fait le mouvement sans LoRA rapide (plus long, mouvement bien plus vivant)
          ...((p.mouvement ? p.mouvement === "fort" : mouvementFort(p.prompt)) ? { mouvement: "fort" } : {}),
          finitions: tropLong720(p.duree) && p.moteur === "eco-720"
            ? // Clip long en 720p : fait en 480p puis agrandi (720p ×1,5, 1080p ×2,25), sinon la carte manque de mémoire
              { ...finitionsDe(p.moteur, p.finale, p.resolution), nettete: p.finale === "1080p" || p.resolution === "1080p" ? 2.25 : 1.5 }
            : finitionsDe(p.moteur, p.finale, p.resolution),
        };
  // Notre serveur : RunPod coupe lui-même un calcul bloqué, même page fermée (le service tout prêt a ses propres limites)
  // Vidéo qui parle sur le PC : elle dure toute la voix, sans limite (menu Lip-sync). LongCat met ~3 min par fenêtre de
  // 3,6 s (16/12) : on lui laisse ~75 s de calcul par seconde de voix, et au moins les 2 h habituelles.
  const policy =
    p.moteur === "qualite"
      ? undefined
      : modeLocal()
        ? p.moteur === "lipsync"
          ? { ...POLICE_VIDEO_LOCAL, executionTimeout: Math.max(POLICE_VIDEO_LOCAL.executionTimeout, (p.duree * 75 + 30 * 60) * 1000) }
          : POLICE_VIDEO_LOCAL
        : POLICE_VIDEO;
  const data = await appel(p.moteur, "/run", { method: "POST", body: JSON.stringify({ input, policy }) }, p.serveur);
  return String(data.id);
}

// Lip-sync où la personne prend un objet (voir objets-lipsync.ts) : un clip LongCat parti de l'image où la main est déjà sur
// l'objet. Sans finition : elle se fait une seule fois, sur la vidéo entière montée.
export async function lancerClipObjet(p: {
  prompt: string; imageUrl: string; audioUrl: string; format: string; duree: number; seed: number; videoPath: string; uploadUrl: string; serveur: string;
}): Promise<string> {
  const input = {
    mode: "lipsync", prompt: p.prompt, negative_prompt: NEGATIF_PAROLE, image_url: p.imageUrl, audio_url: p.audioUrl, avec_son: true, garder_duree_source: true,
    resolution: "480p", format: p.format, duration: p.duree, seed: p.seed, video_path: p.videoPath, upload_url: p.uploadUrl, sans_finition: true,
  };
  const policy = { ...POLICE_VIDEO_LOCAL, executionTimeout: Math.max(POLICE_VIDEO_LOCAL.executionTimeout, (p.duree * 75 + 30 * 60) * 1000) };
  const data = await appel("lipsync", "/run", { method: "POST", body: JSON.stringify({ input, policy }) }, p.serveur);
  return String(data.id);
}

// Petits travaux de la prise d'objet, sur le serveur photo : main posée sur l'objet, voix coupée, contrôle du geste, montage
export async function lancerTravailPhoto(input: Record<string, unknown>): Promise<string> {
  const data = await appel("photo", "/run", { method: "POST", body: JSON.stringify({ input, policy: POLICE_VIDEO_LOCAL }) }, SERVEURS_LOCAUX.photo);
  return String(data.id);
}

// Travail d'un serveur du PC désigné par son nom (menu « Animation & Voix »)
export async function lancerTravailLocal(serveur: string, input: Record<string, unknown>): Promise<string> {
  const data = await appel("photo", "/run", { method: "POST", body: JSON.stringify({ input, policy: POLICE_VIDEO_LOCAL }) }, serveur);
  return String(data.id);
}

// Chaque mot d'une voix avec son moment (Whisper)
export async function lancerMotsDeLaVoix(p: { projetId: string; sourceUrl: string; langue: string }): Promise<string> {
  const input = { moteur: "mots", projet_id: p.projetId, source_url: p.sourceUrl, langue: p.langue };
  const data = await appel("voix", "/run", { method: "POST", body: JSON.stringify({ input, policy: POLICE_VIDEO_LOCAL }) }, SERVEURS_LOCAUX.voix);
  return String(data.id);
}

// Résultat d'un travail, tel que le serveur le donne
export async function lireSortie(
  cible: Cible, jobId: string, serveur: string,
): Promise<{ etat: "en_cours"; enFile?: boolean; etape?: string; pct?: number | null } | { etat: "echouee"; erreur: string } | { etat: "terminee"; sortie: Record<string, unknown>; calcul?: number; attente?: number }> {
  const data = await appel(cible, `/status/${encodeURIComponent(jobId)}`, undefined, serveur);
  const s = (v: unknown) => (typeof v === "number" ? v / 1000 : undefined);
  if (data.status === "COMPLETED")
    return data.output?.error ? { etat: "echouee", erreur: String(data.output.error).slice(0, 400) } : { etat: "terminee", sortie: (data.output ?? {}) as Record<string, unknown>, calcul: s(data.executionTime), attente: s(data.delayTime) };
  if (["FAILED", "TIMED_OUT", "CANCELLED"].includes(data.status)) return { etat: "echouee", erreur: String(data.error ?? data.status).slice(0, 400) };
  return { etat: "en_cours", enFile: data.status === "IN_QUEUE", etape: data.output?.etape, pct: data.output?.pct };
}

// Photo de départ créée par Qwen-Image-Edit sur notre serveur (métier « image »), à partir de 1 à 3 références.
// Estimation prudente, recalculée ensuite à partir du temps de GPU.
export const PRIX_PHOTO_ESTIME_USD = LOCAL ? local5s(90) : 0.02;

export async function lancerPhotoRunPod(p: {
  prompt: string;
  referenceUrls: string[];
  format: string;
  seed: number;
  imagePath: string;
  uploadUrl: string;
  serveur?: string;
}): Promise<string> {
  const input = {
    mode: "image",
    prompt: p.prompt,
    reference_urls: p.referenceUrls,
    format: p.format,
    seed: p.seed,
    image_path: p.imagePath,
    upload_url: p.uploadUrl,
  };
  const data = await appel("photo", "/run", { method: "POST", body: JSON.stringify({ input, policy: POLICE_PHOTO }) }, p.serveur);
  return String(data.id);
}

// Voix (texte → voix, ou enregistrement transformé) sur le serveur voix. Une carte de 16 à 24 Go suffit :
// prix d'une seconde de GPU estimé au plus cher de ces cartes, recalculé ensuite à partir du temps réel.
export const PRIX_SECONDE_VOIX = prixSeconde(Number(process.env.RUNPOD_PRIX_SECONDE_VOIX ?? 0.00031));
export const PRIX_VOIX_ESTIME_USD = LOCAL ? local5s(60) : 0.01;

export async function lancerVoixRunPod(input: {
  moteur: "mms" | "kokoro" | "chatterbox" | "conversion" | "age";
  // Changeur de voix (moteur « age ») : 0 à 1,5, intensité du changement
  force?: number;
  modele: string;
  texte: string;
  emotion: number;
  seed: number;
  referenceUrl?: string;
  sourceUrl?: string;
  audioPath: string;
  uploadUrl: string;
  // Dialogue : chaque réplique avec la voix de sa personne (le reste des champs moteur/modèle/texte est alors ignoré)
  // « personne » : côté de l'image de celle qui parle (dialogue à deux de « Création rapide »), renvoyé avec ses moments
  repliques?: { texte: string; moteur: string; modele: string; reference_url?: string; reglages?: Record<string, unknown>; personne?: string | null }[];
}): Promise<string> {
  const data = await appel("voix", "/run", {
    method: "POST",
    body: JSON.stringify({
      input: {
        moteur: input.moteur,
        modele: input.modele,
        texte: input.texte,
        emotion: input.emotion,
        seed: input.seed,
        reference_url: input.referenceUrl,
        source_url: input.sourceUrl,
        audio_path: input.audioPath,
        upload_url: input.uploadUrl,
        ...(input.force !== undefined ? { force: input.force } : {}),
        ...(input.repliques ? { repliques: input.repliques } : {}),
      },
    }),
  });
  return String(data.id);
}

// Découpe de la voix off en morceaux, un par plan (ffmpeg sur le serveur voix, WAV 16 kHz mono pour le lip-sync).
// « recaler » : les coupures sont recalées sur les silences entre les mots (alignement Whisper) quand la durée réelle de
// la voix diffère du minutage du tableau.
export type MorceauADecouper = { id: string; scene_id: string; debut: number; fin: number; texte: string; audio_path: string; upload_url: string };
export async function lancerDecoupageRunPod(input: {
  sourceUrl: string;
  cle: string;
  langue: string;
  recaler: boolean;
  finPrevue: number;
  morceaux: MorceauADecouper[];
}): Promise<string> {
  const data = await appel("voix", "/run", {
    method: "POST",
    body: JSON.stringify({
      input: {
        moteur: "decouper",
        source_url: input.sourceUrl,
        cle: input.cle,
        langue: input.langue,
        recaler: input.recaler,
        fin_prevue: input.finPrevue,
        morceaux: input.morceaux,
      },
      policy: POLICE_PHOTO,
    }),
  });
  return String(data.id);
}

export type MorceauDecoupe = { id: string; scene_id: string; debut: number; fin: number; duree: number; texte: string; audio_path: string };
export async function lireDecoupage(
  jobId: string,
): Promise<
  | { etat: "en_cours" }
  | { etat: "echouee"; erreur: string }
  | { etat: "terminee"; morceaux: MorceauDecoupe[]; ignores: string[]; recale: boolean; avertissement: string | null; secondes: number | null }
> {
  const data = await appel("voix", `/status/${encodeURIComponent(jobId)}`);
  if (data.status === "COMPLETED") {
    if (data.output?.error) return { etat: "echouee", erreur: String(data.output.error).slice(0, 500) };
    const morceaux = Array.isArray(data.output?.morceaux) ? (data.output.morceaux as MorceauDecoupe[]) : [];
    const secondes = typeof data.executionTime === "number" ? data.executionTime / 1000 : null;
    // « ignores » : plans qui tombent après la fin de la voix off (pas de morceau)
    const ignores = Array.isArray(data.output?.ignores) ? (data.output.ignores as unknown[]).map(String) : [];
    const avertissement = data.output?.avertissement ? String(data.output.avertissement).slice(0, 300) : null;
    return { etat: "terminee", morceaux, ignores, recale: Boolean(data.output?.recale), avertissement, secondes };
  }
  if (["FAILED", "TIMED_OUT", "CANCELLED"].includes(data.status)) return { etat: "echouee", erreur: String(data.error ?? data.status).slice(0, 500) };
  return { etat: "en_cours" };
}

// Calage des plans sur la voix off audio (Whisper, horodatage par mot) et transcription en répliques avec le ton : travaux
// du serveur voix, dont le résultat est lu tel quel
export async function lancerVoixWhisper(input: {
  moteur: "aligner" | "transcrire";
  projetId: string;
  sourceUrl: string;
  langue: string;
  plans?: { scene_id: string; texte: string }[];
  texte?: string;
}): Promise<string> {
  const data = await appel("voix", "/run", {
    method: "POST",
    body: JSON.stringify({
      input: { moteur: input.moteur, projet_id: input.projetId, source_url: input.sourceUrl, langue: input.langue, plans: input.plans, texte: input.texte },
      policy: { executionTimeout: 20 * 60 * 1000, ttl: 60 * 60 * 1000 },
    }),
  });
  return String(data.id);
}

export async function lireTravailVoix(
  jobId: string,
): Promise<{ etat: "en_cours"; enFile: boolean } | { etat: "echouee"; erreur: string } | { etat: "terminee"; sortie: Record<string, unknown>; secondes: number | null }> {
  const data = await appel("voix", `/status/${encodeURIComponent(jobId)}`);
  if (data.status === "COMPLETED") {
    if (data.output?.error) return { etat: "echouee", erreur: String(data.output.error).slice(0, 500) };
    return { etat: "terminee", sortie: (data.output ?? {}) as Record<string, unknown>, secondes: typeof data.executionTime === "number" ? data.executionTime / 1000 : null };
  }
  if (["FAILED", "TIMED_OUT", "CANCELLED"].includes(data.status)) return { etat: "echouee", erreur: String(data.error ?? data.status).slice(0, 500) };
  return { etat: "en_cours", enFile: data.status === "IN_QUEUE" };
}

export type StatutRunPod =
  // « enFile » : RunPod ne l'a pas encore commencée (on peut l'annuler sans rien perdre)
  | { etat: "en_cours"; enFile: boolean; pct?: number | null; etape?: string | null }
  | {
      etat: "terminee";
      // Service tout prêt : vidéo à télécharger. Notre serveur : vidéo déjà rangée dans le stockage.
      videoUrl?: string;
      videoPath?: string;
      // Dernière image du clip, déposée par notre serveur quand elle a été demandée
      dernierePhoto?: string;
      imagePath?: string;
      audioPath?: string;
      duree?: number;
      // Voix d'un dialogue : le moment de chaque réplique et le côté de la personne qui la dit
      segments?: MomentReplique[];
      coutUsd: number | null;
      secondes: number | null;
    }
  // « annulee » : arrêtée chez RunPod (bouton Pause, arrêt du serveur, ou annulation depuis la console)
  | { etat: "echouee"; erreur: string; annulee?: boolean };

export type MomentReplique = { debut: number; fin: number; personne: string | null };

export async function lireStatut(moteur: Cible, jobId: string, serveur?: string): Promise<StatutRunPod> {
  // Travail lancé chez RunPod avant le passage au serveur local : la passerelle ne le connaît pas et ne donnera jamais
  // de nouvelles. Il est classé en échec pour libérer le plan (et les suivants, en prise unique).
  if (travailRunPodOublie(jobId)) return { etat: "echouee", erreur: TRAVAIL_RUNPOD_OUBLIE };
  const data = await appel(moteur, `/status/${encodeURIComponent(jobId)}`, undefined, serveur);
  switch (data.status) {
    case "COMPLETED": {
      const secondes = typeof data.executionTime === "number" ? data.executionTime / 1000 : null;
      if (data.output?.error) return { etat: "echouee", erreur: String(data.output.error).slice(0, 500) };
      if (moteur !== "qualite") {
        const prix = moteur === "voix" ? PRIX_SECONDE_VOIX : PRIX_SECONDE_GPU;
        const coutUsd = secondes !== null ? Math.round(secondes * prix * 10000) / 10000 : null;
        if (data.output?.audio_path)
          return {
            etat: "terminee",
            audioPath: String(data.output.audio_path),
            duree: Number(data.output.duree) || undefined,
            ...(Array.isArray(data.output.segments) ? { segments: data.output.segments as MomentReplique[] } : {}),
            secondes,
            coutUsd,
          };
        if (data.output?.image_path) return { etat: "terminee", imagePath: String(data.output.image_path), secondes, coutUsd };
        if (!data.output?.video_path) return { etat: "echouee", erreur: "Le serveur n'a pas renvoyé de vidéo." };
        return {
          etat: "terminee",
          videoPath: String(data.output.video_path),
          ...(data.output.last_frame_path ? { dernierePhoto: String(data.output.last_frame_path) } : {}),
          secondes,
          coutUsd,
        };
      }
      const url = data.output?.video_url ?? data.output?.result ?? data.output?.url;
      if (!url) return { etat: "echouee", erreur: "RunPod n'a pas renvoyé de vidéo." };
      const cout = Number(data.output?.cost);
      return { etat: "terminee", videoUrl: String(url), coutUsd: Number.isFinite(cout) ? cout : null, secondes };
    }
    case "CANCELLED":
      return { etat: "echouee", erreur: `Annulée ${modeLocal() ? "sur le serveur local" : "chez RunPod"}.`, annulee: true };
    case "FAILED":
    case "TIMED_OUT":
      return { etat: "echouee", erreur: String(data.error ?? data.status).slice(0, 500) };
    default: {
      // Nouvelles du calcul (progression.py) : {etape, pct, message}
      const p = data.status === "IN_PROGRESS" ? (data.output as { pct?: unknown; etape?: unknown } | undefined) : undefined;
      return {
        etat: "en_cours",
        enFile: data.status === "IN_QUEUE",
        pct: typeof p?.pct === "number" ? p.pct : null,
        etape: typeof p?.etape === "string" ? p.etape : null,
      };
    }
  }
}

export async function annulerJob(moteur: Cible, jobId: string, serveur?: string) {
  if (travailRunPodOublie(jobId)) return;
  await appel(moteur, `/cancel/${encodeURIComponent(jobId)}`, { method: "POST" }, serveur).catch(() => undefined);
}
