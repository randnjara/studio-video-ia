"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { type EtatClip, etatClip, nouvelEtatClip, refairePlan, reprendreClip } from "@/lib/clip-musical";
import { GENRES_PLAN, type GenrePlan, PREFIXE_CLIP, type ReglagesClip, lireReglagesClip } from "@/lib/clip-types";
import { CLIP } from "@/lib/envoi";
import { modeLocal } from "@/lib/gpu-local";
import { journaliser } from "@/lib/journal";
import { arreterEssais, marquerEnProduction } from "@/lib/production";
import { requireProfile } from "@/lib/session";

const PAGE = "/clip-musical";

// Un clip = un petit projet, un plan et un essai ; ses réglages et son avancement sont dans takes.controle.clip
async function demander(supabase: SupabaseClient, auteur: string, projectId: string, sceneId: string, clip: EtatClip) {
  const { error } = await supabase.from("takes").insert({
    scene_id: sceneId, status: "en_cours", seed: clip.reglages.seed, cost_usd: 0, moteur: "eco-720", resolution: "1080p", created_by: auteur, video_muette: false,
    runpod_job_id: CLIP, controle: { resolution: "1080p", clip },
  });
  if (error) {
    console.error(`Clip musical : ${error.message}`);
    return "Le clip n'a pas pu partir.";
  }
  await supabase.from("scenes").update({ status: "en_generation" }).eq("id", sceneId);
  await marquerEnProduction(supabase, projectId);
  return null;
}

async function dernierEssai(supabase: SupabaseClient, projectId: string, statut?: string) {
  let requete = supabase.from("takes").select("status, scene_id, controle, scenes!takes_scene_id_fkey!inner(project_id)").eq("scenes.project_id", projectId);
  if (statut) requete = requete.eq("status", statut);
  const { data } = await requete.order("created_at", { ascending: false }).limit(1).maybeSingle();
  const etat = etatClip(data?.controle);
  return data && etat ? { statut: data.status as string, sceneId: data.scene_id as string, etat } : null;
}

export async function lancerClip(projectId: string, p: Partial<Record<keyof ReglagesClip, unknown>>) {
  const { supabase, profile } = await requireProfile();
  if (!modeLocal()) return { erreur: "Ce menu a besoin du serveur du PC." };
  const g = lireReglagesClip(p, projectId);
  if (typeof g === "string") return { erreur: g };
  // Même envoi rejoué après un refus du site : déjà parti, rien à refaire ; coupé au milieu, on reprend le plan
  const { data: deja } = await supabase.from("scenes").select("id, takes!takes_scene_id_fkey(id)").eq("project_id", projectId).eq("position", 1).maybeSingle();
  if (deja && (deja.takes as unknown[]).length) return { ok: true as const };
  let sceneId = deja?.id as string | undefined;
  if (!sceneId) {
    const { data: plan, error } = await supabase
      .from("scenes")
      .insert({ project_id: projectId, position: 1, motion_prompt: g.demande || "Clip musical", image_path: g.photos[0], duration_s: 5, consent_confirmed: true })
      .select("id")
      .single();
    if (error || !plan) return { erreur: "Le clip n'a pas pu être créé." };
    sceneId = plan.id as string;
  }
  const erreur = await demander(supabase, profile.id, projectId, sceneId, nouvelEtatClip(g));
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { clip: true });
  revalidatePath(PAGE);
  return { ok: true as const };
}

// « Réessayer » : ce qui est déjà fait est gardé, seul ce qui manque est refait
export async function reessayerClip(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const dernier = await dernierEssai(supabase, projectId);
  if (!dernier) return { erreur: "Ce clip ne peut pas être relancé." };
  if (dernier.statut === "en_cours") return { erreur: "Ce clip est déjà en cours." };
  const erreur = await demander(supabase, profile.id, projectId, dernier.sceneId, reprendreClip(dernier.etat));
  if (erreur) return { erreur };
  revalidatePath(PAGE);
  return { ok: true as const };
}

// Un seul plan refait, puis le montage. L'ancienne version reste enregistrée.
export async function refairePlanClip(projectId: string, k: number, demande: string, genre: string) {
  const { supabase, profile } = await requireProfile();
  const dernier = await dernierEssai(supabase, projectId);
  if (dernier?.statut === "en_cours") return { erreur: "Une création est déjà en cours pour ce clip." };
  const fini = dernier?.statut === "terminee" ? dernier : await dernierEssai(supabase, projectId, "terminee");
  if (!fini) return { erreur: "Le clip doit être fini avant d'être retouché." };
  if (!Object.hasOwn(GENRES_PLAN, genre)) return { erreur: "Type de plan inconnu." };
  const suite = refairePlan(fini.etat, Math.trunc(Number(k)), String(demande ?? "").trim().slice(0, 5000), genre as GenrePlan, Math.floor(Math.random() * 2_000_000_000));
  if (typeof suite === "string") return { erreur: suite };
  const erreur = await demander(supabase, profile.id, projectId, fini.sceneId, suite);
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { clip: true, retouche: k + 1 });
  revalidatePath(PAGE);
  return { ok: true as const };
}

export async function annulerClip(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const { arretes } = await arreterEssais(supabase, projectId);
  await journaliser(supabase, profile.id, "annulation-plan", "projet", projectId, { clip: true, videos: arretes });
  revalidatePath(PAGE);
  return { ok: true as const };
}

// Le clip quitte la liste et va dans la corbeille des projets (arrêté d'abord s'il est en cours)
export async function supprimerClip(projectId: string) {
  const { supabase, profile } = await requireProfile();
  await arreterEssais(supabase, projectId);
  const { error } = await supabase.from("projects").update({ deleted_at: new Date().toISOString() }).eq("id", projectId).like("title", `${PREFIXE_CLIP}%`);
  if (error) return { erreur: "Le clip n'a pas pu être supprimé." };
  await journaliser(supabase, profile.id, "corbeille", "projet", projectId, { clip: true });
  revalidatePath(PAGE);
  return { ok: true as const };
}
