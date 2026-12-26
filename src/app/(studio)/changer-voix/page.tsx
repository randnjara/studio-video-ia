import { VenetianMask } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { PREFIXE_CHANGEMENT } from "@/lib/changeur-voix";
import { requireProfile } from "@/lib/session";
import { Changeur, type ResultatVoix } from "./changeur";

// Menu « Changeur de voix » : l'enregistrement d'une personne, redit avec la voix d'un enfant, d'un jeune, d'un adulte,
// d'une personne âgée, ou d'une personne du studio. Mêmes mots, même intonation, même durée.
export default async function PageChangeurVoix() {
  const { supabase } = await requireProfile();
  const [{ data: voix }, { data: projets }] = await Promise.all([
    supabase.from("voix").select("id, nom, reference_path").not("reference_path", "is", null).order("nom"),
    supabase
      .from("projects")
      .select("id, created_at")
      .like("title", `${PREFIXE_CHANGEMENT}%`)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);
  const ids = (projets ?? []).map((p) => p.id);
  const { data: creations } = ids.length
    ? await supabase
        .from("voix_creations")
        .select("project_id, nom, status, audio_path, source_path, error, created_at")
        .in("project_id", ids)
        .order("created_at", { ascending: false })
    : { data: [] };
  const derniere = new Map<string, NonNullable<typeof creations>[number]>();
  for (const c of creations ?? []) if (!derniere.has(c.project_id)) derniere.set(c.project_id, c);
  const chemins = [...derniere.values()].flatMap((c) => [c.status === "terminee" ? c.audio_path : null, c.source_path]).filter((c): c is string => Boolean(c));
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 3 * 60 * 60) : { data: [] };
  const lien = (c: string | null) => (c ? ((liens ?? []).find((l) => l.path === c)?.signedUrl ?? null) : null);
  const resultats: ResultatVoix[] = (projets ?? []).flatMap((p) => {
    const c = derniere.get(p.id);
    if (!c) return [];
    return [
      {
        id: p.id,
        nom: c.nom,
        date: c.created_at,
        etat: c.status === "terminee" ? "prete" : c.status === "en_cours" ? "en_cours" : "echec",
        url: c.status === "terminee" ? lien(c.audio_path) : null,
        original: lien(c.source_path),
        erreur: c.error,
      },
    ];
  });

  return (
    <div className="flex flex-col gap-6">
      <EnTete Icone={VenetianMask} titre="Changeur de" dore="voix">
        Importez ou enregistrez une voix, puis choisissez la nouvelle : enfant, jeune, adulte, personne âgée, ou la voix d&apos;une
          personne du studio. Les mots, l&apos;intonation et la durée restent les mêmes, dans toutes les langues.
      </EnTete>
      <Changeur voix={(voix ?? []).map((v) => ({ id: v.id, nom: v.nom }))} resultats={resultats} />
    </div>
  );
}
