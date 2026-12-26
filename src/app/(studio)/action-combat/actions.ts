"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { type EtatCombat, type Remontage, etatCombat, nouvelEtatCombat, refaireCombat, remonterCombat, reprendreCombat } from "@/lib/combat-studio";
import { INTENSITES, MOTEURS_COMBAT, type MoteurCombat, PREFIXE_COMBAT, type ReglagesCombat, TITRE_BIBLIOTHEQUE, lireReglagesCombat } from "@/lib/combat-types";
import { COMBAT } from "@/lib/envoi";
import { SERVEURS_LOCAUX, jetonServeur, modeLocal, urlLocale } from "@/lib/gpu-local";
import { journaliser } from "@/lib/journal";
import { arreterEssais, marquerEnProduction } from "@/lib/production";
import { lancerMotsDeLaVoix, lireSortie } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";

const PAGE = "/action-combat";
const propre = (chemin: unknown, projetId: string, dossier: string): chemin is string => typeof chemin === "string" && chemin.startsWith(`${projetId}/${dossier}/`) && !chemin.includes("..");

// Une vidéo = un petit projet, un plan et un essai ; ses réglages et son avancement sont dans takes.controle.combat
async function demander(supabase: SupabaseClient, auteur: string, projectId: string, sceneId: string, combat: EtatCombat) {
  const g = combat.reglages;
  const { error } = await supabase.from("takes").insert({
    scene_id: sceneId, status: "en_cours", seed: g.seed, cost_usd: 0, moteur: "eco-720", resolution: g.resolution, created_by: auteur, video_muette: !g.bruitage && !g.son,
    runpod_job_id: COMBAT, controle: { resolution: g.resolution, duree: g.duree, combat },
  });
  if (error) {
    console.error(`Action & Combat : ${error.message}`);
    return "La vidéo n'a pas pu partir.";
  }
  await supabase.from("scenes").update({ status: "en_generation" }).eq("id", sceneId);
  await marquerEnProduction(supabase, projectId);
  return null;
}

// Ce que la page a envoyé, tel quel : le diagnostic le compare à ce que le serveur a gardé
const choixDeLaPage = (p: DemandeCombat) =>
  Object.fromEntries((["intensite", "vitesse", "duree", "fps", "resolution", "format", "moteur", "qualite", "seed", "camera", "categorie"] as const).flatMap((k) => (p[k] === undefined ? [] : [[k, String(p[k]).slice(0, 60)]])));

async function dernierEssai(supabase: SupabaseClient, projectId: string, statut?: string) {
  let requete = supabase.from("takes").select("status, scene_id, controle, scenes!takes_scene_id_fkey!inner(project_id)").eq("scenes.project_id", projectId);
  if (statut) requete = requete.eq("status", statut);
  const { data } = await requete.order("created_at", { ascending: false }).limit(1).maybeSingle();
  const etat = etatCombat(data?.controle);
  return data && etat ? { statut: data.status as string, sceneId: data.scene_id as string, etat } : null;
}

export type DemandeCombat = Partial<Record<keyof ReglagesCombat, unknown>> & {
  suite?: string; // vidéo continuée : la nouvelle part de sa dernière image
  personnagesBiblio?: string[]; // personnages de la bibliothèque
  gesteBiblio?: string; // vidéo de gestes de la bibliothèque
};

export async function lancerCombat(projectId: string, p: DemandeCombat) {
  const { supabase, profile } = await requireProfile();
  if (!modeLocal()) return { erreur: "Ce menu a besoin du serveur du PC." };
  // Même envoi rejoué après un refus du site : déjà parti, rien à refaire
  const { data: deja } = await supabase.from("scenes").select("id, takes!takes_scene_id_fkey(id)").eq("project_id", projectId).eq("position", 1).maybeSingle();
  if (deja && (deja.takes as unknown[]).length) return { ok: true as const };

  // Ce qui vient d'ailleurs est recopié dans ce projet : la vidéo reste entière même si l'original est supprimé
  const copier = async (de: string, vers: string) => {
    const { error } = await supabase.storage.from("medias").copy(de, vers);
    if (error && !/exist|duplicate/i.test(error.message)) throw new Error("Un fichier de la bibliothèque est introuvable.");
    return vers;
  };
  const demande: DemandeCombat = { ...p };
  try {
    if (typeof p.suite === "string") {
      const image = p.suite === projectId ? undefined : (await dernierEssai(supabase, p.suite, "terminee"))?.etat.clips.at(-1)?.image;
      if (!image) return { erreur: "La vidéo à continuer est introuvable, ou n'est pas finie." };
      demande.photo = await copier(image, `${projectId}/photos/suite.jpg`);
    }
    const ids = (Array.isArray(p.personnagesBiblio) ? p.personnagesBiblio : []).filter((x) => typeof x === "string").slice(0, 3);
    if (ids.length) {
      const { data } = await supabase.from("film_refs").select("id, nom, description, image_path").in("id", ids);
      const choisis = ids.flatMap((id) => data?.find((r) => r.id === id) ?? []);
      if (choisis.length < ids.length) return { erreur: "Un personnage de la bibliothèque est introuvable." };
      demande.personnages = await Promise.all(choisis.map(async (r, k) => ({ photo: await copier(r.image_path, `${projectId}/photos/personnage${k + 1}.jpg`), nom: r.nom, description: r.description })));
    }
    if (typeof p.gesteBiblio === "string") {
      const biblio = await projetBibliotheque(supabase, profile.id, false);
      if (!biblio || !propre(p.gesteBiblio, biblio, "mouvements")) return { erreur: "La vidéo de gestes est introuvable." };
      demande.reference = await copier(p.gesteBiblio, `${projectId}/mouvements/gestes.${p.gesteBiblio.split(".").pop()}`);
    }
  } catch (x) {
    return { erreur: x instanceof Error ? x.message : "Fichier introuvable." };
  }
  const g = lireReglagesCombat(demande, projectId);
  if (typeof g === "string") return { erreur: g };

  let sceneId = deja?.id as string | undefined;
  if (!sceneId) {
    const { data: plan, error } = await supabase
      .from("scenes")
      .insert({ project_id: projectId, position: 1, motion_prompt: g.demande || g.sequences.map((s) => s.demande).join(" "), image_path: g.photo ?? null, duration_s: 5, consent_confirmed: true })
      .select("id")
      .single();
    if (error || !plan) return { erreur: "La vidéo n'a pas pu être créée." };
    sceneId = plan.id as string;
  }
  const erreur = await demander(supabase, profile.id, projectId, sceneId, nouvelEtatCombat(g, choixDeLaPage(p)));
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { combat: true, categorie: g.categorie });
  revalidatePath(PAGE);
  return { ok: true as const };
}

// « Réessayer » : ce qui est déjà fait est gardé, seul ce qui manque est refait
export async function reessayerCombat(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const dernier = await dernierEssai(supabase, projectId);
  if (!dernier) return { erreur: "Cette vidéo ne peut pas être relancée." };
  if (dernier.statut === "en_cours") return { erreur: "Cette vidéo est déjà en cours." };
  const erreur = await demander(supabase, profile.id, projectId, dernier.sceneId, reprendreCombat(dernier.etat));
  if (erreur) return { erreur };
  revalidatePath(PAGE);
  return { ok: true as const };
}

export type RetoucheCombat = { type: "refaire"; clip: number; demande: string; moteur?: string } | ({ type: "remonter" } & Remontage);

// Une séquence refaite, ou le montage seul. L'ancienne version reste enregistrée.
export async function retoucherCombat(projectId: string, r: RetoucheCombat) {
  const { supabase, profile } = await requireProfile();
  if ((await dernierEssai(supabase, projectId))?.statut === "en_cours") return { erreur: "Une création est déjà en cours pour cette vidéo." };
  const fini = await dernierEssai(supabase, projectId, "terminee");
  if (!fini) return { erreur: "La vidéo doit être finie avant d'être retouchée." };
  const moteur = r.type === "refaire" && r.moteur && r.moteur !== "auto" && Object.hasOwn(MOTEURS_COMBAT, r.moteur) ? (r.moteur as MoteurCombat) : undefined;
  const suite =
    r.type === "refaire"
      ? refaireCombat(fini.etat, Math.trunc(Number(r.clip)), String(r.demande ?? "").trim().slice(0, 5000), Math.floor(Math.random() * 2_000_000_000), moteur)
      : remonterCombat(fini.etat, r, (g) => lireReglagesCombat(g, projectId));
  if (typeof suite === "string") return { erreur: suite };
  const erreur = await demander(supabase, profile.id, projectId, fini.sceneId, suite);
  if (erreur) return { erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { combat: true, retouche: r.type });
  revalidatePath(PAGE);
  return { ok: true as const };
}

export type TravailDiagnostic = { id: string; serveur: string; statut: string; recu: Record<string, unknown>; rendu: Record<string, unknown> | null; calcul_s: number | null };
export type DiagnosticCombat = {
  choix: Record<string, unknown> | null;
  reglages: Record<string, unknown>;
  sequences: { moteur: string; vitesse: number; rythme: number | null; travail: TravailDiagnostic | null }[];
  montage: TravailDiagnostic | null;
};

// Mode diagnostic : les valeurs de la page, celles gardées par le serveur, et ce que chaque moteur a vraiment reçu et rendu
export async function lireDiagnostic(projectId: string): Promise<DiagnosticCombat | { erreur: string }> {
  const { supabase } = await requireProfile();
  // Lu avec les droits de la personne : une vidéo qu'elle ne voit pas n'a pas de diagnostic
  const essai = (await dernierEssai(supabase, projectId, "terminee")) ?? (await dernierEssai(supabase, projectId));
  if (!essai) return { erreur: "Cette vidéo est introuvable." };
  const { choix, reglages, clips, montage } = essai.etat;
  const lire = async (id?: string): Promise<TravailDiagnostic | null> => {
    if (!id) return null;
    const r = await fetch(`${urlLocale()}/diagnostic/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${jetonServeur()}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    return r.status === 404 ? null : r.ok ? ((await r.json()) as TravailDiagnostic) : Promise.reject(new Error(String(r.status)));
  };
  try {
    const [m, ...travaux] = await Promise.all([montage, ...clips].map((t) => lire(t.calcul ?? t.job)));
    return {
      choix: choix ?? null, reglages: { ...reglages, intensite_nom: INTENSITES[reglages.intensite].nom }, montage: m,
      sequences: clips.map((c, k) => ({ moteur: MOTEURS_COMBAT[c.moteur].nom, vitesse: c.vitesse, rythme: c.rythme ?? null, travail: travaux[k] })),
    };
  } catch {
    return { erreur: "Le PC du studio ne répond pas." };
  }
}

export async function annulerCombat(projectId: string) {
  const { supabase, profile } = await requireProfile();
  const { arretes } = await arreterEssais(supabase, projectId);
  await journaliser(supabase, profile.id, "annulation-plan", "projet", projectId, { combat: true, videos: arretes });
  revalidatePath(PAGE);
  return { ok: true as const };
}

// La vidéo quitte la liste et va dans la corbeille des projets (arrêtée d'abord si elle est en cours)
export async function supprimerCombat(projectId: string) {
  const { supabase, profile } = await requireProfile();
  await arreterEssais(supabase, projectId);
  const { error } = await supabase.from("projects").update({ deleted_at: new Date().toISOString() }).eq("id", projectId).like("title", `${PREFIXE_COMBAT}%`);
  if (error) return { erreur: "La vidéo n'a pas pu être supprimée." };
  await journaliser(supabase, profile.id, "corbeille", "projet", projectId, { combat: true });
  revalidatePath(PAGE);
  return { ok: true as const };
}

// Bibliothèque : un projet de l'espace personnel garde les personnages (film_refs) et les vidéos de gestes (stockage)
async function projetBibliotheque(supabase: SupabaseClient, auteur: string, creer: boolean): Promise<string | null> {
  const { data } = await supabase.from("projects").select("id").eq("title", TITRE_BIBLIOTHEQUE).eq("created_by", auteur).is("deleted_at", null).order("created_at").limit(1).maybeSingle();
  if (data || !creer) return data?.id ?? null;
  const { data: espace } = await supabase.from("workspaces").select("id").eq("kind", "personnel").eq("owner_id", auteur).maybeSingle();
  if (!espace) return null;
  const { data: neuf } = await supabase.from("projects").insert({ title: TITRE_BIBLIOTHEQUE, workspace_id: espace.id, aspect_ratio: "16:9", categorie: "clip", created_by: auteur }).select("id").single();
  return neuf?.id ?? null;
}

export async function ouvrirBibliotheque() {
  const { supabase, profile } = await requireProfile();
  const id = await projetBibliotheque(supabase, profile.id, true);
  return id ? { id } : { erreur: "La bibliothèque n'a pas pu être créée." };
}

export type Bibliotheque = { personnages: { id: string; nom: string; description: string; url: string | null }[]; gestes: { chemin: string; nom: string; url: string | null }[] };

export async function lireBibliotheque(): Promise<Bibliotheque> {
  const { supabase, profile } = await requireProfile();
  const id = await projetBibliotheque(supabase, profile.id, false);
  if (!id) return { personnages: [], gestes: [] };
  const [{ data: refs }, { data: videos }] = await Promise.all([
    supabase.from("film_refs").select("id, nom, description, image_path").eq("project_id", id).eq("genre", "personnage").order("created_at"),
    supabase.storage.from("medias").list(`${id}/mouvements`, { limit: 200, sortBy: { column: "created_at", order: "asc" } }),
  ]);
  const gestes = (videos ?? []).filter((v) => v.id).map((v) => ({ chemin: `${id}/mouvements/${v.name}`, nom: v.name.replace(/^[0-9a-f]{8}-/, "").replace(/\.\w+$/, "").replaceAll("_", " ") }));
  const chemins = [...(refs ?? []).map((r) => r.image_path as string), ...gestes.map((x) => x.chemin)];
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 3 * 60 * 60) : { data: [] };
  const lien = new Map((liens ?? []).map((l) => [l.path, l.signedUrl]));
  return { personnages: (refs ?? []).map((r) => ({ id: r.id, nom: r.nom, description: r.description, url: lien.get(r.image_path) ?? null })), gestes: gestes.map((x) => ({ ...x, url: lien.get(x.chemin) ?? null })) };
}

export async function ajouterPersonnage(p: { photo: string; nom: string; description: string }) {
  const { supabase, profile } = await requireProfile();
  const id = await projetBibliotheque(supabase, profile.id, false);
  const nom = String(p.nom ?? "").trim().slice(0, 80);
  if (!id || !propre(p.photo, id, "photos")) return { erreur: "Photo refusée." };
  if (!nom) return { erreur: "Donnez un nom au personnage." };
  const { error } = await supabase.from("film_refs").insert({ project_id: id, nom, genre: "personnage", description: String(p.description ?? "").trim().slice(0, 500), image_path: p.photo, created_by: profile.id });
  if (error) return { erreur: "Le personnage n'a pas pu être enregistré." };
  revalidatePath(PAGE);
  return { ok: true as const };
}

export async function retirerDeLaBibliotheque(p: { personnage?: string; geste?: string }) {
  const { supabase, profile } = await requireProfile();
  const id = await projetBibliotheque(supabase, profile.id, false);
  if (!id) return { erreur: "Introuvable." };
  if (p.personnage) {
    const { data } = await supabase.from("film_refs").delete().eq("id", p.personnage).eq("project_id", id).select("image_path").maybeSingle();
    if (!data) return { erreur: "Ce personnage est introuvable." };
    await supabase.storage.from("medias").remove([data.image_path]);
  } else if (propre(p.geste, id, "mouvements")) await supabase.storage.from("medias").remove([p.geste]);
  else return { erreur: "Introuvable." };
  revalidatePath(PAGE);
  return { ok: true as const };
}

// Demande dite à voix haute : écrite par Whisper sur le PC. L'enregistrement est effacé ensuite.
export async function ecouterDemande(chemin: string, langue: string) {
  const { supabase, profile } = await requireProfile();
  const id = await projetBibliotheque(supabase, profile.id, false);
  if (!modeLocal() || !id || !propre(chemin, id, "voix")) return { erreur: "Enregistrement refusé." };
  const { data } = await supabase.storage.from("medias").createSignedUrl(chemin, 60 * 60);
  if (!data?.signedUrl) return { erreur: "Enregistrement introuvable." };
  try {
    return { job: await lancerMotsDeLaVoix({ projetId: id, sourceUrl: data.signedUrl, langue: ["mg", "fr", "en"].includes(langue) ? langue : "" }) };
  } catch {
    return { erreur: "Le PC ne répond pas. Réessayez dans un instant." };
  }
}

export async function lireDemande(job: string, chemin: string): Promise<{ texte: string } | { enCours: true } | { erreur: string }> {
  const { supabase, profile } = await requireProfile();
  const id = await projetBibliotheque(supabase, profile.id, false);
  if (!id || !propre(chemin, id, "voix")) return { erreur: "Enregistrement refusé." };
  const r = await lireSortie("voix", job, SERVEURS_LOCAUX.voix).catch(() => ({ etat: "en_cours" as const }));
  if (r.etat === "en_cours") return { enCours: true };
  await supabase.storage.from("medias").remove([chemin]);
  if (r.etat === "echouee") return { erreur: `L'enregistrement n'a pas été compris : ${r.erreur}` };
  const mots = Array.isArray(r.sortie.mots) ? (r.sortie.mots as Record<string, unknown>[]) : [];
  const texte = mots.map((m) => String(m.mot ?? m.word ?? m.texte ?? "").trim()).filter(Boolean).join(" ");
  return texte ? { texte } : { erreur: "Aucun mot entendu dans l'enregistrement." };
}
