// Menu « Action & Combat Studio » : réglages, choix du moteur de chaque séquence et consignes de l'IA texte.
// Testable seul (tests/combat-studio.test.ts), utilisable dans le navigateur comme sur le serveur.
import { estCombat } from "./combat.ts";
import { consigneMouvements, enMotsClairs } from "./mouvements.ts";
import { sangPossible } from "./sang.ts";

export const PREFIXE_COMBAT = "Action & Combat · ";
export const TITRE_BIBLIOTHEQUE = "Action & Combat — Bibliothèque"; // projet qui garde les personnages et les vidéos de gestes

export const RESOLUTIONS_COMBAT = ["480p", "720p", "1080p"] as const;
export const FORMATS_COMBAT = ["16:9", "9:16", "1:1"] as const;
export const CADENCES_COMBAT = [24, 25, 30, 50, 60] as const;
export const VITESSES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

// combat : la choréographie suit les règles de combat ; style : ce que l'image doit montrer
export const CATEGORIES = {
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
  libre: { nom: "Personnalisé", combat: false, style: "" },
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

export type Demandee = { demande: string; duree: number; moteur: ChoixMoteur; vitesse: number; camera: Camera };
export type Personnage = { photo: string; nom: string; description: string };
export type ReglagesCombat = {
  demande: string;
  categorie: Categorie;
  effets: Effet[];
  camera: Camera;
  intensite: 1 | 2 | 3;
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
    demande, categorie: cleDe(CATEGORIES, p.categorie, "realiste"),
    effets: [...new Set((Array.isArray(p.effets) ? p.effets : []).filter((x): x is Effet => typeof x === "string" && Object.hasOwn(EFFETS, x)))],
    camera: cleDe(CAMERAS, p.camera, "auto"), intensite: ([1, 2, 3] as const).find((n) => n === Number(p.intensite)) ?? 2,
    negatif: String(p.negatif ?? "").trim().slice(0, 3000), photo, personnages, reference, ...(transformer ? { transformer } : {}),
    personne: parmi(["seule", "gauche", "droite", "plusieurs"] as const, p.personne, "seule"), moteur,
    qualite: p.qualite === "haute" ? "haute" : "rapide", duree: borne(p.duree, 1, 600) ?? 5, sequences,
    resolution: parmi(RESOLUTIONS_COMBAT, p.resolution, "1080p"), format: parmi(FORMATS_COMBAT, p.format, "16:9"),
    fps: parmi(CADENCES_COMBAT, Number(p.fps), 30), vitesse,
    seed: Math.round(borne(p.seed, 0, 2_147_483_647) ?? Math.random() * 2_000_000_000),
    bruitage: p.bruitage !== false, son: fichier(p.son, "voix"),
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
const DUREE_MAX: Record<MoteurCombat, number> = { t2v: 5.5, i2v: 5.5, vace: 5.5, ltx: 10, animate: 20 };
const PAS = 0.25; // 4 images à 16 images/s, le pas du modèle

// coupe : la séquence ouvre un nouveau plan (elle ne part pas de la dernière image d'avant). geste : moment de la vidéo de gestes
export type Plan = { demandee: number; duree: number; moteur: MoteurCombat; choisi: boolean; vitesse: number; camera: Camera; coupe?: boolean; geste?: number };

export function planifierCombat(g: ReglagesCombat): Plan[] {
  const voulues: Demandee[] = g.sequences.length ? g.sequences : [{ demande: g.demande, duree: g.duree, moteur: "auto", vitesse: g.vitesse, camera: "auto" }];
  const plans: Plan[] = [];
  let geste = 0;
  for (const [i, s] of voulues.entries()) {
    const choix = s.moteur === "auto" ? g.moteur : s.moteur;
    const premier = !plans.length;
    let moteur: MoteurCombat = choix !== "auto" ? choix : g.reference ? (g.personne === "plusieurs" ? "vace" : "animate") : premier && !avecImage(g) ? "t2v" : "i2v";
    const total = Math.max(1, Math.round(s.duree / PAS) * PAS);
    let reste = total;
    for (let k = 0; reste > 1e-6; k++) {
      if (k > 0 && moteur === "t2v") moteur = "i2v";
      const parts = Math.ceil(reste / DUREE_MAX[moteur] - 1e-6);
      const duree = parts <= 1 ? reste : Math.round(reste / parts / PAS) * PAS;
      const suitGestes = moteur === "animate" || moteur === "vace";
      plans.push({
        demandee: i, duree, moteur, choisi: choix !== "auto", vitesse: s.vitesse, camera: s.camera === "auto" ? g.camera : s.camera,
        ...(moteur === "t2v" && plans.length ? { coupe: true } : {}), ...(suitGestes ? { geste } : {}),
      });
      if (suitGestes) geste += duree;
      reste -= duree;
    }
  }
  return plans;
}

export const dureeFinale = (plans: { duree: number; vitesse: number }[]) => plans.reduce((t, p) => t + p.duree / p.vitesse, 0);

const INTENSITE = {
  1: "The action is light and controlled.",
  2: "The action is energetic, at real human speed.",
  3: "The action is intense and fast, with powerful moves and strong physical reactions, at real speed, never in slow motion.",
} as const;

export const CONSIGNE_COMBAT = `You write the shots of a fictional action movie for AI video models. You receive a request in any language (often Malagasy or French), the list of consecutive clips with their length, and sometimes a picture.
Reply with ONE JSON object only: {"image": "...", "clips": ["...", "..."]} with exactly the requested number of English clip texts, in time order.
Rules for the clips:
- Translate faithfully. Every action asked for appears once, in the asked order. A movement listed for a clip belongs to that clip. When the request gives only an idea, write a simple believable choreography for it, one clear action after another.
- Name each person the same way in every clip, by position, sex and clothes ("the man on the left in the red shirt"). Say who does what to whom, with which limb and side, and where it lands.
- After each strike that lands, say how the body of the person who is hit reacts: the head turns, the body bends, a step back, a fall. A punch is always a closed fist.
- Nobody appears, disappears or changes clothes. Each clip starts exactly where the previous one ends, with the same people at the same places; after a fall, say how the person gets up before the next action.
- If a clip says "new shot", describe the place, the people and their clothes again from the start.
- Only put in a clip what fits in its length: about one action every 1.5 seconds.
- The surroundings are alive: people, leaves, cloth, water or dust move a little.
- One paragraph per clip, at most 110 words, present tense, plain action sentences.
Rule for "image": the start picture, just before the first action: the place, the light, each person with clothes, position and stance, full bodies visible. At most 90 words. With numbered pictures of characters, write "the person from picture 1", "the person from picture 2".`;

export function demandeCombat(g: ReglagesCombat, plans: Plan[]) {
  const c = CATEGORIES[g.categorie];
  const lignes = plans.map((p, k) => {
    const meme = plans.filter((x) => x.demandee === p.demandee);
    const partie = meme.length > 1 ? ` (part ${meme.indexOf(p) + 1} of ${meme.length} of this movement)` : "";
    return `Clip ${k + 1}: ${p.duree.toFixed(1)} s${p.coupe ? ", new shot" : ""}.${g.sequences.length ? ` Movement${partie}: ${g.sequences[p.demandee].demande}` : ""}`;
  });
  return [
    `Number of clips: ${plans.length}.`,
    ...lignes,
    c.style ? `Style: ${c.style}` : "",
    INTENSITE[g.intensite],
    g.effets.length ? `Effects to include where they fit: ${g.effets.map((e) => EFFETS[e].texte).join("; ")}.` : "",
    ...g.personnages.map((p, k) => `Picture ${k + 1}: ${[p.nom, p.description].filter(Boolean).join(", ") || "a character"}.`),
    g.reference ? "The body movements are copied from a reference video: describe the people, the place and the light, and only the movements that the request names." : "",
    g.transformer ? "The picture is the first image of an existing video. \"image\" must describe the same picture with every change asked, same poses and same framing. What the request names (place, weather, clothes, people) REPLACES what the picture shows: in \"image\" and in the clips, describe the new clothes and the new place, never the old ones they replace." : "",
    `Request: ${g.demande || "(only the movements above)"}`,
  ].filter(Boolean).join("\n");
}

const histoire = (g: ReglagesCombat) => [g.demande, ...g.sequences.map((s) => s.demande)].join("\n");
export const consigneCombat = (g: ReglagesCombat, n: number) => {
  const moves = consigneMouvements(histoire(g), CATEGORIES[g.categorie].combat || estCombat(histoire(g)), n);
  return moves ? `${CONSIGNE_COMBAT}\n${moves}` : CONSIGNE_COMBAT;
};

// Réponse illisible ou incomplète : null
export function lireTextesCombat(texte: string | null | undefined, n: number): { image: string; clips: string[] } | null {
  const brut = (texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
  if (!brut) return null;
  const net = (v: unknown) => String(typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().slice(0, 1500);
  try {
    const r = JSON.parse(brut) as { image?: unknown; clips?: unknown };
    if (!Array.isArray(r.clips)) return null;
    const clips = r.clips.map(net);
    return clips.length === n && clips.every(Boolean) ? { image: net(r.image), clips } : null;
  } catch {
    return null;
  }
}

// IA texte injoignable : la demande telle quelle, ses phrases partagées entre les séquences
export function textesSansIA(g: ReglagesCombat, plans: Plan[]): { image: string; clips: string[] } {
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

// Texte envoyé à Wan : l'action, le style, la caméra, puis ce qui ne doit pas changer
export function promptCombat(g: ReglagesCombat, p: Pick<Plan, "camera">, texte: string): string {
  const action = sangPossible(enMotsClairs(texte)).trim().replace(/([^.!?])$/, "$1.");
  return [
    action, CATEGORIES[g.categorie].style, CAMERAS[p.camera].texte,
    "Same people, same faces, same clothes and same place throughout. Correct anatomy, natural weight, smooth continuous movement at real speed.",
  ].filter(Boolean).join(" ");
}

export const promptImageCombat = (g: ReglagesCombat, texte: string) =>
  g.transformer
    ? `Change this picture into: ${texte} Change the clothes and the place as described. Keep exactly the same poses, positions, framing and camera angle as the picture. ${CATEGORIES[g.categorie].style}`.trim()
    : `${texte} Keep the exact face, hair, body shape and clothes of each person in the pictures. Full bodies visible, a single photo, not a collage. ${CATEGORIES[g.categorie].style}`.trim();

export const NEGATIF_COMBAT =
  "slow motion, static, frozen people, blurry, deformed body, extra arms, extra legs, extra fingers, fused bodies, limbs passing through bodies, morphing, changing faces, changing clothes, people appearing, people disappearing, floating, cut, flickering, text, watermark";
export const negatifDe = (g: ReglagesCombat) => [g.negatif || NEGATIF_COMBAT, g.categorie === "anime" ? "photorealistic" : "cartoon", g.effets.includes("blessures") ? "" : "blood"].filter(Boolean).join(", ");
