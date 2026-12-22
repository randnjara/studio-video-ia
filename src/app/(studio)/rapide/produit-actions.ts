"use server";

import { type Reference, demanderPhotos } from "@/lib/photos";
import { CONSIGNE_REGARD, type GesteProduit, LIEUX_MAX, demandePersonnes, demandeRegard, descriptionImage, estGeste, lireNombre, lireRegard, nombreDe } from "@/lib/produit-en-main";
import { REF_PERSONNES, texteLocal } from "@/lib/serie";
import { REF_LIEU, REF_PRODUIT } from "@/lib/serie-rapide";
import { requireProfile } from "@/lib/session";

// Publicité : l'image des personnes avec les produits, à valider avant la vidéo ; une image par lieu. Chacune est portée
// par un plan provisoire du projet, retiré quand la vidéo part.
type Echec = { erreur: string };
type Etat = { etat: "en_cours" } | { etat: "terminee"; chemin: string; url: string } | { etat: "echouee"; erreur: string };

export async function demanderImagesPub(
  projectId: string,
  // photo et produit : une photo, ou la planche de plusieurs (nombre de photos à côté)
  p: { photo: string; personnes: number; produit?: string; produits: number; lieux: string[]; geste: GesteProduit },
): Promise<{ sceneIds: string[]; produits: number } | Echec> {
  const { supabase, profile } = await requireProfile();
  const bon = (x?: string) => Boolean(x?.startsWith(`${projectId}/photos/`) && !x.includes(".."));
  const lieux = p.lieux.slice(0, LIEUX_MAX);
  if (![p.photo, ...(p.produit ? [p.produit] : []), ...lieux].every(bon)) return { erreur: "Photo invalide." };
  const geste = estGeste(p.geste) ? p.geste : "auto";
  const [nbPersonnes, nbProduits] = [nombreDe(p.personnes), nombreDe(p.produits)];
  const regarder = async (chemin: string, consigne: string, demande: string) => {
    const { data } = await supabase.storage.from("medias").createSignedUrl(chemin, 15 * 60);
    return data?.signedUrl ? texteLocal(consigne, demande, process.env, data.signedUrl) : null;
  };
  const [regard, gens] = await Promise.all([
    p.produit ? regarder(p.produit, CONSIGNE_REGARD, demandeRegard(geste, nbProduits)) : null,
    nbPersonnes > 1 ? regarder(p.photo, "You count people in a photo. Answer with ONE JSON object only.", demandePersonnes(nbPersonnes)) : null,
  ]);
  const vue = p.produit ? lireRegard(regard, geste, nbProduits) : null;
  const decors = lieux.map((_, k) => `${REF_LIEU}${k + 1}`);
  const { data: refs, error } = await supabase
    .from("film_refs")
    .insert([
      { project_id: projectId, nom: REF_PERSONNES, genre: "personnage", description: "", image_path: p.photo, created_by: profile.id },
      ...(p.produit ? [{ project_id: projectId, nom: REF_PRODUIT, genre: "produit", description: vue?.objet ?? "", image_path: p.produit, created_by: profile.id }] : []),
      ...lieux.map((image_path, k) => ({ project_id: projectId, nom: decors[k], genre: "lieu", description: "", image_path, created_by: profile.id })),
    ])
    .select("id, nom, genre, description, image_path");
  if (error || !refs?.length) return { erreur: "Les photos n'ont pas pu être rangées." };
  const personnes = { photos: nbPersonnes, nombre: nbPersonnes > 1 ? lireNombre(gens, nbPersonnes) : 1 };
  const { data: plans } = await supabase
    .from("scenes")
    .insert(
      (decors.length ? decors : [undefined]).map((decor, k) => ({
        project_id: projectId, position: k + 1, motion_prompt: "", image_path: p.photo, consent_confirmed: true,
        image_description: descriptionImage(vue, { personnes: REF_PERSONNES, produit: REF_PRODUIT, decor }, personnes),
      })),
    )
    .select("id, position, image_description");
  if (!plans?.length) return { erreur: "L'image n'a pas pu être préparée." };
  plans.sort((a, b) => a.position - b.position);
  const r = await demanderPhotos(supabase, profile.id, plans, refs as Reference[]);
  if (r.erreur || r.inscrites !== plans.length) return { erreur: r.erreur === "budget" ? "Plafond du mois atteint." : "L'image n'a pas pu être demandée." };
  return { sceneIds: plans.map((x) => x.id), produits: vue?.nombre ?? 0 };
}

// Une autre image, avec ce qui doit changer
export async function refaireImagePub(projectId: string, sceneId: string, voulu: string): Promise<{ ok: true } | Echec> {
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
export async function suivreImagesPub(projectId: string, sceneIds: string[]): Promise<Record<string, Etat>> {
  const { supabase } = await requireProfile();
  const { data } = await supabase
    .from("photos")
    .select("scene_id, status, error, image_path, scenes!inner(project_id)")
    .in("scene_id", sceneIds.slice(0, LIEUX_MAX))
    .eq("scenes.project_id", projectId)
    .order("created_at", { ascending: false });
  const dernieres = sceneIds.slice(0, LIEUX_MAX).map((id) => ({ id, photo: data?.find((x) => x.scene_id === id) }));
  const chemins = dernieres.flatMap(({ photo }) => (photo?.status === "terminee" && photo.image_path ? [photo.image_path as string] : []));
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 3 * 3600) : { data: [] };
  return Object.fromEntries(
    dernieres.map(({ id, photo }): [string, Etat] => {
      if (photo?.status === "en_cours") return [id, { etat: "en_cours" }];
      const url = liens?.find((l) => l.path === photo?.image_path)?.signedUrl;
      if (photo?.status === "terminee" && url) return [id, { etat: "terminee", chemin: photo.image_path!, url }];
      return [id, { etat: "echouee", erreur: photo?.error || "L'image n'a pas pu être faite." }];
    }),
  );
}

// Images validées : les plans provisoires et leurs références laissent la place aux vidéos. Les fichiers restent.
export async function validerImagesPub(projectId: string, sceneIds: string[]): Promise<{ ok: true } | Echec> {
  const { supabase } = await requireProfile();
  const { data: plans } = await supabase.from("scenes").select("id, takes!takes_scene_id_fkey(id)").in("id", sceneIds.slice(0, LIEUX_MAX)).eq("project_id", projectId);
  if (!plans?.length) return { ok: true }; // déjà retirés (deuxième essai d'envoi)
  if (plans.some((x) => (x.takes as unknown[]).length)) return { erreur: "Ces images ont déjà une vidéo." };
  const { error } = await supabase.from("scenes").delete().in("id", plans.map((x) => x.id)).eq("project_id", projectId);
  if (error) return { erreur: "Les images n'ont pas pu être validées. Réessayez." };
  await supabase.from("film_refs").delete().eq("project_id", projectId);
  return { ok: true };
}
