// Film fini : dès que toutes les vidéos d'une création sont faites, le PC les met bout à bout en un seul fichier, avec
// les voix (passerelle/film.py : ffmpeg, sur le processeur, gratuit). Pour chaque plan, la vidéo qui parle (lip-sync,
// voix comprise) passe avant la vidéo muette ; le film est déposé dans « <projet>/film/film.mp4 ».
// La partie « choix des vidéos » est sans import (testable seule : tests/film.test.ts).

import type { SupabaseClient } from "@supabase/supabase-js";

export type EssaiFilm = { id: string; moteur: string | null; status: string; video_path: string | null; created_at: string };
export type PlanFilm = { position: number; validated_take_id: string | null; takes: EssaiFilm[] };

export const cheminFilm = (projectId: string) => `${projectId}/film/film.mp4`;

// Taille du film selon le format du projet (720p)
export const TAILLE_FILM: Record<string, [number, number]> = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [720, 720] };

// La vidéo de chaque plan, dans l'ordre ; null tant qu'une vidéo est encore en cours (le film attend)
export function videosDuFilm(plans: PlanFilm[]): { chemins: string[]; cle: string } | null {
  const tries = [...plans].sort((a, b) => a.position - b.position);
  if (tries.some((p) => p.takes.some((t) => t.status === "en_cours"))) return null;
  const choisis: EssaiFilm[] = [];
  for (const p of tries) {
    const finis = p.takes
      .filter((t) => t.status === "terminee" && t.video_path)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const parle = finis.find((t) => t.moteur === "lipsync");
    const choisi = parle ?? finis.find((t) => t.id === p.validated_take_id) ?? finis[0];
    if (choisi) choisis.push(choisi);
  }
  if (choisis.length === 0) return null;
  // Même liste de vidéos → même clé : la passerelle ne refait pas deux fois le même film en même temps
  return { chemins: choisis.map((t) => t.video_path!), cle: choisis.map((t) => t.id.slice(0, 8)).join("-") };
}

// Demande le film au PC (il arrive dans le stockage une à deux minutes plus tard). Message d'erreur, ou null si lancé.
export async function lancerFilm(supabase: SupabaseClient, projectId: string, env: Record<string, string | undefined> = process.env) {
  const url = env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  const jeton = env.GPU_LOCAL_TOKEN;
  if (!url || !jeton) return "Le PC n'est pas relié au studio.";
  const [{ data: plans }, { data: projet }] = await Promise.all([
    supabase
      .from("scenes")
      .select("position, validated_take_id, takes!takes_scene_id_fkey(id, moteur, status, video_path, created_at)")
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
  const [largeur, hauteur] = TAILLE_FILM[(projet?.aspect_ratio as string) ?? "16:9"] ?? TAILLE_FILM["16:9"];
  try {
    const r = await fetch(`${url}/film`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
      body: JSON.stringify({ cle: `${projectId.slice(0, 8)}-${choix.cle}`, videos, upload_url: depot.signedUrl, largeur, hauteur }),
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
