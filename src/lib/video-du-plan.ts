// Une seule vidéo par plan, comme PixVerse : le mouvement (clip VACE / rapide) puis la bouche (lip-sync) lancés ensemble
// sont deux étapes d'une même vidéo, pas deux essais. Le clip intermédiaire n'est montré que si la bouche a échoué.
// Sans import (testable seul : tests/video-du-plan.test.ts).

export type EssaiPlan = { id: string; moteur: string; status: string; created_at: string };
export type Avancement = { pct: number | null; etape: string | null; enFile: boolean };

// Lancés ensemble (Création rapide) : quelques secondes d'écart au plus
const ENSEMBLE_MS = 60_000;
const ms = (d: string) => new Date(d).getTime();

// Les étapes de chaque vidéo, du plus récent au plus ancien : [mouvement, bouche] ou [une seule]
export function videosDuPlan<T extends EssaiPlan>(essais: T[]): T[][] {
  const tries = [...essais].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const groupes: T[][] = [];
  for (const e of tries) {
    const dernier = groupes.at(-1);
    const avant = dernier?.at(-1);
    if (dernier && avant && dernier.length === 1 && avant.moteur !== "lipsync" && e.moteur === "lipsync" && ms(e.created_at) - ms(avant.created_at) <= ENSEMBLE_MS)
      dernier.push(e);
    else groupes.push([e]);
  }
  return groupes.reverse();
}

// Essai montré pour la vidéo : la bouche si elle est faite ou en cours, sinon le mouvement (bouche échouée ou arrêtée)
export function essaiMontre<T extends EssaiPlan>(etapes: T[]): T {
  const bouche = etapes[1];
  if (!bouche) return etapes[0];
  return bouche.status === "echouee" || bouche.status === "annulee" ? etapes[0] : bouche;
}

// Pourcentage de toute la vidéo (les deux étapes comptent pour moitié chacune) et le libellé de l'étape en cours
export function avancementVideo(etapes: EssaiPlan[], avancements: Record<string, Avancement | undefined>): { pct: number; libelle: string } | null {
  const i = etapes.findIndex((e) => e.status === "en_cours");
  if (i < 0) return null;
  const a = avancements[etapes[i].id];
  const n = etapes.length;
  const ici = a?.pct ?? 0;
  const pct = Math.max(0, Math.min(99, Math.round(((i + ici / 100) / n) * 100)));
  const quoi = n === 1 ? "Vidéo" : i === 0 ? "Étape 1/2 · mouvement" : "Étape 2/2 · bouche qui parle";
  const ou = !a || a.enFile ? "en attente" : a.etape === "calcul" ? "calcul" : a.etape === "envoi" ? "dépôt" : a.etape === "finition" ? "finition (netteté, fluidité)" : "préparation";
  return { pct, libelle: `${quoi} · ${ou}` };
}
