// Marque d'un essai (ou d'une photo) pris pour l'envoi au serveur, notée dans runpod_job_id le temps de l'envoi.
// Elle porte l'heure de la prise : un envoi n'est déclaré « interrompu » que 3 min après CETTE heure. Avant, l'âge était
// compté depuis la création de l'essai (le clic sur « Envoyer ») : un plan parti 13 min après le clic était déclaré
// interrompu quelques secondes après son envoi, et tous les plans suivants s'arrêtaient (INDUCTION plan 5, DADADA plan 6).

export const ENVOI = "envoi";

export const marqueEnvoi = () => `${ENVOI}:${Date.now()}`;

export const estEnvoi = (job: string | null | undefined): job is string => job === ENVOI || (typeof job === "string" && job.startsWith(`${ENVOI}:`));

// Lip-sync où la personne prend un objet : la vidéo se fait en plusieurs petits travaux, suivis dans takes.controle.objets
export const OBJETS = "objets";
export const estObjets = (job: string | null | undefined): job is string => job === OBJETS;

// Menu « Animation & Voix » : plusieurs travaux aussi, suivis dans takes.controle.animation (voir animation-voix.ts)
export const ANIMATION = "animation";
export const estAnimation = (job: string | null | undefined): job is string => job === ANIMATION;

// Menu « Action & Combat Studio » : suivi dans takes.controle.combat (voir combat-studio.ts)
export const COMBAT = "combat";
export const estCombatStudio = (job: string | null | undefined): job is string => job === COMBAT;

// Menu « Clip musical » : suivi dans takes.controle.clip (voir clip-musical.ts)
export const CLIP = "clip-musical";
export const estClipMusical = (job: string | null | undefined): job is string => job === CLIP;

// Menu « Omni Reference » : suivi dans takes.controle.omni (voir omni.ts)
export const OMNI = "omni-reference";
export const estOmni = (job: string | null | undefined): job is string => job === OMNI;

// Un vrai numéro de travail serveur (ni vide, ni marque d'envoi, ni vidéo en plusieurs travaux)
export const estTravail = (job: string | null | undefined): job is string => Boolean(job) && !estEnvoi(job) && !estObjets(job) && !estAnimation(job) && !estCombatStudio(job) && !estClipMusical(job) && !estOmni(job);

// Temps écoulé depuis la prise pour l'envoi ; « secours » pour l'ancienne marque sans heure
export function depuisEnvoi(job: string, secours: number, maintenant = Date.now()) {
  const t = Number(job.slice(ENVOI.length + 1));
  return job.startsWith(`${ENVOI}:`) && Number.isFinite(t) && t > 0 ? maintenant - t : secours;
}
