// Le temps passé à calculer et le temps passé à attendre (file d'attente et chargement du moteur), additionnés travail par travail.
// Sans import (tests/temps.test.ts).
export type Temps = { calcul: number; attente: number }; // secondes
export function compter(s: { temps?: Temps }, r: { calcul?: number; attente?: number }) {
  s.temps = { calcul: Math.round((s.temps?.calcul ?? 0) + (r.calcul ?? 0)), attente: Math.round((s.temps?.attente ?? 0) + (r.attente ?? 0)) };
}
const duree = (n: number) => (n < 60 ? `${n} s` : `${Math.floor(n / 60)} min ${String(n % 60).padStart(2, "0")} s`);
export const phraseTemps = (t?: Temps) => (t ? [`Calcul sur la carte : ${duree(t.calcul)} ; attente dans la file et chargement des moteurs : ${duree(t.attente)}.`] : []);
