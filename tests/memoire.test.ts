import assert from "node:assert/strict";
import { lireMemoire } from "../src/lib/memoire.ts";
assert.deepEqual(lireMemoire('{"clips":[["The jug is on the table."],[]]}', 2), [["The jug is on the table."], []]);
assert.equal(lireMemoire('{"clips":[["a"]]}', 2), null);
assert.equal(lireMemoire("x", 1), null);
console.log("mémoire : ok");
