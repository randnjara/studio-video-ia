import assert from "node:assert/strict";
import { aConfirmer, bilan, confirmes, defautsMesures, gravite, lireConfirmer, lireControleClip, reunir } from "../src/lib/controle-types.ts";
const r = (x: object) => JSON.stringify({ people_first: 1, people_last: 1, people_change_asked: false, main_action_visible: "yes", asked_object: "glass", used_object: "glass", same_object: true, duplicate: "", deformed: "", ...x });
assert.deepEqual(lireControleClip(r({})), { defauts: [] });
assert.deepEqual(lireControleClip(r({ duplicate: "none", deformed: "No." })), { defauts: [] });
assert.deepEqual(lireControleClip(r({ main_action_visible: "partly" }))!.defauts, []);
{
  const { dits, ...b } = lireControleClip(r({ same_object: false, used_object: "pitcher" }))!;
  assert.match(dits!.objet!, /uses pitcher although glass was asked/);
  assert.deepEqual(b, { defauts: ["objet"], note: "glass / pitcher", aide: "The object used is the glass; the pitcher is not touched." });
}
// Deuxième cruche à demi transparente (o-eau10, 02/01/2027) : vue en comptant ; un objet apporté n'est pas un double
assert.deepEqual(lireControleClip(r({ objects: [{ name: "pitcher", first: 1, most: 2, why: "one on the left, a pale one on the right" }] }))!.defauts, ["double"]);
assert.deepEqual(lireControleClip(r({ objects: [{ name: "cup", first: 1, most: 2, why: "arrives in her hand" }, { name: "x", first: 0, most: 1, why: "a" }] }))!.defauts, []);
assert.deepEqual(lireControleClip(r({ look_changed: "the red shirt becomes blue", print_changed: "MIRA reads MARI" }))!.defauts, ["tenue", "texte"]);
assert.equal(lireControleClip(r({ main_action_visible: "partly", main_action: "drink" }))!.doute, "drink");
// Deux regards : ce que les deux voient est sûr, le reste est confirmé ; une main floue doit être vue deux fois puis confirmée
const [o1, a1, d1, c1, rien] = [{ defauts: ["objet" as const] }, { defauts: ["action" as const] }, { defauts: ["double" as const] }, { defauts: ["corps" as const] }, { defauts: [] }];
assert.deepEqual(aConfirmer([o1, a1], reunir([o1, a1])), []);
assert.deepEqual(aConfirmer([d1, rien], reunir([d1, rien])), ["double"]);
assert.deepEqual(reunir([c1, rien]).defauts, []);
assert.deepEqual(aConfirmer([c1, c1], reunir([c1, c1])), ["corps"]);
assert.deepEqual(confirmes({ defauts: ["double", "objet"], aide: "verre" }, ["objet"]), { defauts: ["double"] });
assert.deepEqual(reunir([{ defauts: [], illisible: true }, { defauts: [], illisible: true }]), { defauts: [], illisible: true });
assert.deepEqual(lireConfirmer('{"true": [true, false]}', 2), [true, false]);
assert.equal(lireConfirmer('{"true": [true]}', 2), null);
assert.deepEqual(lireControleClip(r({ people_last: 2 }))!.defauts, ["personne"]);
assert.deepEqual(lireControleClip(r({ people_last: 2, people_change_asked: true }))!.defauts, []);
assert.equal(lireControleClip("rien"), null);
assert.equal(lireControleClip("{}"), null);
assert.deepEqual(defautsMesures({ noir: 0.5, fige: 0.9, coupe: 5 }), ["noir", "fige", "coupe"]);
assert.deepEqual(defautsMesures(undefined), []);
assert.ok(gravite(bilan({ noir: 1 }, null)) > gravite(bilan({ noir: 0 }, lireControleClip(r({ deformed: "three arms" })))));
assert.equal(bilan({}, null).illisible, true);
console.log("contrôle : OK");
