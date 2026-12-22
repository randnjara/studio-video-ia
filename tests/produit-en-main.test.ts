import assert from "node:assert/strict";
import { actionLieux, actionProduit, demandePersonnes, demandeRegard, descriptionImage, lireNombre, lireRegard } from "../src/lib/produit-en-main.ts";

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
const trois = descriptionImage(lireRegard(ia, "tenir", 3), noms);
assert.match(trois, /sheet showing 3 different products/);
assert.match(trois, /Exactly 3 products/);
assert.ok(!/Only one produit/.test(trois));
assert.match(demandeRegard("auto", 3), /3 product photos/);
assert.ok(!/product photos/.test(demandeRegard("auto")));
assert.match(actionProduit(["tenir"], 3), /^Les 3 produits/);
assert.match(actionProduit(["tenir"]), /sans le lâcher/);
// Tenir puis montrer : les deux gestes, dans l'ordre choisi
assert.match(actionProduit(["tenir", "montrer"]), /tient déjà le produit.*Ensuite.*vers la caméra/);
assert.match(actionProduit(["cote", "tenir", "montrer"]), /à côté du produit.*en main.*puis.*vers la caméra/);
assert.match(actionProduit([]), /présente naturellement/);
// Trois photos du même produit : un seul produit
assert.equal(lireRegard('{"nombre":1,"objet":"soap"}', "auto", 3).nombre, 1);
assert.equal(lireNombre('{"nombre":2}', 3), 2);
for (const r of [null, '{"nombre":"x"}', '{"nombre":0}']) assert.equal(lireNombre(r, 3), 3);
assert.match(demandePersonnes(2), /2 photos of people/);
// Plusieurs personnes, sans produit ; ou la même personne sur deux photos
assert.match(descriptionImage(null, noms, { photos: 2, nombre: 2 }), /2 different people.*Full shot: every person entirely/);
assert.ok(!/\bproduit\b/.test(descriptionImage(null, noms, { photos: 2, nombre: 2 })));
assert.match(descriptionImage(null, noms, { photos: 2, nombre: 1 }), /SAME single person/);
assert.equal(actionLieux(1), "");
assert.match(actionLieux(3), /3 lieux/);
console.log("produit en main : OK");
