// Le texte écrit pour le moteur dit-il toute la demande, et rien d'autre ? L'IA relit ce qu'elle a écrit avant que la carte ne calcule :
// un geste inventé ou oublié coûte une phrase ici, un clip entier plus tard. Sans import (tests/fidelite.test.ts).
export type Fidelite = { manque: string[]; ajoute: string[]; voulu?: string[] }; // voulu : ce que la demande veut, à garder dans une réécriture
export const CONSIGNE_FIDELITE = `You compare a person's request (any language, often Malagasy or French, with spelling mistakes) with the English film texts written from it. Understand the meaning.
Reply with ONE JSON object only: {"asked": [{"action": "...", "written": "..."}], "missing": ["..."], "added": ["..."], "changed": ["..."]}
- "asked": every action, state and detail the request asks for, in order, in short English; "written": the exact words of the clips where it is DONE, "" when no clip does it. A thing that is only visible, described or present is not done: "a button is visible" does not press it.
- "missing": actions or details of "asked" that no clip does. A thing said with other words is not missing.
- "added": new ACTIONS, people or objects in the clips that change the story and that the request does not ask for: somebody drinks, taps twice, hands over, walks away, opens something, another person comes.
- "changed": a thing done with another object, by another person, in another order, another number of times, in another place, with the other hand, or in the opposite direction than the one asked.
- Ordinary steps of an action are part of it, never "added": reaching, lifting, holding at chest height, drinking then putting the glass down, walking past things, swinging arms, receiving with both hands what is given.
Never report: how a movement is described (which arm, fingers, height, approach, putting a hand back), what the idle arm, the eyes, the face or the camera do, natural small movements, the mouse or touchpad used for a computer and everything a hand does with it (moving it, pointing, clicking is how a thing is chosen or pressed on a computer), looking at what is used, something already visible in the picture, or a detail needed to do the action asked (taking an object before showing it). If you hesitate, report nothing.`;
export const demandeFidelite = (demande: string, textes: string[]) => `Request: ${demande.trim().slice(0, 6000)}\n${textes.map((t, k) => `Clip ${k + 1}: ${t}`).join("\n")}`;

export function lireFidelite(texte?: string | null): Fidelite | null {
  const m = (texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as Record<string, unknown>;
    if (!Array.isArray(o.missing) || !Array.isArray(o.added)) return null;
    const l = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && x.trim().length > 2 && !/^(none|nothing|n\/a)\b/i.test(x.trim())).map((x) => x.trim().slice(0, 200)).slice(0, 6);
    const voulu = (Array.isArray(o.asked) ? (o.asked as Record<string, unknown>[]) : []).filter((x) => typeof x?.action === "string" && x.action);
    const oublie = voulu.filter((x) => typeof x.written === "string" && !x.written.trim()).map((x) => x.action);
    return { manque: [...new Set([...l(o.missing), ...l(o.changed), ...l(oublie)])], ajoute: l(o.added), ...(voulu.length ? { voulu: l(voulu.map((x) => x.action)) } : {}) };
  } catch {
    return null;
  }
}
export const fidele = (f: Fidelite) => !f.manque.length && !f.ajoute.length;
// doute : un premier avis mauvais ; reecrire : les textes sont à refaire ; meilleur : la version la plus fidèle vue jusqu'ici ; reste : ce qui manque encore à la fin
export type Relecture = { doute?: boolean; remarques?: Fidelite; reecrire?: boolean; essais?: number; avant?: string[]; meilleur?: { textes: string[]; f: Fidelite }; reste?: string[]; fini?: boolean; raison?: string };
const REECRITURES = 2;
// Ce qu'un avis change. Un oubli coûte bien plus qu'un détail en trop : la version la plus fidèle est gardée, et ce qui y manque encore est dit à la
// personne, jamais passé sous silence (t-ordi-11, 02/01/2027 : le choix de la photo était oublié deux fois, le studio calculait quand même)
export function avisRelecture(r: Relecture, f: Fidelite, textes: string[]): string[] {
  const poids = (x: Fidelite) => 3 * x.manque.length + x.ajoute.length;
  if (fidele(f)) return Object.assign(r, { fini: true, reste: [] }) && textes;
  // Un texte juste a été réécrit, et a perdu ses deux clics, sur un seul avis (r-ordi-11, 02/01/2027) : il en faut deux
  if (!r.avant && !r.doute) return Object.assign(r, { doute: true }) && textes;
  if (!r.meilleur || poids(f) < poids(r.meilleur.f)) r.meilleur = { textes, f };
  if ((r.essais ?? 0) < REECRITURES) return Object.assign(r, { remarques: f, reecrire: true }) && textes;
  return Object.assign(r, { fini: true, reste: r.meilleur.f.manque }) && r.meilleur.textes;
}
// Ajouté à la demande quand les textes sont réécrits
export const remarques = (f: Fidelite, essais = 0) =>
  `\n${essais ? "The version written again was still wrong." : "A first version was wrong."}${f.manque.length ? ` It must also respect: ${f.manque.join("; ")}. Each of these gets its own sentence, which names the thing and the gesture that does it; looking at a thing is not doing it.` : ""}${f.ajoute.length ? ` Remove what was never asked: ${f.ajoute.join("; ")}.` : ""}${f.voulu?.length ? ` Keep every action that was asked, each one really done: ${f.voulu.join("; ")}.` : ""} Write all the clips again, faithful to the request.`;
