// « Intelligent Interaction Engine » : ce que les personnes font aux objets, aux écrans et entre elles, et ce que cela change.
// Le même code sert à tous les menus qui animent une image. Rien n'est particulier à un objet, à une application ou à un jeu :
// 1. CONSIGNE_SENS : l'IA dit, d'après le sens et non d'après des mots, si un écran est utilisé, comment, vers où va la page, et si
//    un geste laisse une trace. Sinon rien de plus n'est calculé. Les listes de mots ci-dessous ne servent que si elle ne répond pas.
// 2. CONSIGNE_APRES : l'état du monde au dernier instant du clip, et les questions qui permettent de le vérifier.
// 3. promptApres : l'image « après », faite à partir de l'image de départ (worker/apres.py garde tout ce qui n'a pas changé) ;
//    le clip va de l'une à l'autre, la séquence suivante part de ce nouvel état.
// 4. CONSIGNE_USAGE : l'écran, et ce qui y est touché (worker/interface.py le fait répondre au moment du contact).
// Sans import (tests/interactions.test.ts).

export type Verif = { q: string; oui: boolean };
export type Apres = { apres: string; verifs: Verif[] };
export type Touche = { nom: string; boite: [number, number, number, number]; genre: "bouton" | "element"; geste?: "scroll" | "swipe" | "drag"; sens?: "up" | "down" | "left" | "right"; vers?: [number, number, number, number] }; // vers : où un objet tiré est déposé
// neutre : le texte du clip sans rien dire de ce que montre l'écran, pour un écran uni pendant le calcul (worker/incruster.py)
export type Usage = { coins: [number, number][]; touches: Touche[]; neutre?: string; commande?: "mouse" | "touchpad" };

// Gestes qui laissent une trace : un objet change de place, de main, de contenu ou de forme
const GESTE =
  /\b(tak(?:e|es|ing)|pick(?:s|ing)?|lift(?:s|ing)?|grab(?:s|bing)?|put(?:s|ting)?|plac(?:e|es|ing)|set(?:s|ting)? (?:it|the|down|back|on)|lay(?:s|ing)?|giv(?:e|es|ing)|hand(?:s|ing) (?:it|the|over|him|her|them|a|an)|offer(?:s|ing)?|receiv(?:e|es|ing)|pass(?:es|ing) (?:it|the|him|her)|pour(?:s|ing)?|fill(?:s|ing)?|empt(?:y|ies|ying)|open(?:s|ing)?|clos(?:e|es|ing)|drop(?:s|ping)?|throw(?:s|ing)?|catch(?:es|ing)?|cut(?:s|ting)?|break(?:s|ing)?|remov(?:e|es|ing)|insert(?:s|ing)?|plug(?:s|ging)?|stack(?:s|ing)?|wear(?:s)?|put(?:s)? on|turn(?:s)? (?:on|off)|switch(?:es)? (?:on|off)|eat(?:s|ing)?|drink(?:s|ing)?|writ(?:e|es|ing)|draw(?:s|ing)?|paint(?:s|ing)?|push(?:es|ing)?|pull(?:s|ing)?)\b/i;
// « opens his hands », « puts his hands on his hips » : le corps seul, aucune conséquence
const CORPS = /\b(?:open|clos|put|plac|lift|lay|set|drop|push|pull|cut|rais|tak)\w*\s+(?:up |down |back )?(?:both |one |two |his |her |their |the |right |left |nearest |other |own )*(?:hands?|arms?|fingers?|eyes?|mouth|palms?|fists?|head|legs?|knees?|breath)\b|\btak(?:e|es|ing)\s+(?:[\w-]+,? ){0,3}(?:steps?|strides?)\b/gi;
export const laisseUneTrace = (texte: string) => GESTE.test(texte.replace(CORPS, " "));

const ECRAN = /\b(screen|display|smartphone|phone|tablet|laptop|computer|monitor|touchpad|touchscreen|mouse|keyboard|app|website|web page|interface|terminal)\b/i;
const TOUCHE = /\b(tap(?:s|ping)?|point(?:s|ing)?|touch(?:es|ing)?|click(?:s|ing)?|press(?:es|ing)?|select(?:s|ing)?|choos(?:e|es|ing)|swip(?:e|es|ing)|scroll(?:s|ing)?|typ(?:e|es|ing)|drag(?:s|ging)?|flick(?:s|ing)?|slid(?:e|es|ing))\b/i;
export const utiliseUnEcran = (texte: string) => ECRAN.test(texte) && TOUCHE.test(texte);

// --- Le sens de la demande ---
// page : ce que la personne veut voir de la page, jamais un mouvement : le sens du doigt s'en déduit
export type Sens = { ecran: boolean; tactile: boolean; page?: "suite" | "retour" | "suivante" | "precedente"; trace: boolean; secours?: true };
export const CONSIGNE_SENS = `You read what happens in ONE clip of a film, and the whole request of the person in any language (often Malagasy or French, with spelling mistakes). Understand the MEANING, never single words: a thing can be said in a thousand ways. You may also see the picture from which the clip starts.
Reply with ONE JSON object only:
{"screen_used": false, "device": "none", "operated_by": "none", "page": "none", "lasting": false}
- "screen_used": true when somebody operates a display in THIS clip: touches, chooses, writes, plays, buys, scrolls, closes, zooms, turns a page... with a finger, a mouse, a touchpad, a remote or a key. false when the device is only held, carried, shown or looked at, or when a finger only points at something that is not a display.
- "device": "phone", "tablet", "laptop", "computer", "tv", "terminal" or "none".
- "operated_by": "finger" when a fingertip is on the display itself, "pointer" for a mouse, a touchpad or a remote, "none" when no screen is used. A phone, a tablet and a payment or ticket terminal are operated by finger.
- "page": only when the content of the display moves: "further" to read or see what comes after, lower in the page or list; "back" to return towards its beginning; "next" for the next picture, card or screen; "previous" for the one before; else "none". Judge by what the person wants to SEE. "scroll down", "faire défiler vers le bas", "mampiakatra ny pejy", "mampidina ny pejy" and "jereo ny ambany" all mean "further"; "remonter en haut de la page", "scroll back up" and "miverina any ambony" mean "back".
- "lasting": true when, at the end of the clip, a THING (not a body, not what a display shows) is in another place, in another hand, or in another state than at the start: taken, put down, given, filled, emptied, opened, closed, worn, cut, eaten, switched on. false when only bodies, faces or screens move, when somebody only walks, dances, talks or gestures, or when the thing is back exactly as it was.`;
export const demandeSens = (texte: string, demande = "") => `Clip: ${texte}${demande ? `\nWhole request (this clip may be only a part of it): ${demande.slice(0, 1500)}` : ""}`;

const PAGES: Record<string, Sens["page"]> = { further: "suite", back: "retour", next: "suivante", previous: "precedente" };
export function lireSens(texte: string | null | undefined): Sens | null {
  const j = json(texte);
  if (!j || typeof j.screen_used !== "boolean" || typeof j.lasting !== "boolean") return null;
  const ecran = j.screen_used, page = ecran ? PAGES[String(j.page)] : undefined;
  return { ecran, tactile: ecran && (j.operated_by === "finger" || /phone|tablet|terminal/.test(String(j.device))), trace: j.lasting, ...(page ? { page } : {}) };
}
export const sensDeSecours = (texte: string): Sens => ({ ecran: utiliseUnEcran(texte), tactile: surTelephone(texte), trace: laisseUneTrace(texte), secours: true });
// Un téléphone se touche du doigt ; ailleurs, une souris clique
export const surTelephone = (texte: string) => /t[ée]l[ée]phone|\b(smart|i)?phones?\b|tablett?e?\b|ipad|finday|telefa?onina/i.test(texte);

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
export const demandeApres = (texte: string, etat?: string[]) => `What happens in the clip: ${texte}${etat?.length ? `\nWhat the story needs at the last instant: ${etat.join(" ")}` : ""}`;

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
{"device": "phone", "corners": [[x, y], [x, y], [x, y], [x, y]], "touches": [{"name": "...", "box": [x0, y0, x1, y1], "kind": "item", "gesture": "drag", "direction": "up", "to": [x0, y0, x1, y1]}], "plain": "..."}
- All numbers are integers from 0 to 1000 (0,0 = top left of the picture, 1000,1000 = bottom right). A box is always FOUR numbers, never a point.
- "corners": the four corners of the LIT display area only, without the black frame of the device, in this order: top left, top right, bottom right, bottom left of the display.
- "touches": only what the clip says is touched, tapped, clicked or chosen on this screen, in that order, each with the tight box of the thing really drawn there now. "kind": "button" for a button, a key or a menu entry, "item" for a picture, a card, an icon or a product in a list. A finger pointed right at an element of the screen touches it. Where the clip and the whole request disagree on WHICH element, follow the clip: it is what will be seen. Nothing is invented: an element that is not visible is left out.
- "gesture": "tap" for a tap, a press or a click; "scroll" when a finger moves a page or a list; "swipe" for a quick flick to another page or picture; "drag" when a finger carries one element to another place. For "scroll" and "swipe", "box" is the part of the page that moves, without a fixed header or a fixed bar; for "drag", "box" is the element that is CARRIED, before it moves, and "to": [x0, y0, x1, y1] is the place or button where it is dropped; carrying one thing to one place is ONE touch, and the place where it is dropped is not a touch of its own. "direction": where the FINGER moves: up, down, left or right (reading further down a page: the finger moves "up"). Leave "direction" and "to" out for a tap.
- "plain": what happens in the clip, rewritten in English in at most 90 words for somebody who films it with the display switched off: the same people, hands, movements, place and camera, but NOT ONE word about what the display shows (no page, grid, list, picture, product, text, button or colour of the screen), and for a page that is scrolled or swiped never say which way the finger goes, only that it slides along the glass: the studio adds the direction. Say which hand holds the device and that it stays still, and that the other hand comes onto the glass, if something is touched. The hand that holds a phone or a tablet never touches its screen: when the clip touches it, the finger is ALWAYS the index finger of the person's other, free hand, which leaves its place, comes in front of the glass, touches it and goes back; correct the clip if it says otherwise, and never leave the touch out.
- No screen used in this clip, or its display is not visible: {"device": "none", "corners": [], "touches": []}.`;

// Lire la suite d'une page, c'est faire monter le doigt ; l'IA écrivait parfois « descend » (« scroll down ») et la page, déjà en
// haut, ne bougeait pas (essai tablette du 02/01/2027). La direction vient donc de ce que la personne veut voir (Sens.page).
const DOIGT: Record<NonNullable<Sens["page"]>, NonNullable<Touche["sens"]>> = { suite: "up", retour: "down", suivante: "left", precedente: "right" };
const OPPOSE = { up: ["down", "top", "bottom"], down: ["up", "bottom", "top"], left: ["right", "left", "right"], right: ["left", "right", "left"] } as const;
export function dirigerPage(u: Usage, sens: Pick<Sens, "page">): Usage {
  const page = (t: Touche) => t.geste === "scroll" || t.geste === "swipe";
  // La page doit avancer mais l'IA n'a désigné aucun endroit : c'est tout l'écran, sinon elle restait immobile
  if (sens.page && !u.touches.length) {
    const [x, y] = [0, 1].map((k) => u.coins.map((c) => c[k]));
    u = { ...u, touches: [{ nom: "page", boite: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)], genre: "element", geste: sens.page === "suite" || sens.page === "retour" ? "scroll" : "swipe" }] };
  }
  if (!sens.page || !u.touches.some(page)) return u;
  const voulu = DOIGT[sens.page], vertical = voulu === "up" || voulu === "down";
  const touches = u.touches.map((t) => (page(t) ? { ...t, sens: t.geste === "swipe" && vertical !== (t.sens === "up" || t.sens === "down") && t.sens ? t.sens : voulu } : t));
  // Le texte donné au moteur ne dit jamais l'inverse
  const [faux, de, vers] = OPPOSE[voulu];
  const neutre = u.neutre && vertical
    ? u.neutre
        .replace(new RegExp(`\\b(from )?(?:the )?${de} (to|towards?) (?:the )?${vers}\\b`, "gi"), `$1the ${vers} $2 the ${de}`)
        .replace(new RegExp(`\\b${faux}(wards?)\\b`, "gi"), `${voulu}$1`)
        .replace(new RegExp(`\\b((?:slid|drag|mov|swip|scroll|glid|brush)\\w*(?: [\\w']+){0,4}) ${faux}\\b(?! (?:on|onto|at)\\b)`, "gi"), `$1 ${voulu}`)
    : u.neutre;
  return { ...u, touches, ...(neutre ? { neutre } : {}) };
}

// Avec une vidéo de l'écran donnée par la personne, l'écran est cherché même si le texte ne dit pas qu'il est touché
const GLISSES = ["scroll", "swipe", "drag"] as const, SENS = ["up", "down", "left", "right"] as const;
// Un ordinateur se commande à la souris : le texte disait « his index finger presses » et Wan faisait toucher l'écran (q-ordi-11, 02/01/2027)
const SOURIS = `\nThis screen is operated with a MOUSE or a TOUCHPAD, never by touching it. "touches" stays complete: it is what the pointer clicks or drags. Add "pointer": "mouse" or "touchpad", the one this person uses in the picture ("touchpad" only when no mouse is visible and the request names none). "plain" is then ONLY the scene: the people, their clothes, how they sit, the place, the camera, and anything else that happens away from the computer. Never say there what is done with the computer, the mouse or the hand that holds it: no click, no press, no pointing, no choosing. The studio adds that movement itself.`;
// Ce qui se fait avec la souris est écrit par le studio (worker/incruster.py) : une phrase oubliée ici ramenait la main devant l'écran (s-ordi-11, 02/01/2027)
const COMMANDE = /\b(?:click|press|tap|select|choos|drag|scroll|point|mouse|touchpad|trackpad|cursor|button|finger|shifts? the|hands? rest)\w*/i;
export function aLaSouris(u: Usage): Usage {
  const reste = (u.neutre ?? "").split(/(?<=[.!?])\s+/).filter((x) => x && !COMMANDE.test(x)).join(" ");
  return { ...u, commande: u.commande ?? "mouse", neutre: reste || "The person sits in front of the computer and looks at it. The camera remains stationary." };
}
export const demandeUsage = (texte: string, capture: boolean, demande = "", souris = false) =>
  `What happens in the clip: ${texte}${demande ? `\nThe whole request, in any language (this clip may be only a part of it): ${demande.slice(0, 1500)}` : ""}${capture ? "\nA recording will be shown on the main screen visible in the picture: give its device and corners even if nobody touches it, with no touch." : ""}${souris ? SOURIS : ""}`;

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
  if (Array.isArray(j.touches) && j.touches.length && !(j.touches as Record<string, unknown>[]).some((t) => nombres(t?.box, 4))) return null; // des points au lieu de boîtes : redemandé
  const touches = (Array.isArray(j.touches) ? (j.touches as Record<string, unknown>[]) : []).slice(0, 12).flatMap((t): Touche[] => {
    if (!nombres(t?.box, 4)) return [];
    let [x0, y0, x1, y1] = (t.box as number[]).map((v) => v / 1000);
    const [geste, sens] = [GLISSES.find((x) => x === t.gesture), SENS.find((x) => x === t.direction)];
    const but = nombres(t.to, 4) ? (t.to as number[]).map((v) => v / 1000) : null;
    const arrivee = but && but[2] > but[0] && but[3] > but[1] && but[0] >= g && but[1] >= h && but[2] <= d && but[3] <= b ? (but as [number, number, number, number]) : null;
    const page = geste === "scroll" || geste === "swipe"; // elle peut remplir l'écran
    if (page) [x0, y0, x1, y1] = [Math.max(x0, g), Math.max(y0, h), Math.min(x1, d), Math.min(y1, b)]; // montrée un peu trop grande, elle était oubliée et la page restait immobile
    // Seulement ce qui est dans l'écran, et qui n'est pas l'écran entier
    if (x1 - x0 < 0.004 || y1 - y0 < 0.004 || x0 < g || y0 < h || x1 > d || y1 > b || (!page && (x1 - x0) * (y1 - y0) > 0.6 * aire)) return [];
    return [{ nom: net(t.name, 80), boite: [x0, y0, x1, y1], genre: t.kind === "button" ? "bouton" : "element", ...(geste ? { geste, ...(sens ? { sens } : {}), ...(geste === "drag" && arrivee ? { vers: arrivee } : {}) } : {}) }];
  });
  const neutre = net(j.plain, 1200);
  // L'IA a parfois donné le geste au bouton d'arrivée, et une simple tape à l'objet tiré (q-glisse-11, 02/01/2027)
  for (let k = touches.length - 1; k > 0; k--) {
    const [objet, but] = [touches[k - 1], touches[k]];
    if (but.geste === "drag" && !but.vers && !objet.geste && but.genre === "bouton" && objet.genre === "element") touches.splice(k - 1, 2, { ...objet, geste: "drag", vers: but.boite });
  }
  for (const t of touches) {
    if (!t.vers) continue;
    const [x, y] = [0, 1].map((i) => t.vers![i] + t.vers![i + 2] - t.boite[i] - t.boite[i + 2]);
    t.sens = Math.abs(y) >= Math.abs(x) ? (y > 0 ? "down" : "up") : x > 0 ? "right" : "left";
  }
  return { coins, touches, ...(neutre ? { neutre } : {}), ...(j.pointer === "mouse" || j.pointer === "touchpad" ? { commande: j.pointer } : {}) };
}
