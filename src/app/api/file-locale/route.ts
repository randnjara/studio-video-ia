import { memeJeton } from "@/lib/file-vide";
import { estMoteur } from "@/lib/runpod";
import { jetonServeur, modeLocal } from "@/lib/gpu-local";
import { estClipMusical, estOmni } from "@/lib/envoi";
import { type EssaiEnCours, suivreEssais } from "@/lib/production";
import { createAdminClient } from "@/lib/supabase/admin";
import { lancerFilm } from "@/lib/film";
import { suivrePhotos } from "@/lib/photos";

// Avance la file des vidéos sans navigateur : la passerelle du PC appelle cette adresse toutes les 15 s.
// Sans elle, un lot n'avançait que si la page « Clips » restait ouverte et visible (un onglet caché ou une fenêtre
// réduite ralentit ses minuteries, et le PC restait parfois des minutes sans travail entre deux plans).
// Même travail que l'actualisation de la page : envoyer les essais en attente, ranger les vidéos finies.
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!modeLocal()) return Response.json({ erreur: "Mode local inactif" }, { status: 404 });
  const recu = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!recu || !memeJeton(recu, jetonServeur())) return Response.json({ erreur: "Jeton refusé" }, { status: 401 });

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("takes")
    .select("id, scene_id, runpod_job_id, moteur, created_at, scenes!takes_scene_id_fkey!inner(project_id, status)")
    .eq("status", "en_cours")
    .limit(500);
  if (error) return Response.json({ erreur: error.message }, { status: 500 });

  const parProjet = new Map<string, EssaiEnCours[]>();
  for (const t of data ?? []) {
    const scene = t.scenes as unknown as { project_id: string; status: string };
    const essai: EssaiEnCours = {
      id: t.id,
      scene_id: t.scene_id,
      runpod_job_id: t.runpod_job_id,
      moteur: estMoteur(t.moteur) ? t.moteur : "qualite",
      sceneValidee: scene.status === "validee",
      created_at: t.created_at,
    };
    parProjet.set(scene.project_id, [...(parProjet.get(scene.project_id) ?? []), essai]);
  }

  // Images des nouvelles scènes (création rapide) : envoyées et rangées ici aussi, avant les vidéos qui les attendent
  const { data: photos } = await supabase
    .from("photos")
    .select("id, scene_id, runpod_job_id, created_at, scenes!inner(project_id)")
    .eq("status", "en_cours")
    .limit(200);
  const photosParProjet = new Map<string, { id: string; scene_id: string; runpod_job_id: string | null; created_at: string }[]>();
  for (const ph of photos ?? []) {
    const projet = (ph.scenes as unknown as { project_id: string }).project_id;
    photosParProjet.set(projet, [...(photosParProjet.get(projet) ?? []), ph]);
  }
  for (const [projectId, liste] of photosParProjet) await suivrePhotos(supabase, projectId, liste, true).catch(() => undefined);

  let restants = 0;
  for (const [projectId, essais] of parProjet) {
    try {
      const reste = await suivreEssais(supabase, projectId, essais, true);
      restants += reste;
      // Dernière vidéo du projet terminée : le PC en fait le film fini (vidéos bout à bout, voix comprises)
      // (un clip musical et une vidéo Omni sont déjà montés)
      if (reste === 0 && !essais.some((e) => estClipMusical(e.runpod_job_id) || estOmni(e.runpod_job_id))) await lancerFilm(supabase, projectId).catch(() => undefined);
    } catch {
      restants += essais.length;
    }
  }
  return Response.json({ projets: parProjet.size, enCours: data?.length ?? 0, restants });
}
