import assert from "node:assert/strict";
import { bornesVoix, couperA } from "../src/lib/decoupe-voix.ts";

// Longueurs exactes sans les silences
assert.deepEqual(bornesVoix(120, 5), Array.from({ length: 25 }, (_, i) => i * 5));
assert.equal(bornesVoix(120, 10).length, 13);
assert.equal(bornesVoix(120, 1).length, 121);
// Un reste de moins d'une seconde rejoint le morceau d'avant
assert.deepEqual(bornesVoix(10.4, 5), [0, 5, 10.4].map((x) => (x === 10.4 ? 10.4 : x)));
assert.deepEqual(bornesVoix(12, 5), [0, 5, 10, 12]);
assert.deepEqual(bornesVoix(3, 5), [0, 3]);

// Silence à 4,2–4,5 s : la première coupe y tombe
const n = Array.from({ length: 1500 }, (_, i) => (i * 0.02 >= 4.2 && i * 0.02 < 4.5 ? 0 : 1));
const b = bornesVoix(30, 5, n);
assert.ok(b[1] >= 4.2 && b[1] <= 4.5, String(b[1]));
// Partout : tout est couvert, jamais plus long que demandé (sauf le reste ajouté au dernier), jamais moins d'une seconde
for (const l of [1, 1.5, 2, 5, 10, 37]) {
  const x = bornesVoix(30, l, n);
  assert.equal(x[0], 0);
  assert.equal(x.at(-1), 30);
  x.slice(1).forEach((f, i) => {
    assert.ok(f - x[i] >= 1 - 1e-6, `${l} : ${x[i]}-${f}`);
    if (i < x.length - 2) assert.ok(f - x[i] <= l + 1e-6);
  });
}
assert.deepEqual(couperA([0, 10], 4), [0, 4, 10]);
assert.equal(couperA([0, 10], 0.5), null);
assert.equal(couperA([0, 10], 9.6), null);
console.log("decoupe-voix : ok");
