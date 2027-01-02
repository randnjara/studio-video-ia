// Contrôle d'un clip fini avant de le montrer : des mesures (worker/controle.py), puis le regard de l'IA du PC sur six images.
// Seul un défaut net fait refaire le clip, une fois ; la meilleure des deux prises est gardée. Sans import (tests/controle.test.ts).

export type Mesures = { noir: number; fige: number; coupe: number; mouvement: number };
export type Defaut = "noir" | "fige" | "coupe" | "action" | "objet" | "personne" | "double" | "corps" | "doigt";
// aide : phrase ajoutée à la demande quand le clip est refait
export type Bilan = { defauts: Defaut[]; note?: string; aide?: string; illisible?: boolean };

export const DEFAUTS: Record<Defaut, string> = {
  noir: "image noire", fige: "image arrêtée", coupe: "coupe au milieu du mouvement", action: "l'action demandée n'est pas faite", objet: "le mauvais objet est utilisé",
  personne: "une personne apparaît ou disparaît", doigt: "aucun doigt ne touche l'écran", double: "un objet ou une personne est en double", corps: "corps ou main déformés",
};
// Ce qui gêne le plus d'abord : sert à garder la meilleure de deux prises
const POIDS: Record<Defaut, number> = { noir: 10, coupe: 8, fige: 6, personne: 6, double: 5, action: 5, objet: 5, doigt: 5, corps: 4 };
export const gravite = (b: Bilan) => b.defauts.reduce((s, d) => s + POIDS[d], 0);

export function defautsMesures(m: Partial<Mesures> | undefined): Defaut[] {
  if (!m) return [];
  return [...((m.noir ?? 0) > 0.08 ? ["noir" as const] : []), ...((m.fige ?? 0) > 0.5 ? ["fige" as const] : []), ...((m.coupe ?? 0) > 3 ? ["coupe" as const] : [])];
}

export const CONSIGNE_CONTROLE_CLIP = `You check one short film clip before it is shown. The picture is a sheet of numbered pictures taken from the clip, in time order. You also receive what was asked. Say what is REALLY visible, not what should be there. Reply with ONE JSON object only:
{"seen": ["1: ...", "2: ..."], "people_first": 1, "people_last": 1, "people_change_asked": false, "main_action": "...", "main_action_visible": "yes", "asked_object": "...", "used_object": "...", "same_object": true, "duplicate": "", "deformed": ""}
- "seen": for each picture, in a few words: where the hands are, which object each hand holds, where the objects are.
- "people_first" / "people_last": people visible in the first and in the last picture, even partly. Pictures on a wall or a screen do not count. "people_change_asked": true if the request makes somebody arrive, leave or go out of the picture, or moves the camera.
- "main_action": the most important thing asked, in a few words. "main_action_visible": "yes", "partly", or "no" only if nothing in the pictures shows it or its result. Something small, quick or hidden between two pictures (a tap, a smile, a look, a word) is "yes".
- "asked_object": the object that the main action must use, "" if none. "used_object": the one really used. "same_object": false only if it is clearly ANOTHER object.
- "duplicate": a person or an object of the request that is clearly visible two times in the SAME picture although only one exists, "" if none.
- "deformed": a clearly broken body seen in two or more pictures (three arms, a melted face, a hand without fingers), "" if none. Blur caused by movement is normal.
Be fair: if you hesitate, there is no defect.`;

export const demandeControleClip = (texte: string) => `What was asked: ${texte.trim().slice(0, 4000)}`;

// Ce que l'IA a vu, en défauts ; null : réponse illisible
export function lireControleClip(texte?: string): Bilan | null {
  const m = texte?.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as Record<string, unknown>;
    if (!("main_action_visible" in o)) return null;
    const dit = (v: unknown) => (typeof v === "string" && !/^\s*(none|no|n\/a|nothing|false|-)?\s*\.?$/i.test(v) ? v.trim() : "");
    const [a, b] = [Number(o.people_first), Number(o.people_last)];
    const defauts: Defaut[] = [];
    if (o.main_action_visible === "no") defauts.push("action");
    if (o.same_object === false && dit(o.asked_object) && dit(o.used_object)) defauts.push("objet");
    if (o.people_change_asked !== true && Number.isFinite(a) && Number.isFinite(b) && a !== b) defauts.push("personne");
    if (dit(o.duplicate)) defauts.push("double");
    if (dit(o.deformed)) defauts.push("corps");
    const note = [dit(o.duplicate), dit(o.deformed), defauts.includes("objet") ? `${dit(o.asked_object)} / ${dit(o.used_object)}` : "", defauts.includes("action") ? dit(o.main_action) : ""].filter(Boolean).join(" ; ");
    const aide = defauts.includes("objet") ? `The object used is the ${dit(o.asked_object)}; the ${dit(o.used_object)} is not touched.` : defauts.includes("action") && dit(o.main_action) ? `Clearly visible from start to end: ${dit(o.main_action)}.` : "";
    return { defauts, ...(note ? { note: note.slice(0, 300) } : {}), ...(aide ? { aide: aide.slice(0, 300) } : {}) };
  } catch {
    return null;
  }
}

export const bilan = (m: Partial<Mesures> | undefined, vu: Bilan | null): Bilan => ({ defauts: [...defautsMesures(m), ...(vu?.defauts ?? [])], ...(vu?.note ? { note: vu.note } : {}), ...(vu?.aide ? { aide: vu.aide } : {}), ...(vu ? {} : { illisible: true }) });
