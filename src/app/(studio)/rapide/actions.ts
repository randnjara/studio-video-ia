"use server";

import { revalidatePath } from "next/cache";
import { journaliser } from "@/lib/journal";
import { FORMATS } from "@/lib/libelles";
import { demanderEssais, marquerEnProduction } from "@/lib/production";
import { mettreAJourServeur } from "@/lib/runpod-admin";
import { endpointDuMoteur, moteursDisponibles } from "@/lib/runpod";
import { parleEnUnePasse } from "@/lib/gpu-local";
import { lireEtatFile } from "@/lib/file-attente";
import { promptRapide } from "@/lib/risques";
import { requireProfile } from "@/lib/session";
import { type DemandeSerie, type ParolesAPoser, type RepliqueRapide, creerSerie, poserParoles } from "@/lib/serie-rapide";
import { SUITE_MODELE_MAX } from "@/lib/serie";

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

export async function lancerClipRapide(
  projectId: string,
  // modele : une vidéo modèle a été déposée (« <projet>/mouvements/projet.mp4 ») ; ses gestes sont recopiés par VACE
  // parole : ce que la personne dit pendant l'action, avec quelle voix (lip-sync posé sur le clip d'action)
  // suiteModele : vidéo modèle plus longue qu'un clip, découpée en autant de clips qui s'enchaînent (12 au plus)
  p: { photo: string; prompt: string; qualite: "480" | "720" | "1080"; nombre: number; duree?: number; modele?: boolean; suiteModele?: number;
    // vitesse : « rapide » (4 étapes, 1 à 3 min) ou « max » (mouvement fort, bien plus lent) ; qualite 1080 : 720p agrandi
    vitesse?: "auto" | "rapide" | "max" | "ltx"; parole?: { texte: string; voixId: string; repliques?: RepliqueRapide[] } },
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
    : (!p.vitesse || p.vitesse === "auto" || p.vitesse === "ltx") && disponibles.includes("ltx-720")
      ? "ltx-720"
      : disponibles.includes(voulu)
      ? voulu
      : (disponibles.find((m) => m.startsWith("eco")) ?? disponibles[0]);
  if (!moteur) return { erreur: "Aucun moteur vidéo disponible." };
  if ((await lireEtatFile(supabase, projectId)).serveurArrete) return { erreur: "Les générations sont en pause (page Clips)." };
  const parole = p.parole?.texte.trim().slice(0, 300);
  if (parole && !disponibles.includes("lipsync")) return { erreur: "Le serveur lip-sync n'est pas prêt : les paroles ne peuvent pas être ajoutées." };
  const serveur = await endpointDuMoteur(moteur);
  if (serveur) await mettreAJourServeur(supabase, serveur, moteur).catch(() => undefined);

  // Plusieurs variantes : un plan par variante, même photo et même phrase, graines différentes. Vidéo modèle longue :
  // un plan par part de la vidéo, enchaînés (même prise : chacun part de la dernière image du précédent)
  const suite = p.modele ? Math.max(1, Math.min(SUITE_MODELE_MAX, Math.round(Number(p.suiteModele)) || 1)) : 1;
  const nombre = suite > 1 ? suite : Math.max(1, Math.min(4, Math.round(p.nombre) || 1));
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
        ...(suite > 1 ? { plan_continu: 1 } : {}),
        ...(parole && (suite === 1 || i === 0) ? { voiceover_text: parole } : {}),
      })),
    )
    .select("id, motion_prompt, image_path, consent_confirmed, duration_s, status, position, project_id, plan_continu");
  if (error || !plans?.length) return { erreur: "Le plan n'a pas pu être créé." };
  // Avec paroles et LongCat : une seule vidéo qui parle, faite depuis la photo (pas de clip d'action avant)
  // (pas avec une vidéo modèle : ses gestes passent d'abord par VACE)
  const unePasse = Boolean(parole) && !p.modele && parleEnUnePasse(await endpointDuMoteur("lipsync"));
  const dureeChoisie = [5, 8, 10].includes(Number(p.duree)) ? Number(p.duree) : undefined;
  if (!unePasse) {
    const { inscrits, erreur } = await demanderEssais(supabase, profile.id, projectId, plans, moteur, {
      mouvement: p.vitesse === "max" ? "fort" : "normal",
      ...(p.qualite === "1080" && moteur === "eco-720" ? { finale: "1080p" as const } : {}),
      // La durée choisie reste celle du clip, même quand la voix des paroles est plus courte
      ...(dureeChoisie ? { duree: dureeChoisie } : {}),
    });
    if (!inscrits) return { erreur: erreur === "budget" ? "Plafond du mois atteint." : "La vidéo n'a pas pu partir." };
  }
  if (parole && p.parole) {
    // Suite d'une vidéo modèle : la phrase est dite dans le premier clip
    const parlants = suite > 1 ? plans.filter((pl) => Number(pl.position) === 1) : plans;
    const echec = await poserParoles(supabase, profile.id, projectId, parlants.map((pl) => pl.id), { ...p.parole, texte: parole }, p.qualite, dureeChoisie);
    if (echec) return { erreur: echec };
  }
  await marquerEnProduction(supabase, projectId);
  revalidatePath(`/projets/${projectId}`, "layout");
  return { ok: true };
}

// Série : une histoire → plusieurs vidéos qui s'enchaînent (voir serie-rapide.ts)
export async function lancerSerieRapide(projectId: string, p: DemandeSerie) {
  const { supabase, profile } = await requireProfile();
  const r = await creerSerie(supabase, profile.id, projectId, p);
  if ("ok" in r) revalidatePath(`/projets/${projectId}`, "layout");
  return r;
}

// Paroles d'une vidéo de la série (voix puis bouche), chacune dans sa propre requête
export async function poserParolesRapide(projectId: string, a: ParolesAPoser): Promise<{ ok: true } | { erreur: string }> {
  const { supabase, profile } = await requireProfile();
  const { data: plan } = await supabase.from("scenes").select("id").eq("id", a.sceneId).eq("project_id", projectId).maybeSingle();
  if (!plan) return { erreur: "Plan introuvable." };
  const echec = await poserParoles(supabase, profile.id, projectId, [plan.id], a.parole, a.qualite, a.duree, a.action);
  return echec ? { erreur: echec } : { ok: true };
}
