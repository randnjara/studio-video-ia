import assert from "node:assert/strict";
import { genreDuNom, lireRepliques, locuteurs, texteDit } from "../src/lib/repliques.ts";

const texte = `**02:00 – 02:20 | LE COMBAT FINAL**

Narrateur : Tsy ny haben'ny hozatra no mamaritra ny tena hery.
fa ny faharetana.
# Scène 2
Rova : (en souriant) Bonjour à tous !
[musique]
Narrateur : Ary dia nandresy izy.
Il a dit : merci.`;
const r = lireRepliques(texte);
assert.deepEqual(locuteurs(r), ["Narrateur", "Rova"]);
assert.equal(r.length, 3);
assert.equal(r[0].texte, "Tsy ny haben'ny hozatra no mamaritra ny tena hery.\nfa ny faharetana.");
assert.equal(r[1].texte, "Bonjour à tous !");
// « Il a dit : merci. » : pas un nom (3 mots mais réplique du narrateur) → reste au narrateur, mot pour mot
assert.equal(r[2].locuteur, "Narrateur");
assert.ok(!texteDit(r).includes("COMBAT") && !texteDit(r).includes("Narrateur") && !texteDit(r).includes("musique"));
// Texte sans nom : une seule voix
assert.deepEqual(locuteurs(lireRepliques("Bonjour.\nAu revoir.")), [null]);
assert.equal(genreDuNom("Narratrice"), "femme");
assert.equal(genreDuNom("Lehilahy"), "homme");
assert.equal(genreDuNom("Rova"), null);
console.log("répliques et personnes qui parlent · OK");
