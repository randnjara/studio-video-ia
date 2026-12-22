// Travail fait dans le navigateur, sans calcul sur la carte graphique : morceaux de la voix off, photo resserrée.
import { createClient } from "@/lib/supabase/client";

// « reload » : l'image ou le son déjà affiché par la page est en mémoire sans l'autorisation de lecture, il serait refusé
const lire = (url: string) => fetch(url, url.startsWith("blob:") ? {} : { cache: "reload" });

export async function decoderVoix(url: string): Promise<AudioBuffer> {
  const r = await lire(url);
  if (!r.ok) throw new Error("La voix off est introuvable.");
  const ctx = new AudioContext();
  try {
    return await ctx.decodeAudioData(await r.arrayBuffer());
  } finally {
    void ctx.close();
  }
}

// Un morceau de la voix, en WAV 16 bits, son d'origine (seulement ramené sur une piste)
export function morceauWav(son: AudioBuffer, debut: number, fin: number): Blob {
  const f = son.sampleRate;
  const a = Math.max(0, Math.round(debut * f));
  const n = Math.max(1, Math.min(son.length, Math.round(fin * f)) - a);
  const pistes = Array.from({ length: son.numberOfChannels }, (_, c) => son.getChannelData(c));
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const mot = (o: number, s: string) => [...s].forEach((c, k) => v.setUint8(o + k, c.charCodeAt(0)));
  mot(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); mot(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, f, true); v.setUint32(28, f * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); mot(36, "data"); v.setUint32(40, n * 2, true);
  for (let k = 0; k < n; k++) {
    let x = 0;
    for (const p of pistes) x += p[a + k] ?? 0;
    v.setInt16(44 + k * 2, Math.max(-1, Math.min(1, x / pistes.length)) * 32767, true);
  }
  return new Blob([v], { type: "audio/wav" });
}

export async function deposer(chemin: string, contenu: Blob) {
  const { error } = await createClient().storage.from("medias").upload(chemin, contenu, { contentType: contenu.type, upsert: true });
  if (error) throw new Error(`Envoi impossible : ${error.message}`);
  return chemin;
}

// Cadre resserré autour de la tête, au format de la vidéo. Null si la photo est trop petite ou déjà serrée : on garde la
// photo entière plutôt qu'une image floue ou une tête coupée.
export function cadreSerre(l: number, h: number, boite: [number, number, number, number], format: string): [number, number, number, number] | null {
  const [a, b] = format.split(":").map(Number);
  const rapport = a / b;
  const [x0, y0, x1, y1] = [boite[0] * l, boite[1] * h, boite[2] * l, boite[3] * h];
  const tete = y1 - y0;
  // La tête occupe ~32 % de la hauteur : épaules et poitrine visibles
  let ch = Math.max(tete / 0.32, (x1 - x0) / 0.45 / rapport);
  let cl = ch * rapport;
  if (cl > l) [cl, ch] = [l, l / rapport];
  if (ch > h) [ch, cl] = [h, h * rapport];
  const entiere = Math.min(h, l / rapport);
  if (ch > entiere * 0.82 || Math.min(ch, cl) < 460 || tete > ch * 0.75) return null;
  const x = Math.min(l - cl, Math.max(0, (x0 + x1) / 2 - cl / 2));
  const y = Math.min(h - ch, Math.max(0, y0 - ch * 0.14));
  return [Math.round(x), Math.round(y), Math.round(cl), Math.round(ch)];
}

export async function photoSerree(url: string, boite: [number, number, number, number], format: string): Promise<Blob | null> {
  const im = await createImageBitmap(await (await lire(url)).blob());
  const c = cadreSerre(im.width, im.height, boite, format);
  if (!c) return null;
  const toile = document.createElement("canvas");
  [toile.width, toile.height] = [c[2], c[3]];
  toile.getContext("2d")!.drawImage(im, c[0], c[1], c[2], c[3], 0, 0, c[2], c[3]);
  return new Promise((ok) => toile.toBlob(ok, "image/jpeg", 0.95));
}
