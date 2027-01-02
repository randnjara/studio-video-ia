// Menu « Action & Combat Studio » : réglages, choix du moteur de chaque séquence et consignes de l'IA texte.
// Testable seul (tests/combat-studio.test.ts), utilisable dans le navigateur comme sur le serveur.
import { estCombat, parleDeCombat } from "./combat.ts";
import { consigneMouvements, enMotsClairs } from "./mouvements.ts";
import { sangPossible } from "./sang.ts";

export const PREFIXE_COMBAT = "Action & Combat · ";
export const TITRE_BIBLIOTHEQUE = "Action & Combat — Bibliothèque"; // projet qui garde les personnages et les vidéos de gestes

export const RESOLUTIONS_COMBAT = ["480p", "720p", "1080p"] as const;
export const FORMATS_COMBAT = ["16:9", "9:16", "1:1"] as const;
export const CADENCES_COMBAT = [24, 25, 30, 50, 60] as const;
export const VITESSES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

// combat : la choréographie suit les règles de combat ; style : ce que l'image doit montrer ;
// scene : tout scénario, les règles de combat ne servent que si la demande parle d'un combat
export const CATEGORIES = {
  auto: { nom: "Automatique (tout scénario)", combat: false, scene: true, style: "" },
  publicite: { nom: "Publicité", combat: false, scene: true, style: "High-end TV commercial, clean composition, flattering soft light, the product sharp and true to its real colours and label, realistic live action." },
  histoire: { nom: "Histoire, vie quotidienne", combat: false, scene: true, style: "Realistic live-action film scene, natural light, true-to-life gestures and expressions, cinematic framing." },
  emotion: { nom: "Émotion, romance", combat: false, scene: true, style: "Tender film scene, warm soft light, shallow depth of field, sincere subtle expressions, realistic live action." },
  comedie: { nom: "Comédie", combat: false, scene: true, style: "Comedy film scene, bright lively light, expressive faces and clear readable gestures, realistic live action." },
  suspense: { nom: "Suspense, horreur", combat: false, scene: true, style: "Suspense film scene, low-key contrasted light, deep shadows, tense atmosphere, realistic live action." },
  reportage: { nom: "Reportage, documentaire", combat: false, scene: true, style: "Documentary footage, available light, authentic people and places, realistic live action." },
  sport: { nom: "Sport, danse", combat: false, scene: true, style: "Sports and dance film, athletic precise full-body movement, crisp light, realistic live action." },
  nature: { nom: "Nature, animaux, voyage", combat: false, scene: true, style: "Nature and travel film, vast detailed landscape, natural animal behaviour, golden natural light, photorealistic." },
  realiste: { nom: "Combat réaliste", combat: true, style: "Realistic live-action fight, compact believable strikes, real weight and balance, natural light, documentary realism." },
  rue: { nom: "Combat de rue (fiction)", combat: true, style: "Fictional street fight from an action movie, rough direct strikes, urban place, natural light, realistic live action." },
  martial: { nom: "Kung-fu, karaté, arts martiaux", combat: true, style: "Martial arts movie, clear stances, precise readable techniques, each strike answered, realistic live action." },
  boxe: { nom: "Boxe et MMA", combat: true, style: "Boxing or MMA sports fight in a ring or a cage, guards up, gloves, quick footwork, sports broadcast realism." },
  epee: { nom: "Combat à l'épée", combat: true, style: "Sword duel, blades meet with sparks, parries and counterattacks, each fighter keeps the same single sword in the same hand, realistic live action." },
  cinema: { nom: "Action cinématographique", combat: false, style: "Big-budget action movie shot, dramatic light, shallow depth of field, strong composition, film grain." },
  fantastique: { nom: "Fantastique", combat: false, style: "Epic fantasy action, magical light, detailed costumes and creatures, cinematic realism." },
  heros: { nom: "Super-héros", combat: false, style: "Superhero action movie, powerful moves that push the air and throw dust, dynamic poses, cinematic realism." },
  anime: { nom: "Anime", combat: false, style: "Japanese anime action style, clean line art, cel shading, expressive dynamic poses, speed lines." },
  groupe: { nom: "Plusieurs personnages", combat: true, style: "Action scene with several fighters, everyone stays clearly separated and readable, nobody appears or disappears, realistic live action." },
  poursuite: { nom: "Cascades et poursuites automobiles", combat: false, style: "Car chase and stunt scene from an action movie, tyres smoke, correct vehicle physics and weight, realistic live action." },
  explosion: { nom: "Explosions et effets spéciaux", combat: false, style: "Action movie scene with practical-looking special effects, fire, smoke and debris that follow gravity, realistic live action." },
  libre: { nom: "Personnalisé", combat: false, scene: true, style: "" },
} as const;
export type Categorie = keyof typeof CATEGORIES;

export const EFFETS = {
  poussiere: { nom: "Poussière", texte: "dust rises from the ground under the feet and at each impact" },
  fumee: { nom: "Fumée", texte: "drifting smoke moves slowly in the background" },
  debris: { nom: "Débris", texte: "small debris fly from the impact and fall back to the ground" },
  etincelles: { nom: "Étincelles", texte: "bright sparks burst where metal hits" },
  feu: { nom: "Feu", texte: "real flames burn near the action and light it with a warm flicker" },
  explosion: { nom: "Explosion", texte: "one explosion bursts in the background with a fireball, then smoke and debris" },
  pluie: { nom: "Pluie", texte: "heavy rain falls, wet ground, drops fly off the bodies when they move" },
  eau: { nom: "Éclats d'eau", texte: "water splashes around the moving legs" },
  onde: { nom: "Onde de choc", texte: "a visible shock wave ripples through the air at the strongest impact" },
  energie: { nom: "Énergie", texte: "glowing energy surrounds the fists and leaves short trails of light" },
  eclairs: { nom: "Éclairs", texte: "lightning flashes in the dark sky" },
  blessures: { nom: "Blessures (fiction)", texte: "light movie make-up wounds: a small red mark on the cheek after a hit to the face" },
} as const;
export type Effet = keyof typeof EFFETS;

export const CAMERAS = {
  auto: { nom: "Automatique", texte: "" },
  fixe: { nom: "Fixe", texte: "The camera stays still, full bodies in the frame." },
  suivi: { nom: "Suit l'action", texte: "The camera tracks sideways and follows the action, full bodies stay in the frame." },
  autour: { nom: "Tourne autour", texte: "The camera circles smoothly around the characters." },
  avance: { nom: "Avance", texte: "The camera pushes in slowly toward the characters." },
  recule: { nom: "Recule", texte: "The camera pulls back and reveals the whole place." },
  basse: { nom: "Contre-plongée", texte: "Low-angle camera near the ground, looking up at the characters." },
  haute: { nom: "Vue de haut", texte: "High-angle camera looking down on the action." },
  epaule: { nom: "À l'épaule", texte: "Handheld camera with slight natural shake, close to the action." },
} as const;
export type Camera = keyof typeof CAMERAS;

export const MOTEURS_COMBAT = {
  auto: { nom: "Automatique", aide: "Le studio choisit pour chaque séquence" },
  t2v: { nom: "Wan 2.2 T2V", aide: "Du texte seul : ouvre un nouveau plan" },
  i2v: { nom: "Wan 2.2 I2V", aide: "Part d'une image, ou de la fin de la séquence d'avant" },
  animate: { nom: "Wan 2.2 Animate", aide: "Recopie les gestes d'une personne d'une vidéo" },
  vace: { nom: "Wan 2.2 VACE", aide: "Recopie les gestes de plusieurs personnes d'une vidéo" },
  ltx: { nom: "LTX-2.3", aide: "Secours, avec son propre son" },
} as const;
export type ChoixMoteur = keyof typeof MOTEURS_COMBAT;
export type MoteurCombat = Exclude<ChoixMoteur, "auto">;

// Aucun moteur (Wan, VACE, Animate, LTX) n'a de réglage « intensité » ni « vitesse des gestes ». Trois moyens réels :
// - action et toutes : la chorégraphie écrite par l'IA (force des gestes, une action toutes les x secondes) ;
// - rythme : la même action est calculée en plus d'images, jouées en moins de temps, sans changer la durée de la vidéo ;
// - gestes : une phrase envoyée au moteur. Mesuré le 26/12/2026 en mode rapide : seule, elle ne change presque rien.
// Mots du ralenti jamais écrits ici : sans guidage (mode rapide), un moteur ne lit pas la négation ni le texte négatif.
export const INTENSITES = {
  1: { nom: "Faible", aide: "Petits gestes légers", rythme: 1, ltx: 0.7, toutes: 2.5,
    action: "Low. Few, small, light and controlled gestures: strikes only touch lightly, the bodies barely react, nobody falls, nobody jumps.",
    scene: "Low. Few, small, calm and controlled gestures.",
    gestes: "Light, gentle, controlled movements: small gestures, little force, a calm pace." },
  2: { nom: "Modérée", aide: "Gestes naturels", rythme: 1.25, ltx: 0.85, toutes: 1.25,
    action: "Moderate. Natural gestures with normal human force and believable reactions, at the pace of everyday life.",
    scene: "Moderate. Natural gestures and expressions, at the pace of everyday life.",
    gestes: "Natural movements at the real pace of everyday life, with normal human force." },
  3: { nom: "Intense", aide: "Gestes énergiques", rythme: 1.5, ltx: 1, toutes: 0.83,
    action: "High. Energetic, forceful, wide full-body gestures driven by the legs and hips, and clear physical reactions: the hit person is pushed back.",
    scene: "High. Energetic, wide full-body gestures full of drive, driven by the legs and hips.",
    gestes: "Energetic, forceful movements: big full-body gestures driven by the legs and hips, clear physical reactions." },
  4: { nom: "Intense et rapide", aide: "Gestes rapides et puissants", rythme: 2, ltx: 1.2, toutes: 0.62,
    action: "Extreme. Very fast and powerful: explosive steps, quick combinations without any pause between actions, wide full-body gestures, sudden accelerations, violent instant reactions: the hit person is thrown back.",
    scene: "Extreme. Very fast and powerful: quick actions without any pause between them, wide full-body gestures, sudden accelerations.",
    gestes: "Very fast, explosive, powerful movements: lightning-quick gestures and steps, sudden accelerations, full-body power, strong instant reactions, high-speed action." },
} as const;
export type Intensite = keyof typeof INTENSITES;

const MOTS_RALENTI = String.raw`(?:slow[\s-]?mo(?:tion)?|in slow|(?:au )?ralentis?|miadana)`;
const RALENTI = new RegExp(String.raw`\b${MOTS_RALENTI}\b`, "i");
// « NO SLOW MOTION », « sans ralenti », « tsy miadana » : le contraire d'un ralenti demandé
const RALENTI_REFUSE = new RegExp(
  String.raw`(?:\b(?:no|not|never|without|avoid|zero|non|sans|pas|jamais|aucune?|ni|tsy|tsisy|aza)\b|n['’]t\b)(?:(?!\b(?:but|and|mais|et|fa|ary)\b)[^.,;:!?\n]){0,40}?\b${MOTS_RALENTI}\b`, "gi");
// Retiré du texte envoyé au moteur : en mode rapide il ne lit pas la négation, il verrait seulement « slow motion »
export const sansRalentiRefuse = (texte: string) => {
  const net = texte.replace(RALENTI_REFUSE, "");
  return net === texte ? texte : net.replace(/\s+([.,;:!?])/g, "$1").replace(/([.,;:!?])(?:\s*[,;:])+/g, "$1").trim();
};
export const ralentiVoulu = (texte: string) => RALENTI.test(texte.replace(RALENTI_REFUSE, " "));

// « Intense » et « Intense et rapide » choisis : ils passent avant un ralenti écrit dans le texte
const ralentir = (intensite: Intensite, texte: string) => intensite < 3 && ralentiVoulu(texte);

// Intensité « Automatique » : celle que la demande décrit
const TRES_RAPIDE = /\b(?:(?:extreme(?:ly)?|very|ultra|super|insanely)[\s-]+(?:fast|quick|rapid|intense|violent|powerful)|full[\s-]speed|fast[\s-]paced|high[\s-]speed|lightning|explosive|(?:très|ultra|extrêmement)[\s-]+(?:rapides?|intenses?|violente?s?|puissante?s?)|explosi(?:fs?|ves?)|(?:haingana|mahery|mafy)\s+(?:be|dia|tokoa|vaika))(?![\p{L}])/iu;
const ENERGIQUE = /\b(?:fast|quick|rapid|intense|powerful|violent|aggressive|rapides?|vites?|puissante?s?|violente?s?|haingana|mahery|mafy)\b/i;
export const intensiteDuTexte = (texte: string): Intensite => {
  if (ralentiVoulu(texte)) return 2;
  return TRES_RAPIDE.test(texte) ? 4 : ENERGIQUE.test(texte) || estUnCombat(texte) ? 3 : 2;
};

export type Demandee = { demande: string; duree: number; moteur: ChoixMoteur; vitesse: number; camera: Camera };
export type Personnage = { photo: string; nom: string; description: string };
export type ReglagesCombat = {
  demande: string;
  categorie: Categorie;
  effets: Effet[];
  camera: Camera;
  intensite: Intensite;
  negatif: string;
  photo?: string; // image de départ
  personnages: Personnage[];
  reference?: string; // vidéo dont les gestes sont recopiés
  transformer?: boolean; // vidéo vers vidéo : « photo » est la première image de la référence, redessinée d'après la demande
  personne: "seule" | "gauche" | "droite" | "plusieurs"; // qui suivre dans la référence
  moteur: ChoixMoteur;
  qualite: "rapide" | "haute";
  duree: number;
  sequences: Demandee[]; // vide : la demande est partagée toute seule
  resolution: (typeof RESOLUTIONS_COMBAT)[number];
  format: (typeof FORMATS_COMBAT)[number];
  fps: (typeof CADENCES_COMBAT)[number];
  vitesse: number;
  seed: number;
  bruitage: boolean;
  son?: string;
  controle?: false; // pas de contrôle ni de reprise automatique (controle-clips.ts)
};

const borne = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? undefined : Math.min(max, Math.max(min, n));
};
const cleDe = <T extends object>(liste: T, v: unknown, defaut: keyof T) => (typeof v === "string" && Object.hasOwn(liste, v) ? (v as keyof T) : defaut);
const parmi = <T,>(liste: readonly T[], v: unknown, defaut: T) => (liste.includes(v as T) ? (v as T) : defaut);
export const lireVitesse = (v: unknown) => borne(v, 0.25, 2) ?? 1;

// Réglages reçus du navigateur, remis dans les limites des moteurs. Une phrase si quelque chose manque.
export function lireReglagesCombat(p: Partial<Record<keyof ReglagesCombat, unknown>>, projetId: string): ReglagesCombat | string {
  const fichier = (v: unknown, dossier: string) => (typeof v === "string" && v.startsWith(`${projetId}/${dossier}/`) && !v.includes("..") ? v : undefined);
  const liste = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const demande = String(p.demande ?? "").trim().slice(0, 40_000);
  const moteur = cleDe(MOTEURS_COMBAT, p.moteur, "auto");
  const vitesse = lireVitesse(p.vitesse);
  const sequences = liste(p.sequences).slice(0, 200).map((s) => ({
    demande: String(s?.demande ?? "").trim().slice(0, 5000), duree: borne(s?.duree, 1, 120) ?? 5,
    moteur: cleDe(MOTEURS_COMBAT, s?.moteur, "auto"), vitesse: lireVitesse(s?.vitesse ?? vitesse), camera: cleDe(CAMERAS, s?.camera, "auto"),
  }));
  if (sequences.some((s) => !s.demande)) return "Écrivez ce qui se passe dans chaque séquence, ou retirez celle qui est vide.";
  if (!demande && !sequences.length) return "Décrivez l'action.";
  const photo = fichier(p.photo, "photos");
  const reference = fichier(p.reference, "mouvements");
  const personnages = liste(p.personnages).slice(0, 3).flatMap((x) => {
    const f = fichier(x?.photo, "photos");
    return f ? [{ photo: f, nom: String(x?.nom ?? "").trim().slice(0, 80), description: String(x?.description ?? "").trim().slice(0, 500) }] : [];
  });
  const transformer = p.transformer === true;
  if (transformer && !(reference && photo)) return "Ajoutez la vidéo à transformer.";
  const g: ReglagesCombat = {
    demande, categorie: cleDe(CATEGORIES, p.categorie, "auto"),
    effets: [...new Set((Array.isArray(p.effets) ? p.effets : []).filter((x): x is Effet => typeof x === "string" && Object.hasOwn(EFFETS, x)))],
    camera: cleDe(CAMERAS, p.camera, "auto"), intensite: ([1, 2, 3, 4] as const).find((n) => n === Number(p.intensite)) ?? intensiteDuTexte([demande, ...sequences.map((s) => s.demande)].join("\n")),
    negatif: String(p.negatif ?? "").trim().slice(0, 3000), photo, personnages, reference, ...(transformer ? { transformer } : {}),
    personne: parmi(["seule", "gauche", "droite", "plusieurs"] as const, p.personne, "seule"), moteur,
    qualite: p.qualite === "haute" ? "haute" : "rapide", duree: borne(p.duree, 1, 600) ?? 5, sequences,
    resolution: parmi(RESOLUTIONS_COMBAT, p.resolution, "1080p"), format: parmi(FORMATS_COMBAT, p.format, "16:9"),
    fps: parmi(CADENCES_COMBAT, Number(p.fps), 30), vitesse,
    seed: Math.round(borne(p.seed, 0, 2_147_483_647) ?? Math.random() * 2_000_000_000),
    bruitage: p.bruitage !== false, son: fichier(p.son, "voix"), ...(p.controle === false ? { controle: false as const } : {}),
  };
  return verifierMoteurs(g) ?? g;
}

export const avecImage = (g: Pick<ReglagesCombat, "photo" | "personnages">) => Boolean(g.photo || g.personnages.length);

function verifierMoteurs(g: ReglagesCombat): string | null {
  const voulus = g.sequences.length ? g.sequences.map((s) => (s.moteur === "auto" ? g.moteur : s.moteur)) : [g.moteur];
  for (const [k, m] of voulus.entries()) {
    const nom = MOTEURS_COMBAT[m].nom;
    if ((m === "animate" || m === "vace") && !g.reference) return `${nom} recopie des gestes : ajoutez une vidéo de gestes, ou choisissez un autre moteur.`;
    if (k === 0 && m !== "auto" && m !== "t2v" && !avecImage(g)) return `${nom} part d'une image : ajoutez une image de départ ou un personnage, ou laissez le moteur automatique.`;
  }
  if (g.reference && voulus.includes("auto") && !avecImage(g)) return "Pour recopier les gestes d'une vidéo, ajoutez une image de départ ou un personnage.";
  return null;
}

// Durée d'un calcul que chaque moteur tient bien (secondes) ; au-delà, la séquence continue dans un second calcul, qui part de
// la dernière image du premier. Animate enchaîne lui-même ses passages.
const DUREE_T2V_DENSE = 6.4; // 101 images d'un coup tiennent ; à 121, ils restent surtout en garde (essais du 26/12/2026)
const DUREE_MAX: Record<MoteurCombat, number> = { t2v: 5.5, i2v: 5.5, vace: 5.5, ltx: 10, animate: 20 };
const PAS = 0.25; // 4 images à 16 images/s, le pas du modèle

// coupe : la séquence ouvre un nouveau plan (elle ne part pas de la dernière image d'avant). geste : moment de la vidéo de gestes
export type Plan = { demandee: number; duree: number; moteur: MoteurCombat; choisi: boolean; vitesse: number; rythme?: number; camera: Camera; coupe?: boolean; geste?: number };

// Images calculées en plus pour que l'action tienne dans moins de temps (voir INTENSITES). Un ralenti écrit dans le texte est
// respecté jusqu'à « Modérée ». Vidéo de gestes : le modèle ne l'étire pas, « Modérée » garde donc exactement sa vitesse.
const RYTHME_GESTES: Record<Intensite, number> = { 1: 0.875, 2: 1, 3: 1.125, 4: 1.25 };
// duree : clip déjà découpé (refait seul), il doit tenir en un calcul
export function rythmeCombat(moteur: MoteurCombat, intensite: Intensite, texte: string, duree = 0): number {
  if (moteur === "ltx" || ralentir(intensite, texte)) return 1;
  const r = moteur === "animate" || moteur === "vace" ? RYTHME_GESTES[intensite] : INTENSITES[intensite].rythme;
  return duree ? Math.min(r, Math.max(1, DUREE_MAX[moteur] / duree)) : r;
}
// LTX a déjà son accélération, faite par son serveur (vitesseLtx) : l'intensité la règle
export const vitesseLtxCombat = (base: number, intensite: Intensite, texte: string) =>
  ralentir(intensite, texte) ? 1 : Math.max(1, Math.round(base * INTENSITES[intensite].ltx * 20) / 20);

export function planifierCombat(g: ReglagesCombat): Plan[] {
  const voulues: Demandee[] = g.sequences.length ? g.sequences : [{ demande: g.demande, duree: g.duree, moteur: "auto", vitesse: g.vitesse, camera: "auto" }];
  const plans: Plan[] = [];
  let geste = 0;
  for (const [i, s] of voulues.entries()) {
    const choix = s.moteur === "auto" ? g.moteur : s.moteur;
    const premier = !plans.length;
    let moteur: MoteurCombat = choix !== "auto" ? choix : g.reference ? (g.personne === "plusieurs" ? "vace" : "animate") : premier && !avecImage(g) ? "t2v" : "i2v";
    // Accélérée : plus d'action dans la même durée. Ralentie : la même action, étirée (la vidéo est plus longue).
    const total = Math.max(1, Math.round((s.duree * Math.max(1, s.vitesse)) / PAS) * PAS);
    let reste = total;
    for (let k = 0; reste > 1e-6; k++) {
      if (k > 0 && moteur === "t2v") moteur = "i2v";
      // Au-delà de 81 à 89 images d'un coup, Wan revient à la première image et refait le même geste (mesuré le 26/12/2026)
      const rythme = rythmeCombat(moteur, g.intensite, s.demande);
      const parts = Math.ceil((reste * Math.max(1, moteur === "animate" ? 1 : rythme)) / (moteur === "t2v" && rythme > 1 ? DUREE_T2V_DENSE : DUREE_MAX[moteur]) - 1e-6);
      const duree = parts <= 1 ? reste : Math.round(reste / parts / PAS) * PAS;
      const suitGestes = moteur === "animate" || moteur === "vace";
      plans.push({
        demandee: i, duree, moteur, choisi: choix !== "auto", vitesse: s.vitesse, ...(rythme !== 1 ? { rythme } : {}), camera: s.camera === "auto" ? g.camera : s.camera,
        ...(moteur === "t2v" && plans.length ? { coupe: true } : {}), ...(suitGestes ? { geste } : {}),
      });
      if (suitGestes) geste += duree;
      reste -= duree;
    }
  }
  return plans;
}

export const dureeFinale = (plans: { duree: number; vitesse: number }[]) => plans.reduce((t, p) => t + p.duree / p.vitesse, 0);

// Tout ce qui n'est pas un combat : publicité, histoire, nature… (les règles de combat y ajoutaient des coups)
export const CONSIGNE_SCENE = `You write the shots of a film for AI video models: any kind of scene, such as a commercial, a story, daily life, a report, sport, nature. You receive a request in any language (often Malagasy or French), the list of consecutive clips with their length, and sometimes a picture.
Reply with ONE JSON object only: {"image": "...", "people": "...", "clips": ["...", "..."]} with exactly the requested number of English clip texts, in time order.
Rules for the clips:
- Translate faithfully. Everything asked for appears once, in the asked order: the people, the place, the objects, their colours, what each one does. A movement listed for a clip belongs to that clip.
- The scene is exactly the one requested, with its own mood. Never add a fight, a strike, a threat, a fall, an accident or an effect that the request does not name. When the request gives only an idea, imagine a simple believable scene for it: who, where, what they do, one clear action after another.
- Each clip gives its largest number of actions. Use fewer when the request asks for fewer: a clear, complete gesture is better than many.
- Name each person the same way in every clip, by sex, age and clothes ("the young woman in the yellow dress"). Write left or right only when the request does.
- A product or an object keeps its shape, colour, label and size. It is held or placed so that it is well seen, never in front of the face, and it never appears from nowhere: say where it is at the start.
- When somebody speaks, say that they talk, to whom, and with which expression. Never quote the words and never ask for written text, a title or a logo in the picture.
- Describe the movement itself: which part of the body or which thing moves, where to, and what it touches. Without people, say what moves in the scene and that it goes on until the end. When somebody or something travels, say the direction and that the whole body advances past the things around.
- Nobody and nothing appears, disappears or changes clothes or colour. Each clip starts exactly where the previous one ends, with the same people and objects at the same places.
- If a clip says "new shot", describe the place, the people and their clothes again from the start.
- A clip that is followed by another one (not "new shot") ends with the faces visible to the camera.
- The surroundings are alive: people, leaves, cloth, water or light move a little.
- One paragraph per clip, at most 110 words, present tense, plain action sentences.
Rule for "people": who is seen, one short sentence per person, at most 60 words in all: "the man in the grey hoodie: short black hair, open grey hoodie over a white T-shirt, black trousers, black shoes". Name every garment that the picture shows, and only what is seen. No action, no position. "" when there is nobody.
Rule for "image": the start picture, just before the first action: the place, the light, the framing that suits the subject, the objects and where they are, each person with clothes, position and expression. At most 90 words. With numbered pictures of characters, write "the person from picture 1", "the person from picture 2".`;

export const CONSIGNE_COMBAT = `You write the shots of a fictional action movie for AI video models. You receive a request in any language (often Malagasy or French), the list of consecutive clips with their length, and sometimes a picture.
Reply with ONE JSON object only: {"image": "...", "people": "...", "clips": ["...", "..."]} with exactly the requested number of English clip texts, in time order.
Rules for the clips:
- Translate faithfully. Every action asked for appears once, in the asked order. A movement listed for a clip belongs to that clip. When the request gives only an idea, write a simple believable choreography for it, one clear action after another.
- Name each person the same way in every clip, by position, sex and clothes ("the man on the left in the red shirt"). Say who does what to whom, with which limb and side, and where it lands.
- After each strike that lands, say how the body of the person who is hit reacts: the head turns, the body bends, a step back, a fall. A punch is always a closed fist.
- Nobody appears, disappears or changes clothes. Each clip starts exactly where the previous one ends, with the same people at the same places; after a fall, say how the person gets up before the next action.
- If a clip says "new shot", describe the place, the people and their clothes again from the start.
- Each clip gives its number of actions. When the request gives only an idea, write exactly that number: different actions, one right after the other, by one person then the other (strike, block, dodge, counter, step, turn, jump). A reaction, an impact or a held position is not an action: nobody keeps a limb raised, holds or grips the other one for the rest of the clip. When the request itself names precise actions, write those and no other, all kept.
- The intensity decides how strong, wide and fast every gesture and every reaction is: show it in the verbs.
- A clip that follows another one starts in the middle of a movement, never with a pause or a pose.
- A clip that is followed by another one (not "new shot") ends with everyone on their feet and every face visible to the camera: nobody ends bent over, lying down or with the back turned.
- The surroundings are alive: people, leaves, cloth, water or dust move a little.
- One paragraph per clip, at most 110 words, present tense, plain action sentences.
Rule for "people": who is seen, one short sentence per person, at most 60 words in all: "the man in the grey hoodie: short black hair, open grey hoodie over a white T-shirt, black trousers, black shoes". Name every garment that the picture shows, also the one worn under an open jacket, and only what is seen. No action, no position. "" when there is nobody.
Rule for "image": the start picture, just before the first action: the place, the light, each person with clothes, position and stance, full bodies visible. At most 90 words. With numbered pictures of characters, write "the person from picture 1", "the person from picture 2".`;

const histoire = (g: Pick<ReglagesCombat, "demande" | "sequences">) => [g.demande, ...g.sequences.map((s) => s.demande)].join("\n");
// Le combat est reconnu dans la demande, en malgache, en français ou en anglais
type Sujet = Pick<ReglagesCombat, "categorie" | "demande" | "sequences">;
export const sansCombat = (g: Sujet) => "scene" in CATEGORIES[g.categorie] && !parleDeCombat(histoire(g));
// « Automatique » devant un combat : le combat réaliste, comme avant
export const categorieReelle = (g: Sujet) => CATEGORIES[g.categorie === "auto" && !sansCombat(g) ? "realiste" : g.categorie];
const cadrage = (g: Sujet, camera: Camera) => (sansCombat(g) ? CAMERAS[camera].texte.replace(/, full bodies (?:stay )?in the frame/, "") : CAMERAS[camera].texte);

// Sans image, les moteurs dessinent des Européens. Les personnes sont malgaches, sauf si la demande nomme une autre origine.
const AUTRE_ORIGINE =
  /(?<![\p{L}])(?:vazaha|sinoa|karana|(?:frantsay|anglisy|amerikan[ao]|japoney|indian[ao]|afrikan[ao]|eoropean[ao]|arabo)|europ[ée]en\w*|european\w*|fran[çc]ais(?:es?)?(?!\s+(?:parl|dans le texte))|french|anglais(?:es?)?|english|allemande?s?|german|italien\w*|italian|espagnole?s?|spanish|russes?|russian|am[ée]ricaine?s?|american|chinoise?s?|chinese|japonaise?s?|japanese|cor[ée]en\w*|korean|asiatiques?|asian|indien\w*|indian|arabes?|arab|africaine?s?|african|s[ée]n[ée]galaise?s?|br[ée]silien\w*|brazilian|mexican|mexicaine?s?|occidenta\w+|caucasien\w*|caucasian|foreigners?|[ée]trang(?:er|ère)s?|blonde?s?|rou(?:x|sses?)|redhead|(?:white|pale|black|fair)[\s-]skin\w*|peau (?:blanche|claire|noire))(?![\p{L}])/iu;
export const personnesMalgaches = (g: Pick<ReglagesCombat, "demande" | "sequences" | "photo" | "personnages" | "transformer">) => !avecImage(g) && !g.transformer && !AUTRE_ORIGINE.test(histoire(g));
// Wan ne connaît pas le mot « Malagasy » seul : il redessinait des Européens, surtout la 2e personne (essais du 31/12/2026)
// « All the people » devant une seule personne en dessinait trois à cinq : la phrase ne vient qu'à partir de deux
const traits = (gens: string) => {
  const n = gens.match(/medium brown skin/g)?.length ?? 0;
  return n > 1 ? "All the people are Black Malagasy people with brown skin." : n ? "" : "Black Malagasy, medium brown skin.";
};
const malgacher = (t: string) => t
  .replace(/(?:Black )?\bMalagasy(?=[,;.]|\s+(?:[\w-]+\s+)?(?:m[ae]n|wom[ae]n|boys?|girls?|child(?:ren)?|persons?|people|father|mother|daughter|son|couple|family|friends?|actors?|fighters?|vendor|farmer|player)\b)/g, "Black Malagasy")
  .replace(/\b(?:(?:light|medium|dark|deep|warm)[ -])*brown skin\b/gi, "medium brown skin");

export function demandeCombat(g: ReglagesCombat, plans: Plan[]) {
  const c = categorieReelle(g);
  const scene = sansCombat(g);
  const lignes = plans.map((p, k) => {
    const meme = plans.filter((x) => x.demandee === p.demandee);
    const partie = meme.length > 1 ? ` (part ${meme.indexOf(p) + 1} of ${meme.length} of this movement)` : "";
    const actions = Math.max(1, Math.round(p.duree / INTENSITES[g.intensite].toutes));
    return `Clip ${k + 1}: ${p.duree.toFixed(1)} s, ${scene ? "at most " : ""}${actions} action${actions > 1 ? "s" : ""}${p.coupe ? ", new shot" : ""}.${g.sequences.length ? ` Movement${partie}: ${g.sequences[p.demandee].demande}` : ""}`;
  });
  return [
    `Number of clips: ${plans.length}.`,
    ...lignes,
    c.style ? `Style: ${c.style}` : "",
    `Intensity of the action: ${INTENSITES[g.intensite][scene ? "scene" : "action"]}`,
    g.effets.length ? `Effects to include where they fit: ${g.effets.map((e) => EFFETS[e].texte).join("; ")}.` : "",
    // En mode rapide les moteurs ne lisent pas le texte négatif : l'IA texte tient ces éléments hors de l'action
    g.negatif ? `Must not be seen: ${g.negatif}. Write the clips so that none of it happens, without naming it.` : "",
    ...g.personnages.map((p, k) => `Picture ${k + 1}: ${[p.nom, p.description].filter(Boolean).join(", ") || "a character"}.`),
    personnesMalgaches(g) ? `People: every human being is Malagasy, from Madagascar, unless the request names another origin. In "image" and in "people", write it for each one ("a young Malagasy woman") with medium brown skin and curly black hair (grey for old people), unless the request describes them otherwise; in "people" begin each description with "Malagasy, medium brown skin". Give each person a different hairstyle. Never add a person for this.` : "",
    g.reference ? "The body movements are copied from a reference video: describe the people, the place and the light, and only the movements that the request names." : "",
    g.transformer ? "The picture is the first image of an existing video. \"image\" must describe the same picture with every change asked, same poses and same framing. What the request names (place, weather, clothes, people) REPLACES what the picture shows: in \"image\" and in the clips, describe the new clothes and the new place, never the old ones they replace." : "",
    `Request: ${g.demande || "(only the movements above)"}`,
  ].filter(Boolean).join("\n");
}

export const consigneCombat = (g: ReglagesCombat, n: number) => {
  const base = sansCombat(g) ? CONSIGNE_SCENE : CONSIGNE_COMBAT;
  const moves = consigneMouvements(histoire(g), !sansCombat(g) && (categorieReelle(g).combat || estCombat(histoire(g))), n);
  return moves ? `${base}\n${moves}` : base;
};

// Réponse illisible ou incomplète : null
export function lireTextesCombat(texte: string | null | undefined, n: number): { image: string; gens?: string; clips: string[] } | null {
  const brut = (texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
  if (!brut) return null;
  const net = (v: unknown) => String(typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().slice(0, 1500);
  try {
    const r = JSON.parse(brut) as { image?: unknown; people?: unknown; clips?: unknown };
    if (!Array.isArray(r.clips)) return null;
    const clips = r.clips.map(net);
    return clips.length === n && clips.every(Boolean) ? { image: net(r.image), ...(net(r.people) ? { gens: net(r.people).slice(0, 600) } : {}), clips } : null;
  } catch {
    return null;
  }
}

// IA texte injoignable : la demande telle quelle, ses phrases partagées entre les séquences
export function textesSansIA(g: ReglagesCombat, plans: Plan[]): { image: string; gens?: string; clips: string[] } {
  if (g.sequences.length) return { image: g.demande || g.sequences[0].demande, clips: plans.map((p) => g.sequences[p.demandee].demande) };
  const phrases = g.demande.split(/(?<=[.!?;\n])\s+/).map((p) => p.trim()).filter(Boolean);
  return {
    image: phrases[0] ?? g.demande,
    clips: plans.map((_, k) => phrases.slice(Math.floor((k * phrases.length) / plans.length), Math.floor(((k + 1) * phrases.length) / plans.length)).join(" ") || g.demande),
  };
}

// « dia mihemotra ity farany » : la personne nommée en dernier, pas « le dernier » (essai du 25/12/2026 : le mauvais reculait)
export const personneNommee = (demande: string) =>
  demande.replace(/\b(?:ity|io|iny|itony|ilay)\s+farany\b(?!\s+(?:teo|tao|tany|amin))/gi, "the latter (the person named just before)");

export const estUnCombat = (texte: string) => estCombat(enMotsClairs(texte));

// Effet coché que l'IA texte n'a pas écrit : ajouté, sinon le bouton resterait sans suite
const MOTS_EFFETS: Record<Effet, RegExp> = {
  poussiere: /\bdust/i, fumee: /\bsmok/i, debris: /\b(?:debris|fragments?|shards?|rubble)/i, etincelles: /\bspark/i, feu: /\b(?:fire|flame)/i, explosion: /\bexplo(?:sion|de)/i,
  pluie: /\brain/i, eau: /\bsplash/i, onde: /\bshock\s?wave/i, energie: /\b(?:energy|glow)/i, eclairs: /\blightning\s+(?:flash|bolt|strike|crack|split|light)/i, blessures: /\b(?:wound|bruise|red mark|cut on|blood)/i,
};
export const effetsOublies = (g: Pick<ReglagesCombat, "effets">, texte: string) =>
  g.effets.filter((e) => !MOTS_EFFETS[e].test(texte)).map((e) => `${EFFETS[e].texte[0].toUpperCase()}${EFFETS[e].texte.slice(1)}.`).join(" ");

// Texte envoyé à Wan : l'action, le style, la caméra, puis ce qui ne doit pas changer
export function promptCombat(g: ReglagesCombat, p: Pick<Plan, "camera">, texte: string, gens = ""): string {
  const { gestes } = INTENSITES[g.intensite];
  const mg = Boolean(gens) && personnesMalgaches(g);
  const net = sangPossible(enMotsClairs(sansRalentiRefuse(texte))).trim().replace(/([^.!?])$/, "$1.");
  const action = mg ? malgacher(net) : net;
  return [
    // Au début : c'est là que le texte pèse le plus sur les gestes
    ralentir(g.intensite, action) ? "" : gestes, mg ? traits(malgacher(gens)) : "", action, effetsOublies(g, texte), categorieReelle(g).style, cadrage(g, p.camera),
    // Un vêtement caché sur l'image d'où part la séquence serait oublié (essai du 26/12/2026 : le T-shirt blanc disparu)
    gens ? `The people, dressed like this from start to end: ${(mg ? malgacher(gens) : gens).replace(/([^.!?])$/, "$1.")}` : "",
    "Same people, same faces, same clothes and same place throughout. Correct anatomy, natural weight, fluid movement.",
  ].filter(Boolean).join(" ");
}

export const promptImageCombat = (g: ReglagesCombat, texte: string) =>
  g.transformer
    ? `Change this picture into: ${texte} Change the clothes and the place as described. Keep exactly the same poses, positions, framing and camera angle as the picture. ${categorieReelle(g).style}`.trim()
    : `${texte} Keep the exact face, hair, body shape and clothes of each person in the pictures. ${sansCombat(g) ? "A" : "Full bodies visible, a"} single photo, not a collage. ${categorieReelle(g).style}`.trim();

export const NEGATIF_COMBAT =
  "slow motion, static, frozen people, blurry, deformed body, extra arms, extra legs, extra fingers, fused bodies, limbs passing through bodies, morphing, changing faces, changing clothes, people appearing, people disappearing, floating, cut, flickering, text, watermark";
export const negatifDe = (g: ReglagesCombat) => [g.negatif || NEGATIF_COMBAT, g.categorie === "anime" ? "photorealistic" : "cartoon", g.effets.includes("blessures") ? "" : "blood"].filter(Boolean).join(", ");
