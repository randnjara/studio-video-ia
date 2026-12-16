import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { FormulaireLipsync, type VoixLipsync } from "./formulaire";
import { type ResultatLipsync, Resultats } from "./resultats";

// Menu « Lip-sync » : faire parler une personne d'une photo ou d'une vidéo. Tout se passe ici, sans les étapes d'un
// projet : on envoie, on attend sur cette page, la vidéo finie s'affiche ici (regarder, télécharger).
export default async function PageLipsync() {
  const { supabase } = await requireProfile();
  const [{ data: voix }, serveur, { data: projets }] = await Promise.all([
    supabase.from("voix").select("id, nom, langue, genre, reglages").order("par_defaut", { ascending: false }).order("nom"),
    endpointLipsync(),
    supabase
      .from("projects")
      .select("id, title, created_at")
      .like("title", "Lip-sync ·%")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);
  const naturelle = (v: { reglages?: unknown }) => Boolean((v.reglages as { naturelle?: boolean } | null)?.naturelle);
  const liste = [...(voix ?? [])].sort((a, b) => Number(naturelle(b)) - Number(naturelle(a)));

  // Dernière vidéo lip-sync de chaque envoi, avec son lien de lecture quand elle est finie
  const ids = (projets ?? []).map((p) => p.id);
  const { data: prises } = ids.length
    ? await supabase
        .from("takes")
        .select("status, video_path, error, created_at, scenes!takes_scene_id_fkey!inner(project_id)")
        .eq("moteur", "lipsync")
        .in("scenes.project_id", ids)
        .order("created_at", { ascending: false })
    : { data: [] };
  const derniere = new Map<string, { status: string; video_path: string | null; error: string | null }>();
  for (const t of prises ?? []) {
    const pid = (t.scenes as unknown as { project_id: string }).project_id;
    if (!derniere.has(pid)) derniere.set(pid, t);
  }
  const chemins = [...derniere.values()].filter((t) => t.status === "terminee" && t.video_path).map((t) => t.video_path!);
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 3 * 60 * 60) : { data: [] };
  const lien = new Map((liens ?? []).map((l) => [l.path, l.signedUrl]));
  const resultats: ResultatLipsync[] = (projets ?? []).map((p) => {
    const t = derniere.get(p.id);
    return {
      id: p.id,
      titre: p.title.replace(/^Lip-sync · /, ""),
      date: p.created_at,
      etat: !t ? "attente" : t.status === "en_cours" ? "en_cours" : t.status === "terminee" && t.video_path ? "prete" : "echec",
      url: t?.video_path ? (lien.get(t.video_path) ?? null) : null,
      erreur: t?.error ?? null,
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">👄 Lip-sync</h1>
        <p className="text-sm text-sourdine">
          Une photo ou une vidéo d&apos;une personne + une voix (texte, fichier audio ou micro) : la personne dit cette voix, bouche
          synchronisée. Écrivez les gestes voulus, ou laissez vide : elle fait d&apos;elle-même des gestes naturels. La vidéo finie
          s&apos;affiche ici.
        </p>
      </div>
      {serveur ? (
        <FormulaireLipsync voix={liste.map(({ reglages: _, ...v }) => v) as VoixLipsync[]} />
      ) : (
        <p className="message-erreur">Le serveur lip-sync n&apos;est pas prêt (page « Équipe »).</p>
      )}
      <Resultats resultats={resultats} />
    </div>
  );
}
