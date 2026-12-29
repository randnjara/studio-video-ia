"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { type Reglages, lireEcran, lireReglages } from "@/lib/animation-types";
import { changerEcran, corrigerZone, etatAnimation, nouvelEtat, photoDeReference, reessayer, refaireSequence } from "@/lib/animation-voix";
import { ANIMATION } from "@/lib/envoi";
import { modeLocal } from "@/lib/gpu-local";
import { journaliser } from "@/lib/journal";
import { arreterEssais, marquerEnProduction } from "@/lib/production";
import { requireProfile } from "@/lib/session";

// Une vidéo = un petit projet, un plan et un essai ; ses réglages et son avancement sont dans takes.controle.animation
async function demander(supabase: SupabaseClient, auteur: string, projectId: string, sceneId: string, animation: ReturnType<typeof nouvelEtat>) {
  const g = animation.reglages;
  const { error } = await supabase.from("takes").insert({
    scene_id: sceneId,
    status: "en_cours",
    seed: g.seed,
    cost_usd: 0,
    moteur: "lipsync",
    resolution: g.resolution,
    created_by: auteur,
    video_muette: false,
    runpod_job_id: ANIMATION,
    controle: { resolution: g.resolution, duree: g.duree, animation },
  });
  if (error) {
    console.error(`Animation & Voix : ${error.message}`);
    return "La vidéo n'a pas pu partir.";
  }
  await supabase.from("scenes").update({ status: "en_generation" }).eq("id", sceneId);
  await marquerEnProduction(supabase, projectId);
  return null;
}

export async function lancerAnimation(projectId: string, p: Partial<Record<keyof Reglages, unknown>>) {
  const { supabase, profile } = await requireProfile();
  if (!modeLocal()) return { erreur: "Ce menu a besoin du serveur du PC." };
  // Suite d'une autre vidéo : sa photo est recopiée ici, elle reste la référence des couleurs et des textes
  const suite = typeof p.suite === "string" ? p.suite : undefined;
  const avant = suite ? (await dernierEssai(supabase, suite))?.etat : undefined;
  if (suite) {
    if (!avant?.reglages.photo || suite === projectId) return { erreur: "La vidéo à continuer est introuvable." };
    const photo = `${projectId}/photos/reference.jpg`;
    const { error } = await supabase.storage.from("medias").copy(photoDeReference(avant), photo);
    // Envoi rejoué : la copie est déjà là
    if (error && !/exist|duplicate/i.test(error.message)) return { erreur: "L'image de la vidéo à continuer est introuvable." };
    p = { ...p, photo, format: avant.reglages.format };
  }
  const lus = lireReglages(p, projectId);
  if (typeof lus === "string") return { erreur: lus };
  const reglages: Reglages = suite ? { ...lus, suite } : lus;

  // Même envoi rejoué après un refus du site : déjà parti, rien à refaire ; coupé au milieu, on reprend le plan
  const { data: deja } = await supabase.from("scenes").select("id, takes!takes_scene_id_fkey(id)").eq("project_id", projectId).eq("position", 1).maybeSingle();
  if (deja && (deja.takes as unknown[]).length) return { ok: true as const };
  let sceneId = deja?.id as string | undefined;
  if (!sceneId) {
    const { data: plan, error } = await supabase
      .from("scenes")
      .insert({ project_id: projectId, position: 1, motion_prompt: reglages.prompt || reglages.actions.map((a) => a.texte).join(" ") || "Bouche d'après la voix", image_path: reglages.photo ?? null, duration_s: 5, consent_confirmed: true, voiceover_text: reglages.voix ? "(voix importée)" : null })
      .select("id")
      .single();
    if (error || !plan) return { erreur: "La vidéo n'a pas pu être créée." };
    sceneId = plan.id as string;
  }
  const erreur = await demander(supabase, profile.id, projectId, sceneId, nouvelEtat(reglages));
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { animation: true, duree: reglages.duree });
  revalidatePath("/animation-voix");
  return { ok: true as const };
}

// Dernier essai de la vidéo dont le statut convient, avec son état
async function dernierEssai(supabase: SupabaseClient, projectId: string, statut?: string) {
  let requete = supabase.from("takes").select("status, scene_id, video_path, controle, scenes!takes_scene_id_fkey!inner(project_id)").eq("scenes.project_id", projectId);
  if (statut) requete = requete.eq("status", statut);
  const { data } = await requete.order("created_at", { ascending: false }).limit(1).maybeSingle();
  const etat = etatAnimation(data?.controle);
  return data && etat ? { statut: data.status as string, sceneId: data.scene_id as string, video: data.video_path as string | null, etat } : null;
}

// « Réessayer » : mêmes réglages ; ce qui est déjà fait est gardé, seul ce qui manque est refait
export async function reessayerAnimation(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const dernier = await dernierEssai(supabase, projectId);
  if (!dernier) return { erreur: "Cette vidéo ne peut pas être relancée." };
  if (dernier.statut === "en_cours") return { erreur: "Cette vidéo est déjà en cours." };
  const erreur = await demander(supabase, profile.id, projectId, dernier.sceneId, reessayer(dernier.etat));
  if (erreur) return { erreur };
  revalidatePath("/animation-voix");
  return { ok: true as const };
}

// Retouche d'une vidéo finie : une seule séquence refaite, ou une zone peinte corrigée. Le reste est gardé, puis la bouche
// est resynchronisée sur toute la vidéo. L'ancienne version reste enregistrée.
export type Retouche =
  | { type: "refaire"; clip: number; demande: string }
  | { type: "corriger"; clip: number; demande: string; remplacer: boolean; debut: number; fin: number; masque: string; reference?: string };

export async function retoucherAnimation(projectId: string, r: Retouche) {
  const { supabase, profile } = await requireProfile();
  const dernier = await dernierEssai(supabase, projectId);
  if (dernier?.statut === "en_cours") return { erreur: "Une création est déjà en cours pour cette vidéo." };
  const fini = dernier?.statut === "terminee" ? dernier : await dernierEssai(supabase, projectId, "terminee");
  if (!fini) return { erreur: "La vidéo doit être finie avant d'être retouchée." };
  const clip = Math.trunc(Number(r.clip));
  const demande = String(r.demande ?? "").trim().slice(0, 40_000);
  let suite: ReturnType<typeof refaireSequence>;
  if (r.type === "refaire") suite = refaireSequence(fini.etat, clip, demande, Math.floor(Math.random() * 2_000_000_000));
  else {
    const image = (v: unknown) => typeof v === "string" && v.startsWith(`${projectId}/photos/`) && !v.includes("..");
    if (!image(r.masque) || (r.reference !== undefined && !image(r.reference))) return { erreur: "Fichier refusé." };
    if (!demande) return { erreur: "Écrivez ce qu'il faut voir dans la zone peinte." };
    const [debut, fin] = [Number(r.debut), Number(r.fin)];
    if (!Number.isFinite(debut) || !Number.isFinite(fin)) return { erreur: "Choisissez le début et la fin de la correction." };
    suite = corrigerZone(fini.etat, { clip, demande, remplacer: r.remplacer === true, debut: Math.max(0, debut), fin, masque: r.masque, reference: r.reference });
  }
  if (typeof suite === "string") return { erreur: suite };
  const erreur = await demander(supabase, profile.id, projectId, fini.sceneId, suite);
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { animation: true, retouche: r.type });
  revalidatePath("/animation-voix");
  return { ok: true as const };
}

// « Jeu sur l'écran » d'une vidéo finie. null : le jeu est retiré
export async function mettreJeu(projectId: string, p: unknown) {
  const { supabase, profile } = await requireProfile();
  if ((await dernierEssai(supabase, projectId))?.statut === "en_cours") return { erreur: "Une création est déjà en cours pour cette vidéo." };
  const fini = await dernierEssai(supabase, projectId, "terminee");
  if (!fini?.video) return { erreur: "La vidéo doit être finie avant de recevoir un jeu." };
  const ecran = p === null ? null : lireEcran(p, projectId);
  if (typeof ecran === "string") return { erreur: ecran };
  const suite = changerEcran(fini.etat, fini.video, ecran);
  if (typeof suite === "string") return { erreur: suite };
  const erreur = await demander(supabase, profile.id, projectId, fini.sceneId, suite);
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { animation: true, jeu: ecran?.genre ?? "retire" });
  revalidatePath("/animation-voix");
  return { ok: true as const };
}

export async function annulerAnimation(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const { arretes } = await arreterEssais(supabase, projectId);
  await journaliser(supabase, profile.id, "annulation-plan", "projet", projectId, { animation: true, videos: arretes });
  revalidatePath("/animation-voix");
  return { ok: true as const };
}

// La vidéo quitte la liste et va dans la corbeille des projets (arrêtée d'abord si elle est en cours)
export async function supprimerAnimation(projectId: string) {
  const { supabase, profile } = await requireProfile();
  await arreterEssais(supabase, projectId);
  const { error } = await supabase.from("projects").update({ deleted_at: new Date().toISOString() }).eq("id", projectId).like("title", "Animation & Voix ·%");
  if (error) return { erreur: "La vidéo n'a pas pu être supprimée." };
  await journaliser(supabase, profile.id, "corbeille", "projet", projectId, { animation: true });
  revalidatePath("/animation-voix");
  return { ok: true as const };
}
