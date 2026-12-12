"use server";

import { estTravail } from "@/lib/envoi";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { lireEtatFile } from "@/lib/file-attente";
import { journaliser } from "@/lib/journal";
import { MOUVEMENT_PAR_DEFAUT } from "@/lib/libelles";
import { segmentValide } from "@/lib/minutage";
import { type RepliqueAudio, verifierLignesAudio } from "@/lib/audio-d-abord";
import { type ChoixRapide, demanderEssais, marquerEnProduction, quiParle } from "@/lib/production";
import { demanderPhotos, garderLieu, propagerPhoto, suivrePhotos } from "@/lib/photos";
import { agrandirStockage, mettreAJourServeur } from "@/lib/runpod-admin";
import { type Moteur, type Resolution, endpointDuMoteur, endpointLipsync, endpointPhoto, estMoteur, estResolution, moteursDisponibles } from "@/lib/runpod";
import { risquesPlans } from "@/lib/risques";
import { VACE_PUIS_LIPSYNC } from "@/lib/source-lipsync";
import { requireProfile } from "@/lib/session";
import { type EtatServeur, surveiller } from "@/lib/surveillance";

// Les références du film se gèrent à l'étape 1 (Infos)
function versInfos(projectId: string, params = ""): never {
  revalidatePath(`/projets/${projectId}`, "layout");
  redirect(`/projets/${projectId}${params}`);
}

function retour(projectId: string, params = ""): never {
  revalidatePath(`/projets/${projectId}`, "layout");
  redirect(`/projets/${projectId}/plans${params}`);
}

// Les photos sont envoyées directement par le navigateur dans le stockage ;
// on vérifie seulement que le chemin reçu appartient bien à ce projet.
function cheminPhoto(projectId: string, valeur: FormDataEntryValue | string | null | undefined) {
  const chemin = String(valeur ?? "");
  return chemin.startsWith(`${projectId}/photos/`) && !chemin.includes("..") ? chemin : null;
}

// Champs de la fiche de tournage d'un plan, lus dans un formulaire
const CHAMPS_FICHE = ["cadrage", "angle", "lieu", "intention", "pose_debut", "pose_fin"] as const;
function fiche(formData: FormData) {
  return Object.fromEntries(CHAMPS_FICHE.map((c) => [c, String(formData.get(c) ?? "").trim().slice(0, 300)]));
}

type Supabase = Awaited<ReturnType<typeof requireProfile>>["supabase"];

async function prochainePosition(supabase: Supabase, projectId: string) {
  const { data: dernier } = await supabase
    .from("scenes")
    .select("position")
    .eq("project_id", projectId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (dernier?.position ?? 0) + 1;
}

export async function ajouterPlan(projectId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();

  const { data: scene, error } = await supabase
    .from("scenes")
    .insert({
      project_id: projectId,
      position: await prochainePosition(supabase, projectId),
      motion_prompt: String(formData.get("motion_prompt") ?? "").trim(),
      voiceover_text: String(formData.get("voiceover_text") ?? "").trim(),
      image_description: String(formData.get("image_description") ?? "").trim(),
      ...fiche(formData),
      consent_confirmed: formData.get("consent_confirmed") === "on",
      image_path: cheminPhoto(projectId, formData.get("image_path")),
    })
    .select("id")
    .single();
  if (error || !scene) retour(projectId, "?erreur=plan");

  await Promise.all([
    journaliser(supabase, profile.id, "ajout", "plan", scene.id, { project_id: projectId }),
    marquerEnProduction(supabase, projectId),
  ]);
  retour(projectId, `?ajoute=1#plan-${scene.id}`);
}

// Crée d'un coup un plan par scène du script, avec les photos dans l'ordre.
// Le script est gardé dans le projet, avec une copie dans l'historique s'il a changé.
export async function importerPlans(
  projectId: string,
  script: string,
  plans: { voix: string; mouvement: string; image_path: string | null }[],
  accord: boolean,
) {
  const { supabase, profile } = await requireProfile();
  if (plans.length === 0) retour(projectId, "?erreur=import-vide");

  const [debut, { data: projet }] = await Promise.all([
    prochainePosition(supabase, projectId),
    supabase.from("projects").select("scenario_text").eq("id", projectId).single(),
  ]);
  const { error } = await supabase.from("scenes").insert(
    plans.slice(0, 200).map((p, i) => ({
      project_id: projectId,
      position: debut + i,
      voiceover_text: p.voix.trim(),
      motion_prompt: p.mouvement.trim() || MOUVEMENT_PAR_DEFAUT,
      image_path: cheminPhoto(projectId, p.image_path),
      consent_confirmed: accord,
    })),
  );
  if (error) retour(projectId, "?erreur=import");

  await Promise.all([
    script.trim() && projet && projet.scenario_text !== script
      ? Promise.all([
          supabase.from("projects").update({ scenario_text: script }).eq("id", projectId),
          supabase
            .from("project_versions")
            .insert({ project_id: projectId, kind: "scenario", data: { scenario_text: script }, created_by: profile.id }),
        ])
      : null,
    journaliser(supabase, profile.id, "import", "plan", null, { project_id: projectId, nombre: plans.length }),
    marquerEnProduction(supabase, projectId),
  ]);
  retour(projectId, `?importe=${plans.length}`);
}

export async function modifierPlan(projectId: string, sceneId: string, formData: FormData) {
  const { supabase } = await requireProfile();
  const photo = cheminPhoto(projectId, formData.get("image_path"));

  const [{ error }] = await Promise.all([
    supabase
      .from("scenes")
      .update({
        motion_prompt: String(formData.get("motion_prompt") ?? "").trim(),
        voiceover_text: String(formData.get("voiceover_text") ?? "").trim(),
        image_description: String(formData.get("image_description") ?? "").trim(),
        ...fiche(formData),
        ...(formData.has("qui_parle") ? { qui_parle: quiParle(String(formData.get("qui_parle"))) } : {}),
        consent_confirmed: formData.get("consent_confirmed") === "on",
        ...(photo ? { image_path: photo } : {}),
      })
      .eq("id", sceneId)
      .eq("project_id", projectId),
    photo ? propagerPhoto(supabase, sceneId, photo) : null,
    // Photo envoyée à la main : décor du lieu s'il n'en a pas encore
    photo ? garderLieu(supabase, projectId, sceneId, photo).catch(() => undefined) : null,
    // Un plan refusé que l'on corrige redevient prêt à générer
    supabase.from("scenes").update({ status: "brouillon" }).eq("id", sceneId).eq("status", "refusee"),
  ]);
  if (error) retour(projectId, "?erreur=plan");
  retour(projectId, `?enregistre=1#plan-${sceneId}`);
}

// Photos de départ faites ailleurs (ChatGPT, ordinateur personnel…) : chaque photo envoyée devient celle de son plan
export async function attacherPhotos(projectId: string, photos: { sceneId: string; chemin: string }[], ancre = "") {
  const { supabase } = await requireProfile();
  const valides = photos
    .map((p) => ({ sceneId: p.sceneId, chemin: cheminPhoto(projectId, p.chemin) }))
    .filter((p): p is { sceneId: string; chemin: string } => Boolean(p.chemin));
  if (valides.length === 0) retour(projectId, "?erreur=photos-importees");
  const resultats = await Promise.all(
    valides.map((p) =>
      supabase.from("scenes").update({ image_path: p.chemin }).eq("id", p.sceneId).eq("project_id", projectId),
    ),
  );
  if (resultats.some((r) => r.error)) retour(projectId, "?erreur=photos-importees");
  await Promise.all(valides.map((p) => propagerPhoto(supabase, p.sceneId, p.chemin)));
  // Comme une photo créée ici : la première photo importée d'un lieu sans référence devient son décor (sinon l'avertissement
  // « pas de photo de référence » restait affiché sur chaque projet aux photos importées). Une à une : pas de doublon.
  for (const p of valides) await garderLieu(supabase, projectId, p.sceneId, p.chemin).catch(() => undefined);
  // Ancre seulement de la forme « #plan-… » (une photo remplacée à la main : on revient sur son plan)
  retour(projectId, `?photos-importees=${valides.length}&ouvert=1${/^#plan-[0-9a-f-]+$/.test(ancre) ? ancre : ""}`);
}

export async function supprimerPlan(projectId: string, sceneId: string) {
  const { supabase, profile } = await requireProfile();
  await Promise.all([
    supabase.from("scenes").delete().eq("id", sceneId).eq("project_id", projectId),
    journaliser(supabase, profile.id, "suppression", "plan", sceneId, { project_id: projectId }),
  ]);
  retour(projectId, "?supprime=1&ouvert=1");
}

export async function supprimerPlans(projectId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();
  const ids = formData.getAll("plans").map(String).filter(Boolean);
  if (ids.length === 0) retour(projectId, "?ouvert=1");
  await Promise.all([
    supabase.from("scenes").delete().in("id", ids).eq("project_id", projectId),
    journaliser(supabase, profile.id, "suppression", "plan", null, { project_id: projectId, nombre: ids.length }),
  ]);
  retour(projectId, `?supprime=${ids.length}&ouvert=1`);
}

export async function deplacerPlan(projectId: string, sceneId: string, sens: -1 | 1) {
  const { supabase } = await requireProfile();
  const { data: scenes } = await supabase
    .from("scenes")
    .select("id, position")
    .eq("project_id", projectId)
    .order("position");
  const liste = scenes ?? [];
  const i = liste.findIndex((s) => s.id === sceneId);
  const voisin = liste[i + sens];
  if (i < 0 || !voisin) retour(projectId);

  // Échange en trois temps, car deux plans ne peuvent pas avoir la même place
  const a = liste[i];
  await supabase.from("scenes").update({ position: -1 }).eq("id", a.id);
  await supabase.from("scenes").update({ position: a.position }).eq("id", voisin.id);
  await supabase.from("scenes").update({ position: voisin.position }).eq("id", a.id);
  retour(projectId, `?ouvert=1#plan-${sceneId}`);
}

// Envoie à la génération les plans cochés (ou tous les plans prêts si « tous » est demandé)
export async function envoyerALaGeneration(projectId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();
  const tous = formData.get("tous") === "1";
  const choisis = new Set(formData.getAll("plans").map(String));
  const demande = formData.get("moteur");
  const disponibles = await moteursDisponibles();
  // « Visage fidèle puis lip-sync » : un clip VACE par plan (visage, tenue, décor, gestes), puis le lip-sync le double
  const enDeuxTemps = demande === VACE_PUIS_LIPSYNC && disponibles.includes("fidele-480") && disponibles.includes("lipsync");
  const voulu = demande === VACE_PUIS_LIPSYNC ? "lipsync" : demande;
  const premier = estMoteur(voulu) && disponibles.includes(voulu) ? voulu : disponibles[0];
  // Résolution et durée choisies dans la barre d'envoi, pour tous les plans envoyés (voir ChoixRapide)
  const resolution = estResolution(formData.get("resolution")) ? (formData.get("resolution") as Resolution) : undefined;
  const dureeVoulue = [5, 8, 10].includes(Number(formData.get("duree"))) ? Number(formData.get("duree")) : undefined;
  // Moteur économique : la résolution choisie décide du serveur (480p, ou 720p, agrandi en 1080p)
  const moteur: Moteur =
    resolution && (premier === "eco-480" || premier === "eco-720")
      ? resolution === "480p" || !disponibles.includes("eco-720")
        ? "eco-480"
        : "eco-720"
      : premier;
  const choix: ChoixRapide = {
    ...(resolution ? { resolution } : {}),
    ...(resolution === "1080p" && moteur === "eco-720" ? { finale: "1080p" as const } : {}),
    ...(dureeVoulue ? { duree: dureeVoulue } : {}),
  };
  if (moteur !== "qualite" && (await lireEtatFile(supabase, projectId)).serveurArrete) retour(projectId, "?erreur=serveur-arrete");
  for (const m of enDeuxTemps ? (["fidele-480", "lipsync"] as const) : [moteur]) {
    const serveur = await endpointDuMoteur(m);
    if (serveur) await mettreAJourServeur(supabase, serveur, m).catch(() => undefined);
  }

  const { data: scenes } = await supabase
    .from("scenes")
    .select("id, motion_prompt, image_path, consent_confirmed, duration_s, status, takes!takes_scene_id_fkey(status, moteur)")
    .eq("project_id", projectId)
    .order("position");

  const aLancer = (scenes ?? []).filter((s) => {
    const essais = s.takes as { status: string; moteur: string }[];
    // Un clip en calcul bloque un nouvel envoi, sauf pour ajouter le lip-sync à un clip VACE en cours : le lip-sync attend
    // ce clip puis le double (oubli de « puis lip-sync » à l'envoi : pas besoin d'attendre la fin pour le rattraper)
    const ajoutLipsync = moteur === "lipsync" && !enDeuxTemps;
    if (essais.some((t) => t.status === "en_cours" && !(ajoutLipsync && t.moteur === "fidele-480"))) return false;
    // « Tous » : seulement les plans prêts qui n'ont encore aucune vidéo réussie (en lip-sync : aucune vidéo lip-sync,
    // « Générer toutes les scènes en lip-sync » refait aussi les plans déjà générés par un autre moteur)
    // Un plan sans photo, sans mouvement ou sans accord ne peut pas partir
    if (!s.image_path || !s.motion_prompt || !s.consent_confirmed) return false;
    const reussi = (t: { status: string; moteur: string }) => t.status === "terminee" && (moteur !== "lipsync" || t.moteur === "lipsync");
    // « Visage fidèle puis lip-sync » refait tous les plans prêts : c'est une nouvelle version de tout le film
    return tous ? enDeuxTemps || !essais.some(reussi) : choisis.has(s.id);
  });
  if (aLancer.length === 0) retour(projectId, "?erreur=selection-vide");
  // « Visage fidèle puis lip-sync » sans aucun morceau de voix off : seuls les clips VACE partaient, sans prévenir
  if (demande === VACE_PUIS_LIPSYNC) {
    const { data: morceaux } = await supabase
      .from("voice_clips")
      .select("scene_id")
      .in("scene_id", aLancer.map((s) => s.id))
      .neq("audio_path", "")
      .not("audio_path", "is", null)
      .not("duration_s", "is", null);
    if (!morceaux?.length) retour(projectId, "?erreur=sans-voix-off#voix-off");
  }

  // Les essais sont inscrits dans la file ; la page Clips les envoie quelques-uns à la fois (limite d'appels de
  // Cloudflare) et RunPod les traite en parallèle
  // En deux temps : les clips VACE d'abord ; les lip-sync attendent qu'ils soient tous finis (voir production.ts)
  // Durée imposée : elle devient celle des plans envoyés (montage, frise), comme si on l'avait changée plan par plan
  if (dureeVoulue) await supabase.from("scenes").update({ duration_s: dureeVoulue }).in("id", aLancer.map((s) => s.id));
  const vace = enDeuxTemps ? await demanderEssais(supabase, profile.id, projectId, aLancer, "fidele-480", choix) : null;
  if (vace && vace.inscrits === 0) retour(projectId, `?erreur=${vace.erreur ?? "essai"}`);
  const { inscrits, erreur } = await demanderEssais(supabase, profile.id, projectId, aLancer, moteur, choix);

  revalidatePath(`/projets/${projectId}`, "layout");
  if (inscrits === 0) retour(projectId, `?erreur=${erreur ?? "essai"}`);
  redirect(`/projets/${projectId}/clips?lances=${inscrits}`);
}

export async function restaurerScript(projectId: string, versionId: number) {
  const { supabase } = await requireProfile();
  const { data: version } = await supabase
    .from("project_versions")
    .select("data")
    .eq("id", versionId)
    .eq("project_id", projectId)
    .single();
  if (!version) retour(projectId);
  const texte = String((version.data as { scenario_text?: string }).scenario_text ?? "");
  await supabase.from("projects").update({ scenario_text: texte }).eq("id", projectId);
  retour(projectId, "?script-restaure=1#script");
}

// --- Références du film et photos de départ (Qwen-Image-Edit sur notre serveur) ---

export async function ajouterReference(projectId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();
  const nom = String(formData.get("nom") ?? "").trim();
  const image = cheminPhoto(projectId, formData.get("image_path"));
  if (!nom || !image) versInfos(projectId, "?erreur=reference#references");
  const genre = String(formData.get("genre") ?? "personnage");
  const { error } = await supabase.from("film_refs").insert({
    project_id: projectId,
    nom: nom.slice(0, 60),
    genre: ["personnage", "lieu", "produit", "objet", "style"].includes(genre) ? genre : "personnage",
    description: String(formData.get("description") ?? "").trim().slice(0, 300),
    image_path: image,
    created_by: profile.id,
  });
  const ancre = genre === "produit" ? "#produit" : "#references";
  if (error) versInfos(projectId, `?erreur=reference${ancre}`);
  versInfos(projectId, `?reference=1${ancre}`);
}

// Une photo de plan réussie devient la référence de son lieu : les photos suivantes gardent le même décor
export async function garderDecor(projectId: string, sceneId: string) {
  const { supabase, profile } = await requireProfile();
  const { data: plan } = await supabase
    .from("scenes")
    .select("lieu, image_path")
    .eq("id", sceneId)
    .eq("project_id", projectId)
    .single();
  if (!plan?.lieu?.trim() || !plan.image_path) retour(projectId, `?erreur=decor#plan-${sceneId}`);
  await supabase.from("film_refs").insert({
    project_id: projectId,
    nom: plan.lieu.trim().slice(0, 60),
    genre: "lieu",
    description: "décor seulement : garder la pièce, les meubles et la lumière, ignorer la personne de cette photo",
    image_path: plan.image_path,
    created_by: profile.id,
  });
  retour(projectId, `?decor=1#plan-${sceneId}`);
}

export async function supprimerReference(projectId: string, refId: string) {
  const { supabase } = await requireProfile();
  await supabase.from("film_refs").delete().eq("id", refId).eq("project_id", projectId);
  versInfos(projectId, "#references");
}

export async function creerPhotos(projectId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();
  const serveur = await endpointPhoto();
  if (!serveur) retour(projectId, "?erreur=sans-serveur");
  if ((await lireEtatFile(supabase, projectId)).serveurArrete) retour(projectId, "?erreur=serveur-arrete");
  // Ancien fonctionnement avec disque : il doit tenir les deux modèles. Le serveur doit avoir la dernière image.
  await Promise.all([
    agrandirStockage().catch(() => undefined),
    mettreAJourServeur(supabase, serveur).catch(() => undefined),
  ]);
  const choisis = new Set(formData.getAll("plans").map(String));

  const [{ data: projet }, { data: scenes }, { data: refs }] = await Promise.all([
    // Toutes les colonnes : la catégorie et le plan continu sont lus si la migration 0016 est passée
    supabase.from("projects").select("*").eq("id", projectId).single(),
    supabase
      .from("scenes")
      .select("*, photos(status)")
      .eq("project_id", projectId)
      .order("position"),
    // La première référence ajoutée pour un nom (la photo maîtresse) passe toujours en premier
    supabase
      .from("film_refs")
      .select("id, nom, genre, description, image_path")
      .eq("project_id", projectId)
      .order("created_at"),
  ]);
  if (!projet) retour(projectId, "?erreur=photo");
  const tous = scenes ?? [];
  const aLancer = tous
    .map((s, i) => ({ ...s, numero: i + 1 }))
    // Prise unique : seule la première ligne a une photo, les suivantes partent de la dernière image d'avant
    .filter(
      (s, i) =>
        choisis.has(s.id) &&
        i === 0 &&
        s.image_description.trim() &&
        !(s.photos as { status: string }[]).some((p) => p.status === "en_cours"),
    );
  if (aLancer.length === 0) retour(projectId, "?erreur=selection-vide");

  // Les photos sont inscrites dans la file ; la page les envoie quelques-unes à la fois à chaque actualisation
  // (voir suivrePhotos), car Cloudflare limite le nombre d'appels par requête. Le serveur les enchaîne sans recharger le modèle.
  const { inscrites, sansReference, erreur } = await demanderPhotos(supabase, profile.id, aLancer, refs ?? []);
  if (inscrites > 0) await journaliser(supabase, profile.id, "photos", "projet", projectId, { nombre: inscrites });
  const code = erreur ?? (inscrites === 0 ? "sans-reference" : null);
  retour(
    projectId,
    `?photos=${inscrites}${sansReference ? `&sansref=${sansReference}` : ""}${code ? `&erreur=${code}` : ""}&ouvert=1`,
  );
}

// « Re-générer » : une nouvelle photo pour un seul plan, avec ce qui n'allait pas et ce que l'on veut à la place.
// Les remarques sont ajoutées au prompt ; une nouvelle graine donne aussi une autre image.
export async function regenererPhoto(projectId: string, sceneId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();
  const ancre = `#plan-${sceneId}`;
  const serveur = await endpointPhoto();
  if (!serveur) retour(projectId, `?erreur=sans-serveur${ancre}`);
  if ((await lireEtatFile(supabase, projectId)).serveurArrete) retour(projectId, `?erreur=serveur-arrete${ancre}`);
  const remarques = {
    a_eviter: String(formData.get("a_eviter") ?? "").trim().slice(0, 600),
    voulu: String(formData.get("voulu") ?? "").trim().slice(0, 600),
  };
  if (!remarques.a_eviter && !remarques.voulu) retour(projectId, `?erreur=sans-remarque&plan=${sceneId}&ouvert=1${ancre}`);
  await mettreAJourServeur(supabase, serveur).catch(() => undefined);

  const [{ data: plan }, { data: refs }] = await Promise.all([
    supabase
      .from("scenes")
      .select("id, image_description, lieu, photos(status)")
      .eq("id", sceneId)
      .eq("project_id", projectId)
      .single(),
    supabase.from("film_refs").select("id, nom, genre, description, image_path").eq("project_id", projectId).order("created_at"),
  ]);
  if (!plan?.image_description.trim()) retour(projectId, `?erreur=photo&ouvert=1${ancre}`);
  if ((plan.photos as { status: string }[]).some((p) => p.status === "en_cours")) retour(projectId, `?ouvert=1${ancre}`);

  const { inscrites, erreur } = await demanderPhotos(supabase, profile.id, [plan], refs ?? [], remarques);
  if (inscrites > 0) await journaliser(supabase, profile.id, "photos", "projet", projectId, { nombre: 1, regeneree: true });
  const code = erreur ?? (inscrites === 0 ? "sans-reference" : null);
  retour(projectId, `?photos=${inscrites}${code ? `&erreur=${code}` : ""}&ouvert=1${ancre}`);
}

// Appelée toutes les 10 s par la page tant que des photos sont en cours ; renvoie le nombre restant
export async function actualiserPhotos(projectId: string): Promise<{ restants: number; serveur: EtatServeur | null }> {
  const { supabase } = await requireProfile();
  const [{ data }, etat] = await Promise.all([
    supabase
      .from("photos")
      .select("id, scene_id, runpod_job_id, created_at, scenes!inner(project_id)")
      .eq("status", "en_cours")
      .eq("scenes.project_id", projectId),
    lireEtatFile(supabase, projectId),
  ]);
  const enCours = data ?? [];
  if (enCours.length === 0) return { restants: 0, serveur: null };
  await suivrePhotos(supabase, projectId, enCours, true, etat);
  const parties = enCours.filter((p): p is typeof p & { runpod_job_id: string } => estTravail(p.runpod_job_id));
  const [serveur, { count }] = await Promise.all([
    surveiller(supabase, projectId, "photo", etat.serveurPhoto, etat, parties),
    supabase
      .from("photos")
      .select("id, scenes!inner(project_id)", { count: "exact", head: true })
      .eq("status", "en_cours")
      .eq("scenes.project_id", projectId),
  ]);
  return { restants: count ?? 0, serveur };
}

export type LigneTableau = {
  numero?: number | null;
  voix: string;
  mouvement: string;
  description: string;
  cadrage: string;
  angle: string;
  lieu: string;
  intention: string;
  pose_debut: string;
  pose_fin: string;
  duree: number | null;
  plan_continu?: number | null;
  // Plusieurs personnes sur la photo : celle qui parle (migration 0022)
  qui_parle?: "gauche" | "droite" | null;
  // Minutage du plan dans la voix off (secondes), pour la découpe du lip-sync
  debut?: number | null;
  fin?: number | null;
};

// Import d'un tableau de scènes (CSV, par exemple le tableau maître d'un projet préparé ailleurs) : un plan par ligne
// « audio » : flux audio d'abord. Numéro, début, fin, durée et voix de chaque ligne sont vérifiés contre les répliques de
// la voix off audio (dernière transcription du projet) et remis à leur valeur audio : le tableau naît calé sur l'audio.
export async function importerTableau(projectId: string, lignesFichier: LigneTableau[], accord: boolean, audio = false) {
  const { supabase, profile } = await requireProfile();
  if (lignesFichier.length === 0) retour(projectId, "?erreur=import-vide");
  let lignes = lignesFichier;
  let transcription: { voix_creation_id?: string; repliques: RepliqueAudio[] } | null = null;
  let corrections: string[] = [];
  if (audio) {
    const { data: versions } = await supabase
      .from("project_versions")
      .select("data")
      .eq("project_id", projectId)
      .eq("kind", "scenario")
      .order("created_at", { ascending: false })
      .limit(10);
    transcription =
      (versions ?? []).map((v) => (v.data as { transcription?: typeof transcription }).transcription).find((t) => t?.repliques?.length) ?? null;
    if (!transcription) retour(projectId, "?erreur=import-audio&detail=" + encodeURIComponent("Aucune transcription de la voix off audio : préparez-la d'abord."));
    const v = verifierLignesAudio(lignesFichier, transcription.repliques);
    if ("erreur" in v) retour(projectId, "?erreur=import-audio&detail=" + encodeURIComponent(v.erreur));
    lignes = v.lignes;
    corrections = v.corrections;
  }
  // Dernier plan du projet. Les numéros de plan continu du fichier repartent de 1 : ils sont décalés après le sien,
  // pour que le premier nouveau plan ne prolonge pas le dernier ancien (toutes les colonnes : 0016 peut manquer)
  const { data: dernier } = await supabase
    .from("scenes")
    .select("*")
    .eq("project_id", projectId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  const debut = (dernier?.position ?? 0) + 1;
  const decalage = Number(dernier?.plan_continu) || 0;
  const court = (t: string, n = 300) => String(t ?? "").trim().slice(0, n);
  const avecPlan = lignes.some((l) => l.plan_continu);
  const lignesBase = lignes.slice(0, 300).map((l, i) => ({
    project_id: projectId,
    position: debut + i,
    voiceover_text: court(l.voix, 2000),
    // Pas de mouvement passe-partout : chaque plan devra recevoir le sien (leçon du Projet Mama)
    motion_prompt: court(l.mouvement, 2000),
    image_description: court(l.description, 2000),
    cadrage: court(l.cadrage),
    angle: court(l.angle),
    lieu: court(l.lieu),
    intention: court(l.intention),
    pose_debut: court(l.pose_debut),
    pose_fin: court(l.pose_fin),
    // Audio d'abord : la durée réelle de la réplique (souvent avec des décimales, parfois moins de 2 s)
    duration_s: audio && l.duree ? Math.max(0.3, Math.round(l.duree * 100) / 100) : l.duree && l.duree >= 2 && l.duree <= 10 ? l.duree : 5,
    consent_confirmed: accord,
  }));
  let { data: crees, error } = await supabase
    .from("scenes")
    .insert(
      avecPlan
        ? lignesBase.map((b, i) => ({ ...b, plan_continu: lignes[i].plan_continu ? lignes[i].plan_continu! + decalage : null }))
        : lignesBase,
    )
    .select("id, position");
  // Base sans la migration 0016 : les plans sont créés sans regroupement
  if (error && avecPlan && /plan_continu/.test(error.message))
    ({ data: crees, error } = await supabase.from("scenes").insert(lignesBase).select("id, position"));
  // Qui parle (photo à plusieurs personnes) : noté après coup, sans bloquer l'import si la migration 0022 manque
  if (!error && lignes.some((l) => l.qui_parle))
    await Promise.all(
      (crees ?? [])
        .filter((c) => lignes[c.position - debut]?.qui_parle)
        .map((c) => supabase.from("scenes").update({ qui_parle: lignes[c.position - debut].qui_parle }).eq("id", c.id)),
    );
  if (error) retour(projectId, "?erreur=import");
  // Minutage « debut » / « fin » du tableau : gardé dans un morceau de voix off encore à découper (fichier vide), pour que
  // « Découper la voix off » coupe exactement là où le tableau le dit
  const minutes = (crees ?? []).flatMap((c) => {
    const l = lignes[c.position - debut];
    return l && segmentValide(l.debut ?? null, l.fin ?? null)
      ? [
          {
            scene_id: c.id,
            source: "ia",
            audio_path: "",
            debut_s: l.debut,
            fin_s: l.fin,
            texte: court(l.voix, 2000),
            // Audio d'abord : minutage lu dans cette voix off, la seule source (le plan est « calé sur l'audio »)
            ...(transcription?.voix_creation_id ? { voix_creation_id: transcription.voix_creation_id } : {}),
          },
        ]
      : [];
  });
  if (minutes.length > 0) await supabase.from("voice_clips").insert(minutes);
  await Promise.all([
    journaliser(supabase, profile.id, "import", "plan", null, {
      project_id: projectId,
      nombre: lignes.length,
      source: audio ? "tableau-audio" : "tableau",
      corrections: corrections.length,
    }),
    marquerEnProduction(supabase, projectId),
  ]);
  retour(projectId, `?importe=${Math.min(lignes.length, 300)}${corrections.length ? `&corrige-audio=${corrections.length}` : ""}`);
}


export type LigneCorrection = {
  numero: number;
  photoARefaire: boolean;
  duree: number | null;
  intention: string;
  cadrage: string;
  angle: string;
  lieu: string;
  pose_debut: string;
  pose_fin: string;
  description: string;
  mouvement: string;
};

// Tableau corrigé rendu par la vérification (ChatGPT, Claude…) : met à jour les plans existants, repérés par leur
// numéro dans l'ordre du tableau. Les répliques ne sont jamais modifiées ; une cellule vide garde la valeur actuelle.
export async function corrigerPlans(projectId: string, lignes: LigneCorrection[]) {
  const { supabase, profile } = await requireProfile();
  const { data: lues } = await supabase.from("scenes").select("*").eq("project_id", projectId).order("position");
  if (!lues?.length) retour(projectId, "?erreur=correction");
  const scenes = lues;
  // Plans calés sur la voix off audio : leur durée vient de l'audio, jamais du tableau réimporté
  const { data: cales } = await supabase
    .from("voice_clips")
    .select("scene_id")
    .in("scene_id", scenes.map((s) => s.id))
    .not("voix_creation_id", "is", null)
    .not("debut_s", "is", null);
  const caleAudio = new Set((cales ?? []).map((c) => c.scene_id));

  const court = (t: string, n = 300) => String(t ?? "").trim().slice(0, n);
  const changements: { id: string; maj: Record<string, string | number> }[] = [];
  const photos: number[] = [];
  for (const l of lignes) {
    const s = scenes[l.numero - 1];
    if (!s) continue;
    const proposes: Record<string, string | number> = {
      intention: court(l.intention),
      cadrage: court(l.cadrage),
      angle: court(l.angle),
      lieu: court(l.lieu),
      pose_debut: court(l.pose_debut),
      pose_fin: court(l.pose_fin),
      image_description: court(l.description, 2000),
      motion_prompt: court(l.mouvement, 2000),
    };
    if (l.duree && l.duree >= 2 && l.duree <= 10 && !caleAudio.has(s.id)) proposes.duration_s = l.duree;
    const maj = Object.fromEntries(
      Object.entries(proposes).filter(([k, v]) => v !== "" && v !== (s as Record<string, unknown>)[k]),
    );
    if (Object.keys(maj).length) changements.push({ id: s.id, maj });
    if (l.photoARefaire && s.image_path) photos.push(l.numero);
  }
  // Un seul appel pour tous les plans (Cloudflare limite le nombre d'appels par requête)
  if (changements.length) {
    const parId = new Map(scenes.map((s) => [s.id, s]));
    const { error } = await supabase.from("scenes").upsert(
      changements.map((c) => {
        const { updated_at: _, ...s } = parId.get(c.id)!;
        void _;
        return { ...s, ...c.maj };
      }),
    );
    if (error) retour(projectId, "?erreur=correction");
  }
  await journaliser(supabase, profile.id, "correction", "plan", null, { project_id: projectId, nombre: changements.length });
  retour(projectId, `?corriges=${changements.length}${photos.length ? `&refaire=${photos.join(",")}` : ""}`);
}

// « Plans à risque » : applique la correction proposée de prompt_video aux plans cochés (un seul appel : la place des plans
// ne change pas, l'unicité de la place est vérifiée à la fin de la transaction)
export async function appliquerCorrectionsRisques(projectId: string, formData: FormData) {
  const { supabase, profile } = await requireProfile();
  const choisis = new Set(formData.getAll("risques").map(String));
  const [{ data }, lipsync] = await Promise.all([
    supabase
      .from("scenes")
      .select("id, project_id, position, motion_prompt, cadrage, pose_debut, pose_fin, intention, lieu")
      .eq("project_id", projectId)
      .order("position"),
    endpointLipsync(),
  ]);
  const plans = data ?? [];
  const corrections = risquesPlans(plans, Boolean(lipsync)).filter((r) => r.correction && choisis.has(r.id));
  if (corrections.length === 0) retour(projectId, "?corrige=0#risques");
  const parId = new Map(plans.map((p) => [p.id, p]));
  const { error } = await supabase.from("scenes").upsert(
    corrections.map((r) => {
      const p = parId.get(r.id)!;
      return { id: p.id, project_id: p.project_id, position: p.position, motion_prompt: r.correction! };
    }),
  );
  if (error) retour(projectId, "?erreur=correction-risques#risques");
  await journaliser(supabase, profile.id, "correction-risques", "projet", projectId, { nombre: corrections.length });
  retour(projectId, `?corrige=${corrections.length}#risques`);
}
