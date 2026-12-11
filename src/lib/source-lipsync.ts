// « Visage fidèle puis lip-sync » : le lip-sync double le clip VACE du plan au lieu de partir de sa photo.
// InfiniteTalk reprend l'image de ce clip à chaque fenêtre de 3 s : visage, tenue et décor restent ceux du clip VACE
// (fidèle aux photos des personnages), seuls la bouche, la tête et le corps suivent la voix. Sans import : testable seul.

// Valeur du champ « moteur » du bouton qui lance les deux à la suite (ce n'est pas un moteur enregistré)
export const VACE_PUIS_LIPSYNC = "vace-lipsync";

export type EssaiDuPlan = { id: string; moteur: string; status: string; video_path: string | null; created_at: string };

// Clip VACE à doubler pour un plan : celui validé s'il est VACE, sinon le plus récent réussi. « attendre » : un clip
// VACE de ce plan est encore en calcul. null : pas de clip VACE, le lip-sync part de la photo du plan.
export function clipADoubler(essais: EssaiDuPlan[], valide: string | null | undefined): { chemin: string } | "attendre" | null {
  const vace = essais.filter((e) => e.moteur === "fidele-480");
  if (vace.some((e) => e.status === "en_cours")) return "attendre";
  const reussis = vace.filter((e) => e.status === "terminee" && e.video_path).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const choisi = reussis.find((e) => e.id === valide) ?? reussis[0];
  return choisi ? { chemin: choisi.video_path! } : null;
}

// Départ du lip-sync d'un plan doublé sur son clip VACE : la dernière image du lip-sync du plan précédent (celui
// validé s'il est en lip-sync, sinon le plus récent réussi). Le plan commence ainsi exactement là où le précédent
// finit, sans fondu. « attendre » : le lip-sync du plan précédent est encore en calcul. null : pas de lip-sync avant
// (premier plan, plan précédent sans voix) : départ sur le clip VACE, qui suit déjà le plan précédent.
export function departDuLipsync(
  essaisPrecedent: (EssaiDuPlan & { last_frame_path?: string | null })[],
  valide: string | null | undefined,
): { chemin: string } | "attendre" | null {
  const lipsync = essaisPrecedent.filter((e) => e.moteur === "lipsync");
  const reussis = lipsync.filter((e) => e.status === "terminee" && e.last_frame_path).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const choisi = reussis.find((e) => e.id === valide);
  if (choisi) return { chemin: choisi.last_frame_path! };
  if (lipsync.some((e) => e.status === "en_cours")) return "attendre";
  return reussis[0] ? { chemin: reussis[0].last_frame_path! } : null;
}

// « Création rapide » avec paroles : la bouche est posée sur le clip d'action du plan, quel que soit son moteur (rapide
// ou Visage fidèle). Celui validé, sinon le plus récent réussi. « attendre » : un clip du plan est encore en calcul.
// null : aucun clip réussi (le clip d'action a échoué), il n'y a rien sur quoi poser la parole.
export function clipAParler(essais: EssaiDuPlan[], valide: string | null | undefined): { chemin: string } | "attendre" | null {
  const clips = essais.filter((e) => e.moteur !== "lipsync" && e.moteur !== "qualite");
  if (clips.some((e) => e.status === "en_cours")) return "attendre";
  const reussis = clips.filter((e) => e.status === "terminee" && e.video_path).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const choisi = reussis.find((e) => e.id === valide) ?? reussis[0];
  return choisi ? { chemin: choisi.video_path! } : null;
}

// Dialogue à deux dans le même plan : les répliques regroupées par personne (côté de l'image). Une seule personne
// (ou aucun côté connu) : pas de parties, le lip-sync se fait comme avant.
export type PartieDialogue = { visage: "gauche" | "droite" | null; segments: [number, number][] };
export function partiesDuDialogue(segments: unknown): PartieDialogue[] | undefined {
  if (!Array.isArray(segments)) return undefined;
  const parCote = new Map<string, [number, number][]>();
  for (const m of segments as { debut?: unknown; fin?: unknown; personne?: unknown }[]) {
    const debut = Number(m?.debut);
    const fin = Number(m?.fin);
    if (!Number.isFinite(debut) || !Number.isFinite(fin) || fin <= debut) continue;
    const cote = m.personne === "gauche" || m.personne === "droite" ? m.personne : "";
    parCote.set(cote, [...(parCote.get(cote) ?? []), [debut, fin]]);
  }
  if (!parCote.has("gauche") && !parCote.has("droite")) return undefined;
  return [...parCote].map(([cote, s]) => ({ visage: cote === "gauche" || cote === "droite" ? cote : null, segments: s }));
}
