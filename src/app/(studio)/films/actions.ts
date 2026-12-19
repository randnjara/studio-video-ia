"use server";

import { revalidatePath } from "next/cache";
import { journaliser } from "@/lib/journal";
import { FORMATS } from "@/lib/libelles";
import { SCENARIO_MAX, memeNom } from "@/lib/scenario";
import { requireProfile } from "@/lib/session";

// Film long : le site enregistre seulement les demandes ; le réalisateur du PC (realisateur/) fait le travail.
type Retour = { ok: true } | { erreur: string };
const ERREUR = "L'enregistrement n'a pas abouti. Réessayez.";

// Le projet du film : il garde le scénario et les photos de référence
export async function creerFilm(p: { titre: string; format: string; scenario: string }): Promise<{ id: string } | { erreur: string }> {
  const { supabase, profile } = await requireProfile();
  const scenario = p.scenario.trim();
  if (!scenario) return { erreur: "Le scénario est vide." };
  if (scenario.length > SCENARIO_MAX) return { erreur: "Le scénario est trop long : coupez-le en deux films." };
  const { data: espace } = await supabase.from("workspaces").select("id").eq("kind", "personnel").eq("owner_id", profile.id).maybeSingle();
  if (!espace) return { erreur: "Espace personnel introuvable." };
  const { data, error } = await supabase
    .from("projects")
    .insert({
      title: p.titre.trim().slice(0, 80) || "Film long",
      workspace_id: espace.id,
      aspect_ratio: (FORMATS as readonly string[]).includes(p.format) ? p.format : "16:9",
      categorie: "film",
      scenario_text: scenario,
      created_by: profile.id,
    })
    .select("id")
    .single();
  if (error || !data) return { erreur: "Le film n'a pas pu être créé. Réessayez." };
  await journaliser(supabase, profile.id, "creation", "projet", data.id, { titre: p.titre, film: true });
  return { id: data.id };
}

export type RefFilm = { nom: string; genre: "personnage" | "lieu"; chemin: string; sexe?: "homme" | "femme"; voix?: string };

// Photos envoyées : le film est confié au réalisateur, qui commence par lire le scénario
export async function confierFilm(filmId: string, refs: RefFilm[], secondes: number): Promise<Retour> {
  const { supabase, profile } = await requireProfile();
  const bonnes = refs.filter((r) => memeNom(r.nom) && r.chemin.startsWith(`${filmId}/photos/`) && !r.chemin.includes("..")).slice(0, 60);
  if (!bonnes.length) return { erreur: "Ajoutez au moins une photo, avec son nom." };
  const { error } = await supabase
    .from("film_refs")
    .insert(bonnes.map((r) => ({ project_id: filmId, nom: r.nom.trim().slice(0, 60), genre: r.genre === "lieu" ? "lieu" : "personnage", description: "", image_path: r.chemin, created_by: profile.id })));
  if (error) return { erreur: ERREUR };
  const { error: e } = await supabase.from("films").insert({
    project_id: filmId,
    created_by: profile.id,
    reglages: {
      ...(secondes > 0 ? { secondes: Math.min(3600, Math.round(secondes)) } : {}),
      personnages: bonnes.filter((r) => r.genre !== "lieu").map((r) => ({ nom: r.nom.trim().slice(0, 60), genre: r.sexe === "femme" ? "femme" : "homme", ...(r.voix ? { voix: r.voix } : {}) })),
    },
  });
  return e ? { erreur: ERREUR } : { ok: true };
}

// Boutons du film
export async function commanderFilm(filmId: string, ordre: "generer" | "pause" | "relire" | "assembler"): Promise<Retour> {
  const { supabase } = await requireProfile();
  if (ordre === "relire") {
    // Le découpage est refait : impossible une fois des vidéos lancées
    const { count } = await supabase.from("film_parties").select("id", { count: "exact", head: true }).eq("film_id", filmId).not("projet_id", "is", null);
    if (count) return { erreur: "Des vidéos existent déjà : modifiez les parties une par une." };
  }
  const champs = {
    generer: { etat: "en_cours", erreur: "", etape: "" },
    pause: { etat: "pause", etape: "" },
    relire: { etat: "analyse", erreur: "", etape: "", fiches: {} },
    assembler: { etat: "assemblage", erreur: "", etape: "" },
  }[ordre];
  const { data, error } = await supabase.from("films").update({ ...champs, updated_at: new Date().toISOString() }).eq("project_id", filmId).select("project_id");
  if (error || !data?.length) return { erreur: ERREUR };
  revalidatePath(`/films/${filmId}`);
  return { ok: true };
}

// Une partie de la timeline : texte, nombre de vidéos, place, refaire, retirer
export async function modifierPartie(
  filmId: string,
  partieId: string,
  p: { texte?: string; clips?: number } | { deplacer: -1 | 1 } | { refaire: "tout" | "image" } | { retirer: true },
): Promise<Retour> {
  const { supabase } = await requireProfile();
  const { data } = await supabase.from("film_parties").select("id, position, etat").eq("film_id", filmId).order("position");
  const liste = data ?? [];
  const i = liste.findIndex((x) => x.id === partieId);
  if (i < 0) return { erreur: "Partie introuvable." };
  const maj = (id: string, champs: Record<string, unknown>) => supabase.from("film_parties").update({ ...champs, updated_at: new Date().toISOString() }).eq("id", id).eq("film_id", filmId);
  const occupee = ["ecriture", "videos"].includes(liste[i].etat);
  if ("deplacer" in p) {
    const autre = liste[i + p.deplacer];
    if (!autre) return { ok: true };
    // Une partie déplacée ne suit plus la dernière image de sa voisine : elle repart de son image
    const [a, b] = await Promise.all([maj(partieId, { position: autre.position, suite: false }), maj(autre.id, { position: liste[i].position, suite: false })]);
    if (a.error || b.error) return { erreur: ERREUR };
  } else if (occupee) {
    return { erreur: "Cette partie est en cours : attendez sa fin, ou annulez ses vidéos dans sa page Clips." };
  } else if ("retirer" in p) {
    const { error } = await supabase.from("film_parties").delete().eq("id", partieId).eq("film_id", filmId);
    if (error) return { erreur: ERREUR };
  } else {
    const champs =
      "refaire" in p
        ? { etat: "prevue", essais: 0, erreur: "", projet_id: null, ...(p.refaire === "image" ? { image_path: null } : {}) }
        : {
            ...(p.texte?.trim() ? { texte: p.texte.trim().slice(0, 18000) } : {}),
            ...(p.clips ? { clips: Math.max(1, Math.min(12, Math.round(p.clips))) } : {}),
          };
    const { error } = await maj(partieId, champs);
    if (error) return { erreur: ERREUR };
  }
  revalidatePath(`/films/${filmId}`);
  return { ok: true };
}
