// Serveur IA local (le PC du studio, dossier passerelle/) : même API que RunPod Serverless, joignable par Cloudflare
// Tunnel. Mode local dès que la variable GPU_LOCAL_URL existe ; on revient à RunPod en la retirant (le code RunPod
// reste en place). Sans import : testable directement (tests/gpu-local.test.ts).

type Env = Record<string, string | undefined>;

// Identifiants des serveurs de la passerelle, écrits dans la table reglages par « Utiliser le serveur local »
export const SERVEURS_LOCAUX = {
  video: "local-video",
  photo: "local-photo",
  vace: "local-vace",
  // Vidéo qui parle : LongCat-Video-Avatar, en une passe depuis la photo et la voix (corps, visage et bouche). L'ancien
  // lip-sync InfiniteTalk posé sur un clip VACE reste sur « local-lipsync ».
  lipsync: "local-longcat",
  voix: "local-voix",
  // Action avec son : LTX-2.3 (Lightricks), ajouté à côté de Wan
  ltx: "local-ltx",
  // Menu « Animation & Voix » : bouche refaite d'après la voix sur une vidéo déjà faite (LatentSync 1.6)
  latentsync: "local-latentsync",
  // Menu « Action & Combat Studio » : ComfyUI (Wan 2.2 T2V et Animate) et son montage
  action: "local-action",
} as const;

// Le serveur de la vidéo qui parle la fait en une passe depuis la photo : pas de clip d'action à faire avant
export const parleEnUnePasse = (serveur: string | null | undefined) => serveur === "local-longcat";

// Clé de la table reglages → serveur de la passerelle. En mode local, ces clés sont lues comme le serveur local, quelle
// que soit leur valeur (l'identifiant RunPod reste enregistré, prêt pour le retour à RunPod).
const LOCAL_DE_CLE: Record<string, string> = {
  runpod_endpoint_id: SERVEURS_LOCAUX.video,
  runpod_endpoint_photo: SERVEURS_LOCAUX.photo,
  runpod_endpoint_vace: SERVEURS_LOCAUX.vace,
  runpod_endpoint_lipsync: SERVEURS_LOCAUX.lipsync,
  runpod_endpoint_voix: SERVEURS_LOCAUX.voix,
};
export function serveurDeReglage(cle: string, valeur: string | null | undefined, env: Env = process.env): string | null {
  if (modeLocal(env) && cle in LOCAL_DE_CLE) return LOCAL_DE_CLE[cle];
  return valeur || null;
}

export const estServeurLocal = (id: string | null | undefined) => typeof id === "string" && id.startsWith("local-");

// Adresse de la passerelle, sans « / » final (null hors mode local)
export function urlLocale(env: Env = process.env): string | null {
  const url = env.GPU_LOCAL_URL?.trim();
  return url ? url.replace(/\/+$/, "") : null;
}

export const modeLocal = (env: Env = process.env) => urlLocale(env) !== null;

// Base des appels d'un serveur : passerelle locale, ou RunPod
export function baseServeur(id: string, env: Env = process.env): string {
  const locale = urlLocale(env);
  return `${locale ?? "https://api.runpod.ai"}/v2/${encodeURIComponent(id)}`;
}

// Jeton à envoyer : celui de la passerelle en mode local, sinon la clé RunPod
export function jetonServeur(env: Env = process.env): string {
  if (modeLocal(env)) {
    const k = env.GPU_LOCAL_TOKEN;
    if (!k) throw new Error("Le jeton du serveur local n'est pas configuré (GPU_LOCAL_TOKEN dans Cloudflare).");
    return k;
  }
  const k = env.RUNPOD_API_KEY;
  if (!k) throw new Error("La clé RunPod n'est pas encore configurée (RUNPOD_API_KEY dans Cloudflare).");
  return k;
}

// Prix d'une seconde de calcul sur le PC : électricité seulement. Par défaut ≈ 0,6 kW (carte + PC) à 0,12 $ le kWh,
// soit 0,00002 $/s. Réglable avec GPU_LOCAL_PRIX_SECONDE (0 pour ne rien compter).
export const PRIX_SECONDE_LOCAL_DEFAUT = 0.00002;
export function prixSecondeLocal(env: Env = process.env): number {
  const v = Number(env.GPU_LOCAL_PRIX_SECONDE);
  return env.GPU_LOCAL_PRIX_SECONDE !== undefined && env.GPU_LOCAL_PRIX_SECONDE !== "" && Number.isFinite(v) && v >= 0 ? v : PRIX_SECONDE_LOCAL_DEFAUT;
}

// Prix à la seconde utilisé pour un serveur : électricité en mode local, tarif RunPod sinon
export function prixSeconde(prixRunPod: number, env: Env = process.env): number {
  return modeLocal(env) ? prixSecondeLocal(env) : prixRunPod;
}

// Les travaux de la passerelle ont un numéro « local-… ». En mode local, un autre numéro vient d'un travail lancé chez
// RunPod avant le passage au PC : la passerelle ne le connaît pas, il ne donnera plus jamais de nouvelles.
export const travailRunPodOublie = (jobId: string, env: Env = process.env) => modeLocal(env) && !jobId.startsWith("local-");
export const TRAVAIL_RUNPOD_OUBLIE =
  "Lancé chez RunPod avant le passage au serveur local : il ne donnera plus de nouvelles. Relancez ce plan (↻ Regénérer).";

// Arrêt automatique (surveillance.ts) : pensé pour RunPod, payé à la seconde. Sur le PC, une seule carte enchaîne la file
// et un lot de clips peut rester longtemps sans résultat. Tant que la passerelle calcule ou a des travaux en file, ou si
// elle ne répond pas (PC éteint : l'arrêter n'y changerait rien), on ne coupe pas.
type SanteLocale = { jobs: { inQueue: number; inProgress: number }; workers: { running: number; initializing: number } };
export const serveurLocalOccupe = (s: SanteLocale | null) =>
  !s || s.jobs.inQueue + s.jobs.inProgress > 0 || s.workers.running + s.workers.initializing > 0;

// Nom du fournisseur dans les messages pour la personne
export const nomFournisseur = (env: Env = process.env) => (modeLocal(env) ? "le serveur local" : "RunPod");
