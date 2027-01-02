// Contrôle d'un clip fini avant de le montrer : des mesures (worker/controle.py), puis le regard de l'IA du PC sur six images.
// Seul un défaut net fait refaire le clip, une fois ; la meilleure des deux prises est gardée. Sans import (tests/controle.test.ts).

export type Mesures = { noir: number; fige: number; coupe: number; mouvement: number };
export type Defaut = "noir" | "fige" | "coupe" | "action" | "objet" | "personne" | "double" | "corps" | "doigt" | "tenue" | "texte";
// aide : phrase ajoutée à la demande quand le clip est refait
export type Bilan = { defauts: Defaut[]; note?: string; aide?: string; illisible?: boolean; doute?: string; dits?: Partial<Record<Defaut, string>> }; // dits : ce que l'IA affirme, à confirmer ; doute : à regarder par la personne, sans refaire le clip

export const DEFAUTS: Record<Defaut, string> = {
  noir: "image noire", fige: "image arrêtée", coupe: "coupe au milieu du mouvement", action: "l'action demandée n'est pas faite", objet: "le mauvais objet est utilisé",
  personne: "une personne apparaît ou disparaît", doigt: "aucun doigt ne touche l'écran", double: "un objet ou une personne est en double", corps: "corps ou main déformés", tenue: "un visage ou un vêtement change", texte: "un texte ou un logo change",
};
// Ce qui gêne le plus d'abord : sert à garder la meilleure de deux prises
const POIDS: Record<Defaut, number> = { noir: 10, coupe: 8, fige: 6, personne: 6, double: 5, action: 5, objet: 5, doigt: 5, corps: 4, tenue: 5, texte: 3 };
export const gravite = (b: Bilan) => b.defauts.reduce((s, d) => s + POIDS[d], 0);

export function defautsMesures(m: Partial<Mesures> | undefined): Defaut[] {
  if (!m) return [];
  return [...((m.noir ?? 0) > 0.08 ? ["noir" as const] : []), ...((m.fige ?? 0) > 0.5 ? ["fige" as const] : []), ...((m.coupe ?? 0) > 3 ? ["coupe" as const] : [])];
}

export const CONSIGNE_CONTROLE_CLIP = `You check one short film clip before it is shown. The picture is a sheet of numbered pictures taken from the clip, in time order. You also receive what was asked. Say what is REALLY visible, not what should be there. Reply with ONE JSON object only:
{"seen": ["1: ...", "2: ..."], "people_first": 1, "people_last": 1, "people_change_asked": false, "main_action": "...", "main_action_visible": "yes", "asked_object": "...", "used_object": "...", "same_object": true, "objects": [{"name": "...", "first": 1, "most": 1, "why": ""}], "duplicate": "", "look_changed": "", "print_changed": "", "deformed": ""}
- "seen": for each picture, in a few words: where the hands are, which object each hand holds, where the objects are.
- "people_first" / "people_last": people visible in the first and in the last picture, even partly. Pictures on a wall or a screen do not count. "people_change_asked": true if the request makes somebody arrive, leave or go out of the picture, or moves the camera.
- "main_action": the most important thing asked, in a few words. "main_action_visible": "yes", "partly", or "no" only if nothing in the pictures shows it or its result. Something small, quick or hidden between two pictures (a tap, a smile, a look, a word) is "yes".
- "asked_object": the object that the main action must use, "" if none. "used_object": the one really used. "same_object": false only if it is clearly ANOTHER object. The same object full, empty, open, moved or seen from another side is the same object.
- "objects": every loose thing on the tables, on the floor and in the hands, its parts of glass and its pale or half transparent copies included; look at BOTH sides of the picture and behind the people. "first": how many of it are visible in picture 1; "most": the greatest number visible together in any ONE later picture; "why": only when "most" is bigger, where each of them stands, and "arrives" if the request or a hand brings the new one in, or if the camera moved and shows more of the place.
- "duplicate": a person or an object of the request that is clearly visible two times in the SAME picture although only one exists, "" if none.
- "look_changed": the same person clearly has another face, hair, skin or garment (kind or colour) in a later picture than in picture 1, and the request does not ask for it; "" if none. Another light, pose or angle is not a change.
- "print_changed": a text, number or logo on a real object, large and sharp in picture 1, that reads differently or is broken in a later picture; never what a display shows; "" if none.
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
    // Compter voit ce que la question « y a-t-il un double ? » laisse passer (deuxième cruche à demi transparente, 02/01/2027)
    const enTrop = (Array.isArray(o.objects) ? (o.objects as Record<string, unknown>[]) : []).find((x) => Number(x?.first) >= 1 && Number(x?.most) > Number(x?.first) && dit(x?.why) && !/arrive|bring|brought|camera/i.test(dit(x?.why)));
    const double = dit(o.duplicate) || (enTrop ? `${dit(enTrop.name)}: ${dit(enTrop.why)}` : "");
    if (double) defauts.push("double");
    if (dit(o.look_changed)) defauts.push("tenue");
    if (dit(o.print_changed)) defauts.push("texte");
    if (dit(o.deformed)) defauts.push("corps");
    const dits: Bilan["dits"] = {
      action: `The main action, "${dit(o.main_action)}", is not done: nothing in the pictures shows it or its result.`, objet: `The action uses ${dit(o.used_object)} although ${dit(o.asked_object)} was asked, and these are two different objects.`,
      personne: `${a} person(s) in the first picture but ${b} in the last one, and the request does not explain it.`, double: `Too many of the same thing in one picture: ${double}`, tenue: `A person's look changes: ${dit(o.look_changed)}`, texte: `A print on a real object changes: ${dit(o.print_changed)}`, corps: `A body is broken: ${dit(o.deformed)}`,
    };
    const note = [double, dit(o.look_changed), dit(o.print_changed), dit(o.deformed), defauts.includes("objet") ? `${dit(o.asked_object)} / ${dit(o.used_object)}` : "", defauts.includes("action") ? dit(o.main_action) : ""].filter(Boolean).join(" ; ");
    const aide = defauts.includes("objet") ? `The object used is the ${dit(o.asked_object)}; the ${dit(o.used_object)} is not touched.` : defauts.includes("action") && dit(o.main_action) ? `Clearly visible from start to end: ${dit(o.main_action)}.` : "";
    return { defauts, ...(defauts.length ? { dits: Object.fromEntries(defauts.map((d) => [d, dits[d]!])) } : {}), ...(note ? { note: note.slice(0, 300) } : {}), ...(aide ? { aide: aide.slice(0, 300) } : {}), ...(o.main_action_visible === "partly" && !defauts.includes("action") ? { doute: dit(o.main_action).slice(0, 200) } : {}) };
  } catch {
    return null;
  }
}

// Une affirmation de l'IA change d'un regard à l'autre : deux regards ; ce que les deux voient est sûr, le reste est confirmé par une
// question fermée. « action » et « objet » disent souvent la même chose avec d'autres mots.
export const CONSIGNE_CONFIRMER = `You check claims about a sheet of numbered pictures taken from ONE film clip, in time order. Somebody claims defects; some claims are wrong. Look at every picture again and judge each claim only by what is really visible.
Reply with ONE JSON object only: {"looks": ["what you really see about claim 1", "..."], "true": [true, false]} with exactly one answer per claim, in order.
true only if you can clearly see it yourself. false when the thing claimed is a reflection, a shadow, a blur of movement, the same object in another place or another state (full, empty, open), an action too quick to be caught, or when you hesitate. Left and right of a person who faces the camera are reversed: mixing them up is not a defect.`;
export const demandeConfirmer = (texte: string, dits: string[]) => `What was asked: ${texte.trim().slice(0, 3000)}\nClaims:\n${dits.map((d, k) => `${k + 1}. ${d}`).join("\n")}`;
export function lireConfirmer(texte: string | null | undefined, n: number): boolean[] | null {
  try {
    const r = (JSON.parse(texte?.match(/\{[\s\S]*\}/)?.[0] ?? "null") as { true?: unknown } | null)?.true;
    return Array.isArray(r) && r.length === n && r.every((x) => typeof x === "boolean") ? r : null;
  } catch {
    return null;
  }
}
// Ce que les deux regards ont affirmé, mis ensemble
export function reunir(l: Bilan[]): Bilan {
  const lus = l.filter((b) => !b.illisible);
  if (!lus.length) return { defauts: [], illisible: true };
  // Une petite main floue passe vite pour « déformée » : il faut que tous les regards la voient, puis la confirmation
  const defauts = [...new Set(lus.flatMap((b) => b.defauts))].filter((d) => d !== "corps" || lus.every((b) => b.defauts.includes(d))), de = <K extends "note" | "aide" | "doute">(k: K) => lus.find((b) => b[k] && (k === "doute" || b.defauts.length))?.[k];
  const [note, aide, doute] = [de("note"), de("aide"), de("doute")];
  return { defauts, dits: Object.assign({}, ...lus.map((b) => b.dits ?? {})), ...(note ? { note } : {}), ...(aide ? { aide } : {}), ...(doute && !defauts.includes("action") ? { doute } : {}) };
}
const FAMILLE = (d: Defaut) => (d === "objet" || d === "action" ? "fait" : d);
export const aConfirmer = (l: Bilan[], b: Bilan): Defaut[] => {
  const lus = l.filter((x) => !x.illisible);
  return b.defauts.filter((d) => d === "corps" || lus.length < 2 || !lus.every((x) => x.defauts.some((y) => FAMILLE(y) === FAMILLE(d))));
};
export function confirmes(b: Bilan, non: Defaut[]): Bilan {
  const defauts = b.defauts.filter((d) => !non.includes(d));
  const garde = (d: Defaut) => defauts.includes(d);
  return { defauts, ...(defauts.length && b.note ? { note: b.note } : {}), ...(b.aide && (garde("objet") || garde("action")) ? { aide: b.aide } : {}), ...(b.doute ? { doute: b.doute } : {}) };
}

export const bilan = (m: Partial<Mesures> | undefined, vu: Bilan | null): Bilan => ({ defauts: [...defautsMesures(m), ...(vu?.defauts ?? [])], ...(vu?.note ? { note: vu.note } : {}), ...(vu?.aide ? { aide: vu.aide } : {}), ...(vu?.doute ? { doute: vu.doute } : {}), ...(vu ? {} : { illisible: true }) });
