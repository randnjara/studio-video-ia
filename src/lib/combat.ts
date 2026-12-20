// Reconnaître un vrai combat dans une action écrite en anglais, quel que soit le sujet de la vidéo. Un faux combat joue la
// vidéo en x3 avec des bruits de coups. Sans import : lu par prompt-ltx.ts et serie.ts, testable seul.

export const MOT_DE_COUP = /\b(?:kick(?:s|ing)?|punch(?:es|ing)?|hooks?|uppercuts?|jabs?|headbutts?|backfists?|(?:elbow|knee|palm|hand|forearm) strikes?|fists?|fight(?:s|ers?|ing)?)\b/i;
// Taper dans un ballon, une porte, l'eau… n'est pas se battre : ni vitesse x3, ni bruit de coups
const COUP_SUR_OBJET =
  /\bkick(?:s|ing)?\s+up\s+(?:[\w-]+\s+){0,4}?(?:dust|sand|dirt|mud|gravel|water|spray|snow|leaves|stones)\b|\b(?:kick(?:s|ing)?|punch(?:es|ing)?)\s+(?:(?:at|in|into|through|up)\s+)?(?:(?:the|a|an|his|her|their|its)\s+)?(?:[\w-]+\s+){0,2}?(?:ball|football|basketball|door|gate|tyre|tire|stone|rock|can|bottle|box|button|hole|ticket|sand|dust|dough|bag|sandbag|punchbag|water|leaves|snow|pedals?)\b/gi;
// Mots de combat employés pour autre chose : hameçon, crochet, boisson, vaccin, nage, danse, bébé, moto, victoire…
const AUTRE_SENS = new RegExp(
  [
    String.raw`\b(?:(?:fish(?:ing)?|coat|wall|crochet|metal|crane|curtain|tow)\s+hooks?|(?:on|onto|from|off)\s+(?:the|a|an|its|his|her)\s+(?:(?!left|right)[\w-]+\s+)?hooks?|hooks?\s+(?:up|the|a|an|his|her|its|onto?)\b)`,
    String.raw`\b(?:(?:fruit|party|rum|red|pink|tropical|cold|iced|milk)\s+)+punch\b|\bpunch\s+(?:bowl|card|line)\b|\b(?:glass|glasses|cup|cups|bowl|jug|pitcher)\s+of\s+(?:[\w-]+\s+)?punch\b`,
    String.raw`\b(?:rais(?:es|ed|ing)|lifts?|pumps?|bumps?|bumping|shakes?|opens?|closes?)\s+(?:(?:his|her|their|its|a|one|both|the)\s+)?(?:[\w-]+\s+){0,2}fists?\b(?:\s+bumps?)?|\bfist\s+bumps?\b|\bin\s+(?:his|her|their|its|a|one)\s+(?:[\w-]+\s+)?fists?\b`,
    String.raw`\bkick(?:s|ing)?\s+(?:up\s+)?(?:his|her|its|their|both|the)\s+(?:(?:own|little|tiny|small|left|right|front|back|hind|bare|two)\s+)*(?:legs?|feet|foot|heels?)\b|\bkick[\s-]?(?:scooters?|stands?|starts?|starters?|starting|off)\b|\bkicks?\s+the\s+(?:[\w-]+\s+)?(?:starter|pedal|stand|engine)\b`,
    String.raw`\bblows?\s+(?:out|up|on|away|off|into|through|a|the|his|her|bubbles)\b|\bwind\s+blows\b|\bslaps?\s+(?:the\s+)?(?:[\w-]+\s+)?(?:dough|table|water|drum|sticker)\b`,
    String.raw`\b(?:vaccine|needle|flu|insulin)\s+jabs?\b|\b(?:gives?|gets?|receives?)\s+(?:(?:him|her|them|the [\w-]+)\s+)?(?:a|the)\s+jab\b`,
    String.raw`\b(?:fire\s?fight(?:ers?|ing)|(?:bull|snowball|pillow|water|food)[\s-]?fight(?:s|ers?|ing)?)\b|\bfight(?:s|ing)?\s+(?:(?:against|off|back|for|through)\s+)?(?:(?:the|a|an|his|her|its|their)\s+)?(?:[\w-]+\s+)?(?:waves?|winds?|storm|current|fire|flames|stress|sleep|tears|cold|pain|disease|illness|cancer|hunger|gravity|stains?|dirt|bacteria|germs)\b`,
  ].join("|"),
  "gi",
);
// Sans adversaire ni partie du corps touchée, un coup n'est pas un combat (un cheval qui rue, un nageur)
const FACE_A_FACE =
  /\b(?:opponents?|rivals?|enem(?:y|ies)|fight(?:s|ers?|ing)?|box(?:ers?|ing)|attack\w*|block\w*|dodg\w*|duck(?:s|ing)|counter\w*|par(?:ry|ries)|strik(?:es?|ing)|struck|hits?|hitting|lands?|landing|connects?|throw(?:s|ing)?|deliver(?:s|ing)?|launch(?:es|ing)?|unleash\w*|jaw|cheek|chin|nose|face|head|chest|stomach|belly|ribs?|torso|abdomen|shin|thigh|jabs?|uppercuts?|headbutts?|punch(?:es|ing)?|(?:man|woman|boy|girl|person|warrior|soldier|robot|monster|guard|other|one)\s+(?:on|in|to)\s+the|the\s+other|each\s+other|kicking\s+(?:leg|foot)|(?:he|she|they|man|men|woman|women|boy|girl)\s+kicks?)\b/i;
// Le texte sans ces faux coups ; vide quand ce n'est pas un combat
export const sansObjets = (texte: string) => {
  const t = texte.replace(COUP_SUR_OBJET, "").replace(AUTRE_SENS, "");
  return (MOT_DE_COUP.test(t) || /\b(?:slaps?|blows?)\b/i.test(t)) && FACE_A_FACE.test(t) ? t : "";
};
export const estCombat = (texte: string) => MOT_DE_COUP.test(sansObjets(texte));

// L'histoire de l'utilisateur (malgache, français ou anglais) parle-t-elle d'un combat ? Sinon l'IA qui écrit ne reçoit
// aucune règle de combat : « Milomano ilay vehivavy » donnait une nageuse qui frappe quelqu'un au visage (19/12/2026).
const HISTOIRE_DE_COMBAT =
  /\b(?:mi(?:ady|famely|fandaka|fanoto|totohondry)|mpiady|ady(?!\s+hevitra)|mamely|mandaka(?!\s+(?:ny\s+)?baolina)|daka|totohondry|tehamaina|kapoka|kung[\s-]?fu|karat[ée]|judo|taekwondo|box(?:e|eurs?|ers?|ing)|mma|bagarr\w*|duels?|arts?\s+martia\w+|martial|combat(?:s|tants?|tre)?(?!\w*\s+(?:contre\s+)?(?:l['’]|(?:le|la|les|un|une)\s+)?(?:feu|incendie|flamme|stress|froid|faim|maladie|fatigue|rides|taches))|se\s+batt\w+|battent|frapp\w+|coups?\s+de\s+(?:poing|pied|tête|genou|coude)|gifl\w+|slaps?)\b/i;
export const parleDeCombat = (histoire: string) => HISTOIRE_DE_COMBAT.test(histoire) || estCombat(histoire);
// Le texte demande qu'on se batte (verbe), pas seulement un boxeur dans l'image : au moins un coup doit alors être écrit
export const demandeUnCombat = (histoire: string) =>
  /\b(?:mi(?:ady|famely|fandaka)|mamely|se\s+batt\w+|battent|combattent|fight(?:s|ing)?)\b/i.test(histoire) && parleDeCombat(histoire);
