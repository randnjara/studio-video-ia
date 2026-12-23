"use server";

import { noterEvenementServeur } from "@/lib/travaux";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  CLE_ARRET_SERVEUR,
  VALEUR_PAUSE,
  clePause,
  clePausePlans,
  lireArretServeur,
  lireEtatFile,
  lirePausePlans,
  valeurReprise,
} from "@/lib/file-attente";
import { journaliser } from "@/lib/journal";
import { arreterPhotos } from "@/lib/photos";
import { arreterEssais, reprendreLotArrete, serveurDuMoteur } from "@/lib/production";
import { arreterServeurs, redemarrerServeurs } from "@/lib/runpod-admin";
import { requireProfile } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";

// Boutons du bandeau de génération (onglets Plans et Clips) : pause, reprise, arrêt du lot et du serveur RunPod.
export type Onglet = "plans" | "clips";

function retour(projectId: string, onglet: Onglet, params: string): never {
  revalidatePath(`/projets/${projectId}`, "layout");
  redirect(`/projets/${projectId}/${onglet === "plans" ? "plans" : "clips"}?${params}`);
}

// La pause est rangée dans les réglages (modifiables par le responsable seul) : on vérifie d'abord que la personne
// a accès au projet, puis on l'écrit avec la clé secrète
async function ecrirePause(projectId: string, valeur: string) {
  const { supabase, profile } = await requireProfile();
  const { data: projet } = await supabase.from("projects").select("id").eq("id", projectId).maybeSingle();
  if (!projet) redirect("/");
  await createAdminClient()
    .from("reglages")
    .upsert({ cle: clePause(projectId), valeur, updated_at: new Date().toISOString() });
  return { supabase, profile };
}

export async function mettreEnPause(projectId: string, onglet: Onglet) {
  const { supabase, profile } = await ecrirePause(projectId, VALEUR_PAUSE);
  await journaliser(supabase, profile.id, "pause", "projet", projectId);
  retour(projectId, onglet, "file=pause");
}

export async function reprendre(projectId: string, onglet: Onglet) {
  const { supabase, profile } = await ecrirePause(projectId, valeurReprise());
  await journaliser(supabase, profile.id, "reprise", "projet", projectId);
  retour(projectId, onglet, "file=reprise");
}

// Annule tout ce qui n'est pas terminé (photos et vidéos du projet). La pause est levée pour le prochain lot.
export async function arreterLot(projectId: string, onglet: Onglet) {
  const { supabase, profile } = await requireProfile();
  const [videos, photos] = await Promise.all([arreterEssais(supabase, projectId), arreterPhotos(supabase, projectId)]);
  const restants = videos.restants + photos.restants;
  if (restants === 0) await ecrirePause(projectId, valeurReprise());
  await journaliser(supabase, profile.id, "arret-lot", "projet", projectId, {
    videos: videos.arretes,
    photos: photos.arretes,
  });
  retour(projectId, onglet, `file=arret&arretes=${videos.arretes + photos.arretes}&restants=${restants}`);
}

// Après « Arrêter le lot » : les vidéos arrêtées repartent dans la file, sans repasser par « Plans »
export async function reprendreLot(projectId: string, onglet: Onglet) {
  const { supabase, profile } = await requireProfile();
  if ((await lireEtatFile(supabase, projectId)).serveurArrete) retour(projectId, onglet, "erreur=serveur-arrete");
  const { inscrits, erreur } = await reprendreLotArrete(supabase, profile.id, projectId);
  if (inscrits > 0) await ecrirePause(projectId, valeurReprise());
  await journaliser(supabase, profile.id, "reprise-lot", "projet", projectId, { videos: inscrits });
  retour(projectId, onglet, erreur && inscrits === 0 ? `erreur=${erreur}` : `lances=${inscrits}`);
}

// Boutons de chaque vidéo en cours (onglet Clips) : pause / reprise et annulation d'un seul plan
function retourPlan(projectId: string, sceneId: string, params: string): never {
  revalidatePath(`/projets/${projectId}`, "layout");
  redirect(`/projets/${projectId}/clips?${params}&plan=${sceneId}#plan-${sceneId}`);
}

async function ecrirePausePlans(projectId: string, changer: (plans: Record<string, string>) => void) {
  const admin = createAdminClient();
  const { data } = await admin.from("reglages").select("valeur").eq("cle", clePausePlans(projectId)).maybeSingle();
  const plans = lirePausePlans(data?.valeur);
  changer(plans);
  await admin.from("reglages").upsert({ cle: clePausePlans(projectId), valeur: JSON.stringify(plans), updated_at: new Date().toISOString() });
}

export async function mettrePlanEnPause(projectId: string, sceneId: string) {
  const { supabase, profile } = await requireProfile();
  const { data: plan } = await supabase.from("scenes").select("id").eq("id", sceneId).eq("project_id", projectId).maybeSingle();
  if (!plan) redirect("/");
  await ecrirePausePlans(projectId, (p) => (p[sceneId] = VALEUR_PAUSE));
  await journaliser(supabase, profile.id, "pause-plan", "projet", projectId, { plan: sceneId });
  retourPlan(projectId, sceneId, "file=pause-plan");
}

export async function reprendrePlan(projectId: string, sceneId: string) {
  const { supabase, profile } = await requireProfile();
  const { data: plan } = await supabase.from("scenes").select("id").eq("id", sceneId).eq("project_id", projectId).maybeSingle();
  if (!plan) redirect("/");
  const etat = await lireEtatFile(supabase, projectId);
  // Projet entier en pause (ancien bouton du haut) : les autres plans en cours gardent leur pause, celui-ci repart
  let autres: string[] = [];
  if (etat.enPause) {
    const { data } = await supabase
      .from("takes")
      .select("scene_id, scenes!takes_scene_id_fkey!inner(project_id)")
      .eq("status", "en_cours")
      .eq("scenes.project_id", projectId);
    autres = [...new Set((data ?? []).map((t) => t.scene_id as string))].filter((id) => id !== sceneId);
  }
  await ecrirePausePlans(projectId, (p) => {
    for (const id of autres) p[id] = VALEUR_PAUSE;
    p[sceneId] = valeurReprise();
  });
  if (etat.enPause) await ecrirePause(projectId, valeurReprise());
  await journaliser(supabase, profile.id, "reprise-plan", "projet", projectId, { plan: sceneId });
  retourPlan(projectId, sceneId, "file=reprise-plan");
}

// « Annuler » : la vidéo de ce plan s'arrête (non facturée) ; les autres plans continuent
export async function annulerPlan(projectId: string, sceneId: string) {
  const { supabase, profile } = await requireProfile();
  const { arretes } = await arreterEssais(supabase, projectId, sceneId);
  await ecrirePausePlans(projectId, (p) => delete p[sceneId]);
  await journaliser(supabase, profile.id, "annulation-plan", "projet", projectId, { plan: sceneId, videos: arretes });
  retourPlan(projectId, sceneId, "file=annule-plan");
}

// Les boutons du serveur sont aussi dans « Équipe » : on revient sur la page d'où vient le clic
function retourServeur(chemin: string, params: string): never {
  revalidatePath("/", "layout");
  redirect(`${/^\/(projets\/[\w-]+\/(plans|clips)|equipe)$/.test(chemin) ? chemin : "/equipe"}?${params}`);
}

async function requireResponsable() {
  const ctx = await requireProfile();
  if (ctx.profile.role !== "responsable") redirect("/");
  return ctx;
}

// Coupe nos serveurs RunPod pour toute l'équipe : plus aucune machine ne s'allume, plus rien n'est facturé.
// Les photos et vidéos en attente restent dans la file et repartiront au redémarrage.
export async function arreterServeur(chemin: string) {
  const { supabase, profile } = await requireResponsable();
  const etat = await lireEtatFile(supabase, "");
  const ids = [...new Set([etat.serveurVideo, etat.serveurPhoto, etat.serveurVoix, etat.serveurVace, etat.serveurLipsync].filter((x): x is string => Boolean(x)))];
  if (ids.length === 0) retourServeur(chemin, "file=sans-serveur");

  // Calculs en cours chez RunPod, tous projets confondus (clé secrète : le responsable ne voit pas tous les espaces)
  const admin = createAdminClient();
  const [{ data: essais }, { data: photos }, { data: voix }] = await Promise.all([
    admin.from("takes").select("runpod_job_id, moteur").eq("status", "en_cours").neq("moteur", "qualite").not("runpod_job_id", "is", null).not("runpod_job_id", "like", "envoi%").neq("runpod_job_id", "objets").neq("runpod_job_id", "animation").limit(20),
    admin.from("photos").select("runpod_job_id").eq("status", "en_cours").not("runpod_job_id", "is", null).not("runpod_job_id", "like", "envoi%").limit(20),
    // Sans la migration 0014, la table n'existe pas : la liste reste vide
    admin.from("voix_creations").select("runpod_job_id").eq("status", "en_cours").not("runpod_job_id", "is", null).limit(20),
  ]);
  const jobs = [
    ...(essais ?? []).flatMap((e) => {
      const serveur = serveurDuMoteur(String(e.moteur), etat);
      return serveur ? [{ serveur, jobId: String(e.runpod_job_id) }] : [];
    }),
    ...(etat.serveurPhoto ? (photos ?? []).map((p) => ({ serveur: etat.serveurPhoto!, jobId: String(p.runpod_job_id) })) : []),
    ...(etat.serveurVoix ? (voix ?? []).map((v) => ({ serveur: etat.serveurVoix!, jobId: String(v.runpod_job_id) })) : []),
  ];

  let max: Record<string, number>;
  try {
    max = await arreterServeurs(ids, jobs);
  } catch (e) {
    retourServeur(chemin, `file=serveur-erreur&detail=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`);
  }
  await supabase.from("reglages").upsert({
    cle: CLE_ARRET_SERVEUR,
    valeur: JSON.stringify({ arrete: true, depuis: new Date().toISOString(), max }),
    updated_at: new Date().toISOString(),
  });
  await journaliser(supabase, profile.id, "arret-serveur", "reglage", null, { serveurs: ids });
  await noterEvenementServeur(supabase, "serveur-arret", `${ids.length} serveur(s) arrêté(s), ${jobs.length} calcul(s) annulé(s)`, { serveurs: ids, calculs: jobs.length });
  retourServeur(chemin, "file=serveur-arrete");
}

export async function redemarrerServeur(chemin: string) {
  const { supabase, profile } = await requireResponsable();
  const { data } = await supabase.from("reglages").select("valeur").eq("cle", CLE_ARRET_SERVEUR).maybeSingle();
  const arret = lireArretServeur(data?.valeur);
  try {
    await redemarrerServeurs(arret?.max ?? {});
  } catch (e) {
    retourServeur(chemin, `file=serveur-erreur&detail=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`);
  }
  await supabase.from("reglages").upsert({
    cle: CLE_ARRET_SERVEUR,
    valeur: JSON.stringify({ arrete: false, depuis: new Date().toISOString(), max: arret?.max ?? {} }),
    updated_at: new Date().toISOString(),
  });
  await journaliser(supabase, profile.id, "redemarrage-serveur", "reglage", null);
  await noterEvenementServeur(supabase, "serveur-redemarrage", "Serveurs redémarrés", { max: arret?.max ?? {} });
  retourServeur(chemin, "file=serveur-redemarre");
}
