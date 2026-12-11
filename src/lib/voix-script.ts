import type { SupabaseClient } from "@supabase/supabase-js";

export type VoixProposee = { id: string; nom: string; langue: string; commercial: boolean };

// Voix du catalogue pour dire un texte : celles de sa langue d'abord (voix des personnes, puis libres d'usage
// commercial), puis les autres
export async function voixPourLangue(supabase: SupabaseClient, langue: string): Promise<VoixProposee[]> {
  const { data } = await supabase.from("voix").select("id, nom, langue, genre, usage_commercial, reference_path").order("nom");
  const rang = (v: { langue: string; usage_commercial: boolean; reference_path: string | null }) =>
    (v.langue.slice(0, 2) === langue ? 0 : 4) + (v.reference_path ? 0 : 1) + (v.usage_commercial ? 0 : 2);
  return [...(data ?? [])]
    .sort((a, b) => rang(a) - rang(b) || a.nom.localeCompare(b.nom))
    .map((v) => ({ id: v.id, nom: v.nom, langue: v.langue, genre: v.genre ?? "autre", commercial: Boolean(v.usage_commercial) }));
}
