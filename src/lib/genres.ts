// Genres de « Créer une vidéo » : la méthode d'un réalisateur professionnel pour chaque sorte de vidéo, apprise à l'IA
// du PC (le « réalisateur », serie.ts). Comme un studio pro : on part d'une idée, pas d'un prompt parfait ; le genre
// fixe l'accroche des premières secondes, le rythme, le jeu des visages, la caméra, la lumière et l'image de fin.
// Tout reste une prise unique (chaque vidéo part de la dernière image de la précédente, même cadrage) : le genre règle
// ce qui se passe DANS ce cadre, jamais un changement de plan.
// Aucun appel réseau ici : ce fichier sert au navigateur comme au serveur (tests/genres.test.ts).

export type Genre = "drame" | "action" | "publicite" | "mariage" | "temoignage" | "clip" | "vlog" | "explication" | "histoire";
export type ChoixGenre = Genre | "auto";

type Methode = {
  libelle: string;
  icone: string;
  // Mots qui le trahissent dans le prompt (malagasy, français, anglais)
  mots: RegExp;
  // Ajouté au texte de chaque vidéo : la qualité de mouvement voulue (anglais, pour le modèle vidéo)
  mouvement: string;
  // La méthode donnée au réalisateur (anglais)
  methode: string;
  // Musique de fond du film fini (description anglaise pour ACE-Step, instrumentale)
  musique: string;
};

export const GENRES: Record<Genre, Methode> = {
  drame: {
    libelle: "Drame / série",
    icone: "🎭",
    mots: /\b(drama|drame|tantara|s[ée]rie|[ée]pisode|tomany|mitomany|mitomanie|larmes|pleure|trahi|trahison|fitiavana|jaloux|jalousie|sopera|sope|novela|vengeance|famaliana|tezitra|kivy|malahelo|crying|betray)/i,
    mouvement: "cinematic drama, intense and believable acting, emotions clearly readable on the faces",
    musique: "emotional cinematic drama underscore, soft piano and strings, melancholic and tense, slow tempo, instrumental",
    methode: [
      "GENRE: SHORT DRAMA (episodic, emotional).",
      "- Hook: the very first second already shows the conflict or the emotion (a slap stopped mid-air, tears, a shocked face, a door slammed); never a calm introduction.",
      "- Each clip raises the tension one step: action, then a clear REACTION on the other face (shock, anger, tears, a trembling lip, eyes widening).",
      "- Acting is the heart: describe micro-expressions precisely (jaw clenching, eyes filling with tears, a forced smile, a long silent stare), breathing, hands trembling.",
      "- Pauses are allowed: a held look between two people is powerful.",
      "- Ending: the last clip stops on a cliffhanger, an unresolved look or gesture held still during the final second, so the viewer wants the next episode.",
      "- Mood: dramatic, the light of the photo kept but described with its contrast and shadows.",
    ].join("\n"),
  },
  action: {
    libelle: "Action / combat",
    icone: "🥋",
    mots: /\b(miady|ady|kung[\s-]?fu|karat[ée]|boxe|boxing|combat(?!\w*\s+(?:contre\s+)?(?:l['’]|(?:le|la|les|un|une)\s+)?(?:feu|incendie|flamme|stress|froid|faim|maladie|fatigue|rides|taches|acn|mauvaises? odeur))|fight|fighting|bagarre|se battent|kapoka|mamely|mandaka|tifitra|baston|duel|martial)/i,
    mouvement: "dynamic martial arts fight choreography, tightly closed fists, punches and kicks that visibly hit the opponent's body on contact (or the guard that blocks them), real impact, quick dodges and blocks, full bodies visible, realistic weight and momentum, visible bruises and fresh blood on the wounds where strikes land",
    musique: "epic cinematic action score, driving percussion and taiko drums, tense staccato strings, fast tempo, instrumental",
    methode: [
      "GENRE: ACTION / FIGHT, like a real action film choreography.",
      "- Hook: the first second is already in motion (a stance taken, a first attack launched).",
      "- Choreography in clear exchanges: wind-up, strike, block or dodge, and a visible reaction to every impact (head snaps back, body staggers, step back to regain balance).",
      "- Contact (the most important rule): the target is whatever the user's text says (any part of the body, or none named: then a natural one). When a strike lands, it visibly HITS the person: the fist or foot touches the body at the moment of impact and the body reacts, never a strike thrown into the air beside them. A strike may also be blocked (contact on the guard) or dodged (it clearly misses) when the text says so or the exchange needs it. Name what happens to each strike, e.g. \"his fist lands on her jaw\", \"he ducks and her kick passes over his head\".",
      "- A punch is a real punch: a tightly CLOSED FIST, knuckles first, thrown from the shoulder — never an open hand, a palm push or a slap, unless the user's text asks for a slap (\"tehamaina\", \"gifle\", \"slap\").",
      "- Real physics: weight shifts, feet pushing the ground, clothes and hair whipping, dust, sand or water splashing where the place has it.",
      "- Intensity: a real, aggressive fight — fast combinations thrown with full force and bad intentions, both fighters attacking and countering, almost no waiting; at most one short breath between combinations. Clear moves, never a blurry flurry.",
      "- Injuries that build up (like a real action film): every strike that lands leaves a visible mark where it hit — a red swelling bruise, a split lip or a cut eyebrow with a thin trickle of fresh red blood, a bloody nose after a hit to the face. The marks stay and add up through the fight: the one who takes the most hits ends bruised, bleeding and out of breath, with sweat and dust on the skin. Blood stays realistic and limited to the wounds (no gore, no severed parts). Only when the user's text asks for no blood (\"tsy misy ra\", \"sans sang\", \"no blood\") are the hits without marks.",
      "- Faces show effort and anger; after a fall the person gets up, face visible.",
      "- Ending: a decisive final move, then a held pose (winner standing, the other on one knee) during the last second.",
    ].join("\n"),
  },
  publicite: {
    libelle: "Publicité / produit",
    icone: "🛍",
    mots: /\b(dokam[\s-]?barotra|doka|publicit[ée]|pub\b|promo|promotion|produit|product|vokatra|varotra|marque|brand|commercial|vente|lancement|bouteille|parfum|savon|cr[èe]me|boisson|restaurant|magasin|fivarotana|tolotra|offre)/i,
    mouvement: "premium commercial look, smooth elegant motion, clean bright lighting, crisp details",
    musique: "modern upbeat commercial background music, bright acoustic guitar, light claps and percussion, positive and catchy, instrumental",
    methode: [
      "GENRE: COMMERCIAL / PRODUCT AD.",
      "- The product is sacred: exactly the same shape, colours, label, logo and packaging text as in the first frame; never change, rewrite or hide the label.",
      "- Hook in the first second: a motion reveal (a hand brings the product into light, the model turns it toward the camera, a light sweep across it).",
      "- Show the benefit in use: someone uses, tastes, wears or applies it, with a genuine pleased expression.",
      "- Premium feel: smooth slow motions, soft highlights gliding on surfaces, shallow depth of field, everything clean and appealing.",
      "- Ending (hero end-frame): the product held still, centred, label facing the camera and readable, during the last second; a smile if a person is there.",
    ].join("\n"),
  },
  mariage: {
    libelle: "Mariage / événement",
    icone: "💍",
    mots: /\b(mariage|wedding|fanambadiana|manambady|mpivady|lanonana|fety|f[êe]te|anniversaire|fiangonana|[ée]glise|church|bride|mari[ée]e?|fiancailles|couple|vady|valentin|bapt[êe]me)/i,
    mouvement: "elegant romantic slow motion, soft graceful movements, gentle breeze in hair and fabric",
    musique: "romantic wedding background music, gentle piano and warm strings, elegant and joyful, slow tempo, instrumental",
    methode: [
      "GENRE: WEDDING / CELEBRATION film, romantic and elegant.",
      "- Hook: a tender moment from the first second (the couple turns to each other, a hand reaches for the other's hand, the veil lifts in the breeze).",
      "- Gentle, graceful motions only: looking into each other's eyes, smiles, laughter, forehead touch, holding hands, a slow turn of the dress, petals or light floating if they fit the place.",
      "- Emotion: joy, happy tears, shy smiles described precisely.",
      "- Camera: very slow glide sideways, never moving closer; nothing fast.",
      "- Light: the warm light of the photo, glowing and soft.",
      "- Ending: an embrace or both looking at the camera smiling, held during the last second.",
    ].join("\n"),
  },
  temoignage: {
    libelle: "Témoignage / face caméra",
    icone: "🎤",
    mots: /\b(interview|t[ée]moign|tafatafa|resaka|miresaka amin'ny|face cam|annonce|filazana|discours|kabary|message|hafatra|mitantara|raconte)/i,
    mouvement: "natural talking-head delivery, subtle head and hand gestures, steady eye contact",
    musique: "soft warm background music, light piano and pads, calm and unobtrusive, instrumental",
    methode: [
      "GENRE: TESTIMONY / SPEAKING TO CAMERA.",
      "- The person speaks naturally to the camera: small nods, eyebrows rising on key words, hand gestures that follow the speech, natural blinks.",
      "- Camera fixed or almost still; no big movement in the scene.",
      "- Sincere, warm expression changing with what is said (smile on good news, serious on hard parts).",
      "- Ending: a warm smile or a nod to the camera during the last second.",
    ].join("\n"),
  },
  clip: {
    libelle: "Clip musical / danse",
    icone: "🎵",
    mots: /\b(clip|hira|mihira|chant|chanson|song|music|musique|mozika|dihy|mandihy|danse|dance|dancing|salegy|tsapiky|rap|concert)/i,
    mouvement: "energetic dance, full body moving to the rhythm, fluid steps and spins, full body visible",
    musique: "energetic Malagasy salegy dance groove, fast guitar riffs, bouncing bass, joyful percussion, instrumental",
    methode: [
      "GENRE: MUSIC VIDEO / DANCE.",
      "- Hook: the first second is already on the beat (a strong pose that breaks into movement).",
      "- Movements follow a steady rhythm: defined dance steps, body isolations, spins, synchronized moves when several people are there; energy builds clip after clip.",
      "- Performers express the mood of the song with their faces (joy, attitude, passion); singers move lips as if singing.",
      "- Hair and clothes swing with the moves.",
      "- Ending: a final pose hit on the beat and held during the last second.",
    ].join("\n"),
  },
  vlog: {
    libelle: "Vlog / souvenirs",
    icone: "📱",
    mots: /\b(vlog|souvenir|fahatsiarovana|voyage|travel|fitsangatsanganana|vakansy|vacances|holiday|tourisme|dia any|journ[ée]e|weekend|famille|fianakaviana|namana|amis)/i,
    mouvement: "authentic candid moments, natural relaxed movements, light handheld feel",
    musique: "happy acoustic travel vlog music, ukulele, hand claps, light and cheerful, instrumental",
    methode: [
      "GENRE: VLOG / MEMORIES, true-to-life and warm.",
      "- Candid, spontaneous moments: people laugh, look around, point at something, wave, share a look.",
      "- Slight natural handheld feeling, never shaky.",
      "- Natural daylight of the photo, happy atmosphere.",
      "- Ending: a smile or a wave to the camera during the last second.",
    ].join("\n"),
  },
  explication: {
    libelle: "Tutoriel / explication",
    icone: "📘",
    mots: /\b(tuto|tutoriel|tutorial|explication|explique|fampianarana|ampianatra|mampianatra|toromarika|comment faire|how to|[ée]tape|demonstration|d[ée]monstration|recette|fahandro|fanazaran-tena|exercice|fitness)/i,
    mouvement: "clear deliberate demonstration movements, hands clearly visible",
    musique: "light minimal background music, soft marimba and airy pads, calm and focused, instrumental",
    methode: [
      "GENRE: TUTORIAL / DEMONSTRATION.",
      "- One clear step per clip, in the right order; never two steps mixed.",
      "- Slow, precise, deliberate movements; hands and the object always visible.",
      "- Camera fixed so the viewer can follow.",
      "- Ending: the finished result shown still during the last second.",
    ].join("\n"),
  },
  histoire: {
    libelle: "Histoire / cinéma",
    icone: "🎬",
    mots: /$^/,
    mouvement: "",
    musique: "cinematic orchestral background music, emotional strings and soft piano, gentle build, instrumental",
    methode: [
      "GENRE: CINEMATIC STORY.",
      "- Hook: something already happens in the first second.",
      "- Classic arc: setup, turning point, ending; each clip one clear story beat.",
      "- Emotions readable on the faces, precise body language.",
      "- Ending: a strong final image held during the last second.",
    ].join("\n"),
  },
};

export const LISTE_GENRES = Object.keys(GENRES) as Genre[];

// Le genre trahi par le prompt (le plus de mots reconnus) ; « histoire » quand rien ne ressort
export function detecterGenre(texte: string): Genre {
  let meilleur: Genre = "histoire";
  let score = 0;
  for (const g of LISTE_GENRES) {
    const motif = new RegExp(GENRES[g].mots.source, "gi");
    const n = texte.match(motif)?.length ?? 0;
    if (n > score) {
      meilleur = g;
      score = n;
    }
  }
  return meilleur;
}

export const genreChoisi = (choix: ChoixGenre | undefined, texte: string): Genre =>
  choix && choix !== "auto" && choix in GENRES ? choix : detecterGenre(texte);

// Règles communes de mise en scène pro, quel que soit le genre (anglais, pour le réalisateur)
export const METHODE_PRO = [
  "PROFESSIONAL DIRECTING (always):",
  "- Hook: motion starts in the very first second of the first clip, never a still beginning.",
  "- Every clip has ONE clear purpose in the story and shows it through bodies and faces.",
  "- Write each action like a shot description for a cinematographer, in this order: who does what (precise body movement, in order), the facial expression and emotion, how hair, clothes or the surroundings react (wind, fabric, water, dust), then the camera movement. Concrete verbs, no vague words like \"interacts\" or \"does something\".",
  "- Keep the light, colours and place of the first frame; describe them as they are, never add new lighting or objects.",
  "- Ending: the last clip ends on a clear final image held still during its last second (the genre says which).",
  // Leçons des guides de prompt de PixVerse (agent-plugin, licence MIT) qui manquaient au studio
  "- Motion discipline: in one clip, ONE main subject action plus at most ONE camera movement. Several actions or camera moves at once turn into mush; give a bigger story more clips instead.",
  "- Timeline: write the clip as contiguous time ranges covering its whole duration (\"0-2s: … 2-4s: … 4-5s: …\"), each with an achievable action, the expression and the camera behaviour; no gap, no overlap.",
  "- Continuity anchors: repeat the same concrete words for each recurring person in every clip (face, hair, outfit, accessory) and for the place and its light; name the opening state when a clip follows another (\"already standing by the water\").",
  "- Visible direction, not taste words: never \"cinematic\", \"beautiful\", \"epic\" or long adjective chains on their own; say what the camera sees (light direction, distance, angle, texture, what moves).",
  "- Respect the wanted look: if the story asks for something rough, amateur, old or deliberately imperfect, write that imperfection precisely instead of polishing it.",
  "- Listen first: keep every event of the story in its order and its exact ending (who does what at the end), adding only how it is filmed. Invent nothing it does not contain: no extra people, faces, props, logos or scenes, and no readable text, signs or subtitles in the picture.",
  "- One emotional turn per short clip; a short story follows hook → tension → reveal → final image, and the viewer must see what changed.",
].join("\n");

// Scènes où l'on parle (lip-sync) : la méthode des vidéos « qui parlent » professionnelles (PixVerse, publicités, séries
// courtes). La bouche est refaite d'après la voix sur le visage du clip : elle n'est belle que si le visage est bien
// visible (face ou 3/4, jamais de profil), calme pendant la réplique, et si une seule personne parle à la fois.
export const PAROLE_PRO = [
  "TALKING SCENES (lines spoken on screen, lip-synced afterwards from the voice):",
  "- The person who speaks keeps the face turned towards the camera, front or three-quarter, the mouth clearly visible during the whole line: never in profile, never looking down, never turned away, nothing in front of the mouth (hand, hair, object, the other person).",
  "- A dialogue between two people: they stand at an angle to each other, both three-quarter towards the camera (never face to face in profile), and look at each other with faces still readable by the camera.",
  "- One speaker at a time. The listener keeps the mouth closed and reacts with the face and body: nods, frowns, raises the eyebrows, breathes, a small step or a hand gesture. Never both mouths moving.",
  "- Before a line: a short breath or a slight lift of the chin. After it: the face holds the emotion for a moment, then reacts to the answer.",
  "- The acting follows the words: the head marks the strong words, eyebrows rise on a question, a short pause with a blink between two sentences. The emotion of the line shows on the whole face and body (anger: tense jaw, furrowed brows, leaning forward, pointing; joy: smiling eyes and cheeks; sadness: lowered eyes, trembling chin; fear: wide eyes, stepping back).",
  "- While someone speaks, only calm movements (gestures at chest height, small steps) and a steady camera: no running, no fight, no turning around. Big action happens before or after the line, never during it.",
  '- Write it in the action, in time order, e.g. "the man, three-quarter towards the camera, points at the woman and speaks angrily, jaw tense, while she listens with a frown, mouth closed; then she raises her chin and answers him firmly".',
].join("\n");

// Genre d'un projet déjà créé : la qualité de mouvement du genre est écrite dans le texte de chaque vidéo
export function genreDesPlans(textes: string[]): Genre {
  const tout = textes.join(" ");
  const trouve = LISTE_GENRES.find((g) => GENRES[g].mouvement && tout.includes(GENRES[g].mouvement));
  return trouve ?? detecterGenre(tout);
}

// Mouvement de caméra choisi dans les formulaires de création : ajouté au texte, en anglais
export const CAMERAS = [
  { id: "auto", libelle: "Auto", texte: "" },
  { id: "fixe", libelle: "Fixe", texte: "static camera, locked-off shot" },
  { id: "avance", libelle: "Avance", texte: "slow camera push-in" },
  { id: "suit", libelle: "Suit l'action", texte: "handheld tracking camera following the action" },
  { id: "tourne", libelle: "Tourne autour", texte: "camera slowly orbits around the subject" },
] as const;
