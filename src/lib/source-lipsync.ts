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
