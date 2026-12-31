import assert from "node:assert/strict";
import * as C from "../src/lib/combat-types.ts";

const lire = (p: object) => C.lireReglagesCombat(p as never, "p1");
const ok = (p: object) => {
  const r = lire(p);
  assert.notEqual(typeof r, "string", String(r));
  return r as C.ReglagesCombat;
};
const refuse = (p: object, motif: RegExp) => assert.match(String(lire(p)), motif);
const demande = "Two men fight in a street.";
// Manques et fichiers d'un autre projet
refuse({}, /Décrivez/);
refuse({ demande, sequences: [{ demande: " " }] }, /chaque séquence/);
refuse({ demande, moteur: "animate" }, /vidéo de gestes/);
refuse({ demande, moteur: "i2v" }, /part d'une image/);
refuse({ demande, moteur: "i2v", photo: "p2/photos/a.jpg" }, /part d'une image/);
refuse({ demande, moteur: "i2v", photo: "p1/photos/../a.jpg" }, /part d'une image/);
refuse({ demande, reference: "p1/mouvements/a.mp4" }, /image de départ ou un personnage/);
refuse({ demande, transformer: true, reference: "p1/mouvements/a.mp4" }, /vidéo à transformer/);
// Valeurs par défaut, et hors des limites
const d = ok({ demande, fps: 7, vitesse: 9, duree: "", categorie: "toString", effets: ["pluie", "pluie", "x"], intensite: 8 });
assert.deepEqual([d.fps, d.vitesse, d.duree, d.categorie, d.effets, d.intensite, d.resolution], [30, 2, 5, "auto", ["pluie"], 3, "1080p"]);
assert.equal(ok({ demande, seed: "0" }).seed, 0);
// Moteur automatique et enchaînement
const m = (p: object) => C.planifierCombat(ok({ intensite: 1, ...p })).map((x) => x.moteur);
assert.deepEqual(m({ demande }), ["t2v"]);
assert.deepEqual(m({ demande, duree: 15 }), ["t2v", "i2v", "i2v"]);
assert.deepEqual(m({ demande, duree: 10, photo: "p1/photos/a.jpg" }), ["i2v", "i2v"]);
assert.deepEqual(m({ demande, duree: 10, personnages: [{ photo: "p1/photos/a.jpg" }], reference: "p1/mouvements/a.mp4" }), ["animate"]);
const v = C.planifierCombat(ok({ demande, intensite: 2, duree: 10, photo: "p1/photos/a.jpg", reference: "p1/mouvements/a.mp4", personne: "plusieurs" }));
assert.deepEqual(v.map((x) => [x.moteur, x.geste, x.duree]), [["vace", 0, 5], ["vace", 5, 5]]);
// Plus l'action est vive, plus il y a d'images : jamais plus d'un calcul que Wan ne tient
for (const intensite of [1, 2, 3, 4] as const) for (const duree of [3, 5, 10]) {
  const p = C.planifierCombat(ok({ demande, duree, intensite, photo: "p1/photos/a.jpg" }));
  assert.ok(p.every((x) => x.duree * (x.rythme ?? 1) <= 5.8), `${intensite} ${duree}`);
}
assert.deepEqual([1, 2, 3, 4].map((intensite) => C.planifierCombat(ok({ demande, intensite })).map((x) => x.moteur).join()), ["t2v", "t2v", "t2v,i2v", "t2v,i2v"]);
const s = C.planifierCombat(ok({ demande, intensite: 1, sequences: [{ demande: "a", duree: 5 }, { demande: "b", duree: 8, vitesse: 0.5 }, { demande: "c", moteur: "t2v" }] }));
assert.deepEqual(s.map((x) => [x.demandee, x.moteur, x.duree, x.vitesse, Boolean(x.coupe)]), [[0, "t2v", 5, 1, false], [1, "i2v", 4, 0.5, false], [1, "i2v", 4, 0.5, false], [2, "t2v", 5, 1, true]]);
assert.equal(C.dureeFinale(s), 26);
for (const duree of [1, 5.5, 5.6, 7.3, 11, 23.4, 61]) {
  const p = C.planifierCombat(ok({ demande, duree, intensite: 1 }));
  assert.ok(Math.abs(p.reduce((t, x) => t + x.duree, 0) - duree) <= 0.13 && p.every((x) => x.duree <= 5.75 && x.duree >= 1), `${duree} : ${p.map((x) => x.duree)}`);
}
// Tout scénario : les règles de combat ne servent que si la demande parle d'un combat
const consigne = (p: object) => { const x = ok(p); return C.consigneCombat(x, 1) + C.demandeCombat(x, C.planifierCombat(x)); };
for (const x of ["Mitsiky ilay tovovavy ary mampiseho ny tavoahangy.", "Publicité pour un savon : une femme se lave les mains.", "A boy kicks the ball to his sister.", "Mandaka baolina ny zaza."])
  for (const categorie of ["auto", "publicite", "libre", undefined]) {
    const t = consigne({ demande: x, categorie });
    assert.ok(t.includes("any kind of scene") && !/fictional action movie|After each strike|the hit person|Realistic live-action fight/.test(t), `${x} ${categorie}`);
  }
// Un combat demandé sans choisir de catégorie : exactement les mêmes textes qu'avec « Combat réaliste »
for (const x of [demande, "Miady anaty lalana ny lehilahy roa. Mandaka ilay mena akanjo.", "Deux boxeurs se battent."]) {
  const [a, r] = [ok({ demande: x, seed: 1 }), ok({ demande: x, seed: 1, categorie: "realiste" })];
  assert.equal(consigne({ demande: x, seed: 1 }), consigne({ demande: x, seed: 1, categorie: "realiste" }), x);
  assert.equal(C.promptCombat(a, { camera: "fixe" }, "He runs."), C.promptCombat(r, { camera: "fixe" }, "He runs."));
  assert.equal(C.promptImageCombat(a, "Two men."), C.promptImageCombat(r, "Two men."));
}
assert.doesNotMatch(C.promptCombat(ok({ demande: "Une tasse de thé" }), { camera: "fixe" }, "Steam rises."), /full bodies|fight/i);
// Sans image, les personnes sont malgaches, sauf si la demande dit autre chose ou s'il n'y a personne
const malgache = (p: object, gens = "a young woman: yellow dress") => C.promptCombat(ok(p), { camera: "auto" }, "She smiles.", gens).includes("Black Malagasy");
assert.deepEqual([{ demande: "Mitsiky ilay tovovavy." }, { demande }, { demande: "Une femme boit un café." }].map((p) => malgache(p)), [true, true, true]);
assert.deepEqual([{ demande: "Mitsiky ilay vazaha." }, { demande: "A blonde woman smiles." }, { demande: "Un touriste français marche." }, { demande, photo: "p1/photos/a.jpg" }].map((p) => malgache(p)), [false, false, false, false]);
assert.equal(malgache({ demande: "Une baleine saute." }, ""), false);
// Une seule personne : pas de « All the people », qui en dessinait plusieurs ; chacune porte sa peau et son origine
const gensMg = (gens: string, texte = "A young Malagasy woman in a Malagasy house smiles.") => C.promptCombat(ok({ demande: "Mitsiky izy." }), { camera: "auto" }, texte, gens);
assert.ok(!gensMg("Malagasy, light brown skin: red dress").includes("All the people"));
assert.ok(gensMg("Malagasy, light brown skin: red dress. Malagasy, dark brown skin: blue shirt").includes("All the people are Black Malagasy people"));
assert.match(gensMg("Malagasy, brown skin: red dress"), /A young Black Malagasy woman in a Malagasy house smiles.*Black Malagasy, medium brown skin: red dress/);
// Textes
const g = ok({ demande, intensite: 1, sequences: [{ demande: "jab" }, { demande: "low kick", moteur: "t2v" }], effets: ["fumee"], personnages: [{ photo: "p1/photos/a.jpg", nom: "Rado" }] });
// Le nombre d'actions par clip monte avec l'intensité
const actions = ([1, 2, 3, 4] as const).map((intensite) => { const x = ok({ demande, intensite, photo: "p1/photos/a.jpg" }); return [...C.demandeCombat(x, C.planifierCombat(x)).matchAll(/s, (\d+) action/g)].reduce((n, y) => n + Number(y[1]), 0); });
assert.deepEqual(actions, [2, 4, 6, 8]);
const q = C.demandeCombat(g, C.planifierCombat(g));
for (const x of ["Number of clips: 2", "new shot", "smoke", "Picture 1: Rado", "Movement: jab"]) assert.ok(q.includes(x), x);
assert.match(C.consigneCombat(g, 2), /low kick/);
assert.deepEqual(C.lireTextesCombat('<think>{}</think>{"image":"i","clips":["a","b"]}', 2), { image: "i", clips: ["a", "b"] });
assert.equal(C.lireTextesCombat('{"image":"i","people":"the man: red shirt","clips":["a"]}', 1)?.gens, "the man: red shirt");
assert.match(C.promptCombat(g, { camera: "auto" }, "He runs", "the man: red shirt"), /He runs\..*from start to end: the man: red shirt\. Same people/);
assert.equal(C.lireTextesCombat('{"clips":["a"]}', 2), null);
assert.equal(C.lireTextesCombat("non", 1), null);
assert.equal(C.textesSansIA(ok({ demande: "Un. Deux. Trois.", duree: 15, intensite: 1 }), C.planifierCombat(ok({ demande: "Un. Deux. Trois.", duree: 15, intensite: 1 }))).clips[2], "Trois.");
assert.ok(C.estUnCombat("The man on the left throws a punch and it lands on the jaw of the man on the right."));
assert.ok(!C.estUnCombat("A car drifts around the corner."));
assert.match(C.promptCombat(g, { camera: "autour" }, "A car drifts"), /^Light, gentle.* A car drifts\. .*circles/);
// Intensité et vitesse : elles arrivent jusqu'au moteur
const niveaux = [1, 2, 3, 4].map((intensite) => C.promptCombat(ok({ demande, intensite }), { camera: "auto" }, "He runs"));
assert.equal(new Set(niveaux).size, 4);
assert.ok(niveaux.every((x) => !/slow|static|real speed/i.test(x)));
const rythmes = (m: C.MoteurCombat) => ([1, 2, 3, 4] as const).map((i) => C.rythmeCombat(m, i, "He runs"));
for (const x of ["i2v", "t2v", "vace", "animate"] as const) assert.ok(rythmes(x).every((r, k, l) => !k || r > l[k - 1]), x);
assert.deepEqual([2, 3, 4].map((i) => C.rythmeCombat("i2v", i as C.Intensite, "He jumps in slow motion")), [1, 1.5, 2]); // « Intense » choisi passe avant le texte
// Chaque effet coché arrive au moteur, une seule fois ; ce qui est à éviter arrive à l'IA texte
for (const e of Object.keys(C.EFFETS) as C.Effet[]) {
  const x = ok({ demande, effets: [e] });
  assert.ok(C.promptCombat(x, { camera: "auto" }, "He runs.").toLowerCase().includes(C.EFFETS[e].texte.toLowerCase()), e);
  assert.equal(C.effetsOublies(x, C.EFFETS[e].texte), "", e);
}
assert.match(C.demandeCombat(ok({ demande, negatif: "hats" }), C.planifierCombat(ok({ demande }))), /Must not be seen: hats/);
for (const c of Object.keys(C.CAMERAS) as C.Camera[]) assert.ok(C.promptCombat(ok({ demande }), { camera: c }, "He runs.").includes(C.CAMERAS[c].texte), c);
for (const c of Object.keys(C.CATEGORIES) as C.Categorie[]) assert.ok(C.promptCombat(ok({ demande, categorie: c }), { camera: "auto" }, "He runs.").includes(C.CATEGORIES[c].style), c);
assert.equal(rythmes("vace")[1], 1);
// « NO SLOW MOTION » n'est pas un ralenti demandé (vidéo de l'utilisateur du 26/12/2026 : l'accélération était coupée)
for (const x of ["REAL-TIME ACTION, FULL-SPEED MOVEMENTS, NO SLOW MOTION, NO PAUSES", "never in slow motion", "without any slow-motion", "Don't use slow motion", "sans ralenti", "pas au ralenti", "tsy misy ralenti", "Aza atao miadana"]) {
  assert.equal(C.ralentiVoulu(x), false, x);
  assert.equal(C.rythmeCombat("i2v", 4, x), 2, x);
  assert.ok(!/slow|ralenti|miadana/i.test(C.sansRalentiRefuse(x)), x);
}
for (const x of ["He jumps in slow motion", "No cuts, slow motion at the end", "not fast but in slow motion", "au ralenti", "mitsambikina miadana izy"]) assert.equal(C.ralentiVoulu(x), true, x);
assert.equal(C.sansRalentiRefuse("He runs, he falls."), "He runs, he falls.");
assert.equal(C.sansRalentiRefuse("Fast fight, no slow motion, no pauses."), "Fast fight, no pauses.");
// Intensité automatique : celle que la demande décrit ; un choix de l'utilisateur passe avant
for (const [x, n] of [["extremely intense, fast-paced fight, NO SLOW MOTION", 4], ["ady Kung Fu mahery vaika", 4], ["combat très rapide", 4], ["Two men fight", 3], ["He walks to the door", 2], ["explosive kick in slow motion", 2]] as const) assert.equal(ok({ demande: x, intensite: "auto" }).intensite, n, x);
assert.equal(ok({ demande: "extremely fast fight", intensite: "1" }).intensite, 1);
assert.deepEqual(([1, 2, 3, 4] as const).map((i) => C.vitesseLtxCombat(1.5, i, "x")), [1.05, 1.3, 1.5, 1.8]);
assert.equal(C.lireReglagesCombat({ demande, intensite: "4" }, "p").constructor, Object);
assert.equal(ok({ demande, intensite: "4" }).intensite, 4);
// Accélérée : même durée finale ; ralentie : vidéo plus longue
for (const [vitesse, fin] of [[1, 5], [1.25, 5], [1.5, 5], [2, 5], [0.5, 10]]) assert.ok(Math.abs(C.dureeFinale(C.planifierCombat(ok({ demande, vitesse }))) - fin) < 0.15, String(vitesse));
assert.ok(C.negatifDe(g).includes("blood") && !C.negatifDe({ ...g, effets: ["blessures"] }).includes("blood"));
console.log("Action & Combat Studio : OK");

// « ity farany » désigne la personne nommée juste avant, pas la dernière
assert.match(C.personneNommee("tafidina amin'ilay ankavia, dia mihemotra ity farany."), /mihemotra the latter \(the person named just before\)\./);
assert.equal(C.personneNommee("ny lehilahy farany no mihemotra"), "ny lehilahy farany no mihemotra");
