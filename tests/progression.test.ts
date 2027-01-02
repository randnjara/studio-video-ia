import assert from "node:assert/strict";
import { partDuTravail, pourcentage } from "../src/lib/progression.ts";

// La vie d'un travail : jamais en arrière, jamais 100 % avant la fin
const vie = [
  { detail: "demarrage", enFile: true }, { detail: "demarrage" }, { detail: "calcul", pct: 0 }, { detail: "calcul", pct: 50 }, { detail: "calcul", pct: 100 }, { detail: "finition", pct: 50 }, { detail: "envoi", pct: null },
].map(partDuTravail);
assert.deepEqual(vie, [...vie].sort((a, b) => a - b));
assert.ok(vie[0] === 0 && vie.at(-1)! < 1);
assert.equal(pourcentage([]), 0);
assert.equal(pourcentage([{ poids: 10, fait: 1 }]), 99);
assert.equal(pourcentage([{ poids: 15, fait: 1 }, { poids: 275, fait: 0 }, { poids: 40, fait: 0 }]), 4);
assert.equal(pourcentage([{ poids: 1, fait: 5 }, { poids: 1, fait: -3 }]), 50);
console.log("progression : OK");
