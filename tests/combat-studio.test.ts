import assert from "node:assert/strict";
import * as C from "../src/lib/combat-types.ts";

const lire = (p: object) => C.lireReglagesCombat(p as never, "p1");
const ok = (p: object) => {
  const r = lire(p);
  assert.notEqual(typeof r, "string", String(r));
  return r as C.ReglagesCombat;
};
const refuse = (p: object, motif: RegExp) => assert.match(String(lire(p)), motif);
const demande = "Two men fight in a street.";
// Manques et fichiers d'un autre projet
refuse({}, /Décrivez/);
refuse({ demande, sequences: [{ demande: " " }] }, /chaque séquence/);
refuse({ demande, moteur: "animate" }, /vidéo de gestes/);
refuse({ demande, moteur: "i2v" }, /part d'une image/);
refuse({ demande, moteur: "i2v", photo: "p2/photos/a.jpg" }, /part d'une image/);
refuse({ demande, moteur: "i2v", photo: "p1/photos/../a.jpg" }, /part d'une image/);
refuse({ demande, reference: "p1/mouvements/a.mp4" }, /image de départ ou un personnage/);
refuse({ demande, transformer: true, reference: "p1/mouvements/a.mp4" }, /vidéo à transformer/);
// Valeurs par défaut, et hors des limites
const d = ok({ demande, fps: 7, vitesse: 9, duree: "", categorie: "toString", effets: ["pluie", "pluie", "x"], intensite: 8 });
assert.deepEqual([d.fps, d.vitesse, d.duree, d.categorie, d.effets, d.intensite, d.resolution], [30, 2, 5, "realiste", ["pluie"], 2, "1080p"]);
assert.equal(ok({ demande, seed: "0" }).seed, 0);
// Moteur automatique et enchaînement
const m = (p: object) => C.planifierCombat(ok(p)).map((x) => x.moteur);
assert.deepEqual(m({ demande }), ["t2v"]);
assert.deepEqual(m({ demande, duree: 15 }), ["t2v", "i2v", "i2v"]);
assert.deepEqual(m({ demande, duree: 10, photo: "p1/photos/a.jpg" }), ["i2v", "i2v"]);
assert.deepEqual(m({ demande, duree: 10, personnages: [{ photo: "p1/photos/a.jpg" }], reference: "p1/mouvements/a.mp4" }), ["animate"]);
const v = C.planifierCombat(ok({ demande, duree: 10, photo: "p1/photos/a.jpg", reference: "p1/mouvements/a.mp4", personne: "plusieurs" }));
assert.deepEqual(v.map((x) => [x.moteur, x.geste, x.duree]), [["vace", 0, 5], ["vace", 5, 5]]);
const s = C.planifierCombat(ok({ demande, sequences: [{ demande: "a", duree: 5 }, { demande: "b", duree: 8, vitesse: 0.5 }, { demande: "c", moteur: "t2v" }] }));
assert.deepEqual(s.map((x) => [x.demandee, x.moteur, x.duree, x.vitesse, Boolean(x.coupe)]), [[0, "t2v", 5, 1, false], [1, "i2v", 4, 0.5, false], [1, "i2v", 4, 0.5, false], [2, "t2v", 5, 1, true]]);
assert.equal(C.dureeFinale(s), 26);
for (const duree of [1, 5.5, 5.6, 7.3, 11, 23.4, 61]) {
  const p = C.planifierCombat(ok({ demande, duree }));
  assert.ok(Math.abs(p.reduce((t, x) => t + x.duree, 0) - duree) <= 0.13 && p.every((x) => x.duree <= 5.75 && x.duree >= 1), `${duree} : ${p.map((x) => x.duree)}`);
}
// Textes
const g = ok({ demande, sequences: [{ demande: "jab" }, { demande: "low kick", moteur: "t2v" }], effets: ["fumee"], personnages: [{ photo: "p1/photos/a.jpg", nom: "Rado" }] });
const q = C.demandeCombat(g, C.planifierCombat(g));
for (const x of ["Number of clips: 2", "new shot", "smoke", "Picture 1: Rado", "Movement: jab"]) assert.ok(q.includes(x), x);
assert.match(C.consigneCombat(g, 2), /low kick/);
assert.deepEqual(C.lireTextesCombat('<think>{}</think>{"image":"i","clips":["a","b"]}', 2), { image: "i", clips: ["a", "b"] });
assert.equal(C.lireTextesCombat('{"clips":["a"]}', 2), null);
assert.equal(C.lireTextesCombat("non", 1), null);
assert.equal(C.textesSansIA(ok({ demande: "Un. Deux. Trois.", duree: 15 }), C.planifierCombat(ok({ demande: "Un. Deux. Trois.", duree: 15 }))).clips[2], "Trois.");
assert.ok(C.estUnCombat("The man on the left throws a punch and it lands on the jaw of the man on the right."));
assert.ok(!C.estUnCombat("A car drifts around the corner."));
assert.match(C.promptCombat(g, { camera: "autour" }, "A car drifts"), /^A car drifts\. .*circles/);
assert.ok(C.negatifDe(g).includes("blood") && !C.negatifDe({ ...g, effets: ["blessures"] }).includes("blood"));
console.log("Action & Combat Studio : OK");

// « ity farany » désigne la personne nommée juste avant, pas la dernière
assert.match(C.personneNommee("tafidina amin'ilay ankavia, dia mihemotra ity farany."), /mihemotra the latter \(the person named just before\)\./);
assert.equal(C.personneNommee("ny lehilahy farany no mihemotra"), "ny lehilahy farany no mihemotra");
