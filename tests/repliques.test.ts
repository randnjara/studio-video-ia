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

// Script tout en un : descriptions et étiquettes jamais dites, seulement les répliques
{
  const script = `Style : Court-métrage d'action Kung Fu ultra-photoréaliste.
**01:00 – 01:20 | LE DUEL**
La femme révèle progressivement sa maîtrise du Kung Fu. Les deux adversaires enchaînent des esquives rapides.

Lehilahy : Hay mahay miady ianao!

Vehivavy : Tsy izay hitan'ny masonao ihany no tokony hinoanao.
**01:20 – 01:40 | LE COMBAT S'INTENSIFIE**
Il attaque plus fort.`;
  const r = lireRepliques(script);
  assert.deepEqual(r.map((x) => x.locuteur), ["Lehilahy", "Vehivavy"]);
  assert.equal(texteDit(r), "Hay mahay miady ianao!\nTsy izay hitan'ny masonao ihany no tokony hinoanao.");
  console.log("script tout en un : seules les répliques sont dites · OK");
}

// Genre de la personne qui parle : nom, photo de référence, script
{
  const { genreDePersonne } = await import("../src/lib/repliques.ts");
  assert.equal(genreDePersonne("Vehivavy"), "femme");
  assert.equal(genreDePersonne("Lehilahy"), "homme");
  assert.equal(genreDePersonne("Rova", [{ nom: "Rova", description: "jeune femme, kimono rouge" }]), "femme");
  assert.equal(genreDePersonne("Koto", [], "Koto, un homme arrogant, entre dans la cour.\nKoto : Tsy matahotra aho !"), "homme");
  assert.equal(genreDePersonne("Soa"), null);
  assert.equal(genreDuNom("Dadabe"), "homme");
  assert.equal(genreDuNom("Bebe"), "femme");
  assert.equal(genreDuNom("Woman"), "femme");
  console.log("genre de la personne qui parle · OK");
}
