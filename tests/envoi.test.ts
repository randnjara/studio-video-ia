import assert from "node:assert/strict";
import { depuisEnvoi, estEnvoi, estTravail, marqueEnvoi } from "../src/lib/envoi.ts";

const m = marqueEnvoi();
assert.ok(estEnvoi(m) && estEnvoi("envoi") && !estEnvoi("local-123") && !estEnvoi(null));
assert.ok(estTravail("local-123") && !estTravail(m) && !estTravail("envoi") && !estTravail(null));
// Un essai créé il y a 13 min mais pris pour l'envoi à l'instant n'est pas « interrompu »
assert.ok(depuisEnvoi(m, 13 * 60_000) < 1000);
assert.equal(depuisEnvoi("envoi:1000", 0, 5000), 4000);
// Ancienne marque sans heure : l'âge de secours est gardé
assert.equal(depuisEnvoi("envoi", 777), 777);
console.log("marque d'envoi horodatée · OK");
