import assert from "node:assert/strict";
import { GESTES_AUTO, GESTES_ECRITS, duMenuLipsync, gestesEcrits } from "../src/lib/gestes.ts";

for (const t of [
  "She raises her left hand, palm up, then puts it back on the microphone.",
  "une femme montre la casserole puis sourit",
  "Elle lève la main gauche",
  "manainga ny tanana havia izy avy eo mitsiky",
  "The man points at the shelf",
]) assert.equal(gestesEcrits(t), true, t);
// Rien, ou seulement qui parle : les gestes libres restent
for (const t of ["", GESTES_AUTO, "une femme", "a young man smiling", "vehivavy tanora", "une femme dans le domaine de la vente"])
  assert.equal(gestesEcrits(t), false, t);
assert.equal(duMenuLipsync("Lip-sync · voix_11.mp3"), true);
assert.equal(duMenuLipsync("Mon film"), false);
assert.equal(duMenuLipsync(null), false);
assert.ok(!/chest|open palms/.test(GESTES_ECRITS));
console.log("gestes : ok");

{
  const { couperGestes } = await import("../src/lib/gestes.ts");
  const mots = (n: number) => Array.from({ length: n }, (_, i) => `mot${i}`).join(" ");
  if (couperGestes(mots(5000)) !== mots(5000)) throw new Error("5000 mots doivent passer entiers");
  if (couperGestes(mots(6000)).trim() !== mots(5000)) throw new Error("coupe à 5000 mots");
  for (const t of ["", " ", "elle sourit ", "ligne 1\n\nligne 2\n\n"]) if (couperGestes(t) !== t) throw new Error(`texte changé : ${JSON.stringify(t)}`);
}
