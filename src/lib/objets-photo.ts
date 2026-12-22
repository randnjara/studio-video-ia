// Lip-sync : « prends la 003 Ultra Thin », « ilay fahatelo », « the red one » → le bon objet de la photo.
// L'IA du PC lit la photo (couleurs, textes, ordre de gauche à droite) ; ici : consigne, mots malgaches, réponse vérifiée.

export type ObjetPhoto = { rang: number; couleur: string; texte: string; forme: string };
export type Cible = ObjetPhoto & { demande: string; prendre: boolean };

// L'IA comprend mal le malgache : les mots qui désignent un objet sont donnés aussi en anglais
const MALGACHE: [RegExp, string][] = [
  [/\b(voalohany|voalohan[- ]?dahatra)\b/gi, "first"],
  [/\b(faharoa|faha[- ]?roa|faha[- ]?2)\b/gi, "second"],
  [/\b(fahatelo|faha[- ]?telo|faha[- ]?3)\b/gi, "third"],
  [/\b(fahaefatra|fahefatra|faha[- ]?efatra|faha[- ]?4)\b/gi, "fourth"],
  [/\b(fahadimy|faha[- ]?dimy|faha[- ]?5)\b/gi, "fifth"],
  [/\b(fahaenina|fahenina|faha[- ]?enina|faha[- ]?6)\b/gi, "sixth"],
  [/\b(fahafito|faha[- ]?fito|faha[- ]?7)\b/gi, "seventh"],
  [/\b(fahavalo|faha[- ]?valo|faha[- ]?8)\b/gi, "eighth"],
  [/\b(fahasivy|faha[- ]?sivy|faha[- ]?9)\b/gi, "ninth"],
  [/\b(fahafolo|faha[- ]?folo|faha[- ]?10)\b/gi, "tenth"],
  [/\b(farany)\b/gi, "last"],
  [/\b(afovoany|antenatenany)\b/gi, "middle"],
  [/\b(ankavia|havia)\b/gi, "left side of the image"],
  [/\b(ankavanana|havanana)\b/gi, "right side of the image"],
  [/\b(volomboasary|laoranjy)\b/gi, "orange"],
  [/\b(volomparasy|voloparasy)\b/gi, "purple"],
  [/\b(volontany|volon-tany)\b/gi, "brown"],
  [/\b(volondavenona|volon-davenona)\b/gi, "grey"],
  [/\b(volamena)\b/gi, "gold"],
  [/\b(volafotsy)\b/gi, "silver"],
  [/\b(mavokely|mavo kely|roza)\b/gi, "pink"],
  [/\b(manga maivana|manga tanora)\b/gi, "light blue"],
  [/\b(manga antitra|manga matroka)\b/gi, "dark blue"],
  [/\b(mena antitra|mena matroka)\b/gi, "dark red"],
  [/\b(beizy|volom-pasika|volompasika)\b/gi, "beige"],
  [/\b(turquoise|manga maitso|maitso manga)\b/gi, "turquoise"],
  [/\b(maitso tanora|maitso maivana)\b/gi, "light green"],
  [/\b(maitso antitra|maitso matroka)\b/gi, "dark green"],
  [/\b(volon-tsokola|sokola)\b/gi, "brown"],
  [/\b(volom-bolamena)\b/gi, "gold"],
  [/\b(volom-bolafotsy)\b/gi, "silver"],
  [/\b(mavo)\b(?! \()/gi, "yellow"],
  [/\b(mena)\b(?! (?:antitra|matroka))/gi, "red"],
  [/(?<!maitso )\b(manga)\b(?! (?:maitso|maivana|tanora|antitra|matroka))/gi, "blue"],
  [/\b(maitso)\b(?! (?:manga|tanora|maivana|antitra|matroka))/gi, "green"],
  [/\b(fotsy)\b/gi, "white"],
  [/\b(mainty)\b/gi, "black"],
  [/\b(raiso|ndrao|mandray|alao|maka|tazomy|mitazona|tano)\b/gi, "take"],
  [/\b(asehoy|aseho|mampiseho)\b/gi, "show"],
  [/\b(tondroy|atondroy|atoroy|manondro)\b/gi, "point at, not take"],
  [/\b(apetraho|mametraka|avereno|mamerina)\b/gi, "put back"],
  [/\b(avy eo|dia avy eo)\b/gi, "then"],
];
export const motsMalgaches = (texte: string) => MALGACHE.reduce((t, [m, en]) => t.replace(m, (x) => `${x} (${en})`), texte);

export const CONSIGNE_OBJETS = `You look at one photo and a request. The request can be in ANY language (some words are translated in brackets): first understand its colours, ordinal numbers and names in English. It says what with objects of the photo.
1. "objets": list EVERY product or item standing within reach of the person, strictly from the LEFT of the image to the RIGHT. Never list plants, pots, furniture, shelves, decoration, clothes, jewellery or anything in the background. For each: "rang" (1 = leftmost), "couleur" (precise main colour in English: red, dark red, burgundy, light blue, navy, turquoise, beige, gold...), "texte" (the letters or numbers really readable on it, "" if none), "forme" (one English word: box, bottle...).
2. "cibles": only the objects the person must take, hold, show or point at, in the order of the request. For each: "demande" (the words of the request that name it) "rang" (the rang of the matching object, 0 if none matches) and "prendre" (true if the person must take, pick up, lift, hold or present it in the hand; false if they only point at it, look at it or talk about it). Match by readable text first, then colour, then position. A position counts from the left unless the request says from the right. "last" is the rightmost. A position given with a colour counts only the objects of that colour ("the second red one" = the second among the red ones). When several objects share a colour, the text or the position given in the request decides.
Colours and words in the request do not have to be exact: choose the object that matches best.
3. "scene": one short English sentence: who the person is (apparent age, clothes with colours) and what they stand or sit behind or beside. No product names.
Reply with ONE JSON object only: {"objets": [...], "cibles": [...], "scene": "..."}`;

const net = (v: unknown, max: number) => String(v ?? "").replace(/[\r\n"{}<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function lireObjets(reponse: string | null): { objets: ObjetPhoto[]; cibles: Cible[]; scene: string } | null {
  if (!reponse) return null;
  const t = reponse.replace(/<think>[\s\S]*?<\/think>/g, "");
  let j: { objets?: unknown; cibles?: unknown; scene?: unknown } | null = null;
  try {
    j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  const objets = (Array.isArray(j?.objets) ? j.objets : []).slice(0, 40).map((o, i): ObjetPhoto => {
    const x = (o ?? {}) as Record<string, unknown>;
    return { rang: i + 1, couleur: net(x.couleur, 40), texte: net(x.texte, 60), forme: net(x.forme, 30) || "object" };
  });
  if (!objets.length) return null;
  const cibles = (Array.isArray(j?.cibles) ? j.cibles : []).slice(0, 12).flatMap((c): Cible[] => {
    const x = (c ?? {}) as Record<string, unknown>;
    const o = objets[Math.round(Number(x.rang)) - 1];
    return o ? [{ ...o, demande: net(x.demande, 80), prendre: x.prendre !== false }] : [];
  });
  return { objets, cibles, scene: net(j?.scene, 240) };
}

const RANG = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
export const nommer = (o: ObjetPhoto, total: number) =>
  `the ${[o.couleur.toLowerCase(), o.forme.toLowerCase()].filter(Boolean).join(" ")}${o.texte ? ` marked “${o.texte}”` : ""}${total > 1 ? ` (${RANG[o.rang] ?? `number ${o.rang}`} from the left)` : ""}`;
