"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { OMNI } from "@/lib/envoi";
import { modeLocal } from "@/lib/gpu-local";
import { journaliser } from "@/lib/journal";
import { type EtatOmni, corrigerRoles, etatOmni, nouvelEtatOmni, refaireSceneOmni, reprendreOmni } from "@/lib/omni";
import { DUREE_MAX, DUREE_MIN, PREFIXE_OMNI, type ReglagesOmni, type Role, dureeValable, lireMoteur, lireReglagesOmni, lireRole } from "@/lib/omni-types";
import { arreterEssais, marquerEnProduction } from "@/lib/production";
import { requireProfile } from "@/lib/session";

const PAGE = "/omni";

// Une vidéo = un petit projet, un plan et un essai ; ses réglages et son avancement sont dans takes.controle.omni
async function demander(supabase: SupabaseClient, auteur: string, projectId: string, sceneId: string, omni: EtatOmni) {
  const { error } = await supabase.from("takes").insert({
    scene_id: sceneId, status: "en_cours", seed: omni.reglages.seed, cost_usd: 0, moteur: "eco-720", resolution: "1080p", created_by: auteur, video_muette: !omni.reglages.son,
    runpod_job_id: OMNI, controle: { resolution: "1080p", omni },
  });
  if (error) {
    console.error(`Omni : ${error.message}`);
    return "La vidéo n'a pas pu partir.";
  }
  await supabase.from("scenes").update({ status: "en_generation" }).eq("id", sceneId);
  await marquerEnProduction(supabase, projectId);
  return null;
}

async function dernierEssai(supabase: SupabaseClient, projectId: string, statut?: string) {
  let requete = supabase.from("takes").select("status, scene_id, controle, scenes!takes_scene_id_fkey!inner(project_id)").eq("scenes.project_id", projectId);
  if (statut) requete = requete.eq("status", statut);
  const { data } = await requete.order("created_at", { ascending: false }).limit(1).maybeSingle();
  const etat = etatOmni(data?.controle);
  return data && etat ? { statut: data.status as string, sceneId: data.scene_id as string, etat } : null;
}

export async function lancerOmni(projectId: string, p: Partial<Record<keyof ReglagesOmni, unknown>>) {
  const { supabase, profile } = await requireProfile();
  if (!modeLocal()) return { erreur: "Ce menu a besoin du serveur du PC." };
  const g = lireReglagesOmni(p, projectId);
  if (typeof g === "string") return { erreur: g };
  // Même envoi rejoué après un refus du site : déjà parti, rien à refaire ; coupé au milieu, on reprend le plan
  const { data: deja } = await supabase.from("scenes").select("id, takes!takes_scene_id_fkey(id)").eq("project_id", projectId).eq("position", 1).maybeSingle();
  if (deja && (deja.takes as unknown[]).length) return { ok: true as const };
  let sceneId = deja?.id as string | undefined;
  if (!sceneId) {
    const { data: plan, error } = await supabase
      .from("scenes")
      .insert({ project_id: projectId, position: 1, motion_prompt: g.script, image_path: g.refs[0].chemin, duration_s: 5, consent_confirmed: true })
      .select("id")
      .single();
    if (error || !plan) return { erreur: "La vidéo n'a pas pu être créée." };
    sceneId = plan.id as string;
  }
  const erreur = await demander(supabase, profile.id, projectId, sceneId, nouvelEtatOmni(g));
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { omni: true });
  revalidatePath(PAGE);
  return { ok: true as const };
}

// Une suite d'une vidéo arrêtée ou finie : « preparer » dit ce qui repart, le reste est gardé
async function relancer(projectId: string, preparer: (e: EtatOmni) => EtatOmni | string, note: Record<string, unknown>) {
  const { supabase, profile } = await requireProfile();
  const dernier = await dernierEssai(supabase, projectId);
  if (!dernier) return { erreur: "Cette vidéo ne peut pas être relancée." };
  if (dernier.statut === "en_cours") return { erreur: "Une création est déjà en cours pour cette vidéo." };
  const suite = preparer(dernier.etat);
  if (typeof suite === "string") return { erreur: suite };
  const erreur = await demander(supabase, profile.id, projectId, dernier.sceneId, suite);
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { omni: true, ...note });
  revalidatePath(PAGE);
  return { ok: true as const };
}

// « Réessayer » : ce qui est déjà fait est gardé, seul ce qui manque est refait
export async function reessayerOmni(projectId: string) {
  return relancer(projectId, reprendreOmni, { reprise: true });
}

// Une seule scène refaite, puis le montage. L'ancienne version reste enregistrée.
export async function refaireScene(projectId: string, k: number, p: { demande: string; duree: string; moteur: string }) {
  const duree = dureeValable(p.duree);
  if (duree === undefined) return { erreur: `Une scène dure entre ${DUREE_MIN} et ${DUREE_MAX} secondes.` };
  return relancer(
    projectId,
    (e) => refaireSceneOmni(e, Math.trunc(Number(k)), { demande: String(p.demande ?? "").trim().slice(0, 5000), duree, moteur: lireMoteur(p.moteur), seed: Math.floor(Math.random() * 2_000_000_000) }),
    { retouche: Number(k) + 1 },
  );
}

// Rôles corrigés à la main : les scènes sont réécrites avec les bons rôles
export async function changerRoles(projectId: string, roles: Record<string, string>) {
  const bons = Object.fromEntries(Object.entries(roles ?? {}).flatMap(([id, r]): [string, Role][] => { const role = lireRole(r); return role ? [[id, role]] : []; }));
  return relancer(projectId, (e) => corrigerRoles(e, bons), { roles: true });
}

export async function annulerOmni(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const { arretes } = await arreterEssais(supabase, projectId);
  await journaliser(supabase, profile.id, "annulation-plan", "projet", projectId, { omni: true, videos: arretes });
  revalidatePath(PAGE);
  return { ok: true as const };
}

// La vidéo quitte la liste et va dans la corbeille des projets (arrêtée d'abord si elle est en cours)
export async function supprimerOmni(projectId: string) {
  const { supabase, profile } = await requireProfile();
  await arreterEssais(supabase, projectId);
  const { error } = await supabase.from("projects").update({ deleted_at: new Date().toISOString() }).eq("id", projectId).like("title", `${PREFIXE_OMNI}%`);
  if (error) return { erreur: "La vidéo n'a pas pu être supprimée." };
  await journaliser(supabase, profile.id, "corbeille", "projet", projectId, { omni: true });
  revalidatePath(PAGE);
  return { ok: true as const };
}
