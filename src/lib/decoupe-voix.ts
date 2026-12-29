// Une longue voix partagée en morceaux (menu « Animation & Voix ») : où la couper. Sans import : testable seul.
export const MORCEAU_MIN_S = 1; // une vidéo dure au moins 1 seconde
export const PAS_NIVEAU_S = 0.02;

const net = (t: number) => Math.round(t * 1000) / 1000;

// Bornes des morceaux, de 0 à la durée : [0, 5, 10, …, durée]. Avec « niveaux » (volume toutes les 20 ms), chaque coupe
// recule jusqu'au moment le plus calme pour ne pas trancher un mot : un morceau ne dépasse jamais la longueur demandée.
// Un reste trop court pour une vidéo rejoint le morceau d'avant.
export function bornesVoix(duree: number, longueur: number, niveaux?: number[]): number[] {
  const l = Math.max(MORCEAU_MIN_S, longueur);
  const bornes = [0];
  for (;;) {
    const d = bornes[bornes.length - 1];
    let f = d + l;
    if (duree - f < 0.001) break;
    const recul = Math.min(l * 0.35, 2, l - MORCEAU_MIN_S);
    if (niveaux && recul >= 0.2) f = calme(niveaux, f - recul, f);
    if (duree - f < MORCEAU_MIN_S) break;
    bornes.push(net(f));
  }
  return [...bornes, net(duree)];
}

// Milieu du passage le plus calme (0,12 s) entre deux moments ; à calme égal, le plus tard
function calme(niveaux: number[], a: number, b: number): number {
  const large = 6;
  const fin = Math.min(niveaux.length, Math.floor(b / PAS_NIVEAU_S)) - large;
  let [mieux, ou] = [Infinity, b];
  for (let i = Math.ceil(a / PAS_NIVEAU_S); i <= fin; i++) {
    let s = 0;
    for (let k = 0; k < large; k++) s += niveaux[i + k];
    if (s <= mieux + 1e-9) [mieux, ou] = [s, (i + large / 2) * PAS_NIVEAU_S];
  }
  return ou;
}

// Coupe ajoutée à un moment choisi : null si un des deux morceaux serait trop court
export function couperA(bornes: number[], t: number): number[] | null {
  if (bornes.some((b) => Math.abs(b - t) < MORCEAU_MIN_S - 1e-6) || t <= 0 || t >= bornes[bornes.length - 1]) return null;
  return [...bornes, net(t)].sort((a, b) => a - b);
}
