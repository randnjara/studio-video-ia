// Prise d'objets en Lip-sync : partage de la voix entre les objets (sans import : testable directement).

export type Mot = { mot: string; debut: number; fin: number };
// « attente » : la main reste posée sur l'objet, sans le lever, parce que la voix ne l'a pas encore nommé
export type Part = { genre: "attente" | "prise"; objet: number; debut: number; fin: number; repose: boolean };

export const IPS = 25;
// Le geste filmé par LongCat (essais du 23/12/2026) : l'objet quitte la table ~0,4 s après le début, il est montré à ~0,8 s.
// Reposé, il refait ce chemin à l'envers (voir « reposer » dans worker/prises.py)
const LEVEE = 0.4;
const ALLER_RETOUR = 2.4;
const DERNIER = 1.3;
const DERNIER_REPOSE = 1.6;
const ATTENTE_MIN = 1;

const image = (s: number) => Math.round(s * IPS) / IPS;

// Coupe au plus près de « voulu », entre deux mots, de préférence dans une vraie pause ; jamais hors de [min, max]
export function couperEntreMots(mots: Mot[], voulu: number, min: number, max: number, marge = 0.35) {
  let choix = Math.min(max, Math.max(min, voulu));
  let note = -Infinity;
  for (let i = 1; i < mots.length; i++) {
    const a = mots[i - 1].fin;
    const b = Math.max(a, mots[i].debut);
    const t = (a + b) / 2;
    if (t < min || t > max || Math.abs(t - voulu) > marge) continue;
    const n = Math.min(0.4, b - a) * 2 - Math.abs(t - voulu);
    if (n > note) [choix, note] = [t, n];
  }
  return image(choix);
}

// Un morceau de voix par objet, dans l'ordre. Moment écrit dans la demande, sinon celui où la voix nomme l'objet, sinon un
// partage égal, coupé dans les pauses. null : la voix est trop courte pour autant d'objets.
export function partagerVoix(objets: { prise: number | null; ecrite: boolean; reposer: boolean; repose?: number | null }[], duree: number, mots: Mot[], attente = true): Part[] | null {
  const n = objets.length;
  if (!n || duree < DERNIER || duree < ALLER_RETOUR * (n - 1) + DERNIER) return null;
  // Écrit « à 3 s » : l'objet doit être en main à 3 s, le geste part un peu avant. Nommé par la voix : il part avec le mot.
  const voulus = objets.map((o) => (o.prise === null || o.prise >= duree ? null : Math.max(0, o.prise - (o.ecrite ? LEVEE : 0.05))));
  if (voulus[0] === null) voulus[0] = 0;
  for (let i = 1; i < n; i++) {
    if (voulus[i] !== null) continue;
    let j = i;
    while (j < n && voulus[j] === null) j++;
    const [a, b] = [voulus[i - 1]!, j < n ? voulus[j]! : duree];
    for (let k = i; k < j; k++) voulus[k] = a + ((b - a) * (k - i + 1)) / (j - i + 1);
  }
  const coupes: number[] = [];
  for (let i = 0; i < n; i++) {
    const min = i ? coupes[i - 1] + ALLER_RETOUR : 0;
    // Pas si tard que l'objet suivant ne puisse plus être pris à son moment
    const max = Math.min(duree - DERNIER - ALLER_RETOUR * (n - 1 - i), i + 1 < n ? voulus[i + 1]! - ALLER_RETOUR : Infinity);
    const connu = objets[i].prise !== null;
    coupes.push(couperEntreMots(mots, voulus[i]!, min, Math.max(min, max), connu ? 0.35 : 0.9));
    // Trop peu de temps pour montrer la main qui attend : le premier objet est pris dès le début
    if (i === 0 && (!attente || coupes[0] < ATTENTE_MIN)) coupes[0] = 0;
  }
  const parts: Part[] = [];
  if (coupes[0] > 0) parts.push({ genre: "attente", objet: 0, debut: 0, fin: coupes[0], repose: false });
  coupes.forEach((debut, i) => {
    const fin = i + 1 < n ? coupes[i + 1] : image(duree);
    // Moment écrit pour le reposer, bien avant la fin : la main reste ensuite sur l'objet
    const pose = objets[i].repose ?? null;
    if (attente && pose !== null && pose - debut >= DERNIER_REPOSE && fin - pose >= ATTENTE_MIN) {
      parts.push({ genre: "prise", objet: i, debut, fin: image(pose), repose: true }, { genre: "attente", objet: i, debut: image(pose), fin, repose: false });
    } else parts.push({ genre: "prise", objet: i, debut, fin, repose: i + 1 < n || (objets[i].reposer && fin - debut >= DERNIER_REPOSE) });
  });
  return parts;
}

// Ce que LongCat lit : court, l'image de départ (la main sur l'objet) commande déjà le geste. « this one … alone » : sans
// ces mots, la main emporte aussi le voisin.
export function consigneDuGeste(genre: Part["genre"], nom: string, court: string, pronom: "her" | "his" | "their") {
  const [Elle, son, parle, pose] = pronom === "her" ? ["She", "her", "talks", "keeps"] : pronom === "his" ? ["He", "his", "talks", "keeps"] : ["The person", "their", "talks", "keeps"];
  const Son = son[0].toUpperCase() + son.slice(1);
  const geste =
    genre === "attente"
      ? `${Son} hand rests still on it, relaxed, and does not lift it. All the objects stay still on the table.`
      : `${Elle} lifts this one ${court} alone, between ${son} fingers, in one smooth natural movement, and shows its front to the camera. All the other objects stay still on the table, untouched.`;
  return `${Son} hand is on ${nom}. ${genre === "attente" ? `${Elle} ${pose} the same pose. ` : ""}${geste} ${Elle} ${parle} to the camera, the mouth clearly articulates every word. Fixed camera.`;
}

// La main la plus proche de l'objet, côté de l'image
export const coteDe = (boite: [number, number, number, number]): "left" | "right" => ((boite[0] + boite[2]) / 2 <= 500 ? "left" : "right");
