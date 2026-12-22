// Publicité : la personne tient, montre ou utilise vraiment le produit. Une image est faite d'abord (la personne et le
// produit réunis), l'utilisateur la valide, et la vidéo part de cette image : le produit est déjà dans la main.

export const GESTES_PRODUIT = [
  { id: "auto", libelle: "Auto" },
  { id: "tenir", libelle: "Tenir en main" },
  { id: "montrer", libelle: "Montrer à la caméra" },
  { id: "utiliser", libelle: "Utiliser" },
  { id: "cote", libelle: "À côté, main posée dessus" },
] as const;
export type GesteProduit = (typeof GESTES_PRODUIT)[number]["id"];
export type PriseProduit = Exclude<GesteProduit, "auto">;
export const estGeste = (x: unknown): x is GesteProduit => GESTES_PRODUIT.some((g) => g.id === x);

// Une série fait 12 vidéos au plus : une par lieu
export const LIEUX_MAX = 12;
export const nombreDe = (n: unknown) => Math.max(1, Math.min(99, Math.round(Number(n)) || 1));

// nombre : les produits vraiment différents (plusieurs photos peuvent montrer le même)
export type VueProduit = { nombre: number; objet: string; prise: PriseProduit; comment: string };

export const CONSIGNE_REGARD =
  "You prepare a photo shoot for an advertisement. You look at the photo of a product and say how a person really handles it. Answer with ONE JSON object only.";

const VOULU: Record<PriseProduit, string> = {
  tenir: "The person holds the product in the hand or both hands.",
  montrer: "The person presents the product toward the camera, label or front side facing the camera.",
  utiliser: "The person is using the product the way it is really used.",
  cote: "The product rests on the floor or on a table and the person stands beside it, one hand on it.",
};

export function demandeRegard(geste: GesteProduit, photos = 1) {
  return [
    photos > 1
      ? `The photo is a white sheet with ${photos} product photos. Several of them may show the SAME product from different angles: "nombre" is the number of really different products. "objet" names each different product with its size, in at most 70 words. "comment" says where EVERY product is, in at most 90 words: one in each hand when there are two and both are small; otherwise the person holds one and the others stand side by side on a table in front of the person.`
      : "",
    `Give {${photos > 1 ? '"nombre": 2, ' : ""}"objet": "what the product is, with its real size in centimetres, in at most 20 words", "prise": "tenir" | "montrer" | "utiliser" | "cote", "comment": "one English sentence of at most 40 words: where each hand is, how the fingers hold or touch the product, at what height, which side faces the camera"}.`,
    geste === "auto"
      ? '"prise": "tenir" for a product one person easily holds; "cote" for anything too big or too heavy to hold (furniture, fridge, large battery, vehicle).'
      : `"prise" is "${geste}": ${VOULU[geste]}`,
    'A single still moment, no movement, and never describe the person\'s face or clothes.',
  ]
    .filter(Boolean)
    .join("\n");
}

export const demandePersonnes = (photos: number) =>
  `The photo is a white sheet with ${photos} photos of people. Several of them may show the SAME person. Answer {"nombre": how many really different people there are in total}.`;

const propre = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/["*]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");

function objet(r: string | null): Record<string, unknown> {
  try {
    return JSON.parse(r?.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}

// Réponse de l'IA, ou une prise simple quand elle ne répond pas
export function lireRegard(r: string | null, geste: GesteProduit, photos = 1): VueProduit {
  const x = objet(r);
  const prise = geste !== "auto" ? geste : estGeste(x.prise) && x.prise !== "auto" ? x.prise : "tenir";
  return { nombre: photos > 1 ? lireNombre(r, photos) : 1, objet: propre(x.objet, 600), prise, comment: propre(x.comment, 800) || VOULU[prise] };
}

// Combien de personnes (ou de produits) différentes ; sans réponse, une par photo
export function lireNombre(r: string | null, photos: number) {
  const n = Number(objet(r).nombre);
  return Number.isInteger(n) && n > 0 && n < 100 ? n : photos;
}

const point = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

// Description de l'image. « personnes », « produit » et « decor » sont les noms des photos de référence. Plusieurs photos
// de personnes ou de produits sont réunies sur une planche blanche (voir planche dans envoi-photo.ts).
export function descriptionImage(
  v: VueProduit | null,
  noms: { personnes: string; produit: string; decor?: string },
  gens: { photos: number; nombre: number } = { photos: 1, nombre: 1 },
) {
  const plusieurs = (v?.nombre ?? 1) > 1;
  const { personnes, produit, decor } = noms;
  const qui =
    gens.photos < 2
      ? `The same ${personnes} as in their reference image: same number of people, same faces, same hair, same clothes.`
      : gens.nombre > 1
        ? `The reference image "${personnes}" is a sheet showing ${gens.nombre} different people. All ${gens.nombre} are together in the scene as one natural group, each person once, with exactly their own face, hair and clothes; no other person, nobody duplicated or mixed with another.`
        : `The reference image "${personnes}" is a sheet showing the SAME single person in several photos. Exactly one person in the scene: same face, same hair, same clothes as in the first photo.`;
  const sujet = gens.photos > 1 && gens.nombre > 1 ? "The first person of the sheet" : "The main person";
  return [
    qui,
    decor
      ? `They are in the ${decor} exactly as in its reference image.`
      : gens.photos > 1
        ? "The place is the one behind the person in the first photo of the sheet."
        : "They stay in the same place as in their reference image, same background and light.",
    ...(v
      ? [
          plusieurs
            ? `The reference image "${produit}" is a sheet showing ${v.nombre} different products${v.objet ? ` (${v.objet})` : ""}. ${sujet} now presents all ${v.nombre} of them in the scene.`
            : `${sujet} now has the ${produit} from its reference image${v.objet ? ` (${v.objet})` : ""}.`,
          point(v.comment),
          plusieurs
            ? "Every product keeps its real size, shape, colours and label. A held product is really wrapped by the fingers with firm natural contact, the others rest firmly on a surface; nothing floats, and the labels face the camera."
            : v.prise === "cote"
              ? `The ${produit} rests firmly on its base at its real size next to the person, and the hand really touches it.`
              : `The fingers really wrap around the ${produit} with firm natural contact and a small contact shadow; it never floats, it has its real size compared with the hands and the face, and the fingers do not cover its logo or label.`,
          plusieurs
            ? `Exactly ${v.nombre} products, each one appears once: none is missing, duplicated or merged with another. Hands hold nothing else.`
            : `Only one ${produit} in the image. The hand that touches it holds nothing else.`,
        ]
      : []),
    gens.photos > 1 || plusieurs ? "The white sheets themselves are not in the scene: one single real photograph." : "",
    !v || v.prise === "cote"
      ? `Full shot: ${gens.nombre > 1 ? "every person" : "the person"}${v ? ` and ${plusieurs ? "all the products" : "the whole product"}` : ""} entirely visible.`
      : `Medium shot from the waist up: ${gens.nombre > 1 ? "every face" : "the face"}, both hands and ${plusieurs ? "all the products" : "the whole product"} are clearly visible and sharp.`,
  ]
    .filter(Boolean)
    .join(" ");
}

// Ajouté au texte de la vidéo : le produit reste le même, dans la main, jusqu'à la fin
const ACTION_PRODUIT: Record<GesteProduit, string> = {
  auto: "Le produit est déjà avec la personne sur la première image : elle le garde et le présente naturellement jusqu'à la fin.",
  tenir: "La personne tient déjà le produit sur la première image : elle le garde en main jusqu'à la fin, sans le lâcher.",
  montrer: "La personne tient déjà le produit sur la première image : elle l'avance doucement vers la caméra, puis le garde en main jusqu'à la fin.",
  utiliser: "La personne a déjà le produit en main sur la première image : elle l'utilise avec des gestes simples et le garde jusqu'à la fin.",
  cote: "La personne est à côté du produit, une main posée dessus : elle le montre de l'autre main ; le produit ne bouge pas.",
};
// La suite des gestes choisis : l'image de départ montre le premier, la vidéo enchaîne les autres
const ENSUITE: Record<PriseProduit, string> = {
  tenir: "elle prend bien le produit en main et le tient devant elle",
  montrer: "elle avance doucement le produit vers la caméra pour bien le montrer",
  utiliser: "elle utilise le produit avec des gestes simples",
  cote: "elle repose le produit à côté d'elle et garde une main posée dessus",
};
export function actionProduit(gestes: GesteProduit[], nombre = 1) {
  const [premier = "auto", ...suite] = gestes;
  const debut =
    nombre > 1
      ? `Les ${nombre} produits sont déjà avec la personne sur la première image : elle les présente l'un après l'autre avec des gestes simples. Aucun produit n'apparaît, ne disparaît ou ne change jusqu'à la fin.`
      : suite.length
        ? premier === "cote"
          ? "Sur la première image, la personne est à côté du produit, une main posée dessus."
          : "La personne tient déjà le produit sur la première image."
        : ACTION_PRODUIT[premier];
  const puis = suite.filter((g): g is PriseProduit => g !== "auto").map((g) => ENSUITE[g]);
  if (!puis.length) return debut;
  const enchaine = puis.join(" ; puis ");
  return nombre > 1
    ? `${debut} Pour chaque produit, dans cet ordre et sans à-coup : ${enchaine}.`
    : `${debut} Ensuite, dans cet ordre et sans à-coup : ${enchaine}. C'est toujours le même produit, jusqu'à la fin.`;
}

export const actionLieux = (lieux: number) =>
  lieux > 1 ? `Il y a ${lieux} lieux : la publicité passe d'un lieu à l'autre, dans l'ordre, une vidéo ou plus par lieu. Les images de départ sont déjà faites : ne décris pas les lieux et ne demande aucun nouveau lieu.` : "";
