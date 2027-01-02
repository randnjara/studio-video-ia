"use server";

import { PREFIXE_ANIMATION } from "@/lib/animation-types";
import { PREFIXE_CLIP } from "@/lib/clip-types";
import { PREFIXE_COMBAT } from "@/lib/combat-types";
import { modeLocal } from "@/lib/gpu-local";
import { journaliser } from "@/lib/journal";
import { motsMalgaches } from "@/lib/objets-photo";
import { PREFIXE_OMNI } from "@/lib/omni-types";
import { ATELIERS, type Atelier, CONSIGNE_LECTURE, type Decision, type Demande, decider, demandeLecture, lectureDeSecours, lireDemande, lireLecture, reglagesDe } from "@/lib/orchestre-types";
import { requireProfile } from "@/lib/session";
import { lancerCombat } from "../action-combat/actions";
import { lancerAnimation } from "../animation-voix/actions";
import { lancerClip } from "../clip-musical/actions";
import { lancerLipsync } from "../lipsync/actions";
import { lancerOmni } from "../omni/actions";

const PREFIXES: Record<Atelier, string> = { animation: PREFIXE_ANIMATION, histoire: PREFIXE_OMNI, action: PREFIXE_COMBAT, musique: PREFIXE_CLIP, dialogue: "Lip-sync · " };
const BUCKET = "medias";
type Brut = Partial<Record<keyof Demande, unknown>>;

// Un passage : l'IA du PC lit la demande et la première image, puis les règles décident. « attendre » : elle n'a pas fini, la page
// redemande avec le même lien (la passerelle reconnaît ainsi la demande qu'elle prépare). « secours » : on n'attend plus l'IA.
export async function analyserDemande(projectId: string, p: Brut, suite?: { vue?: string; secours?: boolean }): Promise<{ erreur: string } | { attendre: true; vue?: string } | { decision: Decision }> {
  const { supabase } = await requireProfile();
  if (!modeLocal()) return { erreur: "La création a besoin du serveur du PC." };
  const d = lireDemande(p, projectId);
  if (typeof d === "string") return { erreur: d };
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  if (suite?.secours || !url) return { decision: decider(d, lectureDeSecours(d)) };
  let vue: string | undefined;
  if (d.images[0]) {
    const racine = supabase.storage.from(BUCKET).getPublicUrl(d.images[0]).data.publicUrl.replace("/object/public/", "/object/sign/");
    if (suite?.vue?.startsWith(`${racine}?token=`)) vue = suite.vue;
    else vue = (await supabase.storage.from(BUCKET).createSignedUrl(d.images[0], 3600)).data?.signedUrl;
    if (!vue) return { erreur: "L'image n'a pas été reçue. Réessayez." };
  }
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GPU_LOCAL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ systeme: CONSIGNE_LECTURE, demande: motsMalgaches(demandeLecture(d)), max_tokens: 4000, limite: 20000, delai: 200, temperature: 0.1, attendre: true, image_url: vue }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!r.ok) return r.status >= 500 ? { attendre: true, vue } : { decision: decider(d, lectureDeSecours(d)) };
    return { decision: decider(d, lireLecture(((await r.json()) as { texte?: string }).texte) ?? lectureDeSecours(d)) };
  } catch {
    return { attendre: true, vue };
  }
}

// La vidéo part dans l'atelier choisi, par la même action que son menu : rien n'est calculé autrement
export async function confierDemande(projectId: string, p: Brut, decision: Decision): Promise<{ erreur: string } | { page: string }> {
  const { supabase, profile } = await requireProfile();
  const d = lireDemande(p, projectId);
  if (typeof d === "string") return { erreur: d };
  const atelier = decision?.atelier;
  if (typeof atelier !== "string" || !Object.hasOwn(ATELIERS, atelier)) return { erreur: "Atelier inconnu." };
  const c: Decision = { atelier, raison: String(decision.raison ?? "").slice(0, 200), scenes: Array.isArray(decision.scenes) ? decision.scenes.map(Number) : [], fondFixe: decision.fondFixe === true };
  const nom = (d.texte || "Ma vidéo").replace(/\s+/g, " ").slice(0, 50);
  const { data, error } = await supabase.from("projects").update({ title: `${PREFIXES[atelier]}${nom}` }).eq("id", projectId).select("id");
  if (error || !data?.length) return { erreur: "La vidéo n'a pas pu être préparée. Réessayez." };
  const g = reglagesDe(d, c);
  const r = atelier === "animation" ? await lancerAnimation(projectId, g)
    : atelier === "histoire" ? await lancerOmni(projectId, g)
    : atelier === "action" ? await lancerCombat(projectId, g as Parameters<typeof lancerCombat>[1])
    : atelier === "musique" ? await lancerClip(projectId, g)
    : await lancerLipsync(projectId, g as Parameters<typeof lancerLipsync>[1]);
  if ("erreur" in r && r.erreur) return { erreur: r.erreur };
  await journaliser(supabase, profile.id, "generation", "projet", projectId, { orchestre: atelier, raison: c.raison, besoin: d.besoin });
  return { page: ATELIERS[atelier].page };
}
