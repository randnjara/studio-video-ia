// Prise d'objets en Lip-sync : partage du temps et texte pour LTX (sans import : testable directement).

export type Prise = { cibles: number[]; duree: number; moments: number[] };

// LTX tient ses gestes et les visages jusqu'à 6 s : un clip prend un ou deux objets, les clips s'enchaînent, autant qu'il
// en faut. Une voix courte n'empêche rien : la vidéo dure alors le temps des gestes. « moments » : objet montré.
export function decouperPrises(nombre: number, dureeVoix: number): Prise[] {
  if (nombre < 1) return [];
  const part = Math.min(5, Math.max(2.5, dureeVoix / nombre));
  const prises: Prise[] = [];
  const parClip = part > 3 ? 1 : 2;
  for (let i = 0; i < nombre; i += parClip) {
    const cibles = Array.from({ length: Math.min(parClip, nombre - i) }, (_, k) => i + k);
    // Un seul objet : 3 s au moins (essais du 22/12/2026) ; deux : 1,9 s et 4,7 s sur 5 s
    const duree = Math.round(Math.max(cibles.length === 1 ? 3 : 5, part * cibles.length));
    prises.push({ cibles, duree, moments: cibles.length === 1 ? [Math.round(Math.max(2.4, duree * 0.65) * 10) / 10] : [0.38, 0.94].map((x) => Math.round(duree * x * 10) / 10) });
  }
  return prises;
}

const prendre = (nom: string) =>
  `One hand comes down to ${nom}, the fingers close around it, and lift it in one continuous movement up to chest height, its front label facing the camera.`;
const rendre = (nom: string) => `The hand lowers ${nom}, puts it back in its own place and lets go of it.`;

// Texte court en anglais, action seule : c'est ce que LTX suit le mieux
export function promptPrise(scene: string, noms: string[], dejaEnMain: string | null): string {
  const gestes = noms.flatMap((n, i) => [...(i ? [rendre(noms[i - 1])] : dejaEnMain ? [rendre(dejaEnMain)] : []), prendre(n)]);
  return [scene && (/[.!?]$/.test(scene) ? scene : `${scene}.`), ...gestes, "The person keeps the face towards the camera and talks with a friendly expression. One continuous shot, smooth natural movement, normal human speed. The other objects stay still. The camera stays still."].filter(Boolean).join(" ");
}
