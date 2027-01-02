// Menu « Animation & Voix » : réglages choisis par la personne, et partage du mouvement entre les clips Wan 2.2.
// Sans import : testable seul (tests/animation-voix.test.ts), utilisable dans le navigateur comme sur le serveur.

export const PREFIXE_ANIMATION = "Animation & Voix · ";
export const duMenuAnimation = (titre: string | null | undefined) => (titre ?? "").startsWith(PREFIXE_ANIMATION);

export const RESOLUTIONS = ["480p", "720p", "1080p"] as const;
export const FORMATS = ["9:16", "16:9", "1:1"] as const;
// « auto » : la cadence de la vidéo importée, ou 30 pour une image animée. Mêmes valeurs dans worker-latentsync/handler.py
export const CADENCES = ["auto", 8, 12, 15, 16, 20, 23.976, 24, 25, 29.97, 30, 32, 48, 50, 60, 90, 120] as const;

export const VOLUMES_MUSIQUE = ["doux", "normal", "fort"] as const; // worker/musique.py

export type Reglages = {
  // Image de départ (et de fin), ou vidéo déjà faite dont seule la bouche est refaite
  photo?: string;
  fin?: string;
  suite?: string; // projet de la vidéo que celle-ci continue : elle part de sa dernière image, « photo » reste la référence
  gestes?: string; // vidéo dont les mouvements sont recopiés
  capture?: string; // vidéo d'une vraie application, d'un site ou d'un jeu : ce que montre l'écran vu dans l'image (interactions.ts)
  captureMode?: "doigt" | "seul"; // elle avance avec le doigt, ou se joue toute seule ; absent : le studio choisit (worker/gestes.py)
  // Images clés : la vidéo passe par chacune au moment choisi. Timeline : ce que la personne fait, et quand
  cles: { photo: string; t: number }[];
  scenes?: boolean; // chaque image clé commence une autre scène (autre personne, autre lieu) : coupe nette, rien ne se transforme
  actions: { debut: number; fin: number; texte: string }[];
  source?: string;
  voix?: string;
  musique?: string; // musique de fond, posée après la bouche : la personne ne la chante pas
  volumeMusique?: (typeof VOLUMES_MUSIQUE)[number];
  synchro: boolean;
  prompt: string;
  negatif: string;
  duree: number; // secondes
  resolution: (typeof RESOLUTIONS)[number];
  format: (typeof FORMATS)[number] | "origine";
  fps: (typeof CADENCES)[number];
  seed: number;
  mouvement: "rapide" | "fort";
  fond?: "fixe"; // le décor de la photo remis à l'identique, la caméra ne bouge pas (worker/fond.py)
  etapes?: number;
  guidage?: number;
  etapesBouche?: number;
  guidageBouche?: number;
  controle?: false; // pas de contrôle ni de reprise automatique (controle-clips.ts)
};

const borne = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? undefined : Math.min(max, Math.max(min, n));
};
const entier = (n: number | undefined) => (n === undefined ? undefined : Math.round(n));

// Sans voix, la vidéo dure ce qui est écrit, ou plus si une image clé ou un mouvement est placé après
export function dureeSansVoix(duree: number, cles: number[], actions: { debut: number; fin: number }[], imageFinale: boolean): number {
  const besoins = [...cles.map((t) => t + (imageFinale ? ECART_CLES_S : 0)), ...actions.filter((a) => a.debut >= duree).map((a) => a.fin)].filter(Number.isFinite);
  return Math.max(duree, ...besoins);
}

// Réglages reçus du navigateur, remis dans les limites des moteurs. Une phrase si quelque chose manque.
export function lireReglages(p: Partial<Record<keyof Reglages, unknown>>, projetId: string): Reglages | string {
  const fichier = (v: unknown, dossier: string) => (typeof v === "string" && v.startsWith(`${projetId}/${dossier}/`) && !v.includes("..") ? v : undefined);
  const photo = fichier(p.photo, "photos");
  const source = fichier(p.source, "mouvements");
  const voix = fichier(p.voix, "voix");
  const musique = fichier(p.musique, "voix");
  const prompt = String(p.prompt ?? "").trim().slice(0, 40_000);
  if (!photo && !source) return "Ajoutez l'image de la personne, ou une vidéo déjà faite.";
  const duree = borne(p.duree, 1, 3600);
  if (!duree) return "Choisissez la durée de la vidéo.";
  const liste = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []).slice(0, 500);
  const fin = fichier(p.fin, "photos");
  const cles = liste(p.cles).map((c) => ({ photo: fichier(c?.photo, "photos"), t: borne(c?.t, 0, 3600) }));
  if (cles.some((c) => !c.photo || c.t === undefined)) return "Une image clé n'a pas d'image ou pas de moment.";
  const reperes = [0, ...cles.map((c) => c.t!), ...(fin ? [duree] : [])].sort((a, b) => a - b);
  if (cles.some((c) => c.t! > duree)) return `Une image clé est placée après la fin de la vidéo (${duree.toFixed(1)} s).`;
  if (reperes.some((t, i) => i > 0 && t - reperes[i - 1] < ECART_CLES_S - 1e-6)) return "Laissez au moins 1 seconde entre deux images clés (l'image de départ est à 0 s, l'image finale à la fin).";
  const actions = liste(p.actions)
    .map((a) => ({ debut: borne(a?.debut, 0, 3600), fin: borne(a?.fin, 0, 3600), texte: String(a?.texte ?? "").trim().slice(0, 5000) }))
    .filter((a) => a.texte);
  if (actions.some((a) => a.debut === undefined || a.fin === undefined || a.fin <= a.debut)) return "Dans la timeline, la fin d'un mouvement doit venir après son début.";
  if (actions.some((a) => a.debut! >= duree)) return `Un mouvement de la timeline commence après la fin de la vidéo (${duree.toFixed(1)} s).`;
  if (!source && !prompt && !actions.length && !fin && !cles.length) return "Décrivez les mouvements de la personne, dans le prompt ou la timeline.";
  const parmi = <T,>(liste: readonly T[], v: unknown, defaut: T) => (liste.includes(v as T) ? (v as T) : defaut);
  return {
    ...(source ? { source } : { photo, fin, gestes: fichier(p.gestes, "mouvements"), ...(fichier(p.capture, "mouvements") ? { capture: fichier(p.capture, "mouvements"), ...(p.captureMode === "doigt" || p.captureMode === "seul" ? { captureMode: p.captureMode } : {}) } : {}) }),
    cles: source ? [] : (cles as Reglages["cles"]).sort((a, b) => a.t - b.t),
    ...(p.scenes === true && !source && cles.length ? { scenes: true } : {}),
    actions: source ? [] : (actions as Reglages["actions"]).sort((a, b) => a.debut - b.debut),
    voix,
    ...(musique ? { musique, volumeMusique: parmi(VOLUMES_MUSIQUE, p.volumeMusique, "normal") } : {}),
    synchro: Boolean(voix) && p.synchro !== false,
    prompt,
    negatif: String(p.negatif ?? "").trim().slice(0, 3000),
    duree: Math.round(duree * 1000) / 1000,
    resolution: parmi(RESOLUTIONS, p.resolution, "1080p"),
    format: source && p.format === "origine" ? "origine" : parmi(FORMATS, p.format, "9:16"),
    fps: parmi(CADENCES, p.fps === "auto" ? "auto" : Number(p.fps), 30),
    seed: entier(borne(p.seed, 0, 2_147_483_647)) ?? Math.floor(Math.random() * 2_000_000_000),
    mouvement: p.mouvement === "fort" ? "fort" : "rapide",
    ...(p.fond === "fixe" && !source ? { fond: "fixe" as const } : {}),
    etapes: entier(borne(p.etapes, 2, 50)),
    guidage: borne(p.guidage, 1, 10),
    etapesBouche: entier(borne(p.etapesBouche, 5, 50)),
    guidageBouche: borne(p.guidageBouche, 1, 3),
    ...(p.controle === false ? { controle: false as const } : {}),
  };
}

// « Jeu sur l'écran » d'une vidéo finie : la vidéo d'un vrai jeu, ou des pièces déplacées sur l'image. Places de 0 à 1 dans la
// première image de la vidéo ; coins dans l'ordre haut gauche, haut droite, bas droite, bas gauche.
export type Point = [number, number];
export type Ecran = { genre: "video"; coins: Point[]; jeu: string; depart: number; remplir: boolean } | { genre: "pieces"; coins: Point[]; case: number; coups: { de: Point; vers: Point; t: number }[] };

// Partie d'échecs jouée toute seule : l'échiquier lu par le serveur vidéo (worker/echecs.py) sur la première image, les coups déjà
// joués dans la vidéo continuée, et à qui le tour. Avec jeu « dominos » (worker/dominos.py) : plateau est la chaîne et la main,
// tuiles la place de chaque domino, blancs dit si c'est à la personne de jouer.
export type Echiquier = { coins: Point[]; plateau: string; retourne: boolean; jeu?: "dominos"; taille?: Point; tuiles?: number[][] };
export type Coup = { de: string; vers: string };
export type Partie = { genre: "echecs"; avant: Coup[]; depart?: string; blancs?: boolean } & Echiquier;

export function lireEchiquier(p: unknown): Echiquier | { raison: string; jeu?: "dominos" } | null {
  const o = (p ?? {}) as Record<string, unknown>;
  const dominos = o.jeu === "dominos";
  if (typeof o.raison === "string") return { raison: o.raison.slice(0, 200), ...(dominos ? { jeu: "dominos" as const } : {}) };
  const coins = Array.isArray(o.coins) && o.coins.length === 4 && o.coins.every((c) => Array.isArray(c) && c.length === 2 && c.every((x) => typeof x === "number" && Number.isFinite(x)));
  if (dominos) {
    const nombres = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x));
    const tuiles = Array.isArray(o.tuiles) && o.tuiles.length >= 2 && o.tuiles.length <= 60 && o.tuiles.every((t) => nombres(t, 8));
    if (!coins || !tuiles || !nombres(o.taille, 2) || typeof o.plateau !== "string" || o.plateau.length > 200) return null;
    return { jeu: "dominos", coins: o.coins as Point[], plateau: o.plateau, retourne: false, taille: o.taille as Point, tuiles: o.tuiles as number[][] };
  }
  return coins && typeof o.plateau === "string" && /^[.?KQRBNPkqrbnp]{64}$/.test(o.plateau) ? { coins: o.coins as Point[], plateau: o.plateau, retourne: o.retourne === true } : null;
}

export function lireEcran(p: unknown, projetId: string): Ecran | string {
  const o = (p ?? {}) as Record<string, unknown>;
  const point = (v: unknown): Point | null => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && x >= 0 && x <= 1) ? [v[0], v[1]] : null);
  const coins = (Array.isArray(o.coins) ? o.coins : []).map(point);
  if (coins.length !== 4 || coins.some((c) => !c)) return "Placez les quatre coins de l'écran.";
  const q = coins as Point[];
  // Tour toujours dans le même sens, sans croisement
  const sens = q.map((a, i) => {
    const [b, c] = [q[(i + 1) % 4], q[(i + 2) % 4]];
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  });
  const aire = q.reduce((s, a, i) => s + a[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * a[1], 0) / 2;
  if (sens.some((x) => x <= 0) || aire < 0.002) return "Les quatre coins ne forment pas un écran. Replacez-les.";
  if (o.genre === "video") {
    if (typeof o.jeu !== "string" || !o.jeu.startsWith(`${projetId}/mouvements/`) || o.jeu.includes("..")) return "Ajoutez la vidéo du jeu.";
    return { genre: "video", coins: q, jeu: o.jeu, depart: borne(o.depart, 0, 36_000) ?? 0, remplir: o.remplir === true };
  }
  if (o.genre !== "pieces") return "Choisissez ce que montre l'écran.";
  const coups = (Array.isArray(o.coups) ? (o.coups as Record<string, unknown>[]) : []).slice(0, 500).map((c) => ({ de: point(c?.de), vers: point(c?.vers), t: borne(c?.t, 0, 3600) }));
  if (!coups.length) return "Choisissez au moins un déplacement.";
  if (coups.some((c) => !c.de || !c.vers || c.t === undefined)) return "Un déplacement n'est pas complet.";
  const cote = borne(o.case, 0.01, 0.5);
  if (!cote) return "Choisissez la taille d'une case.";
  return { genre: "pieces", coins: q, case: cote, coups: (coups as { de: Point; vers: Point; t: number }[]).sort((a, b) => a.t - b.t) };
}

// Partage de la vidéo en séquences. Chaque image clé est une coupe exacte (Wan part de l'une et arrive sur l'autre : c'est
// la transition) ; un mouvement de la timeline ouvre une séquence quand il y a la place, pour commencer au bon moment.
// Une séquence dure 5,5 s au plus (la durée que Wan 2.2 tient bien) : au-delà, elle est coupée en parts égales.
export const CLIP_MAX_S = 5.5;
export const ECART_CLES_S = 1;
const ECART_MOUVEMENT_S = 2;
const PAS = 0.25; // 4 images à 16 images/s, le pas du modèle : aucune dérive d'une séquence à l'autre
const auPas = (t: number) => Math.round(t / PAS) * PAS;

export type Sequence = { debut: number; duree: number; depart?: string; fin?: string };

export function decouper(g: Pick<Reglages, "duree" | "photo" | "fin" | "cles" | "actions" | "suite" | "scenes">): Sequence[] {
  const total = Math.max(1, Math.ceil(g.duree / PAS - 1e-6) * PAS);
  const images = new Map<number, string>([[0, g.photo!]]);
  for (const c of g.cles) images.set(Math.min(total, auPas(c.t)), c.photo);
  if (g.fin) images.set(total, g.fin);
  const coupes = [...new Set([0, total, ...images.keys()])];
  for (const a of g.actions) {
    const t = auPas(a.debut);
    if (t < total && coupes.every((c) => Math.abs(c - t) >= ECART_MOUVEMENT_S)) coupes.push(t);
  }
  coupes.sort((a, b) => a - b);
  const sequences: Sequence[] = [];
  for (let i = 0; i + 1 < coupes.length; i++) {
    const [a, b] = [coupes[i], coupes[i + 1]];
    const n = Math.max(1, Math.ceil((b - a) / CLIP_MAX_S - 1e-6));
    const bords = Array.from({ length: n + 1 }, (_, k) => (k === n ? b : a + auPas(((b - a) * k) / n)));
    for (let k = 0; k < n; k++)
      sequences.push({ debut: bords[k], duree: bords[k + 1] - bords[k], ...(k === 0 && images.has(a) ? { depart: images.get(a) } : {}), ...(k === n - 1 && images.has(b) && (!g.scenes || (b === total && g.fin)) ? { fin: images.get(b) } : {}) });
  }
  // Suite d'une autre vidéo : le départ est la fin de celle-ci, pas la photo
  if (g.suite) sequences[0].depart = undefined;
  return sequences;
}

// Ce que l'IA texte (ou, à défaut, Wan) doit savoir de chaque séquence
const s1 = (t: number) => t.toFixed(1);
const dedans = (g: Pick<Reglages, "actions">, q: Sequence) => g.actions.filter((a) => a.debut < q.debut + q.duree - 0.05 && a.fin > q.debut + 0.05);
export function demandeTextes(g: Reglages, sequences: Sequence[]) {
  const lignes = sequences.map((q, k) => {
    const l = dedans(g, q).map((a) => {
      const [x, y] = [Math.max(0, a.debut - q.debut), Math.min(q.duree, a.fin - q.debut)];
      return `from ${s1(x)} s to ${s1(y)} s of this clip${a.debut < q.debut - 0.05 ? " (continues from the previous clip)" : ""}: ${a.texte}`;
    });
    return `Clip ${k + 1}: ${s1(q.debut)} s to ${s1(q.debut + q.duree)} s${q.fin ? "; it must end on another given picture, so the movement leads there" : ""}. ${l.length ? `Movements: ${l.join(" | ")}` : g.actions.length ? "No movement asked here." : ""}`;
  });
  const suite = g.suite && sequences[0]?.debut === 0 ? "The start picture is the last picture of the previous video: the movement goes on from this exact pose, and what is already in hand stays in hand unless the request says otherwise.\n" : "";
  return `${suite}${g.fond === "fixe" ? "Camera: strictly fixed.\n" : ""}Number of clips: ${sequences.length}.\n${lignes.join("\n")}\nRequest: ${g.prompt || "(only the movements above)"}`;
}

// Scènes différentes : la part de la demande qui revient à chacune, quand elle est écrite en autant de parts (« Plan 01 », paragraphes, lignes)
export function partsDeLaDemande(prompt: string, n: number): string[] | null {
  const propres = (l: string[]) => l.map((x) => x.trim()).filter(Boolean);
  const titre = /^[ \t#*]*(?:plan|sc[èe]ne|scene|shot|image|sary|faha)[ \t]*[-–—:n°]*[ \t]*\d+/gim;
  const titres = [...prompt.matchAll(titre)].map((m) => m.index);
  if (titres.length > 1) {
    const parts = titres.map((d, i) => prompt.slice(d, titres[i + 1]).trim());
    return parts.length === n ? parts : null;
  }
  for (const separe of [/\n[ \t]*\n+/, /\n+/]) {
    const parts = propres(prompt.split(separe));
    if (parts.length === n) return parts;
  }
  return null;
}
// Beaucoup de demandes sont un texte de voix off : un slogan ne se joue pas, la personne continue ce que montre sa photo
const ANNONCE = "A slogan, a price, an address or an opening time is an announcement, not an action. When nothing in the request tells what this person does, write a lively natural action that goes on with what the picture shows them doing (for example someone who holds a phone taps the screen, follows the game with the eyes, then smiles with joy), without any new object or person.";
export function demandeScene(g: Reglages, sequences: Sequence[], k: number, n: number): string {
  const part = partsDeLaDemande(g.prompt, n)?.[k];
  if (part) return `${ANNONCE}\n${demandeTextes({ ...g, prompt: part }, sequences)}`;
  return `This film shows ${n} different scenes one after the other, each with its own picture, its own person and its own place. You write only scene ${k + 1}, whose first image is the given picture. In the request, use only the part that fits the person, the place and the objects seen in this picture; when several parts could fit, the one whose rank is closest to scene ${k + 1} of ${n}. Leave out everything about the other scenes. ${ANNONCE}\n${demandeTextes(g, sequences)}`;
}

// Main non précisée dans la demande : l'IA texte en choisit une au hasard, et du mauvais côté Wan dessine deux bras à la fois.
// Quand la personne montre quelque chose, le côté est donc retiré, puis le vrai est mis par brasDuBonCote.
export function sansCoteInvente(demande: string, texte: string) {
  if (/\b(right|left|droite?|gauche|(h|ank)avanana|(h|ank)?avia)\b/i.test(demande) || !/\bpoint(s|ing)?\b/i.test(texte)) return texte;
  return texte
    .replace(/\b(his|her|their|the|that) (?:right|left) (arm|hand|index finger|forearm)\b(?:,? (?:which is |the one |positioned )?on (?:the|his|her|their) (?:right|left) side of the (?:picture|image),?)?/gi, (_, qui: string, membre: string) => `${qui} ${/arm|hand/i.test(membre) ? "nearest " : ""}${membre}`)
    .replace(/\b(arm|hand),? (?:which is |the one |positioned )?on the (?:right|left) side of the (?:picture|image),?/gi, "$1")
    .replace(/,? \b(?:to|on) (?:his|her|their) (?:right|left)(?: side)?\b/gi, "");
}

// Le bras sans côté (« her nearest arm », « one arm ») d'une personne qui montre quelque chose
const BRAS = /\b(his|her|their|the|one) (?:nearest )?(arm|hand)\b(?! side)/i;
export const brasSansCote = (texte: string) => /\bpoint(s|ing)?\b/i.test(texte) && !/\b(right|left) (arm|hand|index)/i.test(texte) && BRAS.test(texte);

export const CONSIGNE_BRAS = `You look at one photo, taken before the action. You are told what the person in it will point at. Locate two things already visible in this photo:
- "personne": the head and shoulders of that person.
- "cible": the thing that will be pointed at. It is often drawn on a screen, a board or a poster of the photo (tiles, cards, bars of a chart, a word of a menu): look at the picture shown on that screen and box this part. If you cannot find that exact part, box the closest thing that contains it.
Each is a bounding box [x0, y0, x1, y1], integers from 0 to 1000 (0,0 = top left of the photo, 1000,1000 = bottom right). Always give both.
- "face": true if the front of the person is towards the camera, false if we see the back.
Reply with ONE JSON object only, not a list, in exactly this form: {"personne": [x0, y0, x1, y1], "cible": [x0, y0, x1, y1], "face": true}`;

export type Bras = { cote: "right" | "left"; face: boolean } | "aucun";
export function lireBras(texte: string | null | undefined): Bras | null {
  const brut = (texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/[[{][\s\S]*[\]}]/)?.[0];
  if (!brut) return null;
  try {
    let lu = JSON.parse(brut) as Record<string, unknown> | Record<string, unknown>[];
    // L'IA texte répond parfois à sa façon : [{"bbox_2d": [...], "label": "personne"}, ...]
    if (Array.isArray(lu)) lu = Object.assign({}, ...lu.map((o) => (typeof o?.label === "string" ? { ...(o.face === undefined ? {} : { face: o.face }), [o.label]: o.bbox_2d ?? o.bbox ?? o.box } : o))) as Record<string, unknown>;
    const { personne, cible, face } = lu;
    if (personne === undefined || cible === undefined) return null; // redemandé
    const milieu = (b: unknown) => (Array.isArray(b) && b.length === 4 && b.every((v) => Number.isFinite(v) && v >= 0 && v <= 1000) ? (b[0] + b[2]) / 2 : null);
    const [a, b] = [milieu(personne), milieu(cible)];
    // Juste devant ou au-dessus d'elle : les deux bras se valent, rien n'est imposé
    if (a === null || b === null || Math.abs(b - a) < 40) return "aucun";
    return { cote: b > a ? "right" : "left", face: face !== false };
  } catch {
    return null;
  }
}

// Le côté vrai, calculé d'après la photo : Wan ne lève alors qu'un seul bras, le bon
export function brasDuBonCote(texte: string, bras: Bras) {
  if (bras === "aucun") return texte;
  const main = bras.face ? (bras.cote === "right" ? "left" : "right") : bras.cote;
  return texte.replace(BRAS, (_, qui: string, membre: string) => `${qui.toLowerCase() === "one" ? "the" : qui} ${main} ${membre}, the one on the ${bras.cote} side of the picture,`).replace(/,\s*([,.;])/g, "$1");
}

export const CONSIGNE_MOUVEMENT = `You write prompts for Wan 2.2 image-to-video. You receive the start picture, the list of consecutive clips with their times, sometimes the movement wanted at each moment, and a request. They are written in any language (often Malagasy or French).
Reply with ONE JSON object only: {"clips": ["...", "..."]} with exactly the requested number of English texts, in time order.
Rules:
- Translate faithfully. Every action asked for appears once, in the asked order, in the clip where it happens. Keep every detail given: left or right, which hand, which object, how many times; what the person points at, touches or looks at is exactly the thing named in the request, never another one (in Malagasy, "tsanganana" on a screen means the bars of a chart). A movement listed for a clip belongs to that clip; times written in the request decide the clip too.
- Sides: the left and right of the picture are not those of the person. For someone who faces the camera, what is on the right side of the picture is on their LEFT, and their left hand is the one on the right side of the picture. So for a place always write "on the right side of the picture" (or left), never "to her right" or "behind him to his left". When the request names a hand, keep that hand and name it both ways: "his right arm, the one on the left side of the picture". When it does not, write only "raises one arm".
- When only one hand acts, say once what the other arm does: "Her other arm hangs still beside her body", or that it keeps holding what it already holds. Not for walking, running or dancing: there both arms swing and no arm or leg is named.
- Playing, clicking or choosing something on a screen: on a computer (laptop, monitor), it is done with the mouse, or with the touchpad when no mouse is seen: the hand on it (the right hand, unless the picture shows the other) moves a little and the index finger clicks, the eyes follow the screen, and no finger touches the screen. On a phone or a tablet, the fingertip touches the screen. In front of a big screen on a stand or a wall, the person points at it from a short distance, and touches it only if the request says touch. A game named in the request (dominos, chess, cards) that is seen on a screen is played on that screen: "puts down a domino" is a tap or a click there, and the phone stays in the hand. Do not describe what moves on the screen itself: the studio adds it.
- Inside a clip, keep the order and the rhythm: "first", "then", "in the last second".
- Never add an action, an object or a person that is not requested. If a clip has nothing to do, the person only keeps natural small movements.
- Name objects by what is seen in the picture: colour, shape, place in the row, readable text.
- For an object taken in hand: say which object, that one hand picks it up from the table, lifts it to chest height beside the body, shows it to the camera, never in front of the face; say it is put back in the same place only if requested.
- Each clip starts exactly where the previous one ends.
- One paragraph of plain action sentences per clip, at most 110 words, present tense, natural human speed.
- The video model animates only what is written, so describe the movement itself: which parts move, in which direction of the picture, and that it goes on for the whole clip. Wind, water, smoke or fabric: say what they move, how it moves and comes back, again and again until the end. Example: "The wind blows steadily from the left to the right. The tulips lean to the right, come back upright and lean again, and the flag swells and falls, all along the clip. The camera remains stationary, the wall and the bench stay in place."
- When a person, animal or vehicle goes from one place to another (walks, runs, rides, drives, flies, swims), always write these four things: the direction asked for ("to the left", "to the right", "towards the camera"), or, when none is asked, the direction its head or front already points to in the picture; the alternating steps, turning wheels or beating wings; that the whole body advances past fixed things seen in the picture, which you name; and one of these camera sentences:
  - One clip, a small person or animal with free space ahead, or "Camera: strictly fixed" in the list: "The camera remains stationary, and in the last second the subject is nearing the right side of the picture." (or left side; for a subject coming towards the camera: "The camera remains stationary, and the subject comes closer with every step.")
  - Every vehicle, every subject wider than a third of the picture, or several clips: "The camera travels alongside at the same speed, so the subject keeps its place in the picture while the fixed things pass by steadily behind it."
  Example: "The boy in the red shirt runs to the left along the beach at natural speed. He takes alternating strides, his arms swinging, and with every step his whole body advances past the boats and the palm trees. The camera remains stationary, and in the last second he is nearing the left side of the picture."
- Several actions in one clip: give each one its share of the time, and say how far a move goes before the next action starts ("takes four steps along the wall during the first half, then sits down"). The last pose is held until the end of the clip.
- Counting or showing a number with the fingers: the hand comes up as a closed fist, then name each finger that rises, one after another, and the fingers that stay folded. Example for three: "The hand comes up as a closed fist. The index finger rises alone, then the middle finger rises beside it, then the ring finger. The thumb and the little finger stay folded, and the three fingers are held up until the end."
- Speed: "natural speed" unless the request gives another one. Do not write slow, slowly, gentle, gently, softly, slightly, rushing or spinning fast unless requested, and never write that the subject stays inside the frame: these words freeze or break the movement.
- For all other actions the camera remains stationary, unless the request asks for a camera movement. A person who is not asked to walk stays at the same place.`;

export const CONSIGNE_CORRECTION = `You write a prompt for a video inpainting model that redraws only one painted zone of a video. You receive a picture of the video and a request written in any language (often Malagasy or French).
Reply with ONE JSON object only: {"clips": ["..."]} with one English text, at most 80 words, describing what must be seen in the zone and how it fits the rest of the picture (light, colours, place, movement). Describe the wanted result, never what is wrong or removed: if something must disappear, describe the surface or background that is there instead. Add nothing that is not requested.`;

// Objets imprimés de la photo : leurs textes sont remis tels quels sur chaque image (worker/fidele.py)
export const CONSIGNE_IMPRIMES = `You look at one photo. List EVERY separate object, sign, label or garment on which letters, numbers or a printed logo can be seen, near or far, as long as the print is sharp: each product box or bottle on its own, a sign, a screen, a book, a printed T-shirt. Never list a face, a body, hands, hair, jewellery, plants, or blurred background things.
For each: "boite", the tight bounding box of that object alone, [x0, y0, x1, y1], integers from 0 to 1000 (0,0 = top left of the photo, 1000,1000 = bottom right). At most 30, the biggest first.
Reply with ONE JSON object only: {"objets": [{"nom": "red box ABC", "boite": [0, 0, 0, 0]}]}. If there is none: {"objets": []}.`;

export type Cadre = [number, number, number, number];
export function lireImprimes(texte: string | null | undefined): Cadre[] | null {
  const brut = (texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
  if (!brut) return null;
  try {
    const objets = (JSON.parse(brut) as { objets?: unknown }).objets;
    if (!Array.isArray(objets)) return null;
    return objets.slice(0, 30).flatMap((o): Cadre[] => {
      const b = (o as { boite?: unknown } | null)?.boite;
      if (!Array.isArray(b) || b.length !== 4) return [];
      const c = b.map((v) => Math.round(Number(v)));
      return c.every((v) => v >= 0 && v <= 1000) && c[2] - c[0] >= 10 && c[3] - c[1] >= 10 ? [c as Cadre] : [];
    });
  } catch {
    return null;
  }
}

// Réponse illisible ou incomplète : null
export function lireClips(texte: string | null | undefined, n: number): string[] | null {
  const brut = (texte ?? "").match(/\{[\s\S]*\}/)?.[0];
  if (!brut) return null;
  try {
    const clips = (JSON.parse(brut) as { clips?: unknown }).clips;
    if (!Array.isArray(clips)) return null;
    const l = clips.map((c) => String(typeof c === "string" ? c : "").replace(/\s+/g, " ").trim().slice(0, 1500));
    return l.length === n && l.every(Boolean) ? l : null;
  } catch {
    return null;
  }
}

// IA texte injoignable : la demande telle quelle, ses phrases partagées entre les clips
// Sans l'IA texte : les mouvements de la timeline tels quels, ou les phrases de la demande partagées
export function textesDeSecours(g: Reglages, sequences: Sequence[]): string[] {
  if (!g.actions.length) return partagerPhrases(g.prompt, sequences.length);
  return sequences.map((q) => [g.prompt, ...dedans(g, q).map((a) => a.texte)].filter(Boolean).join(". ") || "The person keeps the same pose with natural small movements.");
}

export function partagerPhrases(prompt: string, n: number): string[] {
  const phrases = prompt.split(/(?<=[.!?;\n])\s+/).map((p) => p.trim()).filter(Boolean);
  if (!phrases.length) return Array.from({ length: Math.max(1, n) }, () => "The person moves naturally and calmly.");
  if (n <= 1) return Array.from({ length: Math.max(1, n) }, () => prompt.trim());
  return Array.from({ length: n }, (_, k) => {
    const part = phrases.slice(Math.floor((k * phrases.length) / n), Math.floor(((k + 1) * phrases.length) / n));
    return part.length ? part.join(" ") : "The person keeps the same pose with natural small movements, breathing and blinking.";
  });
}

export const promptDuClip = (texte: string, parle: boolean, transition = false, fondFixe = false) =>
  [
    texte.trim().replace(/([^.!?])$/, "$1."),
    transition ? "One continuous natural movement leads smoothly from the first picture to the last picture, without any cut, fade or morphing." : "",
    parle ? "The person talks naturally to the camera; the face stays towards the camera, never covered by a hand or an object." : "",
    fondFixe ? "Static shot, fixed framing: no zoom, no pan, no shake. The background stays completely still." : "",
    "Same person, same face, same clothes, same objects and same place throughout. Natural hands with five fingers, smooth movement at natural human speed.",
  ]
    .filter(Boolean)
    .join(" ");

export const NEGATIF_ANIMATION =
  "blurry, distorted hands, extra fingers, extra arms, morphing, deformed face, face covered, duplicated objects, objects changing colour, cut, flickering, text, watermark, static frame";
