// Pourcentage d'une vidéo en cours, le même calcul pour tous les menus. Sans import (tests/progression.test.ts).
// Il vient seulement de ce qui est vraiment fini et des étapes que le serveur annonce : rien n'avance tout seul avec le temps.

// Part faite d'UN travail du PC, d'après sa dernière nouvelle. Après le calcul viennent les finitions et le dépôt : le
// travail n'est donc pas encore à 100 %, et il ne retombe pas à zéro quand le dépôt commence.
export function partDuTravail(t: { detail?: string | null; pct?: number | null; enFile?: boolean }): number {
  if (t.enFile || !t.detail) return 0;
  const p = Math.max(0, Math.min(100, t.pct ?? 0)) / 100;
  if (["demarrage", "telechargement"].includes(t.detail)) return 0.02;
  if (["pose", "preparation"].includes(t.detail)) return 0.02 + 0.03 * p;
  if (t.detail === "finition") return 0.85 + 0.08 * p;
  if (t.detail === "envoi") return 0.95;
  return 0.05 + 0.8 * p; // calcul, bouche, montage
}

// Poids en secondes de calcul, mesurés sur la carte du PC le 02/01/2027 (clips de 5 s : 270 à 380 s ; texte : 8 à 34 s ; bouche : 40 s)
export const POIDS = { texte: 15, secondeDeClip: 55, image: 30, bouche: 40, montage: 20, controle: 25 };

// Chaque partie : son poids, et la part faite (0 à 1)
export function pourcentage(parties: { poids: number; fait: number }[]): number {
  const total = parties.reduce((s, p) => s + p.poids, 0);
  if (!total) return 0;
  const fait = parties.reduce((s, p) => s + p.poids * Math.max(0, Math.min(1, p.fait)), 0);
  return Math.max(0, Math.min(99, Math.floor((100 * fait) / total)));
}
