"use server";

import { revalidatePath } from "next/cache";
import { journaliser } from "@/lib/journal";
import { demanderParoles, marquerEnProduction } from "@/lib/production";
import { moteursDisponibles } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { lancerCreation } from "@/lib/voix-serveur";

// Menu « Lip-sync » : une photo (ou l'image d'une vidéo) + une voix (texte dit par une voix du studio, fichier audio ou
// enregistrement au micro) = une vidéo où la personne dit cette voix. Gestes : ceux demandés, sinon le moteur les choisit.
// Rangée dans un petit projet (catégorie « clip ») comme la création rapide, pour la retrouver, la prolonger ou la monter.

const DUREE_VOIX_MAX = 60;
// Sans consigne : la personne parle face caméra et ses gestes accompagnent naturellement les mots (voir PAROLE)
const GESTES_AUTO = "The person talks to the camera, natural expressive gestures that follow the meaning of the words";

type VoixLipsync =
  | { mode: "texte"; texte: string; voixId: string }
  | { mode: "audio"; chemin: string; duree: number; nom: string };

export async function lancerLipsync(projectId: string, p: { photo: string; gestes: string; voix: VoixLipsync }) {
  const { supabase, profile } = await requireProfile();
  if (!p.photo.startsWith(`${projectId}/photos/`) || p.photo.includes("..")) return { erreur: "Photo invalide." };
  if (!(await moteursDisponibles()).includes("lipsync")) return { erreur: "Le serveur lip-sync n'est pas prêt." };
  const gestes = p.gestes.trim().slice(0, 1000);
  const texte = p.voix.mode === "texte" ? p.voix.texte.trim().slice(0, 600) : "";
  if (p.voix.mode === "texte" && (!texte || !p.voix.voixId)) return { erreur: "Écrivez le texte et choisissez une voix." };
  if (p.voix.mode === "audio") {
    const { chemin, duree } = p.voix;
    if (!chemin.startsWith(`${projectId}/voix/`) || chemin.includes("..")) return { erreur: "Fichier audio refusé." };
    if (!Number.isFinite(duree) || duree < 0.5 || duree > DUREE_VOIX_MAX + 1) return { erreur: `La voix doit durer entre 1 et ${DUREE_VOIX_MAX} secondes.` };
  }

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
    const duree = Math.round(Math.min(p.voix.duree, DUREE_VOIX_MAX) * 100) / 100;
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
