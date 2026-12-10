// Ordre d'envoi des clips en attente (production.ts). Prise unique : chaque clip part de la dernière image du plan
// précédent, donc la file suit l'ordre du film (position du plan), puis la date pour deux essais d'un même plan.
// Avant, la date passait d'abord : un plan relancé plus tard (ex. plan 6) restait derrière les suites d'un ancien lot
// (plans 7 à 20) et n'était jamais regardé, pendant que le plan 7 partait sans lui. Sans import : testable directement
// (tests/ordre-file.test.ts).
export function ordreDuFilm<T extends { created_at: string }>(essais: T[], position: (e: T) => number): T[] {
  return [...essais].sort((a, b) => position(a) - position(b) || a.created_at.localeCompare(b.created_at));
}

// Essais à regarder à cette actualisation. « Visage fidèle puis lip-sync » : tant qu'un clip VACE du projet reste à
// faire, les lip-sync attendent (un seul modèle sur le PC). Avant, ils restaient dans les premiers regardés (plans 1 à 6)
// et occupaient toute la place : le VACE du plan 7 n'était jamais regardé, ne partait pas, et les lip-sync l'attendaient
// pour toujours. On les met donc de côté tant qu'un VACE est en cours.
export function aRegarder<T extends { created_at: string; moteur: string }>(
  enAttente: T[],
  position: (e: T) => number,
  vaceEnCours: number,
  nombre: number,
): T[] {
  const candidats = vaceEnCours > 0 ? enAttente.filter((e) => e.moteur !== "lipsync") : enAttente;
  return ordreDuFilm(candidats, position).slice(0, nombre);
}
