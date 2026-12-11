"use server";

import { revalidatePath } from "next/cache";
import { journaliser } from "@/lib/journal";
import { FORMATS } from "@/lib/libelles";
import { demanderEssais, marquerEnProduction } from "@/lib/production";
import { mettreAJourServeur } from "@/lib/runpod-admin";
import { endpointDuMoteur, moteursDisponibles } from "@/lib/runpod";
import { lireEtatFile } from "@/lib/file-attente";
import { promptRapide } from "@/lib/risques";
import { requireProfile } from "@/lib/session";

// Création rapide : une photo + une phrase = un clip, sans passer par le script, le tableau ni ChatGPT.
// Le clip est rangé dans un petit projet (catégorie « clip ») : on peut l'ouvrir ensuite pour le prolonger ou le monter.

export async function creerProjetRapide(titre: string, format: string): Promise<{ id: string } | { erreur: string }> {
  const { supabase, profile } = await requireProfile();
  const { data: espace } = await supabase
    .from("workspaces")
    .select("id")
    .eq("kind", "personnel")
    .eq("owner_id", profile.id)
    .maybeSingle();
  if (!espace) return { erreur: "Espace personnel introuvable." };
  const { data, error } = await supabase
    .from("projects")
    .insert({
      title: titre.trim().slice(0, 80) || "Création rapide",
      workspace_id: espace.id,
      aspect_ratio: (FORMATS as readonly string[]).includes(format) ? format : "16:9",
      categorie: "clip",
      created_by: profile.id,
    })
    .select("id")
    .single();
  if (error || !data) return { erreur: "Le projet n'a pas pu être créé. Réessayez." };
  await journaliser(supabase, profile.id, "creation", "projet", data.id, { title: titre, rapide: true });
  return { id: data.id };
}

export async function lancerClipRapide(
  projectId: string,
  // modele : une vidéo modèle a été déposée (« <projet>/mouvements/projet.mp4 ») ; ses gestes sont recopiés par VACE
  p: { photo: string; prompt: string; qualite: "480" | "720"; nombre: number; modele?: boolean },
): Promise<{ ok: true } | { erreur: string }> {
  const { supabase, profile } = await requireProfile();
  if (!p.photo.startsWith(`${projectId}/photos/`) || p.photo.includes("..")) return { erreur: "Photo invalide." };
  const prompt = promptRapide(p.prompt).slice(0, 2000);
  if (!prompt) return { erreur: "Décrivez ce qui doit se passer dans la vidéo." };
  const disponibles = await moteursDisponibles();
  const voulu = p.qualite === "720" ? "eco-720" : "eco-480";
  if (p.modele && !disponibles.includes("fidele-480")) return { erreur: "Le serveur « Visage fidèle » (VACE) n'est pas prêt : il copie les gestes de la vidéo modèle." };
  const moteur = p.modele
    ? "fidele-480"
    : disponibles.includes(voulu)
      ? voulu
      : (disponibles.find((m) => m.startsWith("eco")) ?? disponibles[0]);
  if (!moteur) return { erreur: "Aucun moteur vidéo disponible." };
  if ((await lireEtatFile(supabase, projectId)).serveurArrete) return { erreur: "Les générations sont en pause (page Clips)." };
  const serveur = await endpointDuMoteur(moteur);
  if (serveur) await mettreAJourServeur(supabase, serveur, moteur).catch(() => undefined);

  // Plusieurs variantes : un plan par variante, même photo et même phrase, graines différentes
  const nombre = Math.max(1, Math.min(4, Math.round(p.nombre) || 1));
  const { data: plans, error } = await supabase
    .from("scenes")
    .insert(
      Array.from({ length: nombre }, (_, i) => ({
        project_id: projectId,
        position: i + 1,
        motion_prompt: prompt,
        image_path: p.photo,
        duration_s: 5,
        consent_confirmed: true,
      })),
    )
    .select("id, motion_prompt, image_path, consent_confirmed, duration_s, status");
  if (error || !plans?.length) return { erreur: "Le plan n'a pas pu être créé." };
  const { inscrits, erreur } = await demanderEssais(supabase, profile.id, projectId, plans, moteur);
  if (!inscrits) return { erreur: erreur === "budget" ? "Plafond du mois atteint." : "La vidéo n'a pas pu partir." };
  await marquerEnProduction(supabase, projectId);
  revalidatePath(`/projets/${projectId}`, "layout");
  return { ok: true };
}
