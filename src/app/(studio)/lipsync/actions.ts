"use server";

import { revalidatePath } from "next/cache";
import { GESTES_AUTO, couperGestes } from "@/lib/gestes";
import { journaliser } from "@/lib/journal";
import { arreterEssais, demanderParoles, marquerEnProduction } from "@/lib/production";
import { moteursDisponibles } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { lancerCreation } from "@/lib/voix-serveur";

// Menu « Lip-sync » : une photo (ou l'image d'une vidéo) + une voix (texte dit par une voix du studio, fichier audio ou
// enregistrement au micro) = une vidéo où la personne dit cette voix. Gestes : ceux demandés, sinon le moteur les choisit.
// Rangée dans un petit projet (catégorie « clip ») comme la création rapide, pour la retrouver, la prolonger ou la monter.


type VoixLipsync =
  | { mode: "texte"; texte: string; voixId: string }
  | { mode: "audio"; chemin: string; duree: number; nom: string };

export async function lancerLipsync(projectId: string, p: { photo: string; gestes: string; voix: VoixLipsync }) {
  const { supabase, profile } = await requireProfile();
  if (!p.photo.startsWith(`${projectId}/photos/`) || p.photo.includes("..")) return { erreur: "Photo invalide." };
  if (!(await moteursDisponibles()).includes("lipsync")) return { erreur: "Le serveur lip-sync n'est pas prêt." };
  const gestes = couperGestes(p.gestes.trim()).trim();
  const texte = p.voix.mode === "texte" ? p.voix.texte.trim().slice(0, 600) : "";
  if (p.voix.mode === "texte" && (!texte || !p.voix.voixId)) return { erreur: "Écrivez le texte et choisissez une voix." };
  if (p.voix.mode === "audio") {
    const { chemin, duree } = p.voix;
    if (!chemin.startsWith(`${projectId}/voix/`) || chemin.includes("..")) return { erreur: "Fichier audio refusé." };
    // Pas de durée maximale : la vidéo dure toute la voix
    if (!Number.isFinite(duree) || duree < 0.5) return { erreur: "La voix est trop courte ou illisible." };
  }

  // Même envoi rejoué après un refus du site (voir renvoi-site.ts) : déjà parti, rien à refaire ; coupé au milieu, on repart
  const { data: dejaLa } = await supabase
    .from("scenes")
    .select("id, takes!takes_scene_id_fkey(id)")
    .eq("project_id", projectId)
    .eq("position", 1)
    .eq("image_path", p.photo)
    .maybeSingle();
  if (dejaLa && (dejaLa.takes as unknown[]).length) return { ok: true as const };
  if (dejaLa) await supabase.from("scenes").delete().eq("id", dejaLa.id);

  const { data: plan, error } = await supabase
    .from("scenes")
    .insert({
      project_id: projectId,
      position: 1,
      motion_prompt: gestes || GESTES_AUTO,
      image_path: p.photo,
      duration_s: 5,
      consent_confirmed: true,
      voiceover_text: texte || "(voix importée)",
    })
    .select("id")
    .single();
  if (error || !plan) return { erreur: "Le plan n'a pas pu être créé." };

  // La voix : créée par le serveur voix (texte), ou rangée telle quelle (fichier, micro) comme une voix terminée
  let creationId: string | undefined;
  let morceau: { audio_path: string; debut_s?: number; fin_s?: number; duration_s?: number } = { audio_path: "" };
  if (p.voix.mode === "texte") {
    const v = await lancerCreation(supabase, profile.id, projectId, { voixId: p.voix.voixId, texte, emotion: 0.5, nom: "Lip-sync" });
    if (v.erreur || !v.id) return { erreur: `Voix : ${v.erreur ?? "création impossible."}` };
    creationId = v.id;
  } else {
    const duree = Math.round(p.voix.duree * 100) / 100;
    const { data: v, error: e } = await supabase
      .from("voix_creations")
      .insert({
        project_id: projectId,
        nom: p.voix.nom.slice(0, 80) || "Voix importée",
        texte: "",
        status: "terminee",
        audio_path: p.voix.chemin,
        duree_s: duree,
        cost_usd: 0,
        created_by: profile.id,
        finished_at: new Date().toISOString(),
        source: "importee",
      })
      .select("id")
      .single();
    if (e || !v) return { erreur: `Voix : ${e?.message ?? "import impossible."}` };
    creationId = v.id;
    morceau = { audio_path: p.voix.chemin, debut_s: 0, fin_s: duree, duration_s: duree };
  }
  const { data: clip, error: errClip } = await supabase
    .from("voice_clips")
    .insert({ scene_id: plan.id, source: p.voix.mode === "texte" ? "ia" : "importee", voix_creation_id: creationId, texte, ...morceau })
    .select("id")
    .single();
  if (errClip || !clip) return { erreur: "La voix n'a pas pu être posée sur la vidéo." };
  const echec = await demanderParoles(supabase, profile.id, [{ sceneId: plan.id, voiceClipId: clip.id }], { resolution: "1080p" });
  if (echec) return { erreur: echec === "budget" ? "Plafond du mois atteint." : "La vidéo n'a pas pu partir." };
  await supabase.from("scenes").update({ status: "en_generation" }).eq("id", plan.id);
  await marquerEnProduction(supabase, projectId);
  await journaliser(supabase, profile.id, "lipsync", "projet", projectId, { voix: p.voix.mode, gestes: Boolean(gestes) });
  revalidatePath(`/projets/${projectId}`, "layout");
  return { ok: true as const };
}

// « Réessayer » sur une vidéo lip-sync en échec : la même photo, la même voix et les mêmes gestes repartent, sans rien
// réécrire (le plan et la voix de l'envoi sont gardés, seul un nouvel essai est demandé)
export async function reessayerLipsync(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const { data: dernier } = await supabase
    .from("takes")
    .select("status, scene_id, voice_clip_id, controle, scenes!takes_scene_id_fkey!inner(project_id)")
    .eq("moteur", "lipsync")
    .eq("scenes.project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!dernier?.voice_clip_id) return { erreur: "Cette vidéo ne peut pas être relancée." };
  if (dernier.status === "en_cours") return { erreur: "Cette vidéo est déjà en cours." };
  if (!(await moteursDisponibles()).includes("lipsync")) return { erreur: "Le serveur lip-sync n'est pas prêt." };
  const c = (dernier.controle ?? {}) as Record<string, unknown>;
  const resolution = c.resolution === "720p" ? "720p" : "1080p";
  const echec = await demanderParoles(supabase, profile.id, [{ sceneId: dernier.scene_id, voiceClipId: dernier.voice_clip_id }], {
    resolution,
  });
  if (echec) return { erreur: echec === "budget" ? "Plafond du mois atteint." : "La vidéo n'a pas pu partir." };
  await supabase.from("scenes").update({ status: "en_generation" }).eq("id", dernier.scene_id);
  await marquerEnProduction(supabase, projectId);
  await journaliser(supabase, profile.id, "lipsync", "projet", projectId, { reessai: true });
  revalidatePath("/lipsync");
  revalidatePath("/rapide");
  return { ok: true as const };
}

// « Annuler » : la vidéo lip-sync en cours s'arrête (non comptée) ; elle reste dans la liste, « Réessayer » la relance
export async function annulerLipsync(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const { arretes } = await arreterEssais(supabase, projectId);
  await journaliser(supabase, profile.id, "annulation-plan", "projet", projectId, { lipsync: true, videos: arretes });
  revalidatePath("/lipsync");
  revalidatePath("/rapide");
  return { ok: true as const };
}

// « Supprimer » : la vidéo quitte la liste (arrêtée d'abord si elle est en cours). Elle va dans la corbeille des projets,
// d'où elle peut être restaurée : rien n'est effacé pour de bon ici.
export async function supprimerLipsync(projectId: string) {
  const { supabase, profile } = await requireProfile();
  await arreterEssais(supabase, projectId);
  const { error } = await supabase
    .from("projects")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", projectId)
    .like("title", "Lip-sync ·%");
  if (error) return { erreur: "La vidéo n'a pas pu être supprimée." };
  await journaliser(supabase, profile.id, "corbeille", "projet", projectId, { lipsync: true });
  revalidatePath("/lipsync");
  revalidatePath("/rapide");
  revalidatePath("/projets");
  return { ok: true as const };
}
