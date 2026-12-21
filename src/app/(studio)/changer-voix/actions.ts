"use server";

import { revalidatePath } from "next/cache";
import { PREFIXE_CHANGEMENT, estProfilVoix, nomProfil } from "@/lib/changeur-voix";
import { journaliser } from "@/lib/journal";
import { requireProfile } from "@/lib/session";
import { lancerChangementAge, lancerCreation, suivreCreations } from "@/lib/voix-serveur";

// Menu « Changeur de voix » : un enregistrement (fichier ou micro) redit avec une autre voix — un âge ou un genre
// (enfant, jeune, adulte, âgé), ou la voix d'une personne du studio. Chaque changement est rangé dans un petit projet
// (titre « Changeur de voix · … ») pour le retrouver, l'écouter, le télécharger ou le supprimer.

export type CibleVoix = { type: "profil"; profil: string; force: number } | { type: "voix"; voixId: string };

export async function lancerChangementVoix(projectId: string, p: { chemin: string; nom: string; cible: CibleVoix }) {
  const { supabase, profile } = await requireProfile();
  if (!p.chemin.startsWith(`${projectId}/voix/`) || p.chemin.includes("..")) return { erreur: "Fichier audio refusé." };
  const nom = p.nom.slice(0, 80) || "Voix changée";
  let r: { erreur: string | null; id?: string };
  if (p.cible.type === "profil") {
    if (!estProfilVoix(p.cible.profil)) return { erreur: "Choisissez la nouvelle voix." };
    const force = Math.min(1.5, Math.max(0.2, Number(p.cible.force) || 1));
    r = await lancerChangementAge(supabase, profile.id, projectId, { sourcePath: p.chemin, profil: p.cible.profil, force, nom: `${nom} → ${nomProfil(p.cible.profil)}` });
  } else {
    r = await lancerCreation(supabase, profile.id, projectId, { voixId: p.cible.voixId, texte: "", emotion: 0.5, nom, sourcePath: p.chemin });
  }
  if (r.erreur) return { erreur: r.erreur };
  await journaliser(supabase, profile.id, "voix", "projet", projectId, { changeur: p.cible.type === "profil" ? p.cible.profil : "voix" });
  revalidatePath("/changer-voix");
  return { ok: true as const };
}

// Où en sont les voix en cours (une par projet) : nombre encore en calcul
export async function suivreChangements(ids: string[]) {
  const { supabase } = await requireProfile();
  const restants = await Promise.all(ids.slice(0, 12).map((id) => suivreCreations(supabase, id).catch(() => 1)));
  return restants.reduce((a, b) => a + b, 0);
}

// Retire un changement de la liste : il va dans la corbeille des projets, d'où il peut être restauré
export async function supprimerChangement(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const { error } = await supabase
    .from("projects")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", projectId)
    .like("title", `${PREFIXE_CHANGEMENT}%`);
  if (error) return { erreur: "La voix n'a pas pu être supprimée." };
  await journaliser(supabase, profile.id, "corbeille", "projet", projectId, { changeur: true });
  revalidatePath("/changer-voix");
  return { ok: true as const };
}
