// Ce que l'histoire a laissé à la fin de chaque clip : où est chaque chose, qui la tient, dans quel état. Écrit une fois d'après la
// demande et les textes, puis suivi par l'image d'arrivée (interactions.ts) et par le contrôle (controle-clips.ts).
// « Histoire avec vos images » a la sienne (omni-types.ts). Sans import (tests/memoire.test.ts).
export const CONSIGNE_MEMOIRE = `You keep the continuity notebook of a film. You receive the person's request, the English texts of consecutive clips filmed in one place, and the picture from which the first clip starts.
Reply with ONE JSON object only: {"clips": [["..."], ["..."]]} with exactly one list per clip, in order: how things are at the LAST instant of that clip.
- One short present-tense sentence per THING or person that matters in the request: where it is (on what, on which side of the picture) or who holds it, and its state when it can change (full, half full, empty, open, closed, switched on, sitting, standing): "The glass is empty, on the table in front of the man." "The man holds the basket with both hands." "The woman's hands are empty."
- Carry everything over: a thing that no clip touches again stays where it was left, in the same state, in every later clip. A thing has one place and one holder at a time. What was given stays with the one who received it.
- Nothing about faces, gestures, the camera or what a display shows. Nothing that is not in the picture or in the texts. At most 5 sentences per clip, 18 words each. An empty list when nothing but bodies moves.`;
export const demandeMemoire = (demande: string, textes: string[]) => `Request: ${demande.trim().slice(0, 4000)}\n${textes.map((t, k) => `Clip ${k + 1}: ${t}`).join("\n")}`;
export function lireMemoire(texte: string | null | undefined, n: number): string[][] | null {
  try {
    const c = (JSON.parse((texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0] ?? "null") as { clips?: unknown } | null)?.clips;
    if (!Array.isArray(c) || c.length !== n || !c.every(Array.isArray)) return null;
    return (c as unknown[][]).map((l) => l.filter((x): x is string => typeof x === "string" && x.trim().length > 3).map((x) => x.trim().slice(0, 200)).slice(0, 6));
  } catch {
    return null;
  }
}
