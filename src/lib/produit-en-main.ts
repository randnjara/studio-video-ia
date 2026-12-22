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

export type VueProduit = { objet: string; prise: PriseProduit; comment: string };

export const CONSIGNE_REGARD =
  "You prepare a photo shoot for an advertisement. You look at the photo of a product and say how a person really handles it. Answer with ONE JSON object only.";

const VOULU: Record<PriseProduit, string> = {
  tenir: "The person holds the product in the hand or both hands.",
  montrer: "The person presents the product toward the camera, label or front side facing the camera.",
  utiliser: "The person is using the product the way it is really used.",
  cote: "The product rests on the floor or on a table and the person stands beside it, one hand on it.",
};

export function demandeRegard(geste: GesteProduit, nom: string) {
  return [
    nom.trim() ? `The seller calls this product: "${nom.trim().slice(0, 120)}".` : "",
    'Give {"objet": "what the product is, with its real size in centimetres, in at most 20 words", "prise": "tenir" | "montrer" | "utiliser" | "cote", "comment": "one English sentence of at most 40 words: where each hand is, how the fingers hold or touch the product, at what height, which side faces the camera"}.',
    geste === "auto"
      ? '"prise": "tenir" for a product one person easily holds; "cote" for anything too big or too heavy to hold (furniture, fridge, large battery, vehicle).'
      : `"prise" is "${geste}": ${VOULU[geste]}`,
    'A single still moment, no movement, and never describe the person\'s face or clothes.',
  ]
    .filter(Boolean)
    .join("\n");
}

const propre = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/["*]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");

// Réponse de l'IA, ou une prise simple quand elle ne répond pas
export function lireRegard(r: string | null, geste: GesteProduit): VueProduit {
  let x: Record<string, unknown> = {};
  try {
    x = JSON.parse(r?.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as Record<string, unknown>;
  } catch {
    x = {};
  }
  const prise = geste !== "auto" ? geste : estGeste(x.prise) && x.prise !== "auto" ? x.prise : "tenir";
  return { objet: propre(x.objet, 200), prise, comment: propre(x.comment, 400) || VOULU[prise] };
}

const point = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

// Description de l'image. « personnes », « produit » et « decor » sont les noms des photos de référence.
export function descriptionImage(v: VueProduit, noms: { personnes: string; produit: string; decor?: string }) {
  return [
    `The same ${noms.personnes} as in their reference image: same number of people, same faces, same hair, same clothes.`,
    noms.decor ? `They are in the ${noms.decor} exactly as in its reference image.` : "They stay in the same place as in their reference image, same background and light.",
    `The main person now has the ${noms.produit} from its reference image${v.objet ? ` (${v.objet})` : ""}.`,
    point(v.comment),
    v.prise === "cote"
      ? `The ${noms.produit} rests firmly on its base at its real size next to the person, and the hand really touches it.`
      : `The fingers really wrap around the ${noms.produit} with firm natural contact and a small contact shadow; it never floats, it has its real size compared with the hands and the face, and the fingers do not cover its logo or label.`,
    `Only one ${noms.produit} in the image. The hand that touches it holds nothing else.`,
    v.prise === "cote"
      ? "Full shot: the person and the whole product are entirely visible."
      : "Medium shot from the waist up: the face, both hands and the whole product are clearly visible and sharp.",
  ].join(" ");
}

// Ajouté au texte de la vidéo : le produit reste le même, dans la main, jusqu'à la fin
export const ACTION_PRODUIT: Record<GesteProduit, string> = {
  auto: "Le produit est déjà avec la personne sur la première image : elle le garde et le présente naturellement jusqu'à la fin.",
  tenir: "La personne tient déjà le produit sur la première image : elle le garde en main jusqu'à la fin, sans le lâcher.",
  montrer: "La personne tient déjà le produit sur la première image : elle l'avance doucement vers la caméra, puis le garde en main jusqu'à la fin.",
  utiliser: "La personne a déjà le produit en main sur la première image : elle l'utilise avec des gestes simples et le garde jusqu'à la fin.",
  cote: "La personne est à côté du produit, une main posée dessus : elle le montre de l'autre main ; le produit ne bouge pas.",
};
