import assert from "node:assert/strict";
import { type Temps, compter, phraseTemps } from "../src/lib/temps.ts";
const s: { temps?: Temps } = {};
compter(s, { calcul: 190.4, attente: 12 });
compter(s, { calcul: 30 });
assert.deepEqual(s.temps, { calcul: 220, attente: 12 });
assert.match(phraseTemps(s.temps)[0], /3 min 40 s ; .* : 12 s/);
assert.deepEqual(phraseTemps(), []);
console.log("temps : ok");
