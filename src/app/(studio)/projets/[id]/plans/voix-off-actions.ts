"use server";

import { lireRepliques, texteDit } from "@/lib/repliques";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { finirCalage, finirTranscription, lancerWhisper, restaurerTableau } from "@/lib/calage-serveur";
import { journaliser } from "@/lib/journal";
import { requireProfile } from "@/lib/session";
import { finirLotDecoupage, lancerLotDecoupage } from "@/lib/voix-off";
import { lancerCreation, suivreCreations } from "@/lib/voix-serveur";
import { nomDuFichier, texteVoixOff } from "@/lib/voix-off-import";

// Découpe de la voix off en un morceau par plan (lip-sync). Le navigateur enchaîne les lots : lancer, suivre, lancer…
export async function lancerDecoupage(projectId: string, creationId: string, recaler: boolean, depuis: number) {
  const { supabase, profile } = await requireProfile();
  const r = await lancerLotDecoupage(supabase, projectId, { creationId, recaler, depuis: Math.max(0, Math.floor(depuis)) });
  if (!("erreur" in r) && depuis === 0)
    await journaliser(supabase, profile.id, "decoupage-voix", "projet", projectId, { voix_creation_id: creationId, recaler });
  return r;
}

export async function suivreDecoupage(projectId: string, creationId: string, jobId: string) {
  const { supabase } = await requireProfile();
  const r = await finirLotDecoupage(supabase, projectId, { creationId, jobId });
  if ("etat" in r && r.etat === "terminee") revalidatePath(`/projets/${projectId}`, "layout");
  return r;
}

// Voix off audio déjà finie, envoyée par le navigateur dans le stockage du projet : rangée comme une voix terminée
// (sans calcul RunPod ni coût), avec pour texte les répliques des plans. Elle se découpe et va au montage comme les autres.
export async function enregistrerVoixImportee(projectId: string, p: { chemin: string; nom: string; duree: number }) {
  const { supabase, profile } = await requireProfile();
  if (!p.chemin.startsWith(`${projectId}/voix/`) || p.chemin.includes("..")) return { erreur: "Fichier refusé." };
  const duree = Number(p.duree);
  if (!Number.isFinite(duree) || duree <= 0.2 || duree > 4 * 3600) return { erreur: "Durée de l'audio illisible." };
  const { data: plans } = await supabase.from("scenes").select("voiceover_text").eq("project_id", projectId).order("position");
  const ligne = {
    project_id: projectId,
    nom: nomDuFichier(p.nom),
    texte: texteVoixOff((plans ?? []).map((s) => s.voiceover_text)),
    status: "terminee",
    audio_path: p.chemin,
    duree_s: Math.round(duree * 100) / 100,
    cost_usd: 0,
    created_by: profile.id,
    finished_at: new Date().toISOString(),
  };
  // RLS : voix_creations n'accepte que les projets accessibles (can_access_project). Sans la migration 0019, la colonne
  // « source » manque : la voix est enregistrée sans elle.
  let { data, error } = await supabase.from("voix_creations").insert({ ...ligne, source: "importee" }).select("id").single();
  if (error && /source/.test(error.message)) ({ data, error } = await supabase.from("voix_creations").insert(ligne).select("id").single());
  if (error || !data) {
    await supabase.storage.from("medias").remove([p.chemin]);
    return { erreur: `Import impossible : ${error?.message ?? "inconnu"}` };
  }
  await journaliser(supabase, profile.id, "import-voix-off", "projet", projectId, { voix_creation_id: data.id, duree });
  revalidatePath(`/projets/${projectId}`, "layout");
  return { id: data.id as string };
}

// Calage des plans sur la voix off audio (lancé tout seul dès qu'une voix off est importée ou choisie)
export async function lancerCalage(projectId: string, creationId: string, langue?: string) {
  const { supabase, profile } = await requireProfile();
  const r = await lancerWhisper(supabase, projectId, creationId, "aligner", langue);
  if (!("erreur" in r)) await journaliser(supabase, profile.id, "calage-voix", "projet", projectId, { voix_creation_id: creationId });
  return r;
}

export async function suivreCalage(projectId: string, creationId: string, jobId: string) {
  const { supabase, profile } = await requireProfile();
  const r = await finirCalage(supabase, profile.id, projectId, creationId, jobId);
  if ("etat" in r && r.etat === "terminee") revalidatePath(`/projets/${projectId}`, "layout");
  return r;
}

// Revenir au tableau d'avant un calage (version gardée dans project_versions)
export async function revenirAuTableau(projectId: string, versionId: number) {
  const { supabase, profile } = await requireProfile();
  const r = await restaurerTableau(supabase, projectId, versionId);
  if (!r.erreur) await journaliser(supabase, profile.id, "restauration-tableau", "projet", projectId, { version: versionId });
  revalidatePath(`/projets/${projectId}`, "layout");
  redirect(`/projets/${projectId}/plans${r.erreur ? "?erreur=restauration" : "?tableau-restaure=1"}`);
}

// « Préparer le tableau depuis l'audio » : transcription horodatée en répliques de 5 s au plus, avec le ton
export async function lancerTranscription(projectId: string, creationId: string, langue?: string) {
  const { supabase } = await requireProfile();
  return lancerWhisper(supabase, projectId, creationId, "transcrire", langue);
}

export async function suivreTranscription(projectId: string, creationId: string, jobId: string) {
  const { supabase, profile } = await requireProfile();
  const r = await finirTranscription(supabase, profile.id, projectId, creationId, jobId);
  if ("etat" in r && r.etat === "terminee") revalidatePath(`/projets/${projectId}`, "layout");
  return r;
}

// Pas de voix off audio : la personne dit le texte écrit dans la page, une ligne par plan (ligne vide = plan muet).
// Une ligne changée remplace la réplique de son plan (le calage compare la voix au texte des plans). La voix est dite
// par le serveur voix (une ligne par plan, d'où une petite pause entre deux plans), puis la page la choisit : les plans
// sont calés dessus et la voix est découpée, comme une voix off importée.
export async function creerVoixDuScript(projectId: string, voixId: string, lignes: string[], emotion = 0.5) {
  const { supabase, profile } = await requireProfile();
  const [{ data: plans }, { data: voix }] = await Promise.all([
    supabase.from("scenes").select("id, voiceover_text").eq("project_id", projectId).order("position"),
    supabase.from("voix").select("nom").eq("id", voixId).maybeSingle(),
  ]);
  const liste = plans ?? [];
  if (lignes.length !== liste.length) return { erreur: `Il faut une ligne par plan : ${liste.length} plans, ${lignes.length} ligne(s).` };
  const propres = lignes.map((l) => String(l ?? "").replace(/\s+/g, " ").trim().slice(0, 2000));
  const texte = propres.filter(Boolean).join("\n");
  if (!texte) return { erreur: "Écrivez d'abord le texte à dire." };
  if (texte.length > 20000) return { erreur: "Le texte dépasse 20 000 caractères : créez la voix en plusieurs parties dans le studio voix." };
  // Répliques changées : enregistrées dans les plans avant la voix
  const changes = liste.filter((p, i) => String(p.voiceover_text ?? "").replace(/\s+/g, " ").trim() !== propres[i]);
  for (const p of changes) {
    const { error } = await supabase.from("scenes").update({ voiceover_text: propres[liste.indexOf(p)] }).eq("id", p.id).eq("project_id", projectId);
    if (error) return { erreur: `Texte du plan non enregistré : ${error.message}` };
  }
  const r = await lancerCreation(supabase, profile.id, projectId, {
    voixId,
    texte,
    emotion: Math.min(Math.max(Number(emotion) || 0.5, 0.25), 2),
    nom: `Voix off du texte${voix?.nom ? ` · ${voix.nom}` : ""}`,
  });
  if (!r.erreur) await journaliser(supabase, profile.id, "creation-voix", "projet", projectId, { source: "texte", plans_modifies: changes.length });
  if (changes.length) revalidatePath(`/projets/${projectId}`, "layout");
  return r;
}

// Où en est la voix créée depuis le script
export async function etatVoixDuScript(projectId: string, creationId: string) {
  const { supabase } = await requireProfile();
  await suivreCreations(supabase, projectId);
  const { data } = await supabase
    .from("voix_creations")
    .select("status, error, duree_s, runpod_job_id")
    .eq("id", creationId)
    .eq("project_id", projectId)
    .maybeSingle();
  if (!data) return { etat: "echouee" as const, erreur: "Voix introuvable." };
  if (data.status === "terminee") return { etat: "terminee" as const, duree: data.duree_s !== null ? Number(data.duree_s) : null };
  if (data.status === "echouee" || data.status === "annulee") return { etat: "echouee" as const, erreur: data.error ?? "La voix n'a pas pu être créée." };
  return { etat: "en_cours" as const, jobId: data.runpod_job_id as string | null };
}

// Étape 2 sans voix off audio : le texte écrit est dit par la voix choisie ; la voix obtenue est ensuite transcrite
// comme une voix off importée (répliques horodatées), et le tableau se prépare dessus.
// « voixParPersonne » : dialogue (« Narrateur : … », « Rova : … »), la voix de chaque personne ; le texte sans nom prend
// « voixId ». Titres, minutages et noms ne sont jamais lus (voir repliques.ts).
export async function creerVoixDuTexte(
  projectId: string,
  voixId: string,
  texte: string,
  emotion = 0.5,
  voixParPersonne: Record<string, string> = {},
) {
  const { supabase, profile } = await requireProfile();
  const repliques = lireRepliques(String(texte ?? ""));
  const propre = texteDit(repliques).replace(/[ \t]+/g, " ").trim();
  if (!propre) return { erreur: "Écrivez d'abord le texte à dire." };
  const voixDe = (l: string | null) => (l && voixParPersonne[l]) || voixId;
  const dialogue = new Set(repliques.map((r) => voixDe(r.locuteur))).size > 1;
  if (propre.length > 20000) return { erreur: "Le texte dépasse 20 000 caractères : créez la voix en plusieurs parties dans le studio voix." };
  const { data: voix } = await supabase.from("voix").select("nom").eq("id", voixId).maybeSingle();
  const r = await lancerCreation(supabase, profile.id, projectId, {
    voixId,
    texte: propre,
    emotion: Math.min(Math.max(Number(emotion) || 0.5, 0.25), 2),
    nom: dialogue ? `Dialogue du texte · ${new Set(repliques.map((r) => voixDe(r.locuteur))).size} voix` : `Voix off du texte${voix?.nom ? ` · ${voix.nom}` : ""}`,
    repliques: dialogue ? repliques.map((r) => ({ voixId: voixDe(r.locuteur), texte: r.texte })) : undefined,
  });
  if (!r.erreur) await journaliser(supabase, profile.id, "creation-voix", "projet", projectId, { source: "texte-etape-2" });
  return r;
}
