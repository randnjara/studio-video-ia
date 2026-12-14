// Envoi d'un gros fichier (vidéo de gestes de plusieurs minutes) vers le stockage, par morceaux de 6 Mo (TUS) :
// un envoi en une seule fois est coupé à 100 Mo par Cloudflare, et repart de zéro à la moindre coupure. Navigateur seulement.
import { Upload } from "tus-js-client";
import { createClient } from "@/lib/supabase/client";

export async function envoyerParMorceaux(chemin: string, fichier: File, progression?: (pct: number) => void): Promise<void> {
  const { data } = await createClient().auth.getSession();
  const jeton = data.session?.access_token;
  if (!jeton) throw new Error("Session expirée : reconnectez-vous.");
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`;
  await new Promise<void>((ok, ko) => {
    const envoi = new Upload(fichier, {
      endpoint: url,
      retryDelays: [0, 2000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${jeton}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, "x-upsert": "true" },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024, // taille imposée par le stockage Supabase
      metadata: { bucketName: "medias", objectName: chemin, contentType: fichier.type || "video/mp4", cacheControl: "3600" },
      onError: (e) => ko(new Error(`Envoi de la vidéo impossible : ${e.message.split("\n")[0]}`)),
      onProgress: (envoye, total) => progression?.(Math.round((100 * envoye) / total)),
      onSuccess: () => ok(),
    });
    envoi.start();
  });
}

// Durée d'une vidéo choisie dans le navigateur (secondes), ou 0 si elle ne se lit pas
export function dureeVideo(fichier: File): Promise<number> {
  return new Promise((ok) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      ok(Number.isFinite(v.duration) ? v.duration : 0);
      URL.revokeObjectURL(v.src);
    };
    v.onerror = () => ok(0);
    v.src = URL.createObjectURL(fichier);
  });
}
