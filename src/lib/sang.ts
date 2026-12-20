// Le sang comme dans la vraie vie (demande du 19/12/2026) : il sort de l'endroit touché, après le coup, en petite quantité, et
// coule vers le bas. Un coup au corps, au bras ou à la jambe n'en fait pas sortir. Rien n'est ajouté si l'action n'en parle pas.
// « a thin line of blood runs down » donnait un fil rouge pendu en l'air devant le visage (essai du 19/12/2026) : le sang est
// décrit comme une trace sur la peau. Dans la bouche il devenait une langue rouge : la marque est sur la joue, tout près.
// Sans import : testable seul.

const SANG = /\b(?:blood\w*|bleed\w*)\b/i;
const ZONES: [RegExp, string | null][] = [
  [/nose|nostrils?/, "the skin just under the nose of X is red with a little blood"],
  [/mouth|lips?|jaw|chin|teeth/, "a small red cut shows on the cheek of X, close to the mouth"],
  [/eyebrows?|brow|eyes?|forehead|temple/, "a small cut shows on the eyebrow of X and a little red blood stains the skin of the cheek"],
  [/cheek(?:bone)?|face|head|ear/, "a small cut shows on the cheekbone of X and a little red blood stains the skin of the cheek"],
  [/./, null],
];
const PARTIES =
  "nose|nostrils?|mouth|lips?|jaw|chin|teeth|eyebrows?|brow|eyes?|forehead|temple|cheek(?:bone)?|face|head|ear|neck|throat|shoulders?|chest|torso|ribs?|ribcage|side|stomach|belly|abdomen|body|back|waist|hips?|arms?|forearms?|elbows?|hands?|guard|legs?|thighs?|knees?|shins?|calf|ankles?|foot|feet";
const COUP = /\b(?:lands?|hits|strikes|connects?|slams?|smash\w*|drives?|crash\w*|throws?|delivers?)\b/i;
const TOUCHE = new RegExp(
  String.raw`\b(?:on|onto|into|against|to|across|above|under|hits|strikes)\s+(?:the|his|her)\s+(?:(?:left|right|lower|upper|side of the|front of the|bridge of the)\s+)*(${PARTIES})\b(?:\s+(?:and\s+\w+\s+)?of\s+(the\s+(?:\w+\s+)?(?:man|woman|boy|girl|fighter)(?:\s+on\s+the\s+(?:left|right))?))?`,
  "gi",
);
const PERSONNE = /\bthe\s+(?:\w+\s+)?(?:man|woman|boy|girl|fighter)(?:\s+on\s+the\s+(?:left|right))?/gi;
// Lame, griffes, morsure : la blessure n'est pas celle d'un poing, le texte reste
const LAME = /\b(?:swords?|kni(?:fe|ves)|blades?|daggers?|axes?|spears?|arrows?|claws?|bites?|fangs|gun|bullets?|shot)\b/i;

// « Her second punch lands on his nose » : personne n'est nommé, « his » ou « her » dit qui est touché (sinon, personne)
const duGenre = (touche: string, noms: string[]) => {
  const genre = /\bhis\b/i.test(touche) ? /\b(?:man|boy)\b/ : /\bher\b/i.test(touche) ? /\b(?:woman|girl)\b/ : null;
  const possibles = new Set(genre ? noms.filter((n) => genre.test(n)) : []);
  return possibles.size === 1 ? [...possibles][0] : undefined;
};

export function sangPossible(action: string): string {
  if (!SANG.test(action) || LAME.test(action)) return action;
  const phrases = action.split(/(?<=[.!?])\s+/);
  let zone = "";
  let victime = "";
  for (const p of phrases) {
    if (!COUP.test(p) || /^after\b/i.test(p)) continue;
    const m = [...p.matchAll(TOUCHE)].pop();
    if (!m) continue;
    zone = m[1].toLowerCase();
    const attaquant = p.match(PERSONNE)?.[0].toLowerCase();
    const noms = [...action.matchAll(PERSONNE)].map((x) => x[0].toLowerCase());
    victime = m[2]?.toLowerCase() ?? (/^the (?:fist|foot|elbow|knee|kick|punch|heel|leg|strike)/i.test(p) ? "" : ((attaquant ? noms.find((n) => n !== attaquant) : duGenre(m[0], noms)) ?? ""));
  }
  if (!zone) return action; // aucun coup qui touche : le sang déjà là (« blood on his face ») reste
  let parlait = false;
  const reste = phrases.flatMap((p, i) => {
    if (!SANG.test(p)) return [p];
    // Plan qui commence avec une blessure d'avant
    if (i === 0 && !COUP.test(p)) return [p];
    parlait = true;
    if (!COUP.test(p)) return [];
    const sans = p.replace(/,?\s+(?:and|while|as|with|then|causing|sending)\s+[^.!?]*\b(?:blood\w*|bleed\w*)\b[^.!?]*/i, "");
    return SANG.test(sans) ? [] : [sans];
  });
  if (!parlait) return action;
  const marque = ZONES.find(([r]) => new RegExp(`^(?:${r.source})$`).test(zone) || r.source === ".")![1];
  if (!marque) return reste.join(" ");
  const phrase = `After the hit, ${victime ? marque.replace("X", victime) : marque.replace(" of X", "")}.`;
  const camera = reste.findIndex((p) => /\bcamera\b/i.test(p));
  return (camera < 0 ? [...reste, phrase] : [...reste.slice(0, camera), phrase, ...reste.slice(camera)]).join(" ");
}
