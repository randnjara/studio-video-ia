import assert from "node:assert/strict";
import { demandeRegard, descriptionImage, lireRegard } from "../src/lib/produit-en-main.ts";

const noms = { personnes: "personnes", produit: "produit" };
// Le geste choisi passe avant celui de l'IA ; « Auto » suit l'IA
const ia = '```json\n{"objet":"plastic bottle, 22 cm","prise":"cote","comment":"Right hand wraps the bottle at chest height"}\n```';
assert.equal(lireRegard(ia, "tenir").prise, "tenir");
assert.equal(lireRegard(ia, "auto").prise, "cote");
assert.equal(lireRegard(ia, "auto").objet, "plastic bottle, 22 cm");
// Sans réponse, réponse cassée ou prise inconnue : une prise simple
for (const r of [null, "", "désolé", "{cassé", '{"prise":"lancer"}']) {
  const v = lireRegard(r, "auto");
  assert.equal(v.prise, "tenir");
  assert.ok(v.comment);
}
const d = descriptionImage(lireRegard(ia, "tenir"), noms);
assert.match(d, /\bpersonnes\b/);
assert.match(d, /\bproduit\b/);
assert.match(d, /chest height\. The fingers/);
assert.match(d, /waist up/);
assert.ok(!/\bdecor\b/.test(d));
assert.match(descriptionImage(lireRegard(ia, "cote"), { ...noms, decor: "decor" }), /in the decor .*Full shot/);
assert.match(demandeRegard("montrer", "Savon"), /Savon[\s\S]*"montrer"/);
console.log("produit en main : OK");
