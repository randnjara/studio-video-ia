import assert from "node:assert/strict";
import { objetAPrendre } from "../src/lib/objets-photo.ts";
import { consigneDuGeste, coteDe, couperEntreMots, partagerVoix } from "../src/lib/prises-objets.ts";

// Voix de NJARA (Voix_off_06, 5 s) : « 0-0-3 » à 1,06 s, « Juncai » à 3,26 s
const mots = [["Ity", 0, 0.5], ["ny", 0.5, 1.06], ["0-0-3", 1.06, 1.8], ["ultra", 1.8, 2.3], ["thin", 2.3, 2.9], ["sy", 2.9, 3.2], ["chunke", 3.26, 3.78], ["thin", 3.78, 4.18], ["tsara", 4.32, 5]].map(([mot, debut, fin]) => ({ mot: String(mot), debut: Number(debut), fin: Number(fin) }));
const o = (prise: number | null, ecrite = false, reposer = false) => ({ prise, ecrite, reposer });

// Nommés par la voix
const v = partagerVoix([o(1.06), o(3.26)], 5, mots)!;
assert.deepEqual(v.map((p) => [p.genre, p.objet, p.debut, p.repose]), [["prise", 0, 0, true], ["prise", 1, v[0].fin, false]]);
assert.ok(v[0].fin >= 3.1 && v[0].fin <= 3.3 && v[1].fin === 5, JSON.stringify(v));
// Secondes écrites : « à 1 s », « à 3,5 s »
const e = partagerVoix([o(1, true, true), o(3.5, true, true)], 5, mots)!;
assert.ok(e[0].debut === 0 && e[1].debut >= 2.9 && e[1].debut <= 3.3 && e[1].repose, JSON.stringify(e));
// « avereno 3 s » sur une voix de 8 s : reposé à 3 s, puis la main reste dessus
assert.deepEqual(partagerVoix([{ ...o(0.5, true, true), repose: 3 }], 8, [])!.map((x) => [x.genre, x.debut, x.fin, x.repose]), [["prise", 0, 3, true], ["attente", 3, 8, false]]);
// Rien n'est dit : parts égales, coupées dans les pauses, sans limite de nombre
const p = partagerVoix(Array.from({ length: 12 }, () => o(null)), 60, [])!;
assert.equal(p.length, 12);
p.forEach((x, i) => assert.ok(x.fin - x.debut > 3 && (i === 0 || x.debut === p[i - 1].fin)));
assert.equal(p[11].fin, 60);
// Voix trop courte pour trois objets
assert.equal(partagerVoix([o(null), o(null), o(null)], 4, []), null);
// Nommé tard : la main attend sur l'objet, puis le prend ; sans attente, elle le prend dès le début
const a = partagerVoix([o(3)], 8, [])!;
assert.deepEqual(a.map((x) => x.genre), ["attente", "prise"]);
assert.equal(a[1].debut, 2.96);
assert.deepEqual(partagerVoix([o(3)], 8, [], false)!.map((x) => [x.genre, x.debut, x.fin]), [["prise", 0, 8]]);
// Moments dans le désordre ou trop serrés : chacun garde le temps du geste
const s = partagerVoix([o(1), o(1.5), o(2)], 9, [])!.filter((x) => x.genre === "prise");
s.slice(0, -1).forEach((x) => assert.ok(x.fin - x.debut >= 2.35, JSON.stringify(s)));
assert.equal(couperEntreMots(mots, 4.2, 0, 5), 4.24);

const c = consigneDuGeste("prise", "the light blue box marked “003”", "light blue box", "her");
assert.match(c, /^Her hand is on the light blue box marked “003”\. She lifts this one light blue box alone/);
assert.match(consigneDuGeste("attente", "x", "x", "their"), /does not lift it/);
assert.equal(coteDe([200, 600, 300, 700]), "left");
assert.equal(coteDe([800, 600, 900, 700]), "right");

for (const g of ["Raiso ilay manga", "ndraisin'ilay vehivavy ny 003", "elle prend la boîte bleue", "She takes the red one", "她拿起蓝色的盒子", "asehony ilay mena"]) assert.ok(objetAPrendre(g), g);
for (const g of ["une femme sourit et hoche la tête", "a woman nods", "mitsiky izy"]) assert.ok(!objetAPrendre(g), g);
console.log("prises d'objets : OK");
