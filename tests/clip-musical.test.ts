import assert from "node:assert/strict";
import * as C from "../src/lib/clip-types.ts";

const base = { chanson: "p1/voix/a.mp3", photos: ["p1/photos/a.jpg"] };
const refuse = (p: object, motif: RegExp) => assert.match(String(C.lireReglagesClip({ ...base, ...p }, "p1")), motif);
const ok = (p: object = {}) => {
  const r = C.lireReglagesClip({ ...base, ...p }, "p1");
  assert.notEqual(typeof r, "string", String(r));
  return r as C.ReglagesClip;
};
// Manques et fichiers d'un autre projet
refuse({ chanson: undefined }, /chanson/);
refuse({ chanson: "p2/voix/a.mp3" }, /chanson/);
refuse({ photos: [] }, /photo/);
refuse({ photos: ["p1/photos/a.jpg", "p1/photos/../b.jpg"] }, /photo/);
refuse({ debut: 10, fin: 11 }, /2 secondes/);
const d = ok({ melange: "toString", format: "4:3", fin: "" });
assert.deepEqual([d.melange, d.rythme, d.decors, d.qualite, d.danse, d.format, d.fin], ["equilibre", "normal", "varies", "haute", true, "16:9", undefined]);
assert.equal(ok({ danse: false }).danse, false);
assert.equal(ok({ danse: false, gestes: "p1/mouvements/a.mp4" }).danse, true);

// Une chanson de 3 min à 118 temps/min, avec deux couplets et des passages sans voix
const temps = Array.from({ length: 354 }, (_, i) => 0.3 + (i * 60) / 118);
const analyse: C.Analyse = { duree: 180.02, tempo: 118, temps, phase: 2, chante: [[12.2, 60], [75, 130.5], [150, 170]] };
for (const rythme of ["lent", "normal", "rapide"] as const)
  for (const melange of ["equilibre", "chant", "images"] as const) {
    const plans = C.planifierClip(analyse, ok({ rythme, melange, photos: ["p1/photos/a.jpg", "p1/photos/b.jpg"] }));
    // Les images se suivent sans trou, jusqu'à la dernière de la chanson : le son ne se décale jamais
    let i = 0;
    for (const p of plans) {
      assert.equal(Math.round(p.debut * C.IPS), i);
      i += p.images;
      const s = C.dureePlan(p);
      assert.ok(s >= 1.9 && s <= (p.genre === "chant" ? 6.9 : 5.3), `${p.genre} de ${s} s`);
      // Aucun plan chanté là où personne ne chante
      if (p.genre === "chant") assert.ok(analyse.chante.some(([a, b]) => p.debut < b && p.debut + s > a));
    }
    assert.equal(i, Math.floor(180.02 * C.IPS));
    // Toutes les coupes sont sur un temps de la musique
    for (const p of plans.slice(1)) assert.ok(temps.some((t) => Math.abs(t - p.debut) < 0.02));
    const n = (g: string) => plans.filter((p) => p.genre === g).length;
    assert.ok(n("chant") && n("danse") && n("scene"));
  }
const part = (melange: string) => C.planifierClip(analyse, ok({ melange })).filter((p) => p.genre === "chant").length;
assert.ok(part("chant") > part("equilibre") && part("equilibre") > part("images"));
assert.ok(C.planifierClip(analyse, ok({ danse: false })).every((p) => p.genre !== "danse"));
// Extrait très court, instrumental, sans rythme repéré
assert.deepEqual(C.planifierClip({ duree: 2.5, tempo: 0, temps: [], phase: 0, chante: [[0, 2.5]] }, ok()).map((p) => [p.genre, p.images]), [["chant", 75]]);
assert.ok(C.planifierClip({ duree: 20, tempo: 0, temps: [], phase: 0, chante: [] }, ok()).every((p) => p.genre !== "chant"));
for (let s = 2; s < 40; s += 0.37) assert.ok(C.planifierClip({ ...analyse, duree: s, chante: [[0, s]] }, ok()).every((p) => C.dureePlan(p) >= 1.9));

// Textes
assert.equal(C.lirePlans('{"shots":[{"image":"a","action":"b"}]}', 2), null);
assert.equal(C.lirePlans('{"shots":[{"image":"a","action":""}]}', 1), null);
assert.deepEqual(C.lirePlans('<think>{x}</think>```json\n{"shots":[{"image":" a ","action":"b"}]}```', 1), [{ image: "a", action: "b" }]);
assert.match(C.demandePlans(ok({ demande: "eny amoron-dranomasina" }), C.planifierClip(analyse, ok()), [0, 1], []), /ranomasina[\s\S]*2 shots[\s\S]*\n2\. /);
assert.match(C.promptPlan("chant", "She smiles"), /She smiles\./);
assert.doesNotMatch(C.promptPlan("danse", "x"), /sings/);
assert.ok(C.minutesDeCalcul(180, ok()) > C.minutesDeCalcul(180, ok({ qualite: "rapide" })));
console.log("clip musical : ok");
