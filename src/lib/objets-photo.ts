// Lip-sync : « prends la 003 Ultra Thin », « ilay fahatelo », « the red one » → le bon objet de la photo.
// L'IA du PC lit la photo (couleurs, textes, ordre de gauche à droite) ; ici : consigne, mots malgaches, réponse vérifiée.

export type ObjetPhoto = { rang: number; couleur: string; texte: string; forme: string };
// « boite » : place de l'objet dans la photo, de 0 à 1000 (absente si la réponse n'en donne pas une bonne)
export type Boite = [number, number, number, number];
// « prise », « repose » : secondes où la main prend et repose l'objet (écrites, ou dites par la voix), si elles sont connues
export type Cible = ObjetPhoto & { demande: string; prendre: boolean; boite?: Boite; prise: number | null; ecrite: boolean; repose: number | null; reposer: boolean };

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
  [/\bsiny\b(?! \()/giu, "jug, pitcher"],
  [/\b((?:m?ampiakatra|ampiakaro|mampidina|ampidino|mampihetsika|ahetseho)(?: [\p{L}]+){0,2} (?:ny|ilay) pej[iy](?:n[\p{L}'’]*)?)/giu, "scroll the page to read further: the finger slides UPWARD on the glass"],
  [/\b(pej[iy](?:n['’]?[\p{L}]*)?)(?! \()(?![\p{L}'’])/giu, "page shown on the screen, not a price"],
];
// « Omen'ilay vehivavy ny lehilahy ny harona » : l'IA inversait celle qui donne et celui qui reçoit (02/01/2027). Le malgache met le
// verbe d'abord, et celui qui agit collé derrière lui.
const AGENT = /(?<![\p{L}'’])(?!(?:amin|anatin|ambonin|ambanin|akaikin|alohan|aorian|momban|ankavanan|ankavian|afovoan|sisin|lohan|tanan|tavan|pej[iy]n?)['’])(\p{L}{3,}n['’](?:(?:ilay|ity|io|ireo|ny) \p{L}+|i \p{L}+))/giu;
const PERSONNES: [RegExp, string][] = [[/vehivavy/i, "the woman"], [/lehilahy/i, "the man"], [/zazalahy/i, "the boy"], [/zazavavy/i, "the girl"], [/zaza|ankizy/i, "the child"]];
const agent = (x: string) => {
  const qui = x.replace(/^.*?['’]/, ""), en = PERSONNES.find(([m]) => m.test(qui))?.[1];
  return `${x} (= done BY ${en ?? `"${qui}"`})`;
};
export const motsMalgaches = (texte: string) => {
  const t = MALGACHE.reduce((t, [m, en]) => t.replace(m, (x) => `${x} (${en})`), texte.replace(AGENT, agent));
  return t.includes("(= done BY ") ? `${t}\n(Malagasy puts the verb first: whoever is marked "done BY" acts and holds the thing first; with a verb of giving, the next person named RECEIVES it.)` : t;
};

export const CONSIGNE_OBJETS = `You look at one photo and a request. The request can be in ANY language (some words are translated in brackets): first understand its colours, ordinal numbers and names in English. It says what with objects of the photo.
1. "objets": list EVERY product or item standing within reach of the person, strictly from the LEFT of the image to the RIGHT. Never list plants, pots, furniture, shelves, decoration, clothes, jewellery or anything in the background. For each: "rang" (1 = leftmost), "couleur" (precise main colour in English: red, dark red, burgundy, light blue, navy, turquoise, beige, gold...), "texte" (the letters or numbers really readable on it, "" if none), "forme" (one English word: box, bottle...).
2. "cibles": only the objects the person must take, hold, show or point at, in the order of the request. For each: "demande" (the words of the request that name it) "rang" (the rang of the matching object, 0 if none matches) and "prendre" (true if the person must take, pick up, lift, hold or present it in the hand; false if they only point at it, look at it or talk about it, or if it is already in their hand in the photo) and "boite": the tight bounding box of that object alone in the image, [x0, y0, x1, y1], from 0 to 1000 (0,0 = top left). Match by readable text first, then colour, then position. A position counts from the left unless the request says from the right. "last" is the rightmost. A position given with a colour counts only the objects of that colour ("the second red one" = the second among the red ones). When several objects share a colour, the text or the position given in the request decides.
Colours and words in the request do not have to be exact: choose the object that matches best.
   Also for each target: "prise_ecrite": the second when it must be taken IF the request writes a time for it ("at 1 second", "1 s"), else null. "repose_ecrite": the second when it must be put back or put down if the request writes one, else null. "reposer": true if the request asks to put it back or down. "prise_voix": the start time of the voice word that names this object (its text, number, colour, rank or brand), else null.
   The voice words come with their start time in seconds. They were written down by a machine, often badly: a name can be spelled as it sounds ("0-0-3" = 003, "chunke" = Juncai). Never invent a time: null if no word fits. The voice only gives times, it never adds a target, unless the request says to take the objects that the voice names.
3. "pronom": the pronoun for the person in English, from how the person looks: "her", "his" or "their".
Reply with ONE JSON object only: {"objets": [...], "cibles": [...], "pronom": "..."}`;

const seconde = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
const net = (v: unknown, max: number) => String(v ?? "").replace(/[\r\n"{}<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function lireBoite(v: unknown): Boite | null {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const b = v.map((n) => Math.round(Number(n)));
  if (b.some((n) => !Number.isFinite(n) || n < 0 || n > 1000) || b[2] - b[0] < 5 || b[3] - b[1] < 5) return null;
  return b as Boite;
}

export function lireObjets(reponse: string | null): { objets: ObjetPhoto[]; cibles: Cible[]; pronom: "her" | "his" | "their" } | null {
  if (!reponse) return null;
  const t = reponse.replace(/<think>[\s\S]*?<\/think>/g, "");
  let j: { objets?: unknown; cibles?: unknown; pronom?: unknown } | null = null;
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
    return o ? [{ ...o, demande: net(x.demande, 80), prendre: x.prendre !== false, prise: seconde(x.prise_ecrite) ?? seconde(x.prise_voix), ecrite: seconde(x.prise_ecrite) !== null, repose: seconde(x.repose_ecrite), reposer: x.reposer === true || seconde(x.repose_ecrite) !== null, ...(lireBoite(x.boite) ? { boite: lireBoite(x.boite)! } : {}) }] : [];
  });
  return { objets, cibles, pronom: j?.pronom === "her" || j?.pronom === "his" ? j.pronom : "their" };
}

// La demande finit par « remets-la » : le dernier objet pris est reposé. L'IA du PC l'oublie parfois en malgache.
const PRENDRE = /\b(raiso|ndrao|mandray|alao|maka|tazomy|take|grab|pick|prends|prenez|prendre|prend|attrape)\b/gi;
const REPOSER = /\b(avereno|averiny?|mamerina|apetraho|apetrany|mametraka|put (?:it|them|this|that)? ?(?:back|down)|repose[rz]?|remets|remettre|remettez)\b/gi;
export function finitParReposer(gestes: string) {
  const dernier = (r: RegExp) => [...gestes.matchAll(r)].at(-1)?.index ?? -1;
  return dernier(REPOSER) > dernier(PRENDRE);
}

const RANG = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
export const nommer = (o: ObjetPhoto, total: number) =>
  `the ${[o.couleur.toLowerCase(), o.forme.toLowerCase()].filter(Boolean).join(" ")}${o.texte ? ` marked “${o.texte}”` : ""}${total > 1 ? ` (${RANG[o.rang] ?? `number ${o.rang}`} from the left)` : ""}`;

// Gestes où un objet pourrait être pris : l'IA du PC lit alors la photo et décide. Anglais, français, malgache, autres
// langues courantes ; les écritures non latines sont toujours lues.
const PRISE =
  /\b(tak(e|es|ing)|grab|pick|hold|lift|show|present|get(s)? the|pren(d|ds|ant|dre|ez|nent)?\b|saisi|attrap|montr|presente|tien|tenant|soulev|raiso|raisin|ndrais|ndrao|ndray|mandray|alao\b|maka\b|haka\b|tazom|mitazona|tano\b|aseh|mampiseho|ambarat|apetrah|avereno|coge|agarr|toma|muestr|nimm|zeig|halt|prend[ei]|mostra|pega|segura)|[^\u0000-\u024f\u2000-\u206f\u20a0-\u20cf]/i;
export const objetAPrendre = (gestes: string) => PRISE.test(gestes.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
