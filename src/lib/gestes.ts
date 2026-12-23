// Menu « Lip-sync » : ce que font les mains pendant que la personne parle.
// Rien d'écrit, ou seulement qui parle (« une femme ») : gestes de conversation choisis par le moteur (GESTES_LIBRES).
// Des gestes sont écrits : eux seuls. La consigne libre ajoutait « main sur la poitrine, paumes ouvertes… » à la demande
// et le moteur mélangeait les deux (vidéos du 21/12/2026, voix_05 et voix_07).

export const GESTES_AUTO = "The person talks to the camera, natural expressive gestures that follow the meaning of the words";

export const GESTES_LIBRES =
  "Natural conversational body language like a real person explaining something: the hands move to accompany the words (open palms, hand on the chest, explaining gestures at chest height, then back to rest), the head nods and moves gently with the rhythm of the speech, shoulders and torso alive, eyebrows and eyes expressive.";

export const GESTES_ECRITS =
  "The hands and body do only the gestures described above, in that order, each one complete, clearly visible and at normal human speed; no other hand gesture is added, and between them the hands stay relaxed where the last gesture left them. Breathing, blinking, eyes and small head movements stay natural and alive.";

// Mots de geste : anglais, français, malgache. Début de mot, sans accents.
const GESTE =
  /\b(hands?|palms?|fingers?|arms?|rais(e|es|ing)|lift|wav(e|es|ing)|point(s|ing)?\b|gestur|nod(s|ding)?\b|clap|shrug|hold(s|ing)?\b|grab|pick(s|ing)? up|put(s|ting)?\b|show(s|ing)?\b|lean|turn(s|ing)?\b|walk|sit(s|ting)?\b|stand(s|ing)? up|bow(s|ing)?\b|tilt|main(s)?\b|doigt|bras\b|paume|lev(e|er|ant)\b|montr|designe|salu|hoche|applaud|tien(s|t)\b|tenant|pren(d|ds|ant)\b|pose(r|s)?\b|tourn|march|assoi|penche|gest|tanana|tondro|rantsan|sandry|manondro|manainga|mananga|atsangan|asehoy|mampiseho|maneho|mitazona|mandray|mitehaka|mihetsi|mandeha|mipetraka|mitsangana|mitodika|manofahofa|fihetsi)/;

export const gestesEcrits = (consigne: string) =>
  !consigne.includes(GESTES_AUTO) && GESTE.test(consigne.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());

// Gestes écrits dans le menu « Lip-sync » : 5000 mots au plus
export const MOTS_GESTES = 5000;
export const couperGestes = (texte: string) => texte.match(new RegExp(`^(?:\\s*\\S+){0,${MOTS_GESTES}}\\s*`))?.[0] ?? "";

// LongCat ne lit que 512 « tokens » (environ 245 mots français ou 115 mots malgaches de gestes, après les phrases du studio).
// Texte plus long : la bouche et le visage passent devant, sinon c'est eux qui seraient coupés, et non la fin des gestes.
export const GESTES_LONGS = 1000;

export const duMenuLipsync = (titre: string | null | undefined) => (titre ?? "").startsWith("Lip-sync ·");
