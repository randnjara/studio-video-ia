// Ordre d'envoi des clips en attente (production.ts). Prise unique : chaque clip part de la dernière image du plan
// précédent, donc la file suit l'ordre du film (position du plan), puis la date pour deux essais d'un même plan.
// Avant, la date passait d'abord : un plan relancé plus tard (ex. plan 6) restait derrière les suites d'un ancien lot
// (plans 7 à 20) et n'était jamais regardé, pendant que le plan 7 partait sans lui. Sans import : testable directement
// (tests/ordre-file.test.ts).
export function ordreDuFilm<T extends { created_at: string }>(essais: T[], position: (e: T) => number): T[] {
  return [...essais].sort((a, b) => position(a) - position(b) || a.created_at.localeCompare(b.created_at));
}
