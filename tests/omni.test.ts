import assert from "node:assert/strict";
import * as O from "../src/lib/omni-types.ts";

const base = { refs: [{ chemin: "p1/photos/a.jpg" }], script: "Miditra izy", durees: ["5", 3.5] };
const refuse = (p: object, motif: RegExp) => assert.match(String(O.lireReglagesOmni({ ...base, ...p }, "p1")), motif);
refuse({ refs: [] }, /référence/);
refuse({ refs: [{ chemin: "p2/photos/a.jpg" }] }, /référence/);
refuse({ refs: [{ chemin: "p1/photos/../a.jpg" }] }, /référence/);
refuse({ script: " " }, /histoire/);
refuse({ durees: ["5", "0"] }, /secondes/);
refuse({ durees: ["11"] }, /secondes/);
const g = O.lireReglagesOmni({ ...base, moteur: "toString", format: "4:3" }, "p1") as O.ReglagesOmni;
assert.deepEqual([g.durees, g.moteur, g.format, g.son, g.refs[0].role], [[5, 3.5], "auto", "16:9", undefined, undefined]);

// Images lues : un rôle choisi à la main n'est jamais changé par l'IA
const lu = '<think>x</think>{"role":"personnage","name":"young woman","clothes":"a turquoise dress","look":"braid","people":1,"text":""}';
assert.deepEqual([O.lireAnalyse(lu)!.role, O.lireAnalyse(lu)!.qui, O.lireAnalyse(lu, "visage")!.role], ["personnage", "the young woman", "visage"]);
assert.equal(O.lireAnalyse('{"role":"chat","name":"x"}'), null);
assert.equal(O.lireAnalyse("rien"), null);

const refs: O.RefOmni[] = [
  { id: "1", role: "personnage", chemin: "a", qui: "the young woman", habits: "a turquoise dress", look: "braid", gens: 1 },
  { id: "2", role: "personnage", chemin: "b", qui: "the bearded man", habits: "a red checked shirt", look: "beard", gens: 1 },
  { id: "3", role: "accessoire", chemin: "c", qui: "the woven basket", look: "red band", gens: 0 },
  { id: "4", role: "decor", chemin: "d", qui: "the kitchen", look: "wooden table", gens: 0 },
  { id: "5", role: "vetement", chemin: "e", qui: "the yellow coat", look: "long", gens: 0 },
];
const scene = (p: object) => ({ place: "4", people: [{ id: "@Image1", pose: "stands on the left and looks at @2" }], crowd: "", objects: [{ id: "3", start: "on the wooden table", end: "on the wooden table" }], framing: "wide shot", action: "@1 smiles.", camera: "fixed", ...p });
const rep = (scenes: object[], nouv: object[] = []) => JSON.stringify({ new: nouv, scenes });
assert.equal(O.lireScenes(rep([scene({})]), refs, 2), null);
assert.equal(O.lireScenes(rep([scene({ action: "" })]), refs, 1), null);
// Un seul lieu connu : une erreur de numéro ne bloque pas ; une personne inconnue ou un objet donné comme personne est ôté
const s1 = O.lireScenes(rep([scene({ place: "9", people: [{ id: "1", pose: "stands" }, { id: "3", pose: "stands" }, { id: "8", pose: "stands" }] })]), refs, 1)!.scenes[0];
assert.deepEqual([s1.lieu, s1.gens.map((x) => x.id)], ["4", ["1"]]);
// Créations : numéros libres, repris dans les textes
const c = O.lireScenes(rep([scene({ place: "N1", action: "@1 walks on @N1 near @77." })], [{ id: "N1", role: "decor", name: "beach", look: "white sand" }]), [...refs, { id: "N1", role: "decor", creee: true, qui: "the street" }], 1)!;
assert.deepEqual([c.creees[0].id, c.scenes[0].lieu, c.scenes[0].action], ["N2", "N2", "@1 walks on @N2 near it."]);

// Un meuble déjà visible sur la photo du lieu n'est pas créé une deuxième fois ; une personne qui agit est toujours dans la scène
const tab = O.lireScenes(rep([scene({ action: "@2 walks out of the frame. @1 sits on N1 and smiles." })], [{ id: "N1", role: "accessoire", name: "the old table", look: "wood" }]), refs, 1)!;
assert.deepEqual([tab.creees.length, tab.scenes[0].action, tab.scenes[0].gens.map((x) => x.id)], [0, "@2 walks out of the frame. @1 sits on the old table and smiles.", ["1", "2"]]);

// Mémoire : l'objet déplacé reste à sa nouvelle place, même si l'IA l'oublie ou le remet à l'ancienne
// Une action par scène courte : celle qui déplace l'objet d'abord ; deux dès 8 secondes
const trois = "@1 lowers @3 and places it on the floor. @2 walks out of the frame. @1 sits down on the stool.";
assert.equal(O.garderActions(trois, 5, ["3"]), "@1 lowers @3 and places it on the floor.");
assert.equal(O.garderActions(trois, 8, ["3"]), "@1 lowers @3 and places it on the floor. @2 walks out of the frame.");
assert.equal(O.garderActions("@2 sits down. @1 puts @3 on the floor.", 5, ["3"]), "@1 puts @3 on the floor.");
const parTerre = O.lireScenes(rep([scene({ action: trois, framing: "medium close-up", objects: [{ id: "3", start: "in the hands of @1", end: "on the floor near the table" }] })]), refs, 1, [5])!.scenes[0];
assert.equal(parTerre.action, "@1 lowers @3 and places it on the floor.");
assert.match(parTerre.cadre, /wide shot.*floor/);

const S = (p: Partial<O.SceneOmni>): O.SceneOmni => ({ lieu: "4", gens: [{ id: "1", pose: "stands" }], objets: [], cadre: "wide shot", action: "@1 smiles.", camera: "fixed", ...p });
const [table, sol] = ["on the wooden table", "on the floor in front of the table"];
const m = O.continuite([
  S({ objets: [{ id: "3", debut: table, fin: sol }] }), S({ objets: [{ id: "3", debut: table, fin: table }] }), S({ objets: [] }), S({ lieu: "N1" }),
  S({ objets: [{ id: "3", debut: table, fin: "in the hands of @1" }] }), S({ gens: [], objets: [] }), S({ objets: [{ id: "3", debut: table, fin: "gone" }] }), S({ objets: [{ id: "3", debut: table, fin: table }] }), S({}),
]).map((x) => x.objets.map((o) => [o.debut, o.fin]));
assert.deepEqual(m, [[[table, sol]], [[sol, sol]], [[sol, sol]], [], [[sol, "in the hands of @1"]], [], [["in the hands of @1", "gone"]], [], []]);
assert.ok(O.tenu("next to @1") && O.tenu("in the right hand of @1") && !O.tenu("on the right-hand side of the table") && !O.tenu(table));

// Plaque refaite depuis le lieu d'origine, jamais depuis une image avec des personnes
const R = O.parId(refs);
const pose = S({ gens: [{ id: "1", pose: "stands on the left and looks at @2" }, { id: "2", pose: "stands on the right" }], objets: [{ id: "3", debut: table, fin: sol }] });
assert.equal(O.clePlaque(S({}), R), null);
assert.notEqual(O.clePlaque(pose, R), O.clePlaque({ ...pose, objets: [{ id: "3", debut: sol, fin: sol }] }, R));
assert.deepEqual(O.pasPlaque(pose, R).map((x) => x.refs), [["@4", "@3"]]);
const im = O.pasImage(pose, R);
assert.deepEqual(im.map((x) => x.refs), [[O.clePlaque(pose, R), "@1", "@2"]]);
assert.match(im[0].prompt, /The young woman from picture 2, dressed exactly as in picture 2, stands on the left and looks at the bearded man from picture 3\..*exactly 2 people.*the one and only woven basket, on the wooden table/);
// Trois ajouts et plus : au plus trois images par pas, le second part du premier
const porte = O.pasImage({ ...pose, objets: [{ id: "3", debut: "in the hands of @1", fin: "in the hands of @1" }] }, R);
assert.deepEqual(porte.map((x) => x.refs), [["@4", "@1", "@3"], ["-", "@2"]]);
assert.match(porte[0].prompt, /The woven basket from picture 3 is in the hands of the young woman from picture 2.*only person/);
assert.doesNotMatch(porte[0].prompt, /bearded/);
for (const x of [...im, ...porte]) assert.ok(x.refs.length <= 3 && !/@/.test(x.prompt), x.prompt);
assert.match(O.pasImage({ ...pose, gens: [{ id: "2", pose: "stands near the table and looks at @3" }] }, R)[0].prompt, /near the table and looks down\./);
// Vêtement donné : une fiche unique, reprise dans l'image et la vidéo
const h = S({ gens: [{ id: "1", tenue: "5", pose: "stands" }] });
assert.equal(O.cleFiche(h.gens[0], R), "F1+5");
assert.deepEqual([O.pasFiche(h.gens[0], R)[0].refs, O.pasImage(h, R)[0].refs], [["@1", "@5"], ["@4", "F1+5"]]);
assert.match(O.promptVideo(h, R), /the young woman in the yellow coat smiles/i);

// Moteur : objet posé ailleurs = VACE, sauf choix de la personne
assert.deepEqual([O.moteurDe(pose, "auto"), O.moteurDe(h, "auto"), O.moteurDe(pose, "i2v")], ["vace", "i2v", "i2v"]);
const pris = { ...pose, objets: [{ id: "3", debut: table, fin: "in the hands of @1" }] };
assert.equal(O.moteurDe(pris, "auto"), "vace");
// SkyReels : les personnes d'abord, le lieu déjà meublé en dernier, jamais plus de quatre images ; jamais choisi tout seul
const sky = O.demandeSky(pris, R);
assert.ok(sky.refs.length <= 4 && sky.refs.at(-1)!.startsWith("P4|3:") && !sky.refs.includes("@3"));
assert.match(sky.prompt, /only one woven basket.*, on the wooden table/);
assert.doesNotMatch(sky.prompt, /@/);
assert.equal(O.moteurDe(pris, "sky"), "sky");
assert.match(O.promptVideo(pris, R), /spot where it stood before is empty/);
assert.deepEqual(O.refsVace(pose, R), ["@1", "@2", "@3"]);
assert.doesNotMatch(O.promptVideo({ ...h, action: "@1 walks out of the frame." }, R), /disappears/);
assert.match(O.promptVideo({ ...h, action: "@1 walks out of the kitchen." }, R), /until the edge of the picture/);
assert.doesNotMatch(O.promptVideo(h, R), /edge of the picture/);
assert.match(O.promptVideo(pose, R), /At the end, the woven basket is on the floor/);

// Contrôle : ce que l'IA voit est comparé à ce qui est voulu
const vu = (p: object) => JSON.stringify({ people: 2, twice: false, objects: [{ n: 1, count: 1, position: true }], problem: "", ...p });
assert.deepEqual(O.lireControle(vu({}), pose, R), []);
assert.equal(O.lireControle("?", pose, R), null);
assert.equal(O.lireControle(vu({ people: 3, twice: true }), pose, R)!.length, 2);
assert.equal(O.lireControle(vu({ people: 1 }), pose, R, true)!.length, 0);
assert.match(O.lireControle(vu({ objects: [{ n: 1, count: 2, position: true }] }), pose, R)![0], /2 fois/);
assert.match(O.lireControle(vu({ objects: [{ n: 1, count: 1, position: false }] }), pose, R, true)![0], /place/);
assert.deepEqual(O.lireControle(vu({ persons: [{ n: 2, clothes_ok: false }], objects: [{ n: 1, count: 1, same: false, position: true }] }), pose, R)!.length, 2);
assert.equal(O.lireControle(vu({ people: 9 }), { ...pose, foule: "customers" }, R)!.length, 0);
console.log("Omni Reference : rôles, scènes, mémoire des objets, images, contrôle · OK");
