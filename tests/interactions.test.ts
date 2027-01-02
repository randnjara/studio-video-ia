// Interactions : quand l'analyse se déclenche, et ce qui est accepté des réponses de l'IA texte
import assert from "node:assert/strict";
import { demandeVerif, laisseUneTrace, lireApres, lireUsage, lireVerif, promptApres, redresserDefilement, utiliseUnEcran, verifsDe } from "../src/lib/interactions-types.ts";

// Sans conséquence : rien de plus n'est calculé
for (const t of [
  "The woman talks to the camera and opens both hands while explaining.",
  "The man walks along the pavement to the left with alternating steps, his arms swinging.",
  "She smiles, raises her right arm, waves, then lowers it.",
  "He puts his hands on his hips and nods.",
  "The wind blows and the tulips lean to the right.",
  "The dog takes four steps along the wall, then sits down.",
]) assert.equal(laisseUneTrace(t), false, t);
for (const t of [
  "The man grabs the jug with his right hand and pours water into the glass.",
  "The woman picks up the blue box and shows it to the camera.",
  "The woman hands the basket to the man, who takes it with both hands.",
  "He opens the door and walks out.",
  "She puts the red cup back on the table.",
]) assert.equal(laisseUneTrace(t), true, t);

assert.equal(utiliseUnEcran("With her index finger she taps the red shoe on the smartphone screen."), true);
assert.equal(utiliseUnEcran("The index finger clicks on the touchpad of the laptop."), true);
assert.equal(utiliseUnEcran("She holds the phone and smiles."), false);
assert.equal(utiliseUnEcran("He touches the wall."), false);

const bon = '{"lasting": true, "after": "The glass is half full", "checks": [{"q": "Is the glass half full?", "yes": true}, {"q": "Are there two jugs?", "yes": false}]}';
const a = lireApres(`<think>{x}</think>${bon}`);
assert.ok(a && a !== "rien");
assert.match(promptApres(a), /glass is half full\. Everything else/);
assert.equal(lireApres('{"lasting": false}'), "rien");
assert.equal(lireApres('{"lasting": true, "after": "x", "checks": []}'), null);
assert.equal(lireApres("je ne sais pas"), null);
const v = verifsDe(a);
assert.equal(demandeVerif(v).split("\n").length, 4);
assert.deepEqual(lireVerif('{"answers": [true, false, false, false]}', v), []);
assert.deepEqual(lireVerif('{"answers": [false, false, false, true]}', v), ["Is the glass half full?", v[3].q]);
assert.equal(lireVerif('{"answers": [true]}', v), null);

const ecran = (o: object) => JSON.stringify({ device: "phone", corners: [[362, 290], [618, 290], [618, 547], [362, 547]], touches: [], ...o });
const u = lireUsage(ecran({ touches: [{ name: "red shoe", box: [468, 438, 525, 458], kind: "item" }, { name: "button", box: [390, 510, 595, 528], kind: "button" }, { name: "dehors", box: [10, 10, 50, 50] }, { name: "tout", box: [362, 290, 618, 547] }] }));
assert.ok(u && u !== "aucun");
assert.deepEqual(u.touches.map((t) => t.genre), ["element", "bouton"]);
// Une page qui glisse peut remplir l'écran ; le texte neutre suit
const page = lireUsage(ecran({ plain: "She holds the phone still.", touches: [{ name: "page", box: [362, 290, 618, 547], kind: "item", gesture: "scroll", direction: "up" }, { name: "a", box: [468, 438, 525, 458], kind: "item", gesture: "tap", direction: "up" }] }));
assert.ok(page && page !== "aucun");
assert.deepEqual(page.touches.map((t) => [t.geste, t.sens]), [["scroll", "up"], [undefined, undefined]]);
assert.equal(page.neutre, "She holds the phone still.");
// Lire la suite : le doigt monte, même quand l'IA a écrit « descend » ; il descend si la personne le demande
const bas = { ...page, neutre: "She looks down at it. Her fingertip moves downward across the glass, from the top to the bottom, then slides her finger down.", touches: [{ ...page.touches[0], geste: "scroll" as const, sens: "down" as const }] };
const droit = redresserDefilement(bas, "Mampiakatra ny pejy amin'ny rantsantanany ilay vehivavy");
assert.equal(droit.touches[0].sens, "up");
assert.equal(droit.neutre, "She looks down at it. Her fingertip moves upward across the glass, from the bottom to the top, then slides her finger up.");
assert.equal(redresserDefilement(bas, "Elle fait défiler la page vers le bas").touches[0].sens, "up");
for (const d of ["Elle remonte la page", "Scroll back up to the start", "Son doigt glisse vers le bas", "Ampidino ny rantsantanana ho midina"]) assert.equal(redresserDefilement(bas, d), bas, d);
const cote = { ...bas, touches: [{ ...bas.touches[0], sens: "left" as const }] };
assert.equal(redresserDefilement(cote, "Page suivante"), cote);
assert.equal(utiliseUnEcran("He drags the icon across the tablet screen."), true);
assert.equal(lireUsage('{"device": "none", "corners": [], "touches": []}'), "aucun");
assert.equal(lireUsage(ecran({ corners: [[618, 290], [362, 290], [618, 547], [362, 547]] })), "aucun");
assert.equal(lireUsage(ecran({ corners: [[0, 0]] })), null);
console.log("interactions : ok");
