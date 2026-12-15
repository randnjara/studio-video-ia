// Film fini : quelle vidéo de chaque plan entre dans le film. Sans import (testable seul : tests/film.test.ts).

export type EssaiFilm = { id: string; moteur: string | null; status: string; video_path: string | null; created_at: string };
export type PlanFilm = { position: number; validated_take_id: string | null; motion_prompt?: string | null; takes: EssaiFilm[] };

export const cheminFilm = (projectId: string) => `${projectId}/film/film.mp4`;

// Taille du film selon le format du projet (720p)
// 1080p : les vidéos LTX sont faites en 1080p, le film les garde nettes (avant : ramenées en 720p)
export const TAILLE_FILM: Record<string, [number, number]> = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] };

// La vidéo de chaque plan, dans l'ordre ; null tant qu'une vidéo est encore en cours (le film attend)
export function videosDuFilm(plans: PlanFilm[]): { chemins: string[]; cle: string } | null {
  const tries = [...plans].sort((a, b) => a.position - b.position);
  if (tries.some((p) => p.takes.some((t) => t.status === "en_cours"))) return null;
  const choisis: EssaiFilm[] = [];
  for (const p of tries) {
    const finis = p.takes
      .filter((t) => t.status === "terminee" && t.video_path)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const parle = finis.find((t) => t.moteur === "lipsync");
    const choisi = parle ?? finis.find((t) => t.id === p.validated_take_id) ?? finis[0];
    if (choisi) choisis.push(choisi);
  }
  if (choisis.length === 0) return null;
  // Même liste de vidéos → même clé : la passerelle ne refait pas deux fois le même film en même temps
  return { chemins: choisis.map((t) => t.video_path!), cle: choisis.map((t) => t.id.slice(0, 8)).join("-") };
}

