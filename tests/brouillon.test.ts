import assert from "node:assert/strict";
import { ecrireBrouillon, lireBrouillon } from "../src/lib/brouillon-types.ts";

const [a, b] = [new File(["a"], "a.jpg", { type: "image/jpeg" }), new File(["b"], "b.jpg", { type: "image/jpeg" })];
const valeurs = { photo: a, encore: a, fin: null, cles: [{ id: "1", image: b, t: "2" }, { id: "2", image: null, t: "3" }], liste: [a, b], prompt: "Salama « e »\nfarany", long: true };
const { texte, fichiers } = ecrireBrouillon(valeurs);
assert.equal(fichiers.size, 2); // la même photo n'est gardée qu'une fois
assert.equal(ecrireBrouillon(valeurs).texte, texte);

// Comme après une page actualisée : ce sont d'autres objets, avec les mêmes numéros
const copies = new Map([...fichiers].map(([n, f]) => [n, new File([f], (f as File).name, { type: f.type }) as Blob]));
const v = lireBrouillon(texte, copies) as typeof valeurs;
assert.deepEqual([v.prompt, v.fin, v.long, v.cles[1], (v.photo as File).name], [valeurs.prompt, null, true, valeurs.cles[1], "a.jpg"]);
assert.ok(v.photo === v.encore && v.liste[0] === v.photo && v.cles[0].image === v.liste[1]);
assert.equal(ecrireBrouillon(v).texte, texte); // rien n'est réécrit pour rien

// Fichier perdu : il sort des listes, le reste revient
const perdu = lireBrouillon(texte, new Map([...copies].slice(1))) as typeof valeurs;
assert.deepEqual([perdu.photo, perdu.liste.length, perdu.cles.length, perdu.prompt], [null, 1, 2, valeurs.prompt]);
console.log("brouillon des formulaires : OK");
