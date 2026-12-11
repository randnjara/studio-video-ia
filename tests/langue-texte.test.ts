import assert from "node:assert/strict";
import { langueDuTexte } from "../src/lib/langue-texte.ts";

assert.equal(langueDuTexte("Vous souhaitez simplifier la préparation de vos repas ? Découvrez deux offres à ne surtout pas manquer !"), "fr");
assert.equal(langueDuTexte("Tsy maintsy mandeha any an-tsena isika rehetra amin'ny alahady, ary dia hividy ny sakafo ho an'ny ankizy"), "mg");
assert.equal(langueDuTexte("Discover the new induction cooker: it is fast and easy to use for your family."), "en");
assert.equal(langueDuTexte(""), "mg");
assert.equal(langueDuTexte("OK", "fr"), "fr");
console.log("langue du texte : malgache, français, anglais · OK");
