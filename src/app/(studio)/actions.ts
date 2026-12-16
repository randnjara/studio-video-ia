"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { journaliser } from "@/lib/journal";
import { FORMATS } from "@/lib/libelles";
import { requireProfile } from "@/lib/session";

export async function creerProjet(formData: FormData) {
  const { supabase, profile } = await requireProfile();

  const title = String(formData.get("title") ?? "").trim();
  const workspaceId = String(formData.get("workspace_id") ?? "");
  const format = String(formData.get("aspect_ratio") ?? "9:16");
  if (!title || !workspaceId) redirect("/rapide?mode=projet&erreur=projet-incomplet");

  const { data, error } = await supabase
    .from("projects")
    .insert({
      title,
      workspace_id: workspaceId,
      client_name: String(formData.get("client_name") ?? "").trim() || null,
      aspect_ratio: (FORMATS as readonly string[]).includes(format) ? format : "9:16",
      created_by: profile.id,
    })
    .select("id")
    .single();

  if (error || !data) redirect("/rapide?mode=projet&erreur=projet-refuse");

  await journaliser(supabase, profile.id, "creation", "projet", data.id, { title });
  revalidatePath("/projets");
  redirect(`/projets/${data.id}`);
}

export async function supprimerProjet(projectId: string) {
  const { supabase, profile } = await requireProfile();
  await supabase.from("projects").update({ deleted_at: new Date().toISOString() }).eq("id", projectId);
  await journaliser(supabase, profile.id, "corbeille", "projet", projectId);
  revalidatePath("/projets");
  redirect("/projets?supprime=1");
}

export async function restaurerProjet(projectId: string) {
  const { supabase, profile } = await requireProfile();
  await supabase.from("projects").update({ deleted_at: null }).eq("id", projectId);
  await journaliser(supabase, profile.id, "restauration", "projet", projectId);
  revalidatePath("/projets");
  redirect("/projets?corbeille=1");
}

// Efface pour de bon les projets de la corbeille (avec leurs plans et leur historique)
export async function viderCorbeille() {
  const { supabase, profile } = await requireProfile();
  const { data } = await supabase.from("projects").delete().not("deleted_at", "is", null).select("id");
  await journaliser(supabase, profile.id, "vidage-corbeille", "projet", null, { nombre: data?.length ?? 0 });
  revalidatePath("/projets");
  redirect("/projets?vide=1");
}
