// Durée d'une vidéo, choisie à l'écran. LTX garde visages et lieu sur ~5 s à la fois : une vidéo plus longue est faite
// en parties de 5 s (4 s pour 8 s) qui s'enchaînent dans le même fichier (voir worker-ltx). Sans import serveur.
export const DUREES = [5, 8, 10, 15, 20, 30, 45, 60, 90] as const;
// Le lien de dépôt d'une vidéo dure 2 h. Mesuré le 20/12/2026 : ~4 min par partie de 5 s, puis la netteté ; 90 s n'y tiendrait
// pas toujours
export const DUREE_MAX: number = 60;
// Parties écrites par l'IA en une fois : 18 = 90 s, dans une seule vidéo ou partagées entre plusieurs
export const PARTIES_MAX = 18;
export const nombreParties = (duree: number) => (duree === 8 ? 2 : Math.max(1, Math.round(duree / 5)));
export const dureeValide = (d: unknown): number | undefined => {
  const n = Number(d);
  return n === 8 || (n >= 5 && n <= 90 && n % 5 === 0) ? n : undefined;
};
