// Prompt envoyé à LTX-2.3 : seulement l'action, en un court paragraphe (voir ECRITURE_LTX dans serie.ts). Sans import :
// testable seul (tests/prompt-ltx.test.ts).

// Règles que le studio ajoutait à chaque vidéo, encore écrites dans les plans déjà créés : elles figeaient LTX
const REGLES = [
  /Exactly the same people \(same faces[\s\S]*?no motion blur\./gi,
  /Look, identical in every frame:[\s\S]*?merged with another person\./gi,
  /dynamic martial arts fight choreography[\s\S]*?where strikes land\.?/gi,
];
// Titres de mise en page recopiés d'un autre outil (« **Prompt :** »)
const MISE_EN_PAGE = /\*\*|^#+\s*|\bPrompt(?: professionnel)?\s*[:–-]\s*/gim;

// Combat : la caméra qui suit ou avance quitte le décor de la photo ; LTX invente alors un autre lieu, et visages et
// vêtements changent de vidéo en vidéo (film du 18/12/2026). Le choix de caméra de l'écran est remplacé par un plan large fixe.
const COMBAT = /\b(?:kick(?:s|ing)?|punch(?:es|ing)?|hooks?|uppercuts?|jabs?|headbutts?|(?:elbow|knee) strikes?|fists?|fight(?:s|ers?|ing)?)\b/i;
// Taper dans un ballon, une porte, l'eau… n'est pas se battre : ni vitesse x3, ni bruit de coups
const COUP_SUR_OBJET =
  /\bkick(?:s|ing)?\s+up\s+(?:[\w-]+\s+){0,4}?(?:dust|sand|dirt|mud|gravel|water|spray|snow|leaves|stones)\b|\b(?:kick(?:s|ing)?|punch(?:es|ing)?)\s+(?:(?:at|in|into|through|up)\s+)?(?:(?:the|a|an|his|her|their|its)\s+)?(?:[\w-]+\s+){0,2}?(?:ball|football|basketball|door|gate|tyre|tire|stone|rock|can|bottle|box|button|hole|ticket|sand|dust|dough|bag|sandbag|punchbag|water|leaves|snow|pedals?)\b/gi;
export const sansObjets = (texte: string) => texte.replace(COUP_SUR_OBJET, "");
export const estCombat = (texte: string) => COMBAT.test(sansObjets(texte));
// Gestes trop lents dans les combats : le serveur génère plus long (10 s au plus) et joue plus vite. x3, choisi par
// l'utilisateur le 18/12/2026 : le clip fait 3,3 s. Avec des paroles, x1,5 : le clip garde 5 s, la voix n'est pas coupée.
export const vitesseLtx = (prompt: string, duree: number, avecVoix = false) =>
  estCombat(prompt) && duree <= 5.5 ? (avecVoix ? 1.5 : 3) : 1;

// Le sang écrit avant ou pendant le coup apparaît avant lui : sa phrase passe après toute l'action, avant la caméra
const SANG = /\b(?:blood\w*|bleed\w*)\b/i;
function sangApres(t: string): string {
  const phrases = t.split(/(?<=[.!?])\s+/);
  const bouge = (p: string) => SANG.test(p) && !COMBAT.test(p);
  const camera = (p: string) => /\bcamera\b/i.test(p);
  if (!phrases.some(bouge)) return t;
  return [...phrases.filter((p) => !bouge(p) && !camera(p)), ...phrases.filter(bouge), ...phrases.filter((p) => !bouge(p) && camera(p))].join(" ");
}

const CAMERA_QUI_BOUGE = /[,.]*\s*(?:handheld tracking camera following the action|slow camera push-in)\s*(?=[.,]|$)/gi;

// « une explosion d'eau qui fige les gouttes en l'air » : LTX arrête tout le combat (plan 10 du 19/12/2026)
const FIGE = /(?:\s*,\s*|\s+)(?:(?:and|that|which|while|as if|almost|seemingly)\s+)+(?:is\s+|are\s+)?(?:freez(?:e|es|ing)|frozen|suspend(?:s|ed|ing)|hang(?:s|ing)? in (?:the )?(?:mid-?)?air)\b[^.,;!?]*|,\s*(?:freezing|frozen|suspended)\b[^.,;!?]*/gi;

const CAMERA = "The camera stays wide and still, showing the whole bodies.";
export const LTX_MAX = 1200;
// Sans consigne de son, LTX met une musique de tambours sur les combats et les coups ne s'entendent pas (18/12/2026).
// Le mot « music » n'est pas écrit, même pour l'interdire : il l'appellerait.
const SON_COMBAT =
  "Live sound recorded on location: a loud heavy smack at the instant the fist or the foot hits the body, short grunts of effort, hard breathing, and the natural sounds of the place around them.";

export function promptLtx(action: string, personnages = ""): string {
  let t = action;
  for (const r of REGLES) t = t.replace(r, " ");
  if (estCombat(t) || /\bcamera stays\b/i.test(t)) t = t.replace(CAMERA_QUI_BOUGE, "");
  t = t.replace(MISE_EN_PAGE, " ").replace(/\s+/g, " ").replace(/\s+([.,;])/g, "$1").replace(/\.{2,}/g, ".").trim();
  if (estCombat(t)) t = sangApres(t.replace(FIGE, ""));
  if (t.length > LTX_MAX) {
    const coupe = t.slice(0, LTX_MAX);
    const fin = Math.max(coupe.lastIndexOf(". "), coupe.lastIndexOf("! "));
    t = fin > LTX_MAX / 2 ? coupe.slice(0, fin + 1) : coupe;
  }
  if (t && !/[.!?]$/.test(t)) t += ".";
  return [t, personnages.trim().slice(0, 300), /\bcamera\b/i.test(t) ? "" : CAMERA, estCombat(t) && !/\blive sound\b/i.test(t) ? SON_COMBAT : ""].filter(Boolean).join(" ");
}
