import assert from "node:assert/strict";
import { lireReglages } from "../src/lib/animation-types.ts";
import { lireReglagesClip } from "../src/lib/clip-types.ts";
import { lireReglagesCombat } from "../src/lib/combat-types.ts";
import { lireReglagesOmni } from "../src/lib/omni-types.ts";
import { type Demande, type Lecture, decider, lectureDeSecours, lireDemande, lireLecture, manque, partagerDuree, reglagesDe } from "../src/lib/orchestre-types.ts";

const P = "p1";
const d = (x: Partial<Demande> = {}): Demande => ({ besoin: "auto", texte: "Mitsiky ilay vehivavy", images: [`${P}/photos/a.jpg`], duree: 5, format: "9:16", ...x });
const l = (genre: Lecture["genre"] = "anime", scenes = 1, fondFixe = false): Lecture => ({ genre, scenes, fondFixe });
const [voix, musique, video] = [`${P}/voix/v.mp3`, `${P}/voix/m.mp3`, `${P}/mouvements/g.mp4`];
const deux = [`${P}/photos/a.jpg`, `${P}/photos/b.jpg`];

// Chaque cas, l'atelier attendu, et des réglages que cet atelier accepte vraiment
const cas: [string, Demande, Lecture, string][] = [
  ["une image, un geste", d(), l(), "animation"],
  ["écran avec enregistrement", d({ ecran: video }), l("histoire", 3), "animation"],
  ["gestes recopiés", d({ gestes: video }), l(), "animation"],
  ["gestes recopiés en combat", d({ gestes: video, besoin: "action" }), l(), "action"],
  ["voix seule", d({ voix, dureeVoix: 12, texte: "" }), l("anime"), "dialogue"],
  ["voix et gestes précis", d({ voix, dureeVoix: 12 }), l("anime"), "animation"],
  ["il parle seulement", d({ voix, dureeVoix: 12 }), l("parle"), "dialogue"],
  ["musique de fond", d({ musique }), l(), "animation"],
  ["il chante", d({ musique }), l("chante"), "musique"],
  ["clip demandé", d({ musique, besoin: "musique", texte: "" }), l(), "musique"],
  ["combat", d(), l("action"), "action"],
  ["texte seul", d({ images: [] }), l("histoire", 3), "action"],
  ["plusieurs images", d({ images: deux }), l(), "histoire"],
  ["combat à deux", d({ images: deux }), l("action"), "action"],
  ["histoire", d({ besoin: "histoire", duree: 15 }), l("histoire", 3), "histoire"],
  ["publicité, un produit", d({ besoin: "publicite" }), l(), "animation"],
  ["publicité, plusieurs lieux", d({ besoin: "publicite", duree: 15 }), l("histoire", 3), "histoire"],
];
const lire = { animation: lireReglages, histoire: lireReglagesOmni, action: lireReglagesCombat, musique: lireReglagesClip };
for (const [nom, demande, lecture, attendu] of cas) {
  assert.equal(manque(demande), null, nom);
  const c = decider(demande, lecture);
  assert.equal(c.atelier, attendu, nom);
  const r = reglagesDe(demande, c);
  if (c.atelier !== "dialogue") assert.equal(typeof lire[c.atelier](r as never, P), "object", `${nom} : ${lire[c.atelier](r as never, P)}`);
  else assert.deepEqual(r.voix, { mode: "audio", chemin: voix, duree: 12, nom: "voix" });
}

assert.equal(decider(d(), l("anime", 1, true)).fondFixe, true);
// Les durées : la somme est gardée, aucune prise de plus de 10 s
for (const [total, n] of [[5, 1], [15, 3], [30, 2], [7, 3], [61, 4]] as const) {
  const s = partagerDuree(total, n);
  assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) - total) < 0.05 && s.every((x) => x >= 1 && x <= 10.01), `${total} ${n} ${s}`);
}
assert.equal(partagerDuree(5, 1).length, 1);
// Lecture
assert.deepEqual(lireLecture('ok {"kind":"story","scenes":3,"fixed_background":false}'), l("histoire", 3));
assert.equal(lireLecture('{"kind":"autre"}'), null);
assert.equal(lireLecture(undefined), null);
assert.equal(lectureDeSecours(d({ texte: "Miady mafy izy roa" })).genre, "action");
assert.equal(lectureDeSecours(d({ texte: "Elle verse de l'eau dans un verre" })).genre, "anime");
// Demande refusée
assert.equal(typeof lireDemande({ texte: "x", images: ["autre/photos/a.jpg"] }, P), "string");
assert.equal(typeof lireDemande({ texte: "x", images: [`${P}/photos/../a.jpg`] }, P), "string");
assert.ok(manque({ besoin: "musique", texte: "", images: [1] }));
assert.ok(manque({ besoin: "auto", texte: "", images: [1] }));
console.log("orchestre : OK");
