"use server";

import type { Avancement } from "@/lib/video-du-plan";
import { estTravail } from "@/lib/envoi";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { lireEtatFile } from "@/lib/file-attente";
import { journaliser } from "@/lib/journal";
import { CONTROLES_CLIP } from "@/lib/libelles";
import { demanderParoles, lancerPlan, serveurDuMoteur, suivreEssais } from "@/lib/production";
import { modeLocal } from "@/lib/gpu-local";
import { endpointDuMoteur, estMoteur, moteurParDefaut } from "@/lib/runpod";
import { mettreAJourServeur } from "@/lib/runpod-admin";
import { requireProfile } from "@/lib/session";
import { lancerFilm } from "@/lib/film";
import { type EtatServeur, surveiller } from "@/lib/surveillance";

// Les mêmes actions servent aussi dans la galerie (champ caché « page ») : on y revient après l'action
function retour(projectId: string, params = "", formData?: FormData | null): never {
  revalidatePath(`/projets/${projectId}`, "layout");
  const page = formData?.get("page") === "galerie" ? "galerie?vue=videos&" : "clips?";
  redirect(`/projets/${projectId}/${page}${params.replace(/^\?/, "")}`);
}

// Appelée toutes les 10 s par la page tant qu'un clip est en génération. Renvoie le nombre encore en cours.
export async function actualiserEssais(
  projectId: string,
): Promise<{ restants: number; serveur: EtatServeur | null; avancements: Record<string, Avancement> }> {
  const { supabase } = await requireProfile();
  const [{ data }, etat] = await Promise.all([
    supabase
      .from("takes")
      .select("id, scene_id, runpod_job_id, moteur, created_at, scenes!takes_scene_id_fkey!inner(project_id, status)")
      .eq("status", "en_cours")
      .eq("scenes.project_id", projectId),
    lireEtatFile(supabase, projectId),
  ]);
  const essais = (data ?? []).map((t) => ({
    id: t.id,
    scene_id: t.scene_id,
    runpod_job_id: t.runpod_job_id,
    moteur: estMoteur(t.moteur) ? t.moteur : ("qualite" as const),
    sceneValidee: (t.scenes as unknown as { status: string }).status === "validee",
    created_at: t.created_at,
  }));
  const avancements: Record<string, Avancement> = {};
  if (essais.length === 0) return { restants: 0, serveur: null, avancements };
  const restants = await suivreEssais(supabase, projectId, essais, true, etat, avancements);
  if (restants < essais.length) revalidatePath(`/projets/${projectId}`, "layout");
  // Le service tout prêt « Qualité max » n'est pas notre serveur : il n'est ni surveillé ni coupé
  const parties = essais.filter(
    (e): e is typeof e & { runpod_job_id: string } => e.moteur !== "qualite" && estTravail(e.runpod_job_id),
  );
  // Le serveur surveillé est celui du moteur des clips en cours (« Visage fidèle » et le lip-sync ont le leur)
  const premier = essais.find((e) => e.moteur !== "qualite");
  const suivi = premier ? serveurDuMoteur(premier.moteur, etat) : undefined;
  const serveur = premier
    ? await surveiller(supabase, projectId, "video", suivi ?? null, etat, parties.filter((e) => serveurDuMoteur(e.moteur, etat) === suivi))
    : null;
  return { restants, serveur, avancements };
}

// Le clip choisi devient celui du plan : il pourra entrer dans un montage
export async function validerClip(projectId: string, sceneId: string, takeId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();
  // Points à améliorer la prochaine fois : facultatifs, gardés avec le clip
  // Durée et résolution choisies à l'envoi : gardées (le montage lit la durée d'un lip-sync allongé)
  const { data: avant } = await supabase.from("takes").select("controle").eq("id", takeId).maybeSingle();
  const envoi = (avant?.controle ?? {}) as Record<string, unknown>;
  const controle = {
    ...(envoi.duree !== undefined ? { duree: envoi.duree } : {}),
    ...(envoi.resolution !== undefined ? { resolution: envoi.resolution } : {}),
    a_ameliorer: Object.keys(CONTROLES_CLIP).filter((c) => formData.get(c) === "on"),
    note: String(formData.get("note") ?? "").trim().slice(0, 500),
  };
  await Promise.all([
    supabase
      .from("takes")
      .update({ controle, validated_by: profile.id, validated_at: new Date().toISOString() })
      .eq("id", takeId)
      .eq("scene_id", sceneId),
    supabase
      .from("scenes")
      .update({ validated_take_id: takeId, status: "validee" })
      .eq("id", sceneId)
      .eq("project_id", projectId),
    journaliser(supabase, profile.id, "validation", "essai", takeId, { project_id: projectId, scene_id: sceneId }),
  ]);
  retour(projectId, `?valide=1#plan-${sceneId}`, formData);
}

// Aucun clip ne convient : le plan repart en modification dans la page Plans
export async function refuserClips(projectId: string, sceneId: string) {
  const { supabase, profile } = await requireProfile();
  await Promise.all([
    supabase
      .from("scenes")
      .update({ validated_take_id: null, status: "refusee" })
      .eq("id", sceneId)
      .eq("project_id", projectId),
    journaliser(supabase, profile.id, "refus", "plan", sceneId, { project_id: projectId }),
  ]);
  revalidatePath(`/projets/${projectId}`, "layout");
  redirect(`/projets/${projectId}/plans?refuse=1#plan-${sceneId}`);
}

export async function retirerValidation(projectId: string, sceneId: string, formData?: FormData) {
  const { supabase } = await requireProfile();
  await supabase
    .from("scenes")
    .update({ validated_take_id: null, status: "a_valider" })
    .eq("id", sceneId)
    .eq("project_id", projectId);
  retour(projectId, `#plan-${sceneId}`, formData);
}

// Supprime un clip raté ou inutile (et sa vidéo dans le stockage)
export async function supprimerClip(projectId: string, sceneId: string, takeId: string, formData?: FormData) {
  const { supabase } = await requireProfile();
  // Une vidéo faite en deux étapes (mouvement puis bouche) : les deux essais partent ensemble
  const ids = [takeId, ...(formData?.getAll("etape") ?? []).map(String).filter((x) => x && x !== takeId)];
  const [{ data: essais }] = await Promise.all([
    supabase.from("takes").select("video_path").in("id", ids).eq("scene_id", sceneId).neq("status", "en_cours"),
    supabase.from("scenes").update({ validated_take_id: null }).eq("id", sceneId).in("validated_take_id", ids),
  ]);
  const videos = (essais ?? []).flatMap((e) => (e.video_path ? [e.video_path] : []));
  await Promise.all([
    supabase.from("takes").delete().in("id", ids).eq("scene_id", sceneId).neq("status", "en_cours"),
    videos.length ? supabase.storage.from("medias").remove(videos) : null,
  ]);
  retour(projectId, `#plan-${sceneId}`, formData);
}

// Un nouvel essai, avec le même moteur que le précédent, ou le moteur demandé (bouton « Lip-sync »)
export async function regenerer(projectId: string, sceneId: string, formData?: FormData) {
  const { supabase, profile } = await requireProfile();
  const erreur = await relancer(supabase, profile.id, projectId, sceneId, formData?.get("moteur"));
  // L'erreur est aussi affichée dans la carte du plan, là où la personne a cliqué (le haut de page peut être hors écran)
  retour(projectId, erreur ? `?erreur=${erreur}&plan=${sceneId}#plan-${sceneId}` : `?lances=1#plan-${sceneId}`, formData);
}

type Client = Awaited<ReturnType<typeof requireProfile>>["supabase"];

// Lance un nouvel essai d'un plan ; renvoie le code d'erreur, ou null si le clip est parti
async function relancer(supabase: Client, auteurId: string, projectId: string, sceneId: string, demande: unknown) {
  const [{ data: projet }, { data: plan }, { data: dernier }] = await Promise.all([
    supabase.from("projects").select("aspect_ratio").eq("id", projectId).single(),
    supabase
      .from("scenes")
      // Toutes les colonnes : le plan continu sert à partir de la dernière image du clip précédent
      .select("*")
      .eq("id", sceneId)
      .eq("project_id", projectId)
      .single(),
    // Un nouvel essai part avec le même moteur que le précédent
    supabase
      .from("takes")
      .select("moteur, video_muette, voice_clip_id, controle")
      .eq("scene_id", sceneId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!plan) return "plan";
  // Paroles de « Création rapide » (vidéo avec sa voix, dialogue) : la parole repart sur le clip d'action, avec la même
  // voix et la même résolution (sinon un lip-sync ordinaire, sans voix ni dialogue, partait de la photo)
  if (!estMoteur(demande) && dernier?.moteur === "lipsync" && dernier.video_muette === false && dernier.voice_clip_id) {
    const c = (dernier.controle ?? {}) as Record<string, unknown>;
    const resolution = c.resolution === "720p" || c.resolution === "1080p" ? c.resolution : undefined;
    return await demanderParoles(supabase, auteurId, [{ sceneId, voiceClipId: dernier.voice_clip_id }], resolution ? { resolution } : undefined);
  }
  const choisi = estMoteur(demande) ? demande : estMoteur(dernier?.moteur) ? dernier.moteur : await moteurParDefaut();
  // Serveur local : « Qualité max » est un service de RunPod, le clip repart sur le moteur par défaut
  const moteur = choisi === "qualite" && modeLocal() ? await moteurParDefaut() : choisi;
  if (moteur !== "qualite" && (await lireEtatFile(supabase, projectId)).serveurArrete) return "serveur-arrete";
  const serveur = await endpointDuMoteur(moteur);
  if (serveur) await mettreAJourServeur(supabase, serveur, moteur).catch(() => undefined);
  return await lancerPlan(supabase, auteurId, plan, projet?.aspect_ratio ?? "16:9", moteur);
}

// Galerie : action sur tous les essais cochés (champ « essai » = « idEssai:idPlan »).
// Supprimer : les essais cochés. Regénérer / Lip-sync : un nouvel essai par plan coché, dans l'ordre du film.
export async function actionSelection(projectId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();
  const choix = formData
    .getAll("essai")
    .map((v) => String(v).split(":"))
    .filter((c) => c.length === 2 && c[0] && c[1]);
  const action = String(formData.get("action") ?? "");
  if (choix.length === 0) retour(projectId, "?selection=vide", formData);
  const scenes = [...new Set(choix.map((c) => c[1]))];
  // Seulement les plans de ce projet, rangés dans l'ordre du film
  const { data: plans } = await supabase.from("scenes").select("id, position").eq("project_id", projectId).in("id", scenes).order("position");
  const ordre = (plans ?? []).map((p) => p.id);
  if (action === "supprimer") {
    const permis = choix.filter((c) => ordre.includes(c[1]));
    const ids = permis.map((c) => c[0]);
    const { data: essais } = await supabase.from("takes").select("id, video_path").in("id", ids).in("scene_id", ordre).neq("status", "en_cours");
    const effaces = (essais ?? []).map((e) => e.id);
    if (effaces.length) {
      await supabase.from("scenes").update({ validated_take_id: null }).in("id", ordre).in("validated_take_id", effaces);
      const chemins = (essais ?? []).map((e) => e.video_path).filter((c): c is string => Boolean(c));
      await Promise.all([
        supabase.from("takes").delete().in("id", effaces),
        chemins.length ? supabase.storage.from("medias").remove(chemins) : null,
      ]);
    }
    retour(projectId, `?supprimes=${effaces.length}`, formData);
  }
  if (action === "regenerer" || action === "lipsync") {
    let lances = 0;
    let ignores = 0;
    for (const sceneId of ordre) {
      const erreur = await relancer(supabase, profile.id, projectId, sceneId, action === "lipsync" ? "lipsync" : null);
      if (erreur === "serveur-arrete") retour(projectId, "?erreur=serveur-arrete", formData);
      if (erreur) ignores++;
      else lances++;
    }
    retour(projectId, `?lances=${lances}${ignores ? `&ignores=${ignores}` : ""}`, formData);
  }
  retour(projectId, "", formData);
}

// Film fini refait à la demande (vidéos bout à bout, voix comprises), par exemple après avoir refait une vidéo
export async function refaireFilm(projectId: string) {
  const { supabase } = await requireProfile();
  const erreur = await lancerFilm(supabase, projectId);
  retour(projectId, erreur ? `?film=${encodeURIComponent(erreur)}` : "?film=lance");
}
