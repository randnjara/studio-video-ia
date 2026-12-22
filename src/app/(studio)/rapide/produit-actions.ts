"use server";

import { type Reference, demanderPhotos } from "@/lib/photos";
import { CONSIGNE_REGARD, type GesteProduit, demandeRegard, descriptionImage, estGeste, lireRegard, nombreProduits } from "@/lib/produit-en-main";
import { REF_PERSONNES, texteLocal } from "@/lib/serie";
import { REF_LIEU, REF_PRODUIT } from "@/lib/serie-rapide";
import { requireProfile } from "@/lib/session";

// Publicité : l'image de la personne avec le produit, à valider avant la vidéo. Elle est portée par un plan provisoire du
// projet, retiré quand la vidéo part.
type Echec = { erreur: string };

export async function demanderImageProduit(
  projectId: string,
  p: { photo: string; produit: string; lieu?: string; geste: GesteProduit; nombre?: number },
): Promise<{ sceneId: string } | Echec> {
  const { supabase, profile } = await requireProfile();
  const bon = (x?: string) => Boolean(x?.startsWith(`${projectId}/photos/`) && !x.includes(".."));
  if (!bon(p.photo) || !bon(p.produit) || (p.lieu && !bon(p.lieu))) return { erreur: "Photo invalide." };
  const geste = estGeste(p.geste) ? p.geste : "auto";
  const nombre = nombreProduits(p.nombre);
  const { data: lien } = await supabase.storage.from("medias").createSignedUrl(p.produit, 15 * 60);
  const regard = lien?.signedUrl ? await texteLocal(CONSIGNE_REGARD, demandeRegard(geste, nombre), process.env, lien.signedUrl) : null;
  const vue = lireRegard(regard, geste);
  const { data: refs, error } = await supabase
    .from("film_refs")
    .insert([
      { project_id: projectId, nom: REF_PERSONNES, genre: "personnage", description: "", image_path: p.photo, created_by: profile.id },
      { project_id: projectId, nom: REF_PRODUIT, genre: "produit", description: vue.objet, image_path: p.produit, created_by: profile.id },
      ...(p.lieu ? [{ project_id: projectId, nom: REF_LIEU, genre: "lieu", description: "", image_path: p.lieu, created_by: profile.id }] : []),
    ])
    .select("id, nom, genre, description, image_path");
  if (error || !refs?.length) return { erreur: "Les photos n'ont pas pu être rangées." };
  const description = descriptionImage(vue, { personnes: REF_PERSONNES, produit: REF_PRODUIT, ...(p.lieu ? { decor: REF_LIEU } : {}) }, nombre);
  const { data: plan } = await supabase
    .from("scenes")
    .insert({ project_id: projectId, position: 1, motion_prompt: "", image_path: p.photo, image_description: description, consent_confirmed: true })
    .select("id")
    .single();
  if (!plan) return { erreur: "L'image n'a pas pu être préparée." };
  const r = await demanderPhotos(supabase, profile.id, [{ id: plan.id, image_description: description }], refs as Reference[]);
  if (r.erreur || !r.inscrites) return { erreur: r.erreur === "budget" ? "Plafond du mois atteint." : "L'image n'a pas pu être demandée." };
  return { sceneId: plan.id };
}

// Une autre image, avec ce qui doit changer
export async function refaireImageProduit(projectId: string, sceneId: string, voulu: string): Promise<{ ok: true } | Echec> {
  const { supabase, profile } = await requireProfile();
  const [{ data: plan }, { data: refs }] = await Promise.all([
    supabase.from("scenes").select("id, image_description").eq("id", sceneId).eq("project_id", projectId).maybeSingle(),
    supabase.from("film_refs").select("id, nom, genre, description, image_path").eq("project_id", projectId),
  ]);
  if (!plan) return { erreur: "Image introuvable." };
  const r = await demanderPhotos(supabase, profile.id, [plan], (refs ?? []) as Reference[], voulu.trim() ? { voulu: voulu.trim().slice(0, 500) } : {});
  return r.erreur || !r.inscrites ? { erreur: r.erreur === "budget" ? "Plafond du mois atteint." : "L'image n'a pas pu être demandée." } : { ok: true };
}

// Le PC avance seul ; ici on regarde seulement
export async function suivreImageProduit(projectId: string, sceneId: string): Promise<{ etat: "en_cours" } | { etat: "terminee"; chemin: string; url: string } | { etat: "echouee"; erreur: string }> {
  const { supabase } = await requireProfile();
  const { data: photo } = await supabase
    .from("photos")
    .select("status, error, image_path, scenes!inner(project_id)")
    .eq("scene_id", sceneId)
    .eq("scenes.project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (photo?.status === "en_cours") return { etat: "en_cours" };
  if (photo?.status !== "terminee" || !photo.image_path) return { etat: "echouee", erreur: photo?.error || "L'image n'a pas pu être faite." };
  const { data: lien } = await supabase.storage.from("medias").createSignedUrl(photo.image_path, 3 * 3600);
  return lien?.signedUrl ? { etat: "terminee", chemin: photo.image_path, url: lien.signedUrl } : { etat: "echouee", erreur: "L'image n'a pas pu être lue." };
}

// Image validée : le plan provisoire et ses références laissent la place aux vidéos. Le fichier de l'image reste.
export async function validerImageProduit(projectId: string, sceneId: string): Promise<{ ok: true } | Echec> {
  const { supabase } = await requireProfile();
  const { data: plan } = await supabase.from("scenes").select("id, takes!takes_scene_id_fkey(id)").eq("id", sceneId).eq("project_id", projectId).maybeSingle();
  if (!plan) return { ok: true }; // déjà retiré (deuxième essai d'envoi)
  if ((plan.takes as unknown[]).length) return { erreur: "Cette image a déjà une vidéo." };
  const { error } = await supabase.from("scenes").delete().eq("id", sceneId).eq("project_id", projectId);
  if (error) return { erreur: "L'image n'a pas pu être validée. Réessayez." };
  await supabase.from("film_refs").delete().eq("project_id", projectId).in("nom", [REF_PERSONNES, REF_PRODUIT, REF_LIEU]);
  return { ok: true };
}
