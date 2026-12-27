// Menu « Clip musical » : réglages, partage de la chanson en plans et textes. Sans import (tests/clip-musical.test.ts).

export const PREFIXE_CLIP = "Clip musical · ";

export const GENRES_PLAN = { chant: "Chant", danse: "Danse", scene: "Décor et histoire" } as const;
export type GenrePlan = keyof typeof GENRES_PLAN;
export const MELANGES = { equilibre: "Équilibré", chant: "Surtout le chant", images: "Surtout la danse et l'histoire" } as const;
export const RYTHMES = { lent: "Plans longs", normal: "Normal", rapide: "Plans courts" } as const;
export const DECORS = { varies: "Des lieux différents, créés d'après la photo", photo: "Garder le lieu de mes photos" } as const;
export const QUALITES = { haute: "Haute (netteté et fluidité en plus)", rapide: "Rapide (environ deux fois plus vite)" } as const;
export const FORMATS_CLIP = ["16:9", "9:16", "1:1"] as const;

export type ReglagesClip = {
  chanson: string;
  debut: number;
  fin?: number; // absent : jusqu'au bout
  photos: string[];
  gestes?: string; // vidéo de danse recopiée
  dureeGestes?: number;
  demande: string;
  paroles: string;
  melange: keyof typeof MELANGES;
  rythme: keyof typeof RYTHMES;
  decors: keyof typeof DECORS;
  qualite: keyof typeof QUALITES;
  danse: boolean;
  format: (typeof FORMATS_CLIP)[number];
  seed: number;
};

// Ce que le PC a entendu : temps de la musique, début de mesure (temps[phase], temps[phase + 4]…), moments chantés
export type Analyse = { duree: number; tempo: number; temps: number[]; phase: number; chante: [number, number][] };
export type PlanClip = { genre: GenrePlan; debut: number; images: number; photo: number };

export const IPS = 30;
export const dureePlan = (p: Pick<PlanClip, "images">) => p.images / IPS;

const nombre = (v: unknown) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
const cle = <T extends object>(liste: T, v: unknown, defaut: keyof T) => (typeof v === "string" && Object.hasOwn(liste, v) ? (v as keyof T) : defaut);

// Réglages envoyés par la page, relus : phrase d'erreur, ou réglages sûrs
export function lireReglagesClip(p: Partial<Record<keyof ReglagesClip, unknown>>, projetId: string): ReglagesClip | string {
  const fichier = (v: unknown, dossier: string) => (typeof v === "string" && v.startsWith(`${projetId}/${dossier}/`) && !v.includes("..") ? v : undefined);
  const chanson = fichier(p.chanson, "voix");
  if (!chanson) return "Ajoutez la chanson (MP3, WAV ou M4A).";
  const donnees = Array.isArray(p.photos) ? p.photos : [];
  const photos = donnees.flatMap((x) => fichier(x, "photos") ?? []);
  if (!photos.length || photos.length !== donnees.length) return "Ajoutez au moins une photo de la personne qui chante.";
  const debut = Math.max(0, nombre(p.debut) ?? 0);
  const fin = nombre(p.fin);
  if (fin !== undefined && fin - debut < 2) return "L'extrait doit durer au moins 2 secondes : la fin vient après le début.";
  const gestes = fichier(p.gestes, "mouvements");
  return {
    chanson, debut, fin, photos, gestes,
    dureeGestes: gestes ? nombre(p.dureeGestes) : undefined,
    demande: String(p.demande ?? "").trim().slice(0, 20_000),
    paroles: String(p.paroles ?? "").trim().slice(0, 20_000),
    melange: cle(MELANGES, p.melange, "equilibre"),
    rythme: cle(RYTHMES, p.rythme, "normal"),
    decors: cle(DECORS, p.decors, "varies"),
    qualite: cle(QUALITES, p.qualite, "haute"),
    danse: Boolean(gestes) || p.danse !== false,
    format: FORMATS_CLIP.find((f) => f === p.format) ?? "16:9",
    seed: Math.trunc(Math.min(2_147_483_647, Math.max(0, nombre(p.seed) ?? Math.floor(Math.random() * 2_000_000_000)))),
  };
}

// Longueur visée d'un plan (s), et ce que chaque moteur tient bien : LongCat deux fenêtres (6,9 s), Wan 5,5 s
const CIBLE = { lent: 6.2, normal: 4.6, rapide: 3 } as const;
const COURT = 2;
const LONG: Record<GenrePlan, number> = { chant: 6.8, danse: 5.2, scene: 5.2 };

const partChantee = (chante: [number, number][], a: number, b: number) => chante.reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0) / Math.max(0.01, b - a);

// Les coupes tombent sur les temps de la musique, de préférence en début de mesure ou là où le chant commence ou s'arrête
export function planifierClip(a: Analyse, g: Pick<ReglagesClip, "melange" | "rythme" | "danse" | "photos">): PlanClip[] {
  const total = Math.max(1, Math.floor(a.duree * IPS));
  const fin = total / IPS;
  const temps = a.temps.length >= 8 ? a.temps.map((t, i) => ({ t, fort: i % 4 === a.phase })) : Array.from({ length: Math.ceil(fin * 2) }, (_, i) => ({ t: i / 2, fort: i % 4 === 0 }));
  const bords = a.chante.flat();
  const cible = CIBLE[g.rythme];
  const plans: PlanClip[] = [];
  let [t, chantes, autres] = [0, 0, 0];
  while (t < fin - 1e-6) {
    let genre: GenrePlan = "chant";
    if (partChantee(a.chante, t, Math.min(fin, t + cible)) < 0.4) genre = "scene";
    else {
      chantes++;
      if ((g.melange === "equilibre" && chantes % 3 === 0) || (g.melange === "images" && chantes % 2 === 0)) genre = "scene";
    }
    // Une fois sur deux, la personne danse au lieu d'être vue dans l'histoire
    if (genre === "scene" && autres++ % 2 === 1 && g.danse) genre = "danse";
    const long = LONG[genre];
    let coupe = fin;
    if (fin - t > long) {
      const notes = temps
        .filter(({ t: x }) => x >= t + COURT && x <= t + long && fin - x >= COURT)
        .map(({ t: x, fort }) => ({ x, note: Math.abs(x - t - cible) + (fort ? 0 : 0.7) - (bords.some((b) => Math.abs(b - x) < 0.35) ? 1 : 0) }));
      coupe = notes.length ? notes.reduce((m, n) => (n.note < m.note ? n : m)).x : Math.min(t + Math.min(cible, long), fin - COURT);
    }
    const [i0, i1] = [Math.round(t * IPS), Math.round(coupe * IPS)];
    plans.push({ genre, debut: i0 / IPS, images: i1 - i0, photo: plans.length % g.photos.length });
    t = i1 / IPS;
  }
  return plans;
}

// Durée de calcul mesurée sur ce PC (26/12/2026) : environ 5 à 6 min par plan chanté, 3 à 4 min par plan Wan, 5 min de finition
export function minutesDeCalcul(duree: number, g: Pick<ReglagesClip, "rythme" | "qualite">) {
  const plans = Math.max(1, Math.round(duree / CIBLE[g.rythme]));
  return Math.round(plans * ((g.rythme === "rapide" ? 4 : 5.5) + (g.qualite === "haute" ? 5 : 0)) + 6);
}

const QUOI: Record<GenrePlan, string> = {
  chant: "SINGING: the person sings this passage to the camera",
  danse: "DANCING: the person dances to the beat, whole body visible, mouth closed",
  scene: "STORY: a moment of the story or the mood, the person does not sing, mouth closed",
};

export const CONSIGNE_CLIP = `You are the director of a music video made with AI video models. You receive the request of the artist in any language (often Malagasy or French), the lyrics if they are known, and a numbered list of shots. The picture shows the artist.
For each shot write, in English:
- "image": the first frame of the shot, as an instruction for a photo model that redraws the person of the picture: the place, the light, the shot size and camera angle, the pose. SINGING: medium shot or close-up, face turned to the camera, nothing in front of the mouth. DANCING: full body from head to feet, with free space around. Never describe the face, the hair or the clothes: they stay those of the picture.
- "action": what moves during the shot, in time order: body, hands, look, surroundings, and one simple camera move. Concrete visible gestures only, 25 to 60 words, at normal speed. Never slow motion.
Follow the places, the story and the wishes of the artist exactly. If nothing is asked, choose places that fit the lyrics and the mood. Vary the shot size and the angle from one shot to the next; come back to the same few places so that the video feels like one story. Never add another main character who was not asked for. No text on screen.
Answer with JSON only: {"shots":[{"image":"...","action":"..."}]} with exactly one entry per listed shot, in order.`;

export type TextePlan = { image: string; action: string };

export function demandePlans(g: Pick<ReglagesClip, "demande" | "paroles" | "decors">, plans: PlanClip[], ks: number[], deja: string[]) {
  return [
    `Request of the artist: ${g.demande || "(nothing written: choose what fits the song)"}`,
    g.paroles ? `Lyrics of the song (for the meaning only): ${g.paroles.slice(0, 6000)}` : "",
    g.decors === "photo" ? 'The first frame of every shot is the picture itself, unchanged: "action" must start from this pose and this place. Describe the picture in "image".' : "",
    deja.length ? `Shots already written, for continuity:\n${deja.join("\n")}` : "",
    `Write these ${ks.length} shots:`,
    ...ks.map((k, i) => `${i + 1}. ${dureePlan(plans[k]).toFixed(1)} s, at ${plans[k].debut.toFixed(0)} s of the song. ${QUOI[plans[k].genre]}.`),
  ].filter(Boolean).join("\n");
}

// Réponse illisible ou incomplète : null
export function lirePlans(texte: string | null | undefined, n: number): TextePlan[] | null {
  const brut = (texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
  if (!brut) return null;
  const net = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 1200) : "");
  try {
    const { shots } = JSON.parse(brut) as { shots?: { image?: unknown; action?: unknown }[] };
    if (!Array.isArray(shots) || shots.length !== n) return null;
    const r = shots.map((s) => ({ image: net(s?.image), action: net(s?.action) }));
    return r.every((s) => s.image && s.action) ? r : null;
  } catch {
    return null;
  }
}

// IA texte injoignable : la demande telle quelle (la passerelle traduit le malgache)
export const planSansIA = (g: Pick<ReglagesClip, "demande">, genre: GenrePlan, demande = g.demande): TextePlan => ({
  image: demande || "On a stage with coloured lights.",
  action: demande || (genre === "danse" ? "The person dances to the beat with the whole body." : genre === "chant" ? "The person moves the hands and the body with the music." : "The person walks and looks around, the wind moves the surroundings."),
});

const point = (t: string) => t.replace(/([^.!?])$/, "$1.");
export const promptImageClip = (genre: GenrePlan, texte: string) =>
  `${point(texte)} Keep exactly the person of the picture: same face, same hair, same skin tone, same body shape, same clothes and shoes. ${
    genre === "chant" ? "The face is clearly visible, turned to the camera, nothing in front of the mouth. " : genre === "danse" ? "The whole body is visible from head to feet. " : ""
  }One single photorealistic photo from a professional music video, cinematic light, not a collage, no text.`;

export const promptPlan = (genre: GenrePlan, texte: string) =>
  genre === "chant"
    ? `The person sings with feeling to the camera, the mouth clearly forms every word, the face is expressive, the body moves with the beat. ${point(texte)} Professional music video.`
    : `${point(texte)} ${genre === "danse" ? "The dance follows a steady beat with clear, full movements. " : ""}The mouth stays closed. Professional music video, real-time speed, natural weight, fluid movement. Same person, same face, same clothes and same place throughout.`;

export const NEGATIF_CLIP =
  "slow motion, still picture, static, talking, blurry, distorted hands, extra fingers, extra arms, extra legs, deformed face, changing face, changing clothes, duplicated person, flickering, text, subtitles, watermark, low quality";
