// Film fini : dès que toutes les vidéos d'une création sont faites, le PC les met bout à bout en un seul fichier, avec
// les voix (passerelle/film.py : ffmpeg, sur le processeur, gratuit). Pour chaque plan, la vidéo qui parle (lip-sync,
// voix comprise) passe avant la vidéo muette ; le film est déposé dans « <projet>/film/film.mp4 ».
// Le choix des vidéos est dans film-choix.ts (sans import, testable seul : tests/film.test.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { GENRES, genreDesPlans } from "./genres";
import { deLAtelier } from "./interview-types";
import { type PlanFilm, TAILLE_FILM, cheminFilm, videosDuFilm } from "./film-choix";

export { cheminFilm, videosDuFilm };

// Demande le film au PC (il arrive dans le stockage une à deux minutes plus tard). Message d'erreur, ou null si lancé.
export async function lancerFilm(supabase: SupabaseClient, projectId: string, env: Record<string, string | undefined> = process.env) {
  const url = env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  const jeton = env.GPU_LOCAL_TOKEN;
  if (!url || !jeton) return "Le PC n'est pas relié au studio.";
  const [{ data: plans }, { data: projet }] = await Promise.all([
    supabase
      .from("scenes")
      .select("position, validated_take_id, motion_prompt, intention, takes!takes_scene_id_fkey(id, moteur, status, video_path, created_at)")
      .eq("project_id", projectId),
    supabase.from("projects").select("aspect_ratio").eq("id", projectId).maybeSingle(),
  ]);
  const choix = videosDuFilm((plans ?? []) as unknown as PlanFilm[]);
  if (!choix) return "Les vidéos ne sont pas encore toutes prêtes.";
  const [{ data: liens }, { data: depot }] = await Promise.all([
    supabase.storage.from("medias").createSignedUrls(choix.chemins, 60 * 60 * 3),
    supabase.storage.from("medias").createSignedUploadUrl(cheminFilm(projectId), { upsert: true }),
  ]);
  const videos = (liens ?? []).map((l) => l.signedUrl).filter(Boolean);
  if (videos.length !== choix.chemins.length || !depot?.signedUrl) return "Les vidéos n'ont pas pu être lues.";
  // Musique de fond du genre (drame, mariage, action…), faite sur mesure par le PC à la durée du film
  const genre = (plans ?? []).some((p) => deLAtelier(p.intention)) ? "temoignage" : genreDesPlans(((plans ?? []) as unknown as PlanFilm[]).map((p) => p.motion_prompt ?? ""));
  const [largeur, hauteur] = TAILLE_FILM[(projet?.aspect_ratio as string) ?? "16:9"] ?? TAILLE_FILM["16:9"];
  try {
    const r = await fetch(`${url}/film`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        cle: `${projectId.slice(0, 8)}-${choix.cle}`,
        videos,
        upload_url: depot.signedUrl,
        largeur,
        hauteur,
        musique: GENRES[genre].musique,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    return r.ok ? null : `Le PC a refusé le film (${r.status}).`;
  } catch {
    return "Le PC ne répond pas.";
  }
}

// Le film du projet, s'il existe : lien signé et date
export async function lireFilm(supabase: SupabaseClient, projectId: string) {
  const { data: fichiers } = await supabase.storage.from("medias").list(`${projectId}/film`, { limit: 5 });
  const f = (fichiers ?? []).find((x) => x.name === "film.mp4");
  if (!f) return null;
  const { data } = await supabase.storage.from("medias").createSignedUrl(cheminFilm(projectId), 60 * 60 * 3);
  if (!data?.signedUrl) return null;
  // La date dans le lien : le navigateur ne garde pas l'ancien film en cache après un nouveau
  const date = (f.updated_at ?? f.created_at ?? "") as string;
  return { url: `${data.signedUrl}&v=${encodeURIComponent(date)}`, date };
}
