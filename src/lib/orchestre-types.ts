// « Nouvelle vidéo » : la personne dit ce qu'elle veut, le studio choisit l'atelier et les réglages. L'IA du PC lit la demande et
// l'image ; ensuite des règles simples décident, toujours les mêmes pour la même lecture. Sans import (tests/orchestre.test.ts).
// Chaque atelier choisit lui-même, clip par clip, le calcul qui convient (voir combat-types.ts, omni-types.ts, interactions.ts).

export const BESOINS = {
  auto: { nom: "Le studio devine", aide: "Écrivez votre idée, il choisit" },
  animation: { nom: "Animer une image", aide: "Gestes, objets, écrans, décor vivant" },
  publicite: { nom: "Publicité & Produits", aide: "Présenter, montrer, mettre en valeur" },
  histoire: { nom: "Film & Histoire", aide: "Plusieurs scènes, mêmes personnages" },
  action: { nom: "Action & Effets", aide: "Combat, sport, cascades" },
  dialogue: { nom: "Dialogue", aide: "Faire parler une personne" },
  musique: { nom: "Clip musical", aide: "Chanter et danser sur une chanson" },
} as const;
export type Besoin = keyof typeof BESOINS;

// Ateliers du studio : leur menu, et le début de titre qui les fait reconnaître
export const ATELIERS = {
  animation: { page: "/animation-voix", nom: "Animation" },
  histoire: { page: "/omni", nom: "Histoire en scènes" },
  action: { page: "/action-combat", nom: "Action" },
  dialogue: { page: "/lipsync", nom: "Dialogue" },
  musique: { page: "/clip-musical", nom: "Clip musical" },
} as const;
export type Atelier = keyof typeof ATELIERS;

export type Demande = {
  besoin: Besoin; texte: string;
  images: string[]; // chemins dans le stockage
  voix?: string; dureeVoix?: number; musique?: string; gestes?: string; ecran?: string;
  duree: number; format: "16:9" | "9:16" | "1:1";
};

export const DUREE_PAR_DEFAUT = 5;
const FORMATS = ["16:9", "9:16", "1:1"] as const;

// Demande reçue du navigateur : une phrase si quelque chose manque
export function lireDemande(p: Partial<Record<keyof Demande, unknown>>, projetId: string): Demande | string {
  const fichier = (v: unknown, dossier: string) => (typeof v === "string" && v.startsWith(`${projetId}/${dossier}/`) && !v.includes("..") ? v : undefined);
  const donnees = Array.isArray(p.images) ? p.images : [];
  const images = donnees.flatMap((x) => fichier(x, "photos") ?? []);
  if (images.length !== donnees.length) return "Une image n'a pas été reçue. Réessayez.";
  const besoin: Besoin = typeof p.besoin === "string" && Object.hasOwn(BESOINS, p.besoin) ? (p.besoin as Besoin) : "auto";
  const texte = String(p.texte ?? "").trim().slice(0, 20_000);
  const nombre = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);
  const d: Demande = {
    besoin, texte, images, voix: fichier(p.voix, "voix"), dureeVoix: nombre(p.dureeVoix), musique: fichier(p.musique, "voix"), gestes: fichier(p.gestes, "mouvements"), ecran: fichier(p.ecran, "mouvements"),
    duree: Math.min(600, Math.max(1, nombre(p.duree) ?? DUREE_PAR_DEFAUT)), format: FORMATS.find((f) => f === p.format) ?? "16:9",
  };
  return manque(d) ?? d;
}

export function manque(d: Pick<Demande, "besoin" | "texte" | "voix" | "musique" | "gestes" | "ecran"> & { images: readonly unknown[] }): string | null {
  if (!d.images.length && (d.voix || d.gestes || d.ecran)) return "Ajoutez l'image de la personne ou de la scène.";
  if (d.besoin === "musique" && !d.musique) return "Ajoutez la chanson.";
  if (d.besoin === "musique" && !d.images.length) return "Ajoutez la photo de la personne qui chante.";
  if (d.besoin === "dialogue" && !d.voix) return "Ajoutez la voix de la personne.";
  if (!d.texte && !d.voix && d.besoin !== "musique") return "Dites ce qui se passe dans la vidéo.";
  return null;
}

// --- Lecture de la demande par l'IA du PC ---
export type Lecture = { genre: "anime" | "parle" | "histoire" | "action" | "chante"; scenes: number; fondFixe: boolean };
export const CONSIGNE_LECTURE = `You sort requests for a video studio. You receive the request (Malagasy, French or English), the files given, and the first picture if there is one. Reply with ONE JSON object only:
{"kind": "animate", "scenes": 1, "fixed_background": false}
- "kind": what the video mainly is:
  "talk": someone only speaks to the camera or to somebody, with natural gestures and NO other action asked;
  "animate": one continuous moment where people, objects, a product, an animal, a screen or the scenery move;
  "story": several moments that cannot be one continuous shot: other places, other times, or people who come one after the other;
  "action": fight, chase, stunt, explosion, acrobatics, or a sport played at full speed;
  "sing": someone sings or dances on a song.
- "scenes": how many different moments the video needs: 1 for one continuous shot. Simple gestures one after the other in the same place are ONE moment.
- "fixed_background": true only if the request says that the background, the decor or the camera must not move.`;

export const demandeLecture = (d: Demande) =>
  `Request: ${d.texte || "(nothing written)"}\nFiles: ${[
    `${d.images.length} picture(s)`, d.voix ? `a recorded voice of ${Math.round(d.dureeVoix ?? 0)} s` : "", d.musique ? "a music file" : "", d.gestes ? "a video whose gestures are copied" : "", d.ecran ? "a recording of an app or website to show on the screen seen in the picture" : "",
  ].filter(Boolean).join(", ")}\nLength wanted: ${d.voix && d.dureeVoix ? Math.round(d.dureeVoix) : d.duree} s`;

const GENRES: Record<string, Lecture["genre"]> = { animate: "anime", talk: "parle", story: "histoire", action: "action", sing: "chante" };
export function lireLecture(texte?: string): Lecture | null {
  const m = texte?.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as { kind?: unknown; scenes?: unknown; fixed_background?: unknown };
    const genre = GENRES[String(o.kind)];
    const scenes = Math.round(Number(o.scenes));
    return genre ? { genre, scenes: Number.isFinite(scenes) ? Math.min(60, Math.max(1, scenes)) : 1, fondFixe: o.fixed_background === true } : null;
  } catch {
    return null;
  }
}

// L'IA du PC ne répond pas : lecture par les mots, prudente (« anime » convient à presque tout)
const sansAccents = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function lectureDeSecours(d: Demande): Lecture {
  const t = sansAccents(d.texte);
  const genre: Lecture["genre"] = d.voix && !t ? "parle"
    : /\b(combats?|bagarres?|se battent|coups? de (poing|pied)|cascades?|poursuite|explosions?|fight\w*|kicks?|punch\w*|miady|mifamely|mamely|daka|totohondry)\b/.test(t) ? "action"
    : /\b(chante\w*|sings?|singing|mihira|manao hira)\b/.test(t) ? "chante"
    : /\b(scene \d|sequence \d|ensuite a|le lendemain|later that|ny ampitson\w*|toerana hafa)\b/.test(t) ? "histoire" : "anime";
  return { genre, scenes: genre === "histoire" ? Math.max(2, Math.round(d.duree / 5)) : 1, fondFixe: /(fond|arriere-plan|decor|camera) (reste )?fixe|fixed (background|camera)|tsy mihetsika ny (camera|ao aoriana)/.test(t) };
}

// --- Décision ---
export type Decision = { atelier: Atelier; raison: string; scenes: number[]; fondFixe: boolean };
// Une scène tient en une prise de 10 s au plus ; la personne peut changer chaque durée avant de lancer
export function partagerDuree(total: number, scenes: number): number[] {
  const n = Math.max(1, Math.ceil(total / 10 - 1e-9), Math.min(scenes, Math.max(1, Math.floor(total / 2))));
  const part = Math.floor((10 * total) / n) / 10;
  return Array.from({ length: n }, (_, k) => Math.max(1, k < n - 1 ? part : Math.round(10 * (total - part * (n - 1))) / 10));
}

export function decider(d: Demande, l: Lecture): Decision {
  const total = d.voix && d.dureeVoix ? d.dureeVoix : d.duree;
  const vers = (atelier: Atelier, raison: string): Decision => ({ atelier, raison, scenes: atelier === "histoire" ? partagerDuree(total, Math.max(l.scenes, d.besoin === "histoire" ? 2 : 1)) : [], fondFixe: atelier === "animation" && l.fondFixe });
  // Ce que seuls certains ateliers savent recevoir passe avant le reste
  if (d.musique && d.images.length && (d.besoin === "musique" || (d.besoin === "auto" && l.genre === "chante" && !d.voix))) return vers("musique", "une chanson à chanter et à danser");
  if (!d.images.length) return vers("action", "aucune image : la scène est créée d'après le texte");
  if (d.ecran) return vers("animation", "l'écran de l'image montre votre enregistrement");
  if (d.gestes) return d.besoin === "action" || (d.besoin === "auto" && l.genre === "action" && !d.voix) ? vers("action", "les gestes de la vidéo sont recopiés dans une scène d'action") : vers("animation", "les gestes de la vidéo sont recopiés");
  if (d.musique) return vers("animation", "une musique de fond est posée sur la vidéo");
  if (d.besoin === "action") return vers("action", "une scène d'action");
  if (d.voix && d.images.length === 1 && (d.besoin === "dialogue" || d.besoin === "auto") && (!d.texte || l.genre === "parle")) return vers("dialogue", "la personne parle, avec des gestes naturels");
  if (d.voix && d.images.length === 1) return d.besoin === "histoire" && l.scenes > 1 ? vers("histoire", "une histoire en plusieurs scènes, avec la voix") : vers("animation", "des gestes précis, et la bouche suit la voix");
  if (d.images.length > 1) return d.besoin === "auto" && l.genre === "action" ? vers("action", "une scène d'action avec vos personnages") : vers("histoire", "plusieurs images à réunir dans une même vidéo");
  if (d.besoin === "histoire") return vers("histoire", "une histoire en plusieurs scènes");
  if (d.besoin === "auto" && l.genre === "action") return vers("action", "une scène d'action");
  if ((d.besoin === "auto" || d.besoin === "publicite") && l.genre === "histoire" && l.scenes > 1) return vers("histoire", "plusieurs moments ou plusieurs lieux");
  return vers("animation", "un seul moment, filmé en continu");
}

// Réglages envoyés à l'atelier : ceux qui ont été validés sur la carte du PC. Le reste se décide dans l'atelier.
export function reglagesDe(d: Demande, c: Decision): Record<string, unknown> {
  if (c.atelier === "histoire") return { refs: d.images.map((chemin) => ({ chemin })), script: d.texte, durees: c.scenes, format: d.format, moteur: "auto", son: d.voix };
  if (c.atelier === "action")
    return {
      demande: d.texte, duree: d.voix && d.dureeVoix ? d.dureeVoix : d.duree, format: d.format, moteur: "auto", intensite: "auto", camera: "auto", categorie: "auto", resolution: "1080p", fps: 30,
      ...(d.images.length === 1 ? { photo: d.images[0] } : {}), ...(d.images.length > 1 ? { personnages: d.images.slice(0, 3).map((photo, k) => ({ photo, nom: `Personne ${k + 1}` })) } : {}), ...(d.gestes ? { reference: d.gestes } : {}), ...(d.voix ? { son: d.voix } : {}),
    };
  if (c.atelier === "musique") return { chanson: d.musique, photos: d.images, demande: d.texte, format: d.format, gestes: d.gestes };
  if (c.atelier === "dialogue") return { photo: d.images[0], gestes: d.texte, voix: { mode: "audio", chemin: d.voix, duree: d.dureeVoix, nom: "voix" } };
  return {
    photo: d.images[0], prompt: d.texte || "The person speaks naturally, with small gestures.", voix: d.voix, musique: d.musique, gestes: d.gestes, capture: d.ecran, duree: d.voix && d.dureeVoix ? d.dureeVoix : d.duree,
    format: d.format, resolution: "1080p", fps: 30, mouvement: "rapide", ...(c.fondFixe ? { fond: "fixe" } : {}),
  };
}
