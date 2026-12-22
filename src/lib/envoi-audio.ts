import { createClient } from "@/lib/supabase/client";

// Voix déposée par la personne (MP3, WAV, M4A, WebM) : lue dans le navigateur, puis rangée dans « <projet>/voix/ ».
// Même chemin pour le menu « Lip-sync » et pour tous les formulaires de création.
export const AUDIO_MAX_MO = 200;

// Durée exacte d'un audio (les enregistrements du micro n'annoncent pas leur durée au lecteur)
export async function dureeAudio(f: Blob): Promise<number> {
  const ctx = new AudioContext();
  try {
    return (await ctx.decodeAudioData(await f.arrayBuffer())).duration;
  } finally {
    void ctx.close();
  }
}

export async function lireDureeVoix(f: File): Promise<number> {
  if (f.size > AUDIO_MAX_MO * 1024 * 1024) throw new Error(`Audio trop lourd (${AUDIO_MAX_MO} Mo au plus).`);
  return dureeAudio(f).catch(() => {
    throw new Error("Audio illisible : essayez un fichier MP3 ou WAV.");
  });
}

export async function envoyerVoix(projectId: string, f: File): Promise<string> {
  const ext = (f.name.split(".").pop() || "mp3").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp3";
  const chemin = `${projectId}/voix/${crypto.randomUUID()}.${ext}`;
  const { error } = await createClient().storage.from("medias").upload(chemin, f, { contentType: f.type || "audio/mpeg" });
  if (error) throw new Error(`Envoi de la voix impossible : ${error.message}`);
  return chemin;
}

export const dureeEtCalcul = (s: number) =>
  `${Math.floor(s / 60) ? `${Math.floor(s / 60)} min ` : ""}${Math.round(s % 60)} s · ≈ ${Math.max(2, Math.round(s * 0.9))} min de calcul`;
