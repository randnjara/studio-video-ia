import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLE_ARRET_SERVEUR, lireArretServeur } from "@/lib/file-attente";
import { modeLocal, serveurDeReglage } from "@/lib/gpu-local";
import { LIEN_TRAVAIL_S } from "@/lib/reprise";
import { CLE_ENDPOINT_VOIX, PRIX_VOIX_ESTIME_USD, annulerJob, lancerVoixRunPod, lireStatut } from "@/lib/runpod";
import { mettreAJourServeurVoix } from "@/lib/runpod-admin";
import { CHAMPS_VOIX, type Voix, pourServeur } from "@/lib/voix";

const BUCKET = "medias";
// Une voix qui n'a pas répondu après 20 min est considérée comme perdue ; sur le PC, un jour (il peut être éteint : la
// passerelle garde le travail et le reprend au démarrage)
const ATTENTE_MAX_MS = (modeLocal() ? 24 * 60 : 20) * 60 * 1000;

export type Creation = {
  id: string;
  voix_id: string | null;
  nom: string;
  texte: string;
  source_path: string | null;
  status: "en_cours" | "terminee" | "echouee";
  audio_path: string | null;
  mixage_path: string | null;
  reglages: Record<string, unknown>;
  emotion: number;
  duree_s: number | null;
  runpod_job_id: string | null;
  cost_usd: number | null;
  error: string | null;
  created_at: string;
};

export const CHAMPS_CREATION =
  "id, voix_id, nom, texte, source_path, status, audio_path, mixage_path, reglages, emotion, duree_s, runpod_job_id, cost_usd, error, created_at";

// Serveur voix, et s'il est arrêté par le responsable (« Arrêter le serveur »)
export async function lireServeurVoix(supabase: SupabaseClient) {
  const { data } = await supabase.from("reglages").select("cle, valeur").in("cle", [CLE_ENDPOINT_VOIX, CLE_ARRET_SERVEUR]);
  const lire = (cle: string) => data?.find((r) => r.cle === cle)?.valeur || null;
  return { serveur: serveurDeReglage(CLE_ENDPOINT_VOIX, lire(CLE_ENDPOINT_VOIX)), arrete: Boolean(lireArretServeur(lire(CLE_ARRET_SERVEUR))?.arrete) };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

// Inscrit une voix à créer puis l'envoie tout de suite au serveur voix.
// Texte → voix avec « voix », ou enregistrement transformé (« source ») avec la voix d'une personne.
export async function lancerCreation(
  supabase: SupabaseClient,
  auteurId: string,
  projectId: string,
  // « repliques » : dialogue, chaque réplique dite par sa voix (voixId : la première, gardée sur la création)
  p: { voixId: string; texte: string; emotion: number; nom: string; sourcePath?: string; repliques?: { voixId: string; texte: string; personne?: string | null }[] },
): Promise<{ erreur: string | null; id?: string }> {
  const [{ data: voix }, { serveur, arrete }] = await Promise.all([
    supabase.from("voix").select(CHAMPS_VOIX).eq("id", p.voixId).maybeSingle<Voix>(),
    lireServeurVoix(supabase),
  ]);
  if (!voix) return { erreur: "Cette voix n'existe plus." };
  if (!serveur) return { erreur: "Le serveur voix n'est pas encore créé : le responsable le crée dans « Équipe »." };
  if (arrete) return { erreur: "Les serveurs sont arrêtés par le responsable. Redémarrez-les pour créer des voix." };
  if (p.sourcePath && !voix.reference_path) return { erreur: "Pour transformer un enregistrement, choisissez la voix d'une personne." };

  const { data: creation, error } = await supabase
    .from("voix_creations")
    .insert({
      project_id: projectId,
      voix_id: voix.id,
      nom: p.nom || voix.nom,
      texte: p.sourcePath ? "" : p.texte,
      source_path: p.sourcePath ?? null,
      emotion: p.emotion,
      // Dialogue : chaque réplique a déjà reçu l'effet de sa voix sur le serveur ; rien à rejouer sur l'ensemble
      reglages: p.repliques?.length ? {} : (voix.reglages ?? {}),
      seed: Math.floor(Math.random() * 2_000_000_000),
      cost_usd: PRIX_VOIX_ESTIME_USD,
      created_by: auteurId,
    })
    .select("id, seed")
    .single();
  if (error || !creation) {
    if (error?.code === "P0001") return { erreur: "Une limite de calcul du mois bloque la génération. Le responsable peut la retirer dans « Équipe »." };
    return {
      erreur: error?.message.includes("voix_creations")
        ? "La base n'est pas encore à jour (migration 0014 à appliquer)."
        : `Création impossible : ${error?.message}`,
    };
  }

  const audioPath = `${projectId}/voix/${creation.id}.wav`;
  try {
    const autres = p.repliques?.length
      ? (((await supabase.from("voix").select(CHAMPS_VOIX).in("id", [...new Set(p.repliques.map((r) => r.voixId))])).data ?? []) as Voix[])
      : [];
    if (p.repliques?.some((r) => !autres.find((v) => v.id === r.voixId))) throw new Error("Une des voix choisies n'existe plus.");
    const liensALire = [voix.reference_path, p.sourcePath, ...autres.map((v) => v.reference_path)].filter((c): c is string => Boolean(c));
    const [{ data: envoi, error: errEnvoi }, { data: liens }] = await Promise.all([
      supabase.storage.from(BUCKET).createSignedUploadUrl(audioPath, { upsert: true }),
      liensALire.length
        ? supabase.storage.from(BUCKET).createSignedUrls(liensALire, LIEN_TRAVAIL_S)
        : Promise.resolve({ data: [] as { path: string | null; signedUrl: string }[] }),
      mettreAJourServeurVoix(supabase, serveur).catch(() => undefined),
    ]);
    if (errEnvoi || !envoi) throw new Error(errEnvoi?.message ?? "lien d'envoi");
    const lien = (c: string | null | undefined) => (c ? (liens?.find((l) => l.path === c)?.signedUrl ?? undefined) : undefined);
    const referenceUrl = lien(voix.reference_path);
    if (voix.reference_path && !referenceUrl) throw new Error("L'enregistrement de cette voix est introuvable.");
    const cible = pourServeur(voix);
    const jobId = await lancerVoixRunPod({
      moteur: p.sourcePath ? "conversion" : cible.moteur,
      modele: cible.modele,
      texte: p.texte,
      emotion: p.emotion,
      seed: Number(creation.seed),
      referenceUrl,
      sourceUrl: lien(p.sourcePath),
      audioPath,
      uploadUrl: envoi.signedUrl,
      repliques: p.repliques?.map((r) => {
        const v = autres.find((a) => a.id === r.voixId)!;
        // Effet de la voix (« homme grave », « femme »…) appliqué par le serveur à cette réplique seulement
        return { texte: r.texte, ...pourServeur(v), reference_url: lien(v.reference_path), reglages: v.reglages ?? {}, ...(r.personne ? { personne: r.personne } : {}) };
      }),
    });
    await supabase.from("voix_creations").update({ runpod_job_id: jobId }).eq("id", creation.id);
    return { erreur: null, id: creation.id };
  } catch (e) {
    await supabase
      .from("voix_creations")
      .update({ status: "echouee", error: message(e), cost_usd: 0, finished_at: new Date().toISOString() })
      .eq("id", creation.id);
    return { erreur: message(e) };
  }
}

// Changeur de voix : un enregistrement redit par une personne d'un autre âge ou genre (profil, calcul sans modèle sur
// le serveur voix : worker-voix/age.py). Suivi ensuite comme les autres voix (suivreCreations).
export async function lancerChangementAge(
  supabase: SupabaseClient,
  auteurId: string,
  projectId: string,
  p: { sourcePath: string; profil: string; force: number; nom: string },
): Promise<{ erreur: string | null; id?: string }> {
  const { serveur, arrete } = await lireServeurVoix(supabase);
  if (!serveur) return { erreur: "Le serveur voix n'est pas encore créé : le responsable le crée dans « Équipe »." };
  if (arrete) return { erreur: "Les serveurs sont arrêtés par le responsable. Redémarrez-les pour changer une voix." };
  const { data: creation, error } = await supabase
    .from("voix_creations")
    .insert({
      project_id: projectId,
      nom: p.nom,
      texte: "",
      source_path: p.sourcePath,
      emotion: 0.5,
      reglages: { profil: p.profil, force: p.force },
      seed: Math.floor(Math.random() * 2_000_000_000),
      cost_usd: PRIX_VOIX_ESTIME_USD,
      created_by: auteurId,
    })
    .select("id, seed")
    .single();
  if (error || !creation) return { erreur: `Création impossible : ${error?.message ?? "base"}` };
  const audioPath = `${projectId}/voix/${creation.id}.wav`;
  try {
    const [{ data: envoi, error: errEnvoi }, { data: lien }] = await Promise.all([
      supabase.storage.from(BUCKET).createSignedUploadUrl(audioPath, { upsert: true }),
      supabase.storage.from(BUCKET).createSignedUrl(p.sourcePath, LIEN_TRAVAIL_S),
      mettreAJourServeurVoix(supabase, serveur).catch(() => undefined),
    ]);
    if (errEnvoi || !envoi) throw new Error(errEnvoi?.message ?? "lien d'envoi");
    if (!lien?.signedUrl) throw new Error("L'enregistrement est introuvable.");
    const jobId = await lancerVoixRunPod({
      moteur: "age",
      modele: p.profil,
      texte: "",
      emotion: 0.5,
      seed: Number(creation.seed),
      sourceUrl: lien.signedUrl,
      force: p.force,
      audioPath,
      uploadUrl: envoi.signedUrl,
    });
    await supabase.from("voix_creations").update({ runpod_job_id: jobId }).eq("id", creation.id);
    return { erreur: null, id: creation.id };
  } catch (e) {
    await supabase
      .from("voix_creations")
      .update({ status: "echouee", error: message(e), cost_usd: 0, finished_at: new Date().toISOString() })
      .eq("id", creation.id);
    return { erreur: message(e) };
  }
}

// Demande au serveur voix où en sont les voix en cours du projet ; renvoie le nombre encore en cours
export async function suivreCreations(supabase: SupabaseClient, projectId: string): Promise<number> {
  const { data } = await supabase
    .from("voix_creations")
    .select("id, runpod_job_id, created_at")
    .eq("project_id", projectId)
    .eq("status", "en_cours");
  const enCours = data ?? [];
  if (enCours.length === 0) return 0;
  const { serveur } = await lireServeurVoix(supabase);
  let restants = 0;
  await Promise.all(
    enCours.map(async (c) => {
      const fin = new Date().toISOString();
      const perdue = Date.now() - new Date(c.created_at).getTime() > ATTENTE_MAX_MS;
      if (!c.runpod_job_id || !serveur) {
        if (perdue)
          await supabase
            .from("voix_creations")
            .update({ status: "echouee", error: "La voix n'a jamais été envoyée.", cost_usd: 0, finished_at: fin })
            .eq("id", c.id);
        else restants++;
        return;
      }
      const statut = await lireStatut("voix", c.runpod_job_id, serveur).catch(() => null);
      if (!statut || statut.etat === "en_cours") {
        if (perdue) {
          await annulerJob("voix", c.runpod_job_id, serveur);
          await supabase
            .from("voix_creations")
            .update({ status: "echouee", error: "Le serveur voix n'a pas répondu à temps.", cost_usd: 0, finished_at: fin })
            .eq("id", c.id);
        } else restants++;
        return;
      }
      if (statut.etat === "echouee" || !statut.audioPath?.startsWith(`${projectId}/voix/`)) {
        const erreur = statut.etat === "echouee" ? statut.erreur : "Le serveur n'a pas renvoyé de voix.";
        await supabase.from("voix_creations").update({ status: "echouee", error: erreur, cost_usd: 0, finished_at: fin }).eq("id", c.id);
        return;
      }
      await supabase
        .from("voix_creations")
        .update({
          status: "terminee",
          audio_path: statut.audioPath,
          duree_s: statut.duree ?? null,
          gpu_seconds: statut.secondes,
          finished_at: fin,
          // Dialogue à deux (« Création rapide ») : les moments de chaque personne, pour poser sa bouche au bon moment.
          // Gardés dans « reglages » (vide pour un dialogue) : les réglages de mixage ignorent cette clé.
          ...(statut.segments?.some((m) => m.personne) ? { reglages: { segments: statut.segments } } : {}),
          ...(statut.coutUsd !== null ? { cost_usd: statut.coutUsd } : {}),
        })
        .eq("id", c.id);
    }),
  );
  return restants;
}
