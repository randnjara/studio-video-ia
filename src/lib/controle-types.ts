// Contrôle d'un clip fini avant de le montrer : des mesures (worker/controle.py), puis le regard de l'IA du PC sur six images.
// Seul un défaut net fait refaire le clip, une fois ; la meilleure des deux prises est gardée. Sans import (tests/controle.test.ts).

export type Mesures = { noir: number; fige: number; coupe: number; mouvement: number };
export type Defaut = "noir" | "fige" | "coupe" | "action" | "objet" | "personne" | "double" | "corps" | "doigt" | "tenue" | "texte" | "etat";
// aide : phrase ajoutée à la demande quand le clip est refait
export type Bilan = { defauts: Defaut[]; note?: string; aide?: string; illisible?: boolean; doute?: string }; // doute : à regarder par la personne, sans refaire le clip

export const DEFAUTS: Record<Defaut, string> = {
  noir: "image noire", fige: "image arrêtée", coupe: "coupe au milieu du mouvement", action: "l'action demandée n'est pas faite", objet: "le mauvais objet est utilisé",
  personne: "une personne apparaît ou disparaît", doigt: "le geste sur l'écran n'est pas au bon endroit", double: "un objet ou une personne est en double", corps: "corps ou main déformés", tenue: "un visage ou un vêtement change", texte: "un texte ou un logo change", etat: "un objet n'est pas là où l'histoire le laisse",
};
// Ce qui gêne le plus d'abord : sert à garder la meilleure de deux prises
const POIDS: Record<Defaut, number> = { noir: 10, coupe: 8, fige: 6, personne: 6, double: 5, action: 5, objet: 5, doigt: 5, corps: 4, tenue: 5, texte: 3, etat: 5 };
export const gravite = (b: Bilan) => b.defauts.reduce((s, d) => s + POIDS[d], 0);

export function defautsMesures(m: Partial<Mesures> | undefined): Defaut[] {
  if (!m) return [];
  return [...((m.noir ?? 0) > 0.08 ? ["noir" as const] : []), ...((m.fige ?? 0) > 0.5 ? ["fige" as const] : []), ...((m.coupe ?? 0) > 3 ? ["coupe" as const] : [])];
}

// Deux questions courtes plutôt qu'une longue : ce qui est fait, puis ce qui est en trop ou abîmé
const PLANCHE = "You check one short film clip before it is shown. The picture is a sheet of numbered pictures taken from the clip, in time order. You also receive what was asked. Say what is REALLY visible, not what should be there.";
export const CONSIGNE_CONTROLE_CLIP = `${PLANCHE} Reply with ONE JSON object only:
{"seen": ["1: ...", "2: ..."], "people_first": 1, "people_last": 1, "people_change_asked": false, "main_action": "...", "main_action_visible": "yes", "asked_object": "...", "used_object": "...", "same_object": true, "end_wrong": ""}
- "seen": for each picture, in a few words: where the hands are, which object each hand holds, what touches the mouth, where the objects are.
- "people_first" / "people_last": people visible in the first and in the last picture, even partly. Pictures on a wall or a screen do not count. "people_change_asked": true if the request makes somebody arrive, leave or go out of the picture, or moves the camera.
- "main_action": the most important thing asked, in a few words; when several things are asked, the one that matters most at the end. "main_action_visible": "yes", "partly", or "no" only if nothing in the pictures shows it or its result. Something small, quick or hidden between two pictures (a tap, a smile, a look, a word) is "yes".
- "asked_object": the object that the main action must use, "" if none. "used_object": the one really used. "same_object": false only if it is clearly ANOTHER object. The same object full, empty, open, moved or seen from another side is the same object.
- "end_wrong": only when "Expected at the end" is given: compare it with the LAST picture, thing by thing, and name the thing that is clearly in the hands of another person, in another place, still full or empty when it should not be; "" when it fits, when it is hidden, when a hand still touches it where it stands, or when only the side, the exact spot or the way it is held differs.
Left and right of a person who faces the camera are reversed: that is never a defect. Be fair: if you hesitate, there is no defect.`;
export const CONSIGNE_INTRUS = `${PLANCHE} Look only for things that are too many, changed or broken. Reply with ONE JSON object only:
{"objects": [{"name": "...", "first": 1, "most": 1, "why": ""}], "duplicate": "", "ghost": "", "look_changed": "", "print_changed": "", "deformed": ""}
- "objects": every loose thing on the tables, on the floor and in the hands, its parts of glass and its pale or half transparent copies included; look at BOTH sides of the picture and behind the people. "first": how many of it are visible in picture 1; "most": the greatest number visible together in any ONE later picture; "why": only when "most" is bigger, where each of them stands, and "arrives" if the request or a hand brings the new one in, or if the camera moved and shows more of the place.
- "duplicate": a person or an object that is clearly visible two times in the SAME picture although only one exists, "" if none. Things that look alike and were already there in picture 1 are not duplicates.
- "ghost": a person or an object that is see-through, or drawn twice one over the other with two shifted outlines, in any picture; "" if none. A hand, or a thing that a hand is moving, blurred or doubled by speed is normal and never a ghost.
- "look_changed": the same person clearly has another face, hair, skin or garment (kind or colour) in a later picture than in picture 1, and the request does not ask for it; "" if none. Another light, pose or angle is not a change.
- "print_changed": a text, number or logo on a real object, large and sharp in picture 1, that reads differently or is broken in a later picture; never what a display shows; "" if none.
- "deformed": a clearly broken body seen in two or more pictures (three arms, a melted face, a hand without fingers), "" if none.
Be fair: if you hesitate, there is no defect.`;

export const demandeControleClip = (texte: string, etat?: string[]) => `What was asked: ${texte.trim().slice(0, 4000)}${etat?.length ? `\nExpected at the end: ${etat.join(" ")}` : ""}`;

// Ce que l'IA a vu, en défauts ; null : réponse illisible
const objetJson = (texte?: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(texte?.match(/\{[\s\S]*\}/)?.[0] ?? "null") as Record<string, unknown> | null;
  } catch {
    return null;
  }
};
const dit = (v: unknown) => (typeof v === "string" && !/^\s*(none|no|n\/a|nothing|false|-)?\s*\.?$/i.test(v) ? v.trim() : "");
const rendre = (trouves: [Defaut, string][], aide = "", doute = ""): Bilan => {
  const note = trouves.map((x) => x[1]).filter(Boolean).join(" ; ").slice(0, 300);
  return { defauts: [...new Set(trouves.map((x) => x[0]))], ...(note ? { note } : {}), ...(aide ? { aide: aide.slice(0, 300) } : {}), ...(doute ? { doute: doute.slice(0, 200) } : {}) };
};
export function lireControleClip(texte?: string): Bilan | null {
  const o = objetJson(texte);
  if (!o || !("main_action_visible" in o)) return null;
  const [a, b] = [Number(o.people_first), Number(o.people_last)], action = dit(o.main_action), [voulu, pris] = [dit(o.asked_object), dit(o.used_object)];
  const t: [Defaut, string][] = [];
  if (o.main_action_visible === "no") t.push(["action", action]);
  if (o.same_object === false && voulu && pris) t.push(["objet", `${voulu} / ${pris}`]);
  if (o.people_change_asked !== true && Number.isFinite(a) && Number.isFinite(b) && a !== b) t.push(["personne", ""]);
  if (dit(o.end_wrong)) t.push(["etat", dit(o.end_wrong)]);
  const vus = t.map((x) => x[0]);
  return rendre(t, vus.includes("objet") ? `The object used is the ${voulu}; the ${pris} is not touched.` : vus.includes("action") && action ? `Clearly visible from start to end: ${action}.` : "", o.main_action_visible === "partly" ? action : "");
}
export function lireIntrus(texte?: string): Bilan | null {
  const o = objetJson(texte);
  if (!o || !("duplicate" in o)) return null;
  const t: [Defaut, string][] = [];
  // Compter voit ce que la question « y a-t-il un double ? » laisse passer (deuxième cruche à demi transparente, 02/01/2027)
  const enTrop = (Array.isArray(o.objects) ? (o.objects as Record<string, unknown>[]) : []).find((x) => Number(x?.first) >= 1 && Number(x?.most) > Number(x?.first) && dit(x?.why) && !/arriv|bring|brought|camera/i.test(dit(x?.why)));
  const double = dit(o.ghost) || dit(o.duplicate) || (enTrop ? `${dit(enTrop.name)}: ${dit(enTrop.why)}` : "");
  if (double) t.push(["double", double]);
  if (dit(o.look_changed)) t.push(["tenue", dit(o.look_changed)]);
  if (dit(o.print_changed)) t.push(["texte", dit(o.print_changed)]);
  if (dit(o.deformed)) t.push(["corps", dit(o.deformed)]);
  return rendre(t);
}

// Une réponse change d'un regard à l'autre : un défaut compte quand deux regards sur trois le voient. Un clip sans défaut ne demande
// qu'un regard par question. « action », « objet » et « etat » disent souvent la même chose avec d'autres mots, comme « double » et « tenue ».
const FAMILLE: Partial<Record<Defaut, string>> = { action: "fait", objet: "fait", etat: "fait", double: "trop", tenue: "trop" };
const famille = (d: Defaut) => FAMILLE[d] ?? d;
export const REGARDS = 3;
// null : il faut encore un regard
export function trancher(l: Bilan[]): Bilan | null {
  const lus = l.filter((b) => !b.illisible), vu = (d: Defaut) => lus.filter((b) => b.defauts.some((x) => famille(x) === famille(d))).length;
  const tous = [...new Set(lus.flatMap((b) => b.defauts))], surs = tous.filter((d) => vu(d) >= 2);
  if (l.length < REGARDS && (!lus.length || tous.some((d) => vu(d) === 1))) return null;
  if (!lus.length) return { defauts: [], illisible: true };
  const de = lus.find((b) => b.defauts.some((d) => surs.includes(d))), doute = lus.find((b) => b.doute)?.doute;
  return { defauts: surs, ...(de?.note ? { note: de.note } : {}), ...(de?.aide ? { aide: de.aide } : {}), ...(doute && !surs.includes("action") ? { doute } : {}) };
}
export const ensemble = (a: Bilan, b: Bilan): Bilan => {
  const note = [a.note, b.note].filter(Boolean).join(" ; ");
  return { ...a, defauts: [...a.defauts, ...b.defauts], ...(note ? { note } : {}), ...(a.illisible || b.illisible ? { illisible: true } : {}) };
};

export const bilan = (m: Partial<Mesures> | undefined, vu: Bilan | null): Bilan => ({ defauts: [...defautsMesures(m), ...(vu?.defauts ?? [])], ...(vu?.note ? { note: vu.note } : {}), ...(vu?.aide ? { aide: vu.aide } : {}), ...(vu?.doute ? { doute: vu.doute } : {}), ...(vu && !vu.illisible ? {} : { illisible: true }) });
