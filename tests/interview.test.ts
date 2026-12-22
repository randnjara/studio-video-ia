import assert from "node:assert/strict";
import * as I from "../src/lib/interview.ts";
import { ORDRE_TYPES, TYPES } from "../src/lib/interview-types.ts";

// Neuf types, chacun avec sa propre logique
assert.equal(ORDRE_TYPES.length, 9);
assert.equal(new Set(ORDRE_TYPES.map((t) => TYPES[t].regie)).size, 9);
assert.equal(new Set(ORDRE_TYPES.map((t) => TYPES[t].script)).size, 9);
for (const t of ORDRE_TYPES) {
  const i = I.nouvelleInterview(t);
  assert.deepEqual(I.lireInterview(JSON.parse(JSON.stringify(i))), i, t);
  assert.ok(i.personnes.length <= TYPES[t].max);
}
assert.equal(I.lireInterview({ type: "autre" }), null);
assert.ok(I.lireInterview({ type: "debat", personnes: "x", sequences: [null, {}], script: [{}] }));

// Voix off : bout à bout, sans trou ni chevauchement, du début à la fin
const voix = (type: Parameters<typeof I.nouvelleInterview>[0], n: number, qui: (k: number) => number, pas = 4) => {
  const i = I.nouvelleInterview(type);
  i.personnes.forEach((p, k) => (p.photo = `x/photos/${k}.jpg`));
  i.audio = { chemin: "x/voix/a.mp3", nom: "a", duree: n * pas + 1, creationId: "c" };
  i.script = Array.from({ length: n }, (_, k) => ({ id: `l${k}`, qui: i.personnes[qui(k)].id, texte: `phrase numero ${k}`, debut: k * pas + 0.4, fin: k * pas + pas - 0.4 }));
  i.sequences = I.decouper(i);
  return i;
};
for (const [t, qui] of [["temoignage", () => 0], ["classique", (k: number) => (k % 5 ? 1 : 0)], ["debat", (k: number) => Math.floor(k / 4) % 3], ["documentaire", (k: number) => (k % 6 < 2 ? 0 : 1)], ["podcast", (k: number) => Math.floor(k / 6) % 2]] as const) {
  const i = voix(t, 24, qui);
  const s = i.sequences;
  assert.equal(s[0].debut, 0);
  assert.equal(s.at(-1)!.fin, 97);
  s.slice(1).forEach((x, k) => assert.equal(x.debut, s[k].fin, `${t} ${k}`));
  assert.equal(s.map((x) => x.texte).join(" "), i.script.map((l) => l.texte).join(" "));
  // Plans muets : assez courts pour le moteur
  for (const x of s) if (x.genre !== "parle") assert.ok(x.duree <= I.MUET_MAX, `${t} ${x.duree}`);
  // Jamais plus de deux séquences de suite d'une même prise
  let suite = 1;
  s.forEach((_, k) => {
    if (I.enSuite(i, k)) suite++;
    else suite = 1;
    if (!i.decorPhoto) assert.ok(suite <= 2);
  });
}
// Le type change vraiment le montage
assert.ok(voix("temoignage", 24, () => 0).sequences.every((s) => s.genre === "parle"));
assert.ok(voix("classique", 24, (k) => (k % 8 ? 1 : 0)).sequences.some((s) => s.genre === "ecoute"));
const doc = voix("documentaire", 24, (k) => (k % 6 < 2 ? 0 : 1));
assert.ok(doc.sequences.filter((s) => s.qui === doc.personnes[0].id).every((s) => s.genre === "coupe"), "narrateur jamais à l'image");

// Décor créé : cadrages variés, au plus deux personnes par image
const deb = voix("debat", 24, (k) => Math.floor(k / 4) % 3);
deb.decorPhoto = false;
deb.sequences = I.decouper(deb);
assert.ok(new Set(deb.sequences.map((s) => s.cadrage)).size > 1);
assert.ok(I.plateaux(deb).every((p) => p.qui.length <= 2 && p.chemin === null));
for (const p of I.plateaux(deb)) if (p.qui.length === 2) assert.ok(p.cote);

// Texte écrit : aucun mot perdu
const long = "Voici une phrase assez longue, avec des virgules, et qui continue encore un peu. Puis une autre ! Et la fin sans ponctuation qui dure vraiment longtemps pour forcer une coupe entre deux mots";
const m = I.morceauxDeTexte(long, 11);
assert.equal(m.join(" "), long);
assert.ok(m.every((x) => x.split(" ").length <= 11));

// L'IA attribue les voix ; une réponse fausse ne casse rien ; un réglage écrit à la main n'est jamais remplacé
const c = voix("classique", 6, () => 0);
c.reglages.ton = { v: "grave", auto: false };
const a = I.appliquerAnalyse(c, 'ok {"subject":"Rice","settings":{"ton":"gai","lieu":"a rice field"},"speakers":[{"n":2,"who":"P2"},{"n":3,"who":"P9"}]} fin');
assert.equal(a.script[1].qui, c.personnes[1].id);
assert.equal(a.script[2].qui, c.personnes[0].id);
assert.equal(a.reglages.ton.v, "grave");
assert.equal(a.reglages.lieu.v, "a rice field");
assert.equal(I.appliquerAnalyse(c, "désolé"), c);

// Réalisation : continuité, secours sans répétition, paroles jamais touchées
const r = I.appliquerRealisation(c, [0, 1, 2, 3, 4, 5].slice(0, c.sequences.length), '{"sequences":[{"n":1,"gestures":"raises the left hand","end":"left hand on the knee"}]}');
assert.equal(r.sequences[0].gestes, "raises the left hand");
assert.ok(r.sequences[0].ia && !r.sequences[1].ia);
if (I.enSuite(r, 1)) assert.equal(r.sequences[1].debutPose, "left hand on the knee");
assert.deepEqual(r.sequences.map((s) => s.texte), c.sequences.map((s) => s.texte));
const seul = voix("temoignage", 12, () => 0);
const sec = I.appliquerRealisation(seul, seul.sequences.map((_, k) => k), null);
sec.sequences.slice(1).forEach((s, k) => assert.notEqual(s.gestes, sec.sequences[k].gestes));

// Prompts : sept modes, deux langues, rien de vide
for (const langue of ["fr", "en"] as const)
  for (const mode of Object.keys(I.MODES) as I.Mode[]) {
    const p = I.promptSequence({ ...sec, prompts: langue }, 1, mode);
    assert.ok(p.trim() && !/undefined|null/.test(p), `${langue} ${mode}`);
  }
assert.ok(/mouth stays closed/.test(I.consigneMoteur({ ...sec, sequences: [{ ...sec.sequences[0], genre: "ecoute" }] }, 0)));
// Script collé
const colle = I.scriptColle(c, "Intervieweur : Bonjour ?\nInvité : Bonjour.\nMerci : beaucoup");
assert.deepEqual(colle.map((l) => [l.qui === c.personnes[1].id, l.texte]), [[false, "Bonjour ?"], [true, "Bonjour."], [true, "Merci : beaucoup"]]);
// Vrai texte posé sur une écoute fausse : aucun mot perdu, temps gardés, chaque personne sur ses répliques
const ecoute = voix("classique", 4, () => 0);
["xa bo ti", "ra na so ta mi la", "ko fa le", "mi so ta ra na lo"].forEach((t, k) => (ecoute.script[k].texte = t));
const vrai = "Intervieweur : Iza ianao?\nInvité : Mpamboly vary aho hatry ny ela.\nIntervieweur : Aiza no?\nInvité : Any Ambatondrazaka no misy ahy.";
const pose = I.poserTexte(ecoute, vrai);
assert.deepEqual(pose.map((l) => l.texte), ["Iza ianao?", "Mpamboly vary aho hatry ny ela.", "Aiza no?", "Any Ambatondrazaka no misy ahy."]);
assert.deepEqual(pose.map((l) => l.qui === ecoute.personnes[1].id), [false, true, false, true]);
assert.deepEqual(pose.map((l) => l.debut), ecoute.script.map((l) => l.debut));
assert.ok(I.voixNommee({ ...ecoute, texteVoix: vrai }) && !I.voixNommee(ecoute));
// Traduction
const tr = I.textesATraduire(r);
assert.equal(I.appliquerTraduction(r, { [Object.keys(tr)[0]]: "ZZ" }, "fr").prompts, "fr");
assert.ok(I.manques(I.nouvelleInterview("temoignage")).length === 2);
console.log("interview : OK");
