// Atelier « Interview & Reportage » : ce que chaque type d'interview change vraiment (personnes, champs montrés, cadrages
// permis, rythme, plans d'écoute et de coupe, consignes données à l'IA du PC). Sans import : sert au navigateur, au
// serveur et aux tests.

export type TypeInterview =
  | "temoignage" | "classique" | "trottoir" | "podcast" | "corporate" | "documentaire" | "debat" | "vlog" | "personnalisee";
export type Langue2 = "fr" | "en";
export type Texte2 = { fr: string; en: string };

// Cadrages : « poitrine », « taille », « gros », « profil » montrent une personne ; « deux » et « epaule » en montrent deux.
// Le moteur de parole anime au plus deux visages par image : à trois et plus, l'ensemble reste un plan muet.
export type Cadrage = "gros" | "poitrine" | "taille" | "profil" | "deux" | "epaule" | "ensemble" | "detail";
export const CADRAGES: Record<Cadrage, Texte2 & { image: Texte2; deux?: boolean }> = {
  gros: { fr: "Gros plan", en: "Close-up", image: { fr: "gros plan sur le visage, épaules visibles", en: "close-up on the face, shoulders visible" } },
  poitrine: { fr: "Plan poitrine", en: "Medium close-up", image: { fr: "plan poitrine, mains visibles à hauteur de poitrine", en: "medium close-up from the chest up, hands visible at chest height" } },
  taille: { fr: "Plan taille", en: "Medium shot", image: { fr: "plan taille, bras et mains entièrement visibles", en: "medium shot from the waist up, both arms and hands fully visible" } },
  profil: { fr: "Trois quarts", en: "Three-quarter angle", image: { fr: "plan taille de trois quarts, caméra latérale", en: "waist-up shot from a side camera at a three-quarter angle, face clearly visible" } },
  deux: { fr: "Plan à deux", en: "Two-shot", deux: true, image: { fr: "plan à deux, les deux visages bien visibles", en: "two-shot, both people from the waist up, both faces clearly visible" } },
  epaule: { fr: "Par-dessus l'épaule", en: "Over the shoulder", deux: true, image: { fr: "par-dessus l'épaule de l'autre personne", en: "over-the-shoulder shot past the other person, the speaker's face clearly visible" } },
  ensemble: { fr: "Plan d'ensemble", en: "Wide shot", image: { fr: "plan d'ensemble du décor avec les personnes", en: "wide establishing shot of the whole set with the people in it" } },
  detail: { fr: "Plan de coupe", en: "Cutaway", image: { fr: "plan de détail", en: "detail insert shot" } },
};

export type CleReglage =
  | "objectif" | "questions" | "ton" | "lieu" | "positions" | "micro" | "lumiere"
  | "regard" | "gestes" | "expressions" | "angles" | "mouvements" | "coupes";
export const REGLAGES: Record<CleReglage, { titre: string; aide: string; etape: "sujet" | "decor" | "realisation"; long?: boolean }> = {
  objectif: { titre: "Objectif", aide: "Ce que le spectateur doit retenir", etape: "sujet" },
  questions: { titre: "Questions à poser", aide: "Une question par ligne", etape: "sujet", long: true },
  ton: { titre: "Ton", aide: "Chaleureux, sérieux, vif…", etape: "sujet" },
  lieu: { titre: "Lieu et décor", aide: "Où se passe la scène, ce que l'on voit derrière", etape: "decor", long: true },
  positions: { titre: "Position des personnes", aide: "Assises, debout, qui est à gauche…", etape: "decor" },
  micro: { titre: "Microphone", aide: "Micro-cravate, micro à main, micro de studio…", etape: "decor" },
  lumiere: { titre: "Éclairage", aide: "Lumière du jour, éclairage de studio…", etape: "decor" },
  regard: { titre: "Direction du regard", aide: "Vers la caméra, vers l'interlocuteur…", etape: "realisation" },
  gestes: { titre: "Gestes et corps", aide: "La façon de bouger", etape: "realisation" },
  expressions: { titre: "Expressions du visage", aide: "La façon de jouer", etape: "realisation" },
  angles: { titre: "Angles de caméra", aide: "Hauteur, côté, nombre de caméras", etape: "realisation" },
  mouvements: { titre: "Mouvements de caméra", aide: "Fixe, léger travelling, caméra à l'épaule…", etape: "realisation" },
  coupes: { titre: "Plans de coupe", aide: "Ce que montrent les images entre deux paroles", etape: "realisation", long: true },
};

export type Role = "temoin" | "intervieweur" | "invite" | "animateur" | "passant" | "porte-parole" | "narrateur" | "moderateur" | "debatteur" | "vlogueur";
export const ROLES: Record<Role, Texte2> = {
  temoin: { fr: "Témoin", en: "witness" },
  intervieweur: { fr: "Intervieweur", en: "interviewer" },
  invite: { fr: "Invité", en: "guest" },
  animateur: { fr: "Animateur", en: "podcast host" },
  passant: { fr: "Passant", en: "passer-by" },
  "porte-parole": { fr: "Porte-parole", en: "company spokesperson" },
  narrateur: { fr: "Narrateur (voix off)", en: "off-screen narrator" },
  moderateur: { fr: "Modérateur", en: "moderator" },
  debatteur: { fr: "Débatteur", en: "debater" },
  vlogueur: { fr: "Vlogueur", en: "vlogger" },
};

export type Definition = {
  libelle: string;
  description: string;
  // Personnes de départ, et combien au plus
  personnes: Role[];
  roles: Role[];
  max: number;
  // Champs montrés : les autres n'ont pas de sens pour ce type
  champs: CleReglage[];
  // Nom des champs quand ce type les appelle autrement
  noms?: Partial<Record<CleReglage, string>>;
  // Cadrages quand quelqu'un parle, du plus courant au plus rare
  cadrages: Cadrage[];
  secondes: 5 | 10;
  duree: number;
  format: "9:16" | "16:9" | "1:1";
  // Un plan d'écoute (muet) après n paroles, un plan de coupe après n paroles ; 0 = jamais
  ecoute: number;
  coupe: number;
  // Valeurs professionnelles de ce type : utilisées telles quelles si l'IA n'est pas joignable
  defauts: Partial<Record<CleReglage, Texte2>>;
  // Consignes de l'IA (anglais) : écrire le script, puis réaliser
  script: string;
  regie: string;
};

const t = (fr: string, en: string): Texte2 => ({ fr, en });
const TOUS: CleReglage[] = ["objectif", "questions", "ton", "lieu", "positions", "micro", "lumiere", "regard", "gestes", "expressions", "angles", "mouvements", "coupes"];
const sans = (...x: CleReglage[]) => TOUS.filter((c) => !x.includes(c));

export const TYPES: Record<TypeInterview, Definition> = {
  temoignage: {
    libelle: "Témoignage face caméra",
    description: "Une personne raconte son histoire, les yeux dans la caméra.",
    personnes: ["temoin"], roles: ["temoin"], max: 1,
    champs: sans("questions", "coupes"), noms: { positions: "Position de la personne" },
    cadrages: ["poitrine", "taille", "gros"], secondes: 5, duree: 30, format: "9:16", ecoute: 0, coupe: 0,
    defauts: {
      ton: t("sincère et chaleureux", "sincere and warm"),
      lieu: t("un intérieur simple et lumineux, arrière-plan doux légèrement flou", "a simple bright interior, soft slightly blurred background"),
      positions: t("assise face à la caméra, buste légèrement tourné", "seated facing the camera, torso slightly turned"),
      micro: t("micro-cravate discret", "discreet lavalier microphone clipped on the clothing"),
      lumiere: t("lumière douce de fenêtre sur le visage", "soft window light on the face"),
      regard: t("droit dans la caméra", "straight into the camera lens"),
      gestes: t("petits gestes retenus, une main à la fois", "small restrained gestures, one hand at a time"),
      expressions: t("sincères, elles changent avec le récit", "sincere, changing with the story"),
      angles: t("caméra à hauteur des yeux", "camera at eye level"),
      mouvements: t("caméra fixe ou avancée à peine visible", "static camera or a barely visible push-in"),
    },
    script: "ONE person speaks alone to the camera, first person, like a true personal story: a strong opening sentence, a concrete situation, the difficulty, what changed, a short closing thought. No question, no interviewer.",
    regie: "Intimate testimony. The person looks into the lens. Restraint: hesitation, a breath, a look down before a hard memory, a smile that grows. Closer framing on the emotional sentences, wider when explaining.",
  },
  classique: {
    libelle: "Interview classique",
    description: "Un intervieweur et son invité, questions et réponses.",
    personnes: ["intervieweur", "invite"], roles: ["intervieweur", "invite"], max: 3,
    champs: TOUS,
    cadrages: ["poitrine", "epaule", "taille", "deux"], secondes: 5, duree: 60, format: "16:9", ecoute: 4, coupe: 0,
    defauts: {
      ton: t("professionnel et cordial", "professional and cordial"),
      lieu: t("un salon sobre aménagé pour l'interview, deux fauteuils, plante et lampe en arrière-plan", "a sober living room set up for an interview, two armchairs, a plant and a lamp in the background"),
      positions: t("assis face à face, de trois quarts par rapport à la caméra", "seated facing each other, three-quarter to the camera"),
      micro: t("micros-cravates", "lavalier microphones"),
      lumiere: t("éclairage trois points doux", "soft three-point lighting"),
      regard: t("chacun regarde l'autre, jamais la caméra", "each looks at the other person, never at the camera"),
      gestes: t("naturels, liés aux mots importants", "natural, tied to the important words"),
      expressions: t("attention, curiosité, réflexion", "attention, curiosity, reflection"),
      angles: t("deux caméras en champ et contrechamp, à hauteur des yeux", "two cameras in shot / reverse shot, at eye level"),
      mouvements: t("caméras fixes", "static cameras"),
      coupes: t("les mains de l'invité, les notes de l'intervieweur", "the guest's hands, the interviewer's notes"),
    },
    script: "Alternate SHORT questions from the interviewer (one sentence) and longer answers from the guest. Each question follows from the previous answer. Start with a one-sentence introduction of the guest, end with thanks. The interviewer never answers for the guest.",
    regie: "Shot / reverse shot. The one who asks leans in slightly; the one who answers takes a short moment to think first. The listener nods, keeps the mouth closed and reacts to the meaning. Eyes go to the other person.",
  },
  trottoir: {
    libelle: "Micro-trottoir",
    description: "Dans la rue, un journaliste interroge des passants.",
    personnes: ["intervieweur", "passant", "passant"], roles: ["intervieweur", "passant"], max: 6,
    champs: TOUS, noms: { lieu: "Rue ou lieu public", questions: "Question posée aux passants" },
    cadrages: ["deux", "poitrine", "taille"], secondes: 5, duree: 30, format: "9:16", ecoute: 0, coupe: 5,
    defauts: {
      ton: t("spontané et vivant", "spontaneous and lively"),
      lieu: t("une rue animée en plein jour, passants et commerces flous derrière", "a busy street in daylight, blurred pedestrians and shops behind"),
      positions: t("debout côte à côte, le journaliste tend le micro", "standing side by side, the reporter holds out the microphone"),
      micro: t("micro à main avec bonnette, tendu vers celui qui parle", "handheld reporter microphone with a foam cover, held towards the person speaking"),
      lumiere: t("lumière naturelle du jour", "natural daylight"),
      regard: t("le passant regarde le journaliste", "the passer-by looks at the reporter"),
      gestes: t("francs et spontanés", "direct and spontaneous"),
      expressions: t("surprise, amusement, conviction", "surprise, amusement, conviction"),
      angles: t("caméra à l'épaule, à hauteur des yeux", "shoulder camera at eye level"),
      mouvements: t("léger flottement de caméra portée", "slight natural handheld sway"),
      coupes: t("la rue, les passants, les vitrines", "the street, pedestrians, shop windows"),
    },
    script: "The reporter asks the SAME short question to each passer-by, one after the other. Each passer-by answers in one or two spontaneous spoken sentences, with a clearly different opinion and way of talking. No passer-by talks to another one. The reporter closes with one sentence.",
    regie: "Street vox pop. Every answer is a new encounter. The arm holding the microphone stays believable. Spontaneous reactions: a laugh, a shrug, a look away to think. Life goes on in the background.",
  },
  podcast: {
    libelle: "Podcast vidéo",
    description: "Une vraie conversation autour des micros, plusieurs caméras.",
    personnes: ["animateur", "invite"], roles: ["animateur", "invite"], max: 4,
    champs: TOUS, noms: { questions: "Sujets à aborder" },
    cadrages: ["poitrine", "taille", "deux", "profil"], secondes: 10, duree: 60, format: "16:9", ecoute: 3, coupe: 0,
    defauts: {
      ton: t("détendu, complice", "relaxed and friendly"),
      lieu: t("un studio de podcast, panneaux acoustiques, table en bois, lumière d'ambiance colorée", "a podcast studio, acoustic panels, wooden table, coloured ambient light"),
      positions: t("assis à la table, chacun derrière son micro", "seated at the table, each behind their own microphone"),
      micro: t("gros micro de studio sur bras articulé devant chaque personne, sans cacher la bouche", "large studio microphone on a boom arm in front of each person, never hiding the mouth"),
      lumiere: t("lumière douce sur les visages, néon doux en fond", "soft light on the faces, gentle neon glow in the background"),
      regard: t("vers l'interlocuteur, parfois vers le bas pour réfléchir", "towards the other person, sometimes down to think"),
      gestes: t("conversation libre, coudes sur la table", "free conversation, elbows resting on the table"),
      expressions: t("rires, surprise, écoute amusée", "laughter, surprise, amused listening"),
      angles: t("une caméra par personne et une caméra large", "one camera per person plus one wide camera"),
      mouvements: t("caméras fixes, changement de caméra au bon moment", "static cameras, cuts at the right moment"),
      coupes: t("le micro, la table, les mains", "the microphone, the table, the hands"),
    },
    script: "A natural conversation, not a questionnaire: people react to each other, bounce on a word, joke, disagree gently, use short interjections. Uneven line lengths. The host opens with a hook and relaunches; nobody reads.",
    regie: "Multi-camera podcast. Relaxed bodies: leaning on the table, sitting back, adjusting the position. Reactions of the listener matter as much as the words: a silent laugh, raised eyebrows, a nod.",
  },
  corporate: {
    libelle: "Interview corporate",
    description: "Un responsable présente l'entreprise, image soignée.",
    personnes: ["porte-parole"], roles: ["porte-parole", "intervieweur"], max: 2,
    champs: TOUS, noms: { objectif: "Message de l'entreprise" },
    cadrages: ["poitrine", "taille", "profil"], secondes: 5, duree: 45, format: "16:9", ecoute: 0, coupe: 3,
    defauts: {
      ton: t("posé, clair, crédible", "composed, clear, credible"),
      lieu: t("un bureau moderne vitré, arrière-plan épuré", "a modern glass office, clean uncluttered background"),
      positions: t("debout ou assis, buste de trois quarts, posture droite", "standing or seated, torso three-quarter, upright posture"),
      micro: t("micro-cravate presque invisible", "almost invisible lavalier microphone"),
      lumiere: t("éclairage de studio doux et régulier", "soft even studio lighting"),
      regard: t("juste à côté de la caméra, vers un interlocuteur hors champ", "just beside the camera, to an off-screen interviewer"),
      gestes: t("mesurés, mains ouvertes à hauteur de taille", "measured, open hands at waist height"),
      expressions: t("assurance, sourire léger", "confidence, light smile"),
      angles: t("caméra principale à hauteur des yeux et caméra latérale", "main camera at eye level plus a side camera"),
      mouvements: t("très lent travelling latéral", "very slow lateral slide"),
      coupes: t("l'équipe au travail, les locaux, le produit", "the team at work, the premises, the product"),
    },
    script: "A company spokesperson speaks in short, concrete, jargon-free sentences: who we are, the problem we solve, one proof or example, the values, the invitation at the end. Never invent figures, prizes or client names that the user did not give.",
    regie: "Polished corporate film. Upright posture, few but precise gestures, assured look. Cutaways show the company at work while the message continues.",
  },
  documentaire: {
    libelle: "Interview documentaire",
    description: "Narration, émotion et images d'illustration.",
    personnes: ["narrateur", "temoin"], roles: ["narrateur", "temoin"], max: 4,
    champs: TOUS, noms: { coupes: "Images d'illustration" },
    cadrages: ["taille", "gros", "profil"], secondes: 5, duree: 60, format: "16:9", ecoute: 4, coupe: 2,
    defauts: {
      ton: t("sensible et profond", "sensitive and deep"),
      lieu: t("le lieu de vie ou de travail du témoin, détails vrais", "the witness's own home or workplace, true-to-life details"),
      positions: t("assis chez lui, légèrement de côté", "seated in their own place, slightly sideways"),
      micro: t("micro hors champ", "microphone off-frame, not visible"),
      lumiere: t("lumière naturelle contrastée", "natural contrasted light"),
      regard: t("juste à côté de la caméra", "just beside the camera"),
      gestes: t("rares et vrais", "rare and true"),
      expressions: t("émotion contenue, silences", "contained emotion, silences"),
      angles: t("caméra à hauteur des yeux, parfois de profil", "eye-level camera, sometimes from the side"),
      mouvements: t("avancée très lente", "very slow push-in"),
      coupes: t("le témoin dans son quotidien, ses gestes de travail, les lieux", "the witness in daily life, working gestures, the places"),
    },
    script: "The off-screen narrator gives the context in short factual sentences; the witness tells what they lived, in simple true words. Alternate narration and testimony, build up the emotion, end on an open thought. Never invent facts that the user did not give as if they were documented.",
    regie: "Documentary. Silence is allowed: a breath, eyes that go away and come back. Illustration shots show the witness living and working, or a telling detail, related to the words around them.",
  },
  debat: {
    libelle: "Débat et table ronde",
    description: "Plusieurs intervenants, un modérateur, la parole circule.",
    personnes: ["moderateur", "debatteur", "debatteur"], roles: ["moderateur", "debatteur"], max: 6,
    champs: TOUS, noms: { questions: "Points du débat" },
    cadrages: ["poitrine", "taille", "deux"], secondes: 5, duree: 60, format: "16:9", ecoute: 2, coupe: 0,
    defauts: {
      ton: t("vif mais respectueux", "lively but respectful"),
      lieu: t("un plateau de télévision, table ronde, écran sobre derrière", "a television studio, round table, plain screen behind"),
      positions: t("assis autour de la table, le modérateur au centre", "seated around the table, the moderator in the middle"),
      micro: t("micros de table et micros-cravates", "table microphones and lavaliers"),
      lumiere: t("éclairage de plateau net", "crisp television studio lighting"),
      regard: t("vers celui à qui l'on répond", "towards the person being answered"),
      gestes: t("affirmés, pour appuyer un argument", "assertive, to support an argument"),
      expressions: t("conviction, désaccord poli, concentration", "conviction, polite disagreement, concentration"),
      angles: t("une caméra par intervenant et une caméra d'ensemble", "one camera per speaker and one wide camera"),
      mouvements: t("caméras fixes", "static cameras"),
      coupes: t("la table, les notes", "the table, the notes"),
    },
    script: "The moderator introduces the subject in one sentence, gives the floor BY NAME, relaunches and concludes. Each debater defends a clear and different position and answers the previous argument. Balanced speaking time. Nobody speaks at the same time.",
    regie: "Television debate. Cut to whoever speaks. Reactions of the others are essential: a sceptical look, taking a note, shaking the head slightly, waiting for the floor. The moderator controls with a hand.",
  },
  vlog: {
    libelle: "Vlog & Souvenirs",
    description: "Caméra à la main, un moment de vie partagé.",
    personnes: ["vlogueur"], roles: ["vlogueur", "invite"], max: 3,
    champs: sans("questions"), noms: { micro: "Micro ou téléphone", coupes: "Moments à montrer" },
    cadrages: ["poitrine", "gros", "taille"], secondes: 5, duree: 30, format: "9:16", ecoute: 0, coupe: 2,
    defauts: {
      ton: t("joyeux, comme à un ami", "cheerful, as if to a friend"),
      lieu: t("le lieu du souvenir, vivant derrière la personne", "the place of the memory, alive behind the person"),
      positions: t("debout, comme en selfie, près de la caméra", "standing close to the camera, selfie style"),
      micro: t("son du téléphone, aucun micro visible", "phone sound, no visible microphone"),
      lumiere: t("lumière du jour naturelle", "natural daylight"),
      regard: t("vers la caméra, puis vers ce qu'il montre", "to the camera, then towards what is being shown"),
      gestes: t("spontanés, il montre autour de lui", "spontaneous, showing the surroundings"),
      expressions: t("rires, émerveillement", "laughter, wonder"),
      angles: t("téléphone tenu à bout de bras", "phone held at arm's length"),
      mouvements: t("caméra portée légère", "light handheld camera"),
      coupes: t("le paysage, la famille, un détail du lieu", "the landscape, the family, a detail of the place"),
    },
    script: "The vlogger talks to the camera like to a friend: short lively sentences, present tense, what I see, what I feel, a small anecdote, a goodbye. No formal wording.",
    regie: "Vlog. Close, imperfect, alive: turning to show something, coming back to the lens, laughing at one's own sentence. Cutaways are memory moments.",
  },
  personnalisee: {
    libelle: "Interview personnalisée",
    description: "Tout est libre : personnes, cadrages, rythme.",
    personnes: ["invite"], roles: Object.keys(ROLES) as Role[], max: 6,
    champs: TOUS,
    cadrages: ["poitrine", "taille", "gros", "profil", "deux", "epaule"], secondes: 5, duree: 30, format: "16:9", ecoute: 4, coupe: 4,
    defauts: {
      ton: t("naturel", "natural"),
      lieu: t("un décor simple adapté au sujet", "a simple set that fits the subject"),
      positions: t("assis, à l'aise", "seated, at ease"),
      micro: t("micro-cravate", "lavalier microphone"),
      lumiere: t("lumière douce", "soft light"),
      regard: t("vers l'interlocuteur, ou la caméra si la personne est seule", "to the other person, or to the camera when alone"),
      gestes: t("naturels et variés", "natural and varied"),
      expressions: t("justes, liées aux mots", "true, tied to the words"),
      angles: t("caméra à hauteur des yeux", "eye-level camera"),
      mouvements: t("caméra fixe", "static camera"),
      coupes: t("des détails liés au sujet", "details related to the subject"),
    },
    script: "Follow exactly the form described by the user's subject, objective and settings. Each person has a distinct way of speaking.",
    regie: "Follow the user's settings first. Everything else stays sober and natural.",
  },
};
export const ORDRE_TYPES = Object.keys(TYPES) as TypeInterview[];
export const estType = (x: unknown): x is TypeInterview => typeof x === "string" && Object.hasOwn(TYPES, x);

// Marque des plans de l'atelier dans « scenes.intention » (lue par production.ts, photos.ts et film.ts) :
// « interview » : suite directe de la séquence d'avant ; « interview-coupe » : changement de caméra, part de sa propre
// image ; « interview-coupe:<séquence> » : part de l'image créée sur cette séquence (une image par caméra)
export const SUITE = "interview";
export const COUPE = "interview-coupe";
export const deLAtelier = (intention: string | null | undefined) => (intention ?? "").startsWith(SUITE);
