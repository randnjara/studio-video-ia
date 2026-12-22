import assert from "node:assert/strict";
import { actionProduit, demandeRegard, descriptionImage, lireRegard } from "../src/lib/produit-en-main.ts";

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
assert.match(demandeRegard("montrer"), /"montrer"/);
// Plusieurs produits réunis sur une planche
const trois = descriptionImage(lireRegard(ia, "tenir"), noms, 3);
assert.match(trois, /sheet showing 3 different products/);
assert.match(trois, /Exactly 3 products/);
assert.ok(!/Only one produit/.test(trois));
assert.match(demandeRegard("auto", 3), /3 different products/);
assert.ok(!/different products/.test(demandeRegard("auto")));
assert.match(actionProduit("tenir", 3), /^Les 3 produits/);
assert.match(actionProduit("tenir"), /sans le lâcher/);
console.log("produit en main : OK");
