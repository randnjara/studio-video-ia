"use server";

import { revalidatePath } from "next/cache";
import { journaliser } from "@/lib/journal";
import { FORMATS } from "@/lib/libelles";
import { demanderEssais, demanderParoles, marquerEnProduction } from "@/lib/production";
import { mettreAJourServeur } from "@/lib/runpod-admin";
import { endpointDuMoteur, moteursDisponibles } from "@/lib/runpod";
import { lireEtatFile } from "@/lib/file-attente";
import { promptRapide } from "@/lib/risques";
import { requireProfile } from "@/lib/session";
import { lancerCreation } from "@/lib/voix-serveur";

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

// Dialogue à deux dans le même plan : chaque réplique avec la voix et le côté de l'image de la personne qui la dit
export type RepliqueRapide = { texte: string; voixId: string; personne: "gauche" | "droite" };

export async function lancerClipRapide(
  projectId: string,
  // modele : une vidéo modèle a été déposée (« <projet>/mouvements/projet.mp4 ») ; ses gestes sont recopiés par VACE
  // parole : ce que la personne dit pendant l'action, avec quelle voix (lip-sync posé sur le clip d'action)
  p: { photo: string; prompt: string; qualite: "480" | "720" | "1080"; nombre: number; duree?: number; modele?: boolean;
    // vitesse : « rapide » (4 étapes, 1 à 3 min) ou « max » (mouvement fort, bien plus lent) ; qualite 1080 : 720p agrandi
    vitesse?: "rapide" | "max"; parole?: { texte: string; voixId: string; repliques?: RepliqueRapide[] } },
): Promise<{ ok: true } | { erreur: string }> {
  const { supabase, profile } = await requireProfile();
  if (!p.photo.startsWith(`${projectId}/photos/`) || p.photo.includes("..")) return { erreur: "Photo invalide." };
  const prompt = promptRapide(p.prompt).slice(0, 2000);
  if (!prompt) return { erreur: "Décrivez ce qui doit se passer dans la vidéo." };
  const disponibles = await moteursDisponibles();
  const voulu = p.qualite === "480" ? "eco-480" : "eco-720";
  if (p.modele && !disponibles.includes("fidele-480")) return { erreur: "Le serveur « Visage fidèle » (VACE) n'est pas prêt : il copie les gestes de la vidéo modèle." };
  const moteur = p.modele
    ? "fidele-480"
    : disponibles.includes(voulu)
      ? voulu
      : (disponibles.find((m) => m.startsWith("eco")) ?? disponibles[0]);
  if (!moteur) return { erreur: "Aucun moteur vidéo disponible." };
  if ((await lireEtatFile(supabase, projectId)).serveurArrete) return { erreur: "Les générations sont en pause (page Clips)." };
  const parole = p.parole?.texte.trim().slice(0, 300);
  if (parole && !disponibles.includes("lipsync")) return { erreur: "Le serveur lip-sync n'est pas prêt : les paroles ne peuvent pas être ajoutées." };
  const serveur = await endpointDuMoteur(moteur);
  if (serveur) await mettreAJourServeur(supabase, serveur, moteur).catch(() => undefined);

  // Paroles : la voix part tout de suite (serveur voix), en même temps que le clip d'action
  let voixCreation: string | null = null;
  if (parole && p.parole) {
    const repliques = (p.parole.repliques ?? [])
      .map((r) => ({ texte: r.texte.trim().slice(0, 300), voixId: r.voixId, personne: r.personne === "droite" ? "droite" : "gauche" }))
      .filter((r) => r.texte && r.voixId)
      .slice(0, 12);
    const r = await lancerCreation(supabase, profile.id, projectId, {
      voixId: repliques[0]?.voixId ?? p.parole.voixId,
      texte: parole,
      emotion: 0.5,
      nom: repliques.length ? "Création rapide · dialogue" : "Création rapide",
      ...(repliques.length ? { repliques } : {}),
    });
    if (r.erreur || !r.id) return { erreur: `Voix : ${r.erreur ?? "création impossible."}` };
    voixCreation = r.id;
  }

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
        // Une seule prise de 5, 8 ou 10 s (le serveur vidéo va jusqu'à 10 s)
        duration_s: [5, 8, 10].includes(Number(p.duree)) ? Number(p.duree) : 5,
        consent_confirmed: true,
        ...(parole ? { voiceover_text: parole } : {}),
      })),
    )
    .select("id, motion_prompt, image_path, consent_confirmed, duration_s, status");
  if (error || !plans?.length) return { erreur: "Le plan n'a pas pu être créé." };
  const { inscrits, erreur } = await demanderEssais(supabase, profile.id, projectId, plans, moteur, {
    mouvement: p.vitesse === "max" ? "fort" : "normal",
    ...(p.qualite === "1080" && moteur === "eco-720" ? { finale: "1080p" as const } : {}),
    // La durée choisie reste celle du clip, même quand la voix des paroles est plus courte
    ...([5, 8, 10].includes(Number(p.duree)) ? { duree: Number(p.duree) } : {}),
  });
  if (!inscrits) return { erreur: erreur === "budget" ? "Plafond du mois atteint." : "La vidéo n'a pas pu partir." };
  // Paroles : un morceau de voix par plan (rempli quand la voix est prête) et un clip lip-sync qui attend le clip d'action
  if (parole && voixCreation) {
    const { data: morceaux, error: errMorceaux } = await supabase
      .from("voice_clips")
      .insert(plans.map((pl) => ({ scene_id: pl.id, source: "ia", voix_creation_id: voixCreation, audio_path: "", texte: parole })))
      .select("id, scene_id");
    if (errMorceaux || !morceaux?.length) return { erreur: "La vidéo est partie, mais les paroles n'ont pas pu être ajoutées." };
    const echec = await demanderParoles(
      supabase,
      profile.id,
      morceaux.map((m) => ({ sceneId: m.scene_id, voiceClipId: m.id })),
      // 720p / 1080p : seule la bouche est posée, la vidéo garde sa résolution (sinon le lip-sync la ramenait en 480p)
      p.qualite === "480" ? undefined : { resolution: p.qualite === "1080" ? "1080p" : "720p" },
    );
    if (echec) return { erreur: "La vidéo est partie, mais les paroles n'ont pas pu être ajoutées." };
  }
  await marquerEnProduction(supabase, projectId);
  revalidatePath(`/projets/${projectId}`, "layout");
  return { ok: true };
}
