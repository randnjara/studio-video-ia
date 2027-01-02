// La relecture voit-elle un geste ajouté, oublié ou changé, sans gêner un texte juste ?
import { demander, lire } from "./ia.mjs"; import { CONSIGNE_FIDELITE, demandeFidelite, fidele, lireFidelite } from "../../src/lib/fidelite.ts"; import { motsMalgaches } from "../../src/lib/objets-photo.ts";
let bons = 0, fausses = 0; const cas = lire("fidelite.json"), t0 = Date.now();
for (const [d, t, ok] of cas) { const f = lireFidelite(await demander(CONSIGNE_FIDELITE, motsMalgaches(demandeFidelite(d, t)))); const juste = Boolean(f && fidele(f)) === ok; bons += juste; if (!juste) { fausses += ok; console.log("FAUX", ok, d, "|", t.join(" / ").slice(0, 120), "|", JSON.stringify(f)); } }
console.log(`relecture : ${bons}/${cas.length}, fausses alertes ${fausses}, ${Math.round((Date.now() - t0) / 1000)} s`); if (bons < cas.length * 0.85) process.exit(1);
