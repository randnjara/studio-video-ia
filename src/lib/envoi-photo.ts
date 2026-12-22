"use client";

import { createClient } from "@/lib/supabase/client";

const COTE_MAX = 1920;

// Réduit les grandes photos (souvent 4000 px sur téléphone) avant l'envoi : plus rapide, même rendu vidéo.
async function reduire(fichier: File): Promise<Blob> {
  try {
    const image = await createImageBitmap(fichier);
    const echelle = Math.min(1, COTE_MAX / Math.max(image.width, image.height));
    if (echelle === 1 && fichier.size < 3 * 1024 * 1024 && fichier.type === "image/jpeg") return fichier;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * echelle);
    canvas.height = Math.round(image.height * echelle);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error("conversion"))), "image/jpeg", 0.9));
  } catch {
    return fichier;
  }
}

// Plusieurs photos (personnes ou produits) : une seule planche sur fond blanc, une case par photo (le moteur d'images lit 3 photos au plus)
export async function planche(fichiers: File[]): Promise<File> {
  if (fichiers.length < 2) return fichiers[0];
  const colonnes = Math.ceil(Math.sqrt(fichiers.length));
  const CASE = Math.floor(1800 / colonnes);
  const MARGE = 30;
  const canvas = document.createElement("canvas");
  canvas.width = CASE * colonnes;
  canvas.height = CASE * Math.ceil(fichiers.length / colonnes);
  const dessin = canvas.getContext("2d")!;
  dessin.fillStyle = "#fff";
  dessin.fillRect(0, 0, canvas.width, canvas.height);
  for (const [k, f] of fichiers.entries()) {
    const image = await createImageBitmap(f).catch(() => null);
    if (!image) throw new Error(`« ${f.name} » est illisible.`);
    const echelle = (CASE - 2 * MARGE) / Math.max(image.width, image.height);
    const [l, h] = [image.width * echelle, image.height * echelle];
    dessin.drawImage(image, (k % colonnes) * CASE + (CASE - l) / 2, Math.floor(k / colonnes) * CASE + (CASE - h) / 2, l, h);
  }
  const contenu = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.92));
  if (!contenu) throw new Error("Les photos n'ont pas pu être réunies.");
  return new File([contenu], "planche.jpg", { type: "image/jpeg" });
}

// Envoie la photo directement du navigateur vers le stockage du projet et renvoie son chemin.
export async function envoyerPhoto(projectId: string, fichier: File): Promise<string> {
  if (!fichier.type.startsWith("image/")) throw new Error(`« ${fichier.name} » n'est pas une image.`);
  const contenu = await reduire(fichier);
  const type = contenu.type || "image/jpeg";
  const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const chemin = `${projectId}/photos/${crypto.randomUUID()}.${ext}`;
  const { error } = await createClient().storage.from("medias").upload(chemin, contenu, { contentType: type });
  if (error) throw new Error(`Envoi de « ${fichier.name} » impossible : ${error.message}`);
  return chemin;
}
