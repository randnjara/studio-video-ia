import assert from "node:assert/strict";
import { decouperPrises, promptPrise } from "../src/lib/prises-objets.ts";
assert.deepEqual(decouperPrises(0, 5), []);
assert.deepEqual(decouperPrises(2, 5), [{ cibles: [0, 1], duree: 5, moments: [1.9, 4.7] }]);
for (const n of [1, 2, 3, 4, 7, 12])
  for (const d of [0.5, 3, 5, 9, 20, 90]) {
    const p = decouperPrises(n, d);
    assert.deepEqual(p.flatMap((x) => x.cibles), Array.from({ length: n }, (_, i) => i), "chaque objet une fois, dans l'ordre");
    assert.ok(p.every((x) => x.duree >= 3 && x.duree <= 6 && x.moments.length === x.cibles.length && x.moments.every((m) => m < x.duree)));
  }
const t = promptPrise("A woman stands behind a counter", ["the blue box", "the red box"], "the gold box");
assert.ok(t.indexOf("puts it back") < t.indexOf("comes down to the blue box") && t.indexOf("lowers the blue box") < t.indexOf("comes down to the red box"));
assert.match(t, /^A woman stands behind a counter\. /);
console.log("prises d'objets : OK");
