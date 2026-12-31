import assert from "node:assert/strict";
import { decouper, demandeTextes, lireClips, lireEcran, lireImprimes, lireReglages, partagerPhrases, promptDuClip, textesDeSecours } from "../src/lib/animation-types.ts";

const base = { photo: "p1/photos/a.jpg", prompt: "Elle lève la main.", duree: 5 };
const ok = (p: object) => {
  const r = lireReglages(p, "p1");
  assert.notEqual(typeof r, "string", String(r));
  return r as Exclude<typeof r, string>;
};
// Fichiers d'un autre projet refusés, manques annoncés
assert.equal(typeof lireReglages({ ...base, photo: "p2/photos/a.jpg" }, "p1"), "string");
assert.equal(typeof lireReglages({ ...base, photo: "p1/photos/../x" }, "p1"), "string");
assert.equal(typeof lireReglages({ ...base, prompt: " " }, "p1"), "string");
assert.equal(typeof lireReglages({ source: "p1/mouvements/v.mp4", duree: 5 }, "p1"), "object"); // la voix est facultative partout
// Valeurs par défaut et champs vides
const d = ok({ ...base, seed: "", etapes: "", guidage: "" });
assert.deepEqual([d.resolution, d.format, d.fps, d.synchro, d.etapes, d.guidage], ["1080p", "9:16", 30, false, undefined, undefined]);
for (const [v, fps] of [["auto", "auto"], ["23.976", 23.976], ["29.97", 29.97], ["8", 8], ["120", 120], ["37", 30], ["", 30]]) assert.equal(ok({ ...base, fps: v }).fps, fps);
assert.ok(d.seed >= 0);
assert.equal(ok({ ...base, seed: "0" }).seed, 0);
assert.equal(ok({ ...base, voix: "p1/voix/a.mp3" }).synchro, true);
assert.equal(ok({ ...base, voix: "p1/voix/a.mp3", synchro: false }).synchro, false);
assert.equal(ok({ ...base, format: "origine" }).format, "9:16");
assert.equal(ok({ source: "p1/mouvements/v.mp4", voix: "p1/voix/a.mp3", format: "origine", duree: 60 }).format, "origine");
// Objets imprimés de la photo
assert.deepEqual(lireImprimes('```json\n{"objets":[{"nom":"a","boite":[112,700,225,778]},{"boite":[5,5,8,8]},{"boite":[0,0,1200,9]},{}]}\n```'), [[112, 700, 225, 778]]);
assert.deepEqual(lireImprimes('{"objets": []}'), []);
assert.equal(lireImprimes("je ne sais pas"), null);
// Clips
const k = (t: number, n = "k") => ({ photo: `p1/photos/${n}.jpg`, t });
const bouts = (p: object) => decouper(ok({ ...base, ...p }));
assert.deepEqual([1, 5.016, 5.5, 5.6, 11, 60].map((duree) => bouts({ duree }).length), [1, 1, 1, 2, 2, 11]);
// Images clés : arrivée et départ exacts, séquences bout à bout au pas du modèle
const c3 = bouts({ duree: 12, cles: [k(8, "b"), k(4, "a")], fin: "p1/photos/f.jpg" });
assert.deepEqual(c3.map((q) => [q.debut, q.duree, q.depart, q.fin]), [
  [0, 4, "p1/photos/a.jpg", "p1/photos/a.jpg"], [4, 4, "p1/photos/a.jpg", "p1/photos/b.jpg"], [8, 4, "p1/photos/b.jpg", "p1/photos/f.jpg"],
]);
const loin = bouts({ duree: 14, cles: [k(10)] });
assert.deepEqual(loin.map((q) => [q.debut, q.duree, Boolean(q.depart), Boolean(q.fin)]), [[0, 5, true, false], [5, 5, false, true], [10, 4, true, false]]);
for (const duree of [1, 3.3, 7.77, 23.4, 61]) {
  const l = bouts({ duree, actions: [{ debut: 0.4, fin: 3, texte: "a" }, { debut: duree / 2, fin: duree, texte: "b" }] });
  l.forEach((q, i) => {
    assert.ok(q.duree > 0 && q.duree <= 5.5 && Number.isInteger(q.duree * 4), `${duree} ${q.duree}`);
    assert.equal(q.debut, i ? l[i - 1].debut + l[i - 1].duree : 0);
  });
  assert.ok(l.at(-1)!.debut + l.at(-1)!.duree >= duree - 1e-6);
}
assert.equal(typeof lireReglages({ ...base, cles: [k(0.5)] }, "p1"), "string");
assert.equal(typeof lireReglages({ ...base, cles: [k(2), k(2.5)] }, "p1"), "string");
assert.equal(typeof lireReglages({ ...base, cles: [k(9)] }, "p1"), "string");
assert.equal(typeof lireReglages({ ...base, cles: [{ photo: "p2/photos/a.jpg", t: 2 }] }, "p1"), "string");
assert.equal(typeof lireReglages({ ...base, actions: [{ debut: 3, fin: 2, texte: "x" }] }, "p1"), "string");
// Timeline : le mouvement ouvre sa séquence et va dans le bon clip
const g2 = ok({ ...base, prompt: "", duree: 8, actions: [{ debut: 0, fin: 3, texte: "prend" }, { debut: 3, fin: 8, texte: "montre" }] });
const q2 = decouper(g2);
assert.deepEqual(q2.map((q) => q.debut), [0, 3]);
assert.deepEqual(textesDeSecours(g2, q2), ["prend", "montre"]);
assert.match(demandeTextes(g2, q2), /Clip 2: 3\.0 s to 8\.0 s\. Movements: from 0\.0 s to 5\.0 s of this clip: montre/);
assert.ok(partagerPhrases("", 2).every(Boolean));
assert.deepEqual(lireClips('```json\n{"clips":["a b","c"]}\n```', 2), ["a b", "c"]);
assert.equal(lireClips('{"clips":["a"]}', 2), null);
assert.equal(lireClips("rien", 1), null);
assert.deepEqual(partagerPhrases("Un. Deux. Trois. Quatre.", 2), ["Un. Deux.", "Trois. Quatre."]);
assert.equal(partagerPhrases("Un.", 3).length, 3);
assert.ok(promptDuClip("She waves", true).startsWith("She waves. The person talks"));
console.log("animation-voix : ok");

// Suite d'une vidéo : la première séquence part de la fin de l'autre, pas de la photo ; les suivantes s'enchaînent
const gs = { ...ok({ ...base, duree: 8 }), suite: "p0" };
assert.deepEqual(decouper(gs).map((q) => q.depart), [undefined, undefined]);
assert.match(demandeTextes(gs, decouper(gs)), /last picture of the previous video/);
assert.doesNotMatch(demandeTextes(d, decouper(d)), /previous video/);

// Jeu sur l'écran : coins dans l'ordre, fichier du projet, déplacements complets et remis dans l'ordre du temps
const coins = [[0.2, 0.1], [0.8, 0.1], [0.8, 0.5], [0.2, 0.5]];
const jeu = { genre: "video", coins, jeu: "p1/mouvements/j.mp4", depart: 2 };
assert.deepEqual(lireEcran(jeu, "p1"), { ...jeu, remplir: false });
for (const faux of [
  null, { ...jeu, genre: "autre" }, { ...jeu, jeu: "p2/mouvements/j.mp4" }, { ...jeu, jeu: "p1/mouvements/../j.mp4" }, { ...jeu, coins: coins.slice(1) },
  { ...jeu, coins: [coins[1], coins[0], coins[2], coins[3]] }, { ...jeu, coins: [...coins].reverse() }, { ...jeu, coins: [[0.2, 0.1], [1.2, 0.1], [0.8, 0.5], [0.2, 0.5]] }, { ...jeu, coins: coins.map(() => [0.5, 0.5]) },
]) assert.equal(typeof lireEcran(faux, "p1"), "string", JSON.stringify(faux));
const coup = (t: unknown) => ({ de: [0.3, 0.2], vers: [0.4, 0.3], t });
const pieces = lireEcran({ genre: "pieces", coins, case: 0.05, coups: [coup(3), coup(1)] }, "p1");
assert.deepEqual(typeof pieces === "object" && pieces.genre === "pieces" && pieces.coups.map((c) => c.t), [1, 3]);
for (const p of [{ coups: [] }, { coups: [{ de: [0.3, 0.2], t: 1 }] }, { coups: [coup(Number.NaN)] }, { case: "" }]) assert.equal(typeof lireEcran({ genre: "pieces", coins, case: 0.05, coups: [coup(1)], ...p }, "p1"), "string", JSON.stringify(p));

// Arrière-plan fixe : seulement si on le demande, et pour une image animée ; la caméra est alors dite fixe à Wan
assert.ok(!("fond" in (lireReglages(base, "p1") as object)));
assert.equal((lireReglages({ ...base, fond: "fixe" }, "p1") as { fond?: string }).fond, "fixe");
assert.ok(!("fond" in (lireReglages({ source: "p1/mouvements/v.mp4", voix: "p1/voix/v.mp3", duree: 5, fond: "fixe" }, "p1") as object)));
assert.match(promptDuClip("She waves", true, false, true), /Static shot/);
assert.doesNotMatch(promptDuClip("She waves", true, false, true), /tripod|camera is/); // Wan dessinait le trépied dans la scène
assert.doesNotMatch(promptDuClip("She waves", true), /Static shot/);
