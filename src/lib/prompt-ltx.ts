// Prompt envoyé à LTX-2.3 : seulement l'action, en un court paragraphe (voir ECRITURE_LTX dans serie.ts).
// Testable seul (tests/prompt-ltx.test.ts).
import { estCombat, MOT_DE_COUP } from "./combat.ts";
import { enMotsClairs } from "./mouvements.ts";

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
// Gestes trop lents dans les combats : le serveur génère plus long (7,5 s pour un clip de 5 s) et joue plus vite. x1,5
// choisi par l'utilisateur le 20/12/2026, après x3 (trop rapide, 3,3 s) et x2. Avec ou sans paroles, le clip garde sa durée.
// Autres gestes : LTX les fait aussi au ralenti, d'autant plus qu'ils sont vifs. Le clip est généré plus long et rejoué à la
// vitesse de la vraie vie, sa durée ne change pas. Un ralenti demandé, une voix ou un petit geste : vitesse d'origine.
const RALENTI = /\b(?:slow[\s-]?motion|slowly|in slow)\b/i;
const AUTRE_COURSE =
  /\b(?:runs?|running)\s+(?:(?:his|her|its|their|a|the)\s+)?(?:[\w-]+\s+)?(?:hands?|fingers?|brush|comb|cloth|thumb)\b|\b(?:water|juice|tears?|river|stream|road|path|engine|paint|sauce|blood|sweat)\s+(?:runs?|running|jumps?)\b|\bengine\s+running\b/gi;
const GESTE_VIF =
  /\b(?:runs?|running|sprint(?:s|ing)?|jogs?|jogging|gallops?|galloping|jump(?:s|ing)?|leaps?|leaping|hops?|hopping|bounc(?:es?|ing)|dives?|diving|dash(?:es|ing)?|chas(?:es?|ing)|flees?|fleeing|somersaults?|backflips?|cartwheels?|tackles?|dribbl(?:es?|ing)|trips|stumbles?|tumbles?|falls?\s+(?:down|over|off|to the ground|on the (?:ground|floor|grass|sand))|(?:kicks?|throws?|catch(?:es)?|hits?)\s+(?:the\s+|a\s+)?(?:[\w-]+\s+)?ball)\b/i;
const GESTE_MOYEN =
  /\b(?:walk(?:s|ing)?|steps?\s+(?:forward|back|backward|aside|towards?|to)|march(?:es|ing)|danc(?:es?|ing)|spins?|spinning|twirls?|twirling|turns? around|climbs?|climbing|swims?|swimming|claps?|clapping|waves? (?:his|her|their|a) (?:hand|arm)s?|stands? up|sits? down|hugs?|skat(?:es?|ing)|cycles?|cycling|pedals?)\b/i;
export const vitesseLtx = (prompt: string, duree: number, avecVoix = false) => {
  if (estCombat(prompt) && !(avecVoix && duree > 5.5)) return 1.5;
  if (duree > 5.5) return 1;
  const t = prompt.replace(AUTRE_COURSE, "");
  if (avecVoix || RALENTI.test(t)) return 1;
  return GESTE_VIF.test(t) ? 2 : GESTE_MOYEN.test(t) ? 1.5 : 1;
};

// Le sang écrit avant ou pendant le coup apparaît avant lui : sa phrase passe après toute l'action, avant la caméra
const SANG = /\b(?:blood\w*|bleed\w*)\b/i;
function sangApres(t: string): string {
  const phrases = t.split(/(?<=[.!?])\s+/);
  const bouge = (p: string) => SANG.test(p) && !MOT_DE_COUP.test(p);
  const camera = (p: string) => /\bcamera\b/i.test(p);
  if (!phrases.some(bouge)) return t;
  return [...phrases.filter((p) => !bouge(p) && !camera(p)), ...phrases.filter(bouge), ...phrases.filter((p) => !bouge(p) && camera(p))].join(" ");
}

const CAMERA_QUI_BOUGE = /[,.]*\s*(?:handheld tracking camera following the action|slow camera push-in)\s*(?=[.,]|$)/gi;

// « une explosion d'eau qui fige les gouttes en l'air » : LTX arrête tout le combat (plan 10 du 19/12/2026)
const FIGE = /(?:\s*,\s*|\s+)(?:(?:and|that|which|while|as if|almost|seemingly)\s+)+(?:is\s+|are\s+)?(?:freez(?:e|es|ing)|frozen|suspend(?:s|ed|ing)|hang(?:s|ing)? in (?:the )?(?:mid-?)?air)\b[^.,;!?]*|,\s*(?:freezing|frozen|suspended)\b[^.,;!?]*/gi;

// « The background remains static » : LTX fige alors toute l'image
const DECOR_FIGE = /(?:^|(?<=[.!?]\s))[^.!?]*\b(?:background|surroundings|scenery|place|environment)\b[^.!?]*\b(?:remains?|stays?|is|are)\s+(?:completely\s+|perfectly\s+)?(?:static|still|motionless|unchanged)\b[^.!?]*[.!?]/gi;

const CAMERA = "The camera stays wide and still, showing the whole bodies.";
export const LTX_MAX = 1200;
// Sans consigne de son, LTX met une musique de tambours sur les combats et les coups ne s'entendent pas (18/12/2026).
// Le mot « music » n'est pas écrit, même pour l'interdire : il l'appellerait.
const SON_COMBAT =
  "Live sound recorded on location: a loud heavy smack at the instant the fist or the foot hits the body, short grunts of effort, hard breathing, and the natural sounds of the place around them.";

// « throws a left straight punch » sans un mot sur la main, depuis une photo aux mains ouvertes : LTX frappait paume ouverte
// (plan 1 du 20/12/2026). Le poing fermé est dit dès le début et à chaque coup de poing. Une gifle, une paume ou une arme
// demandée reste comme elle est écrite ; un coup de pied seul ne change rien.
const COUP_DE_POING =
  /\b(?:(?:throws?|launch(?:es)?|swings?|fires?|drives?|delivers?|lands?|snaps?|unleash(?:es)?|counters? with|answers? with|strikes? with|hits? with)\s+)(?:an?|one|his|her|the)\s+(?:(?!(?:kick|knee|elbow|palm|slap|chop)\b)[\w-]+\s+){0,4}?(?:punch|jab|cross|hook|uppercut)\b(?!\s+kick)/gi;
const MAIN_OUVERTE =
  /\b(?:slap\w*|palms?|open[\s-]hand\w*|chops?|knife[\s-]hand|sword|knife|blade|machete|dagger|axe|spear|stick|staff|club|bat|gun|pistol|rifle|bottle|hammer|grabs?|wrestl\w*|clinch\w*|holds?|holding|carr(?:y|ies|ying))\b/i;
const FRAPPE_DU_POING = /\bpunches\s+(?:the (?:[\w-]+ )?(?:man|woman|boy|girl|fighter|person|jaw|face|chest|chin|cheek|nose|stomach|ribs)|him|her|his)\b/i;
const POING_DIT = /\b(?:clenched|closed|tight)\b[^.]{0,20}\bfists?\b|\bfists?\b[^.]{0,20}\b(?:clenched|closed|tight)\b/i;
function poingsFermes(t: string): string {
  if (POING_DIT.test(t) || !(t.match(COUP_DE_POING) || FRAPPE_DU_POING.test(t))) return t;
  // Phrase par phrase : une main qui tient ou saisit quelque chose ailleurs n'empêche pas de fermer le poing qui frappe
  const dit = t.split(/(?<=[.!?])\s+/).map((p) => (MAIN_OUVERTE.test(p) ? p : p.replace(COUP_DE_POING, "$& with a tightly clenched fist"))).join(" ");
  if (MAIN_OUVERTE.test(t)) return dit;
  return /\bthe (?:[\w-]+ )?(?:man|woman|boy|girl|fighter|person)\b[\s\S]*\bthe (?:[\w-]+ )?(?:man|woman|boy|girl|fighter|person)\b/i.test(t)
    ? `Both fighters keep their hands clenched into tight fists from the first moment. ${dit[0].toUpperCase()}${dit.slice(1)}`
    : dit;
}

// Un seul pied se lève : sur un « teep » du gauche, LTX levait aussi la jambe de celui qui reçoit et les deux se
// donnaient un coup de pied (essai du 21/12/2026). La phrase du coup est suivie de qui garde les deux pieds au sol.
// Pas quand l'autre tombe, saute ou balaie aussi, ni quand les deux frappent du pied dans la même vidéo.
const DU_PIED = /\b(?:kick\w*|soles?|stamps?|lifts? (?:his|her) (?:right |left |front |back )?(?:knee|leg))\b/i;
const QUI = /\bthe ((?:[\w-]+ )?(?:man|woman|boy|girl|fighter))\b(?:,? in [^,.;]{1,60}?,?)? on the (left|right)\b|\bthe ((?:[\w-]+ )?(?:man|woman|boy|girl|fighter)) on the (left|right)\b/gi;
const PIEDS_EN_L_AIR = /\b(?:sweep\w*|trips?|takedown|falls?|jumps?|leaps?|both feet|both (?:men|women|fighters) kick|flying|in the air)\b/i;
function unSeulPied(t: string): string {
  if (PIEDS_EN_L_AIR.test(t)) return t;
  const phrases = t.split(/(?<=[.!?])\s+/);
  const coups = phrases.flatMap((p, i) => (DU_PIED.test(p) ? [i] : []));
  if (!coups.length) return t;
  const cote = (p: string) => [...p.matchAll(QUI)].map((m) => ({ nom: (m[1] ?? m[3]).toLowerCase(), cote: (m[2] ?? m[4]).toLowerCase() }));
  // Qui frappe : la première personne nommée dans chaque phrase du coup ; deux tireurs différents, on ne touche à rien
  const tireurs = new Set(coups.map((i) => cote(phrases[i])[0]?.cote).filter(Boolean));
  if (tireurs.size !== 1) return t;
  const lui = cote(phrases[coups[0]])[0];
  const autre = cote(t).find((x) => x.cote !== lui.cote);
  if (!autre) return t;
  phrases[coups[0]] += ` Only the ${lui.nom} on the ${lui.cote} lifts a leg; the ${autre.nom} on the ${autre.cote} keeps both feet on the ground.`;
  return phrases.join(" ");
}

export function promptLtx(action: string, personnages = ""): string {
  let t = action;
  for (const r of REGLES) t = t.replace(r, " ");
  // « throws a teep » : LTX ne connaît pas ce nom, il reçoit des mots clairs (mouvements.ts)
  if (estCombat(enMotsClairs(t))) t = enMotsClairs(t);
  if (estCombat(t) || /\bcamera stays\b/i.test(t)) t = t.replace(CAMERA_QUI_BOUGE, "");
  t = t.replace(MISE_EN_PAGE, " ").replace(/\s+/g, " ").replace(/\s+([.,;])/g, "$1").replace(/,+(?=[.!?])/g, "").replace(/\.{2,}/g, ".").trim();
  t = t.replace(DECOR_FIGE, (p) => (/\bcamera\b/i.test(p) ? p : "")).replace(/\s+/g, " ").trim();
  if (estCombat(t)) t = unSeulPied(poingsFermes(sangApres(t.replace(FIGE, ""))));
  if (t.length > LTX_MAX) {
    const coupe = t.slice(0, LTX_MAX);
    const fin = Math.max(coupe.lastIndexOf(". "), coupe.lastIndexOf("! "));
    t = fin > LTX_MAX / 2 ? coupe.slice(0, fin + 1) : coupe;
  }
  if (t && !/[.!?]$/.test(t)) t += ".";
  return [t, personnages.trim().slice(0, 300), /\bcamera\b/i.test(t) ? "" : CAMERA, estCombat(t) && !/\blive sound\b/i.test(t) ? SON_COMBAT : ""].filter(Boolean).join(" ");
}
