import assert from "node:assert/strict";
import { type ClipControle, type Reprise, controlerClips, phrasesControle, revenir } from "../src/lib/controle-clips.ts";
import { type Bilan } from "../src/lib/controle-types.ts";

type S = { clips: ClipControle[]; reprise?: Reprise<ClipControle> };
const clip = (k: number, x: Partial<ClipControle> = {}): ClipControle => ({ texte: `clip ${k}`, ok: true, video: `v${k}.mp4`, image: `i${k}.jpg`, ...x });
const bon: Bilan = { defauts: [] }, objet: Bilan = { defauts: ["objet"], aide: "verre" }, action: Bilan = { defauts: ["action"] }, muet: Bilan = { defauts: [], illisible: true };
// vus : ce que l'IA répond pour chaque vidéo
const outils = (s: S, vus: Record<string, Bilan>, mesures = true) => ({
  mesurer: async (t: NonNullable<ClipControle["verif"]>) => { if (mesures) t.mesures = { noir: 0, fige: 0, coupe: 0 }; return (t.ok = true); },
  // muet : rien de lisible, comme quand l'IA ne répond pas
  questionner: async <T>(_: string, __: string, image: string, ___: (t?: string) => T | null, secours: () => T) => { const b = vus[s.clips.find((c) => c.verif?.planche === image)!.video!] ?? bon; return b === muet ? secours() : (b as T); },
  lien: async (c: string) => c, depot: async (c: string) => c,
});
const refait = (s: S) => s.clips.forEach((c) => (c.ok = true));

// Tout va bien : rien ne change
let s: S = { clips: [clip(0), clip(1)] };
assert.equal(await controlerClips(s, "b", 1, outils(s, {})), "fini");
assert.equal(s.reprise, undefined);
// Une action ratée au milieu : elle seule est refaite, et arrive sur la même image
s = { clips: [clip(0), clip(1), clip(2)] };
assert.equal(await controlerClips(s, "b", 1, outils(s, { "v1.mp4": action })), "refaire");
assert.deepEqual(s.clips.map((c) => c.ok), [true, false, true]);
assert.equal(s.clips[1].fin, "i1.jpg");
assert.notEqual(s.clips[1].video, "v1.mp4");
refait(s);
assert.equal(await controlerClips(s, "b", 1, outils(s, {})), "fini");
assert.equal(s.reprise!.gardee, "nouvelle");
assert.match(phrasesControle(s).join(), /séquence 2 a été refaite/i);
// Mauvais objet : la suite, partie de cette image, est refaite aussi, mais pas après un nouveau départ
s = { clips: [clip(0), clip(1), clip(2, { depart: "d.jpg" })] };
assert.equal(await controlerClips(s, "b", 1, outils(s, { "v0.mp4": objet })), "refaire");
assert.deepEqual(s.clips.map((c) => c.ok), [false, false, true]);
assert.equal(s.clips[0].aide, "verre");
// La nouvelle prise n'est pas meilleure : l'ancienne revient, et rien n'est refait une deuxième fois
refait(s);
assert.equal(await controlerClips(s, "b", 1, outils(s, { "b-sequence0-r.mp4": objet })), "fini");
assert.equal(s.reprise!.gardee, "ancienne");
assert.equal(s.clips[0].video, "v0.mp4");
assert.match(phrasesControle(s).join(), /mauvais objet/);
// Le calcul de la nouvelle prise échoue, ou l'IA ne répond pas : la vidéo sort quand même
s = { clips: [clip(0)] };
await controlerClips(s, "b", 1, outils(s, { "v0.mp4": action }));
assert.equal(revenir(s), true);
assert.equal(s.clips[0].video, "v0.mp4");
assert.equal(revenir(s), false);
s = { clips: [clip(0)] };
assert.equal(await controlerClips(s, "b", 1, outils(s, { "v0.mp4": muet })), "fini");
assert.match(phrasesControle(s).join(), /Non vérifié : la vidéo/); // jamais compté comme réussi en silence
s = { clips: [clip(0)] };
assert.equal(await controlerClips(s, "b", 1, outils(s, {}, false)), "fini");
// Un écran géré par le studio : le petit geste n'est pas jugé
s = { clips: [clip(0, { inter: { usage: {} } })] };
assert.equal(await controlerClips(s, "b", 1, outils(s, { "v0.mp4": action })), "fini");
// Aucun doigt sur un écran qui devait être touché : refait, et le texte donné au moteur le demande
s = { clips: [clip(0, { inter: { usage: { neutre: "She holds the phone." } } })] };
assert.equal(await controlerClips(s, "b", 1, outils(s, {}), undefined, () => true), "refaire");
assert.match((s.clips[0].inter!.usage as { neutre: string }).neutre, /^She holds the phone\. .*index finger touches/);
// Ce qui était déjà fait avant une retouche n'est pas recontrôlé
s = { clips: [clip(0, { garde: true })] };
assert.equal(await controlerClips(s, "b", 1, outils(s, { "v0.mp4": action })), "fini");
console.log("contrôle des clips : OK");
