import type { SupabaseClient } from "@supabase/supabase-js";

// Un projet est « fait » dès qu'au moins une de ses vidéos est terminée : il va dans « Projets ». Sans vidéo terminée,
// il est « en cours » et reste sous « Nouveau projet » (où on le reprend).
export async function projetsFaits(supabase: SupabaseClient, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data } = await supabase
    .from("takes")
    .select("scenes!takes_scene_id_fkey!inner(project_id)")
    .eq("status", "terminee")
    .in("scenes.project_id", ids);
  return new Set(
    ((data ?? []) as unknown as { scenes: { project_id: string } | { project_id: string }[] | null }[]).flatMap((t) =>
      (Array.isArray(t.scenes) ? t.scenes : t.scenes ? [t.scenes] : []).map((s) => s.project_id),
    ),
  );
}
