import type { SupabaseClient } from "@supabase/supabase-js";

export type ApercuProjet = { type: "image" | "video"; url: string };

// Image de chaque projet pour les cartes de « Projets » : la photo du premier plan qui en a une, sinon la dernière
// vidéo terminée (son image à 0,5 s). Liens signés valables 3 h.
export async function apercusProjets(supabase: SupabaseClient, ids: string[]): Promise<Record<string, ApercuProjet>> {
  if (ids.length === 0) return {};
  const [{ data: scenes }, { data: prises }] = await Promise.all([
    supabase.from("scenes").select("project_id, image_path, position").in("project_id", ids).not("image_path", "is", null).order("position"),
    supabase
      .from("takes")
      .select("video_path, finished_at, scenes!takes_scene_id_fkey!inner(project_id)")
      .eq("status", "terminee")
      .not("video_path", "is", null)
      .in("scenes.project_id", ids)
      .order("finished_at", { ascending: false, nullsFirst: false }),
  ]);
  const choix: Record<string, ApercuProjet & { chemin: string }> = {};
  for (const s of scenes ?? []) {
    if (!choix[s.project_id] && s.image_path) choix[s.project_id] = { type: "image", url: "", chemin: s.image_path };
  }
  for (const t of (prises ?? []) as unknown as { video_path: string; scenes: { project_id: string } | { project_id: string }[] }[]) {
    const projet = Array.isArray(t.scenes) ? t.scenes[0]?.project_id : t.scenes?.project_id;
    if (projet && !choix[projet]) choix[projet] = { type: "video", url: "", chemin: t.video_path };
  }
  const entrees = Object.entries(choix);
  if (entrees.length === 0) return {};
  const { data: liens } = await supabase.storage.from("medias").createSignedUrls(entrees.map(([, a]) => a.chemin), 60 * 60 * 3);
  const resultat: Record<string, ApercuProjet> = {};
  entrees.forEach(([id, a], i) => {
    const url = liens?.[i]?.signedUrl;
    if (url) resultat[id] = { type: a.type, url };
  });
  return resultat;
}
