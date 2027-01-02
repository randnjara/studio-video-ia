// « Intelligent Interaction Engine » : ce que les personnes font aux objets, aux écrans et entre elles, et ce que cela change.
// Le même code sert à tous les menus qui animent une image. Rien n'est particulier à un objet, à une application ou à un jeu :
// 1. demandeInteraction : le texte du clip (en anglais) dit-il un geste qui a une conséquence, ou un écran utilisé ? Sinon rien
//    de plus n'est calculé.
// 2. CONSIGNE_APRES : l'état du monde au dernier instant du clip, et les questions qui permettent de le vérifier.
// 3. promptApres : l'image « après », faite à partir de l'image de départ (worker/apres.py garde tout ce qui n'a pas changé) ;
//    le clip va de l'une à l'autre, la séquence suivante part de ce nouvel état.
// 4. CONSIGNE_USAGE : l'écran, et ce qui y est touché (worker/interface.py le fait répondre au moment du contact).
// Sans import (tests/interactions.test.ts).

export type Verif = { q: string; oui: boolean };
export type Apres = { apres: string; verifs: Verif[] };
export type Touche = { nom: string; boite: [number, number, number, number]; genre: "bouton" | "element"; geste?: "scroll" | "swipe" | "drag"; sens?: "up" | "down" | "left" | "right" };
// neutre : le texte du clip sans rien dire de ce que montre l'écran, pour un écran uni pendant le calcul (worker/incruster.py)
export type Usage = { coins: [number, number][]; touches: Touche[]; neutre?: string };

// Gestes qui laissent une trace : un objet change de place, de main, de contenu ou de forme
const GESTE =
  /\b(tak(?:e|es|ing)|pick(?:s|ing)?|lift(?:s|ing)?|grab(?:s|bing)?|put(?:s|ting)?|plac(?:e|es|ing)|set(?:s|ting)? (?:it|the|down|back|on)|lay(?:s|ing)?|giv(?:e|es|ing)|hand(?:s|ing) (?:it|the|over|him|her|them|a|an)|offer(?:s|ing)?|receiv(?:e|es|ing)|pass(?:es|ing) (?:it|the|him|her)|pour(?:s|ing)?|fill(?:s|ing)?|empt(?:y|ies|ying)|open(?:s|ing)?|clos(?:e|es|ing)|drop(?:s|ping)?|throw(?:s|ing)?|catch(?:es|ing)?|cut(?:s|ting)?|break(?:s|ing)?|remov(?:e|es|ing)|insert(?:s|ing)?|plug(?:s|ging)?|stack(?:s|ing)?|wear(?:s)?|put(?:s)? on|turn(?:s)? (?:on|off)|switch(?:es)? (?:on|off)|eat(?:s|ing)?|drink(?:s|ing)?|writ(?:e|es|ing)|draw(?:s|ing)?|paint(?:s|ing)?|push(?:es|ing)?|pull(?:s|ing)?)\b/i;
// « opens his hands », « puts his hands on his hips » : le corps seul, aucune conséquence
const CORPS = /\b(?:open|clos|put|plac|lift|lay|set|drop|push|pull|cut|rais|tak)\w*\s+(?:up |down |back )?(?:both |one |two |his |her |their |the |right |left |nearest |other |own )*(?:hands?|arms?|fingers?|eyes?|mouth|palms?|fists?|head|legs?|knees?|breath)\b|\btak(?:e|es|ing)\s+(?:[\w-]+,? ){0,3}(?:steps?|strides?)\b/gi;
export const laisseUneTrace = (texte: string) => GESTE.test(texte.replace(CORPS, " "));

const ECRAN = /\b(screen|display|smartphone|phone|tablet|laptop|computer|monitor|touchpad|touchscreen|mouse|keyboard|app|website|web page|interface|terminal)\b/i;
const TOUCHE = /\b(tap(?:s|ping)?|point(?:s|ing)?|touch(?:es|ing)?|click(?:s|ing)?|press(?:es|ing)?|select(?:s|ing)?|choos(?:e|es|ing)|swip(?:e|es|ing)|scroll(?:s|ing)?|typ(?:e|es|ing)|drag(?:s|ging)?|flick(?:s|ing)?|slid(?:e|es|ing))\b/i;
export const utiliseUnEcran = (texte: string) => ECRAN.test(texte) && TOUCHE.test(texte);

function json(texte: string | null | undefined): Record<string, unknown> | null {
  const brut = (texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
  if (!brut) return null;
  try {
    return JSON.parse(brut) as Record<string, unknown>;
  } catch {
    return null;
  }
}
const net = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

// --- L'état après l'action ---
export const CONSIGNE_APRES = `You look at the FIRST picture of a short video clip, and you are told what happens in the clip. Think like a physicist: who touches what, with which hand, what moves, what changes, and how things are at the LAST instant of the clip.
Reply with ONE JSON object only:
{"lasting": true, "after": "...", "checks": [{"q": "...", "yes": true}]}
- "lasting": true only when something other than the bodies is different at the end: an object in another place or in another hand, a container filled or emptied, a door, a lid or a box opened, an object worn, cut, switched on... false when everything comes back exactly as in the first picture, or when only bodies, faces or screens move.
- "after": what is different at the last instant, as a still picture, present tense, at most 90 words. Say where every moved object now is (on which surface, in whose hand, at what place of the picture) and what is now at the place it left ("the spot on the table where it stood is empty"). For a container: how full it is now, and how much is left in the one it came from. Say how each person who acted stands or sits now and where both hands are. Never describe the movement, only its result. Nobody and nothing that is not in the first picture, unless the clip says so.
- "checks": 2 to 4 short yes/no questions that somebody who sees only the last picture can answer and that prove the result: the object at its new place, the old place empty, the level of the liquid, exactly one of each object that moved. "yes": the answer when the result is right.`;
export const demandeApres = (texte: string) => `What happens in the clip: ${texte}`;

export function lireApres(texte: string | null | undefined): Apres | "rien" | null {
  const j = json(texte);
  if (!j || typeof j.lasting !== "boolean") return null;
  if (!j.lasting) return "rien";
  const apres = net(j.after, 900);
  const verifs = (Array.isArray(j.checks) ? (j.checks as Record<string, unknown>[]) : []).slice(0, 4).flatMap((c): Verif[] => {
    const q = net(c?.q, 200);
    return q && typeof c.yes === "boolean" ? [{ q, oui: c.yes }] : [];
  });
  return apres && verifs.length ? { apres, verifs } : null;
}

export const promptApres = (a: Apres) =>
  `The same picture a few seconds later, seen by the same fixed camera. ${a.apres.replace(/([^.!?])$/, "$1.")} Everything else is exactly as in picture 1: the same people with the same faces, hair and clothes, the same objects with their exact shape, size, colours and labels, the same place, light and framing. Each object exists only once. Natural hands with five fingers that really hold what they hold. One single photorealistic picture, no text added.`;

// --- La vérification : des questions fermées, l'une après l'autre ---
export const CONSIGNE_VERIF = `You look at ONE picture and answer yes/no questions about what is REALLY visible in it. Look at the picture first, never guess from the question. Reply with ONE JSON object only: {"seen": "one sentence about the objects and hands really visible", "answers": [true, false]} with exactly one answer per question, in order: true for yes, false for no.`;
const TOUJOURS: Verif[] = [
  { q: "Is there an extra hand, an extra arm or an extra finger that belongs to nobody?", oui: false },
  { q: "Is an object floating in the air without being held or resting on anything?", oui: false },
];
export const verifsDe = (a: Apres) => [...a.verifs, ...TOUJOURS];
export const demandeVerif = (v: Verif[]) => v.map((x, k) => `${k + 1}. ${x.q}`).join("\n");
// Ce qui ne va pas (liste vide : tout est bon) ; null : réponse illisible
export function lireVerif(texte: string | null | undefined, v: Verif[]): string[] | null {
  const r = json(texte)?.answers;
  if (!Array.isArray(r) || r.length !== v.length || r.some((x) => typeof x !== "boolean")) return null;
  return v.flatMap((x, k) => (r[k] === x.oui ? [] : [x.q]));
}

// --- L'écran utilisé ---
export const CONSIGNE_USAGE = `You look at the FIRST picture of a video clip, and you are told what happens in the clip. Somebody uses a screen of this picture (phone, tablet, computer, television, terminal). Find that screen and what is touched or clicked on it.
Reply with ONE JSON object only:
{"device": "phone", "corners": [[x, y], [x, y], [x, y], [x, y]], "touches": [{"name": "...", "box": [x0, y0, x1, y1], "kind": "item", "gesture": "tap", "direction": "up"}], "plain": "..."}
- All numbers are integers from 0 to 1000 (0,0 = top left of the picture, 1000,1000 = bottom right).
- "corners": the four corners of the LIT display area only, without the black frame of the device, in this order: top left, top right, bottom right, bottom left of the display.
- "touches": only what the clip says is touched, tapped, clicked or chosen on this screen, in that order, each with the tight box of the thing really drawn there now. "kind": "button" for a button, a key or a menu entry, "item" for a picture, a card, an icon or a product in a list. A finger pointed right at an element of the screen touches it. Where the clip and the whole request disagree on WHICH element, follow the clip: it is what will be seen. Nothing is invented: an element that is not visible is left out.
- "gesture": "tap" for a tap, a press or a click; "scroll" when a finger moves a page or a list; "swipe" for a quick flick to another page or picture; "drag" when a finger carries one element to another place. For "scroll" and "swipe", "box" is the part of the page that moves, without a fixed header or a fixed bar; for "drag", the element that is carried. "direction": where the FINGER moves: up, down, left or right (reading further down a page: the finger moves "up"). Leave "direction" out for a tap.
- "plain": what happens in the clip, rewritten in English in at most 90 words for somebody who films it with the display switched off: the same people, hands, movements, place and camera, but NOT ONE word about what the display shows (no page, grid, list, picture, product, text, button or colour of the screen). Say which hand holds the device and that it stays still, and that the other hand comes onto the glass, if something is touched. The hand that holds a phone or a tablet never touches its screen: when the clip touches it, the finger is ALWAYS the index finger of the person's other, free hand, which leaves its place, comes in front of the glass, touches it and goes back; correct the clip if it says otherwise, and never leave the touch out.
- No screen used in this clip, or its display is not visible: {"device": "none", "corners": [], "touches": []}.`;

// Lire la suite d'une page, c'est faire monter le doigt. L'IA écrivait parfois « descend » (« scroll down ») : le doigt allait à
// l'envers et la page, déjà en haut, ne bougeait pas (essai tablette du 02/01/2027). Le bas reste quand la personne le demande.
const DOIGT_VERS_LE_BAS = /remont\w* (?:dans |tout |en haut de )?(?:la |cette )?(?:page|liste)|(?:revien|retourn|retour)\w* (?:tout )?(?:en|vers le) haut|scroll\w* (?:back )?up\b|back to the top|pull\w* to refresh|(?:miverina|miakatra|mankany) (?:any |eny |ery )?ambony|(?:doigt|index|finger|rantsan\w*)[^.]{0,40}(?:vers le bas|descend|\bdown|midina|ambany)/i;
export function redresserDefilement(u: Usage, demande: string): Usage {
  if (!u.touches.some((t) => t.geste === "scroll" && t.sens !== "up" && t.sens !== "left" && t.sens !== "right") || DOIGT_VERS_LE_BAS.test(demande)) return u;
  const neutre = u.neutre
    ?.replace(/\b(from )?(?:the )?top (to|towards?) (?:the )?bottom\b/gi, "$1the bottom $2 the top")
    .replace(/\bdown(wards?)\b/gi, "up$1")
    .replace(/\b((?:slid|drag|mov|swip|scroll|glid|brush)\w*(?: [\w']+){0,4}) down\b(?! (?:on|onto|at)\b)/gi, "$1 up");
  return { ...u, touches: u.touches.map((t) => (t.geste === "scroll" && (!t.sens || t.sens === "down") ? { ...t, sens: "up" } : t)), ...(neutre ? { neutre } : {}) };
}

// Avec une vidéo de l'écran donnée par la personne, l'écran est cherché même si le texte ne dit pas qu'il est touché
const GLISSES = ["scroll", "swipe", "drag"] as const, SENS = ["up", "down", "left", "right"] as const;
export const demandeUsage = (texte: string, capture: boolean, demande = "") =>
  `What happens in the clip: ${texte}${demande ? `\nThe whole request, in any language (this clip may be only a part of it): ${demande.slice(0, 1500)}` : ""}${capture ? "\nA recording will be shown on the main screen visible in the picture: give its device and corners even if nobody touches it, with no touch." : ""}`;

export function lireUsage(texte: string | null | undefined): Usage | "aucun" | null {
  const j = json(texte);
  if (!j || typeof j.device !== "string") return null;
  if (/none/i.test(j.device)) return "aucun";
  const nombres = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && x >= 0 && x <= 1000);
  const c = j.corners;
  if (!Array.isArray(c) || c.length !== 4 || !c.every((p) => nombres(p, 2))) return null;
  const coins = (c as number[][]).map((p): [number, number] => [p[0] / 1000, p[1] / 1000]);
  const aire = coins.reduce((s, a, i) => s + a[0] * coins[(i + 1) % 4][1] - coins[(i + 1) % 4][0] * a[1], 0) / 2;
  const convexe = coins.every((a, i) => {
    const [b, d] = [coins[(i + 1) % 4], coins[(i + 2) % 4]];
    return (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]) > 0;
  });
  if (!convexe || aire < 0.003) return "aucun"; // trop petit ou de travers : il reste comme le moteur l'a fait
  const [g, h] = [Math.min(...coins.map((p) => p[0])) - 0.02, Math.min(...coins.map((p) => p[1])) - 0.02];
  const [d, b] = [Math.max(...coins.map((p) => p[0])) + 0.02, Math.max(...coins.map((p) => p[1])) + 0.02];
  const touches = (Array.isArray(j.touches) ? (j.touches as Record<string, unknown>[]) : []).slice(0, 12).flatMap((t): Touche[] => {
    if (!nombres(t?.box, 4)) return [];
    const [x0, y0, x1, y1] = (t.box as number[]).map((v) => v / 1000);
    const [geste, sens] = [GLISSES.find((x) => x === t.gesture), SENS.find((x) => x === t.direction)];
    const page = geste === "scroll" || geste === "swipe"; // elle peut remplir l'écran
    // Seulement ce qui est dans l'écran, et qui n'est pas l'écran entier
    if (x1 - x0 < 0.004 || y1 - y0 < 0.004 || x0 < g || y0 < h || x1 > d || y1 > b || (!page && (x1 - x0) * (y1 - y0) > 0.6 * aire)) return [];
    return [{ nom: net(t.name, 80), boite: [x0, y0, x1, y1], genre: t.kind === "button" ? "bouton" : "element", ...(geste ? { geste, ...(sens ? { sens } : {}) } : {}) }];
  });
  const neutre = net(j.plain, 1200);
  return { coins, touches, ...(neutre ? { neutre } : {}) };
}
