// Ce que les pages font dans le navigateur avant l'envoi (photo réduite, planche, première image, voix lue), fait ici sur
// le PC avec les mêmes tailles et les mêmes règles.
import { execFile } from "node:child_process";
import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";
import sharp from "sharp";
import { cadreSerre, morceauWav } from "@/lib/decoupe-audio";
import { createAdminClient } from "@/lib/supabase/admin";

export type Fichier = { id: string; genre: "image" | "audio" | "video"; chemin: string; ext: string; nom: string; duree: number };

const lancer = promisify(execFile);
const ffmpeg = async (args: string[]) =>
  (await lancer(process.env.FFMPEG || "ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], { encoding: "buffer", maxBuffer: 2e9 })).stdout;

const TYPES: Record<string, string> = {
  jpg: "image/jpeg", png: "image/png", webp: "image/webp", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", weba: "audio/webm",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
};

export async function ranger(chemin: string, contenu: Blob | Buffer, type: string) {
  const { error } = await createAdminClient().storage.from("medias").upload(chemin, contenu, { contentType: type, upsert: true });
  if (error) throw new Error(`Le fichier n'a pas pu être rangé dans le studio : ${error.message}`);
  return chemin;
}
const nouveau = (projet: string, dossier: string, ext: string) => `${projet}/${dossier}/${crypto.randomUUID()}.${ext}`;

export const envoyerSon = async (projet: string, f: Fichier) => ranger(nouveau(projet, "voix", f.ext), await openAsBlob(f.chemin, { type: TYPES[f.ext] }), TYPES[f.ext]);
export const envoyerVideo = async (projet: string, f: Fichier, chemin = nouveau(projet, "mouvements", f.ext)) =>
  ranger(chemin, await openAsBlob(f.chemin, { type: TYPES[f.ext] }), chemin.endsWith(".mp4") ? "video/mp4" : TYPES[f.ext]);

const COTE_MAX = 1920;
export async function envoyerImage(projet: string, f: Fichier) {
  const { width = 0, height = 0, orientation = 1, format } = await sharp(f.chemin).metadata();
  const chemin = nouveau(projet, "photos", "jpg");
  if (Math.max(width, height) <= COTE_MAX && orientation === 1 && format === "jpeg" && (await stat(f.chemin)).size < 3 * 1024 * 1024)
    return ranger(chemin, await openAsBlob(f.chemin, { type: "image/jpeg" }), "image/jpeg");
  // Fond transparent : noir, comme la toile du navigateur
  const image = await sharp(f.chemin).rotate().resize(COTE_MAX, COTE_MAX, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#000" }).jpeg({ quality: 90 }).toBuffer();
  return ranger(chemin, image, "image/jpeg");
}

// La photo reste entière dans le format de la vidéo : les bords manquants sont remplis par elle-même, en miroir et floue
// (comme src/lib/photo-entiere.ts dans le navigateur)
const RAPPORTS: Record<string, number> = { "9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1 };
export async function envoyerImageEntiere(projet: string, f: Fichier, format: string) {
  const voulu = RAPPORTS[format];
  const { width = 1, height = 1, orientation = 1 } = await sharp(f.chemin).metadata();
  const rapport = orientation > 4 ? height / width : width / height;
  if (!voulu || Math.min(rapport / voulu, voulu / rapport) > 0.98) return envoyerImage(projet, f);
  const [L, H] = voulu > 1 ? [COTE_MAX, Math.round(COTE_MAX / voulu)] : [Math.round(COTE_MAX * voulu), COTE_MAX];
  const { data, info } = await sharp(f.chemin).rotate().flatten({ background: "#000" }).resize(L, H, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  const [left, top] = [Math.floor((L - info.width) / 2), Math.floor((H - info.height) / 2)];
  const fond = await sharp(data).extend({ left, right: L - info.width - left, top, bottom: H - info.height - top, extendWith: "mirror" }).png().toBuffer();
  const image = await sharp(await sharp(fond).blur(32).png().toBuffer()).composite([{ input: data, left, top }]).jpeg({ quality: 95 }).toBuffer();
  return ranger(nouveau(projet, "photos", "jpg"), image, "image/jpeg");
}

// Plusieurs photos : une seule planche sur fond blanc, une case par photo (le moteur d'images lit 3 photos au plus)
export async function envoyerPlanche(projet: string, fichiers: Fichier[]) {
  if (fichiers.length < 2) return envoyerImage(projet, fichiers[0]);
  const colonnes = Math.ceil(Math.sqrt(fichiers.length));
  const CASE = Math.floor(1800 / colonnes);
  const place = CASE - 60;
  const cases = await Promise.all(
    fichiers.map(async (f, k) => {
      const { data, info } = await sharp(f.chemin).rotate().resize(place, place, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
      return { input: data, left: (k % colonnes) * CASE + Math.round((CASE - info.width) / 2), top: Math.floor(k / colonnes) * CASE + Math.round((CASE - info.height) / 2) };
    }),
  );
  const image = await sharp({ create: { width: CASE * colonnes, height: CASE * Math.ceil(fichiers.length / colonnes), channels: 3, background: "#fff" } }).composite(cases).jpeg({ quality: 92 }).toBuffer();
  return ranger(nouveau(projet, "photos", "jpg"), image, "image/jpeg");
}

export async function envoyerPremiereImage(projet: string, f: Fichier) {
  const image = await ffmpeg(["-ss", String(Math.min(0.1, (f.duree || 1) / 2)), "-i", f.chemin, "-frames:v", "1", "-q:v", "2", "-f", "mjpeg", "-"]);
  if (!image.length) throw new Error("La première image de la vidéo n'a pas pu être lue.");
  return ranger(nouveau(projet, "photos", "jpg"), image, "image/jpeg");
}

// Le format suit la photo : portrait → 9:16, paysage → 16:9, carrée → 1:1
export async function formatDe(f: Fichier | undefined): Promise<"16:9" | "9:16" | "1:1"> {
  if (!f || f.genre === "audio") return "16:9";
  const image = f.genre === "video" ? await ffmpeg(["-i", f.chemin, "-frames:v", "1", "-f", "mjpeg", "-"]) : f.chemin;
  const { width = 1, height = 1, orientation = 1 } = await sharp(image).metadata();
  const r = orientation > 4 ? height / width : width / height;
  return r > 1.2 ? "16:9" : r < 0.83 ? "9:16" : "1:1";
}

// Même photo resserrée sur le visage ; null si elle est trop petite ou déjà serrée
export async function envoyerPhotoSerree(projet: string, f: Fichier, boite: [number, number, number, number], format: string) {
  const { data, info } = await sharp(f.chemin).rotate().toBuffer({ resolveWithObject: true });
  const c = cadreSerre(info.width, info.height, boite, format);
  if (!c) return null;
  const image = await sharp(data).extract({ left: c[0], top: c[1], width: Math.min(c[2], info.width - c[0]), height: Math.min(c[3], info.height - c[1]) }).jpeg({ quality: 95 }).toBuffer();
  return ranger(`${projet}/photos/serre-${crypto.randomUUID()}.jpg`, image, "image/jpeg");
}

// La voix lue en mémoire, puis découpée par la fonction du studio (morceauWav)
export async function lireSon(f: Fichier) {
  const brut = await ffmpeg(["-i", f.chemin, "-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"]);
  const piste = new Float32Array(brut.buffer.slice(brut.byteOffset, brut.byteOffset + (brut.byteLength & ~3)));
  const son = { sampleRate: 48000, length: piste.length, numberOfChannels: 1, duration: piste.length / 48000, getChannelData: () => piste } as unknown as AudioBuffer;
  return async (projet: string, debut: number, fin: number) => {
    const contenu = morceauWav(son, debut, fin);
    return ranger(`${projet}/voix/seq-${crypto.randomUUID()}.wav`, contenu, "audio/wav");
  };
}
