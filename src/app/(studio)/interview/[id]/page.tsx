import { notFound } from "next/navigation";
import { lireInterview } from "@/lib/interview";
import { requireProfile } from "@/lib/session";
import { suivre } from "../actions";
import { Atelier } from "./atelier";

export default async function PageAtelier({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireProfile();
  const [{ data }, { data: voix }, avancement] = await Promise.all([
    supabase
      .from("project_versions")
      .select("interview:data->interview, projects!inner(title, deleted_at)")
      .eq("project_id", id)
      .not("data->interview", "is", null)
      .is("projects.deleted_at", null)
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("voix").select("id, nom, langue, genre").order("par_defaut", { ascending: false }),
    suivre(id),
  ]);
  const etat = lireInterview(data?.interview);
  if (!etat) notFound();
  const chemins = [...etat.personnes.flatMap((p) => [p.photo, p.serre]), etat.photoLieu, etat.audio?.chemin ?? ""].filter(Boolean);
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 6 * 3600) : { data: [] };
  return (
    <Atelier
      id={id}
      titre={(data!.projects as unknown as { title: string }).title}
      depart={etat}
      voix={voix ?? []}
      liens={Object.fromEntries((liens ?? []).map((l) => [l.path ?? "", l.signedUrl ?? ""]))}
      avancementDepart={avancement}
    />
  );
}
