// Le carnet de continuité garde-t-il chaque chose à sa place, d'un clip à l'autre ?
import { demander, lire } from "./ia.mjs"; import { CONSIGNE_MEMOIRE, demandeMemoire, lireMemoire } from "../../src/lib/memoire.ts"; import { motsMalgaches } from "../../src/lib/objets-photo.ts";
let bons = 0, n = 0;
for (const [d, t, attendu] of lire("memoire.json")) { const m = lireMemoire(await demander(CONSIGNE_MEMOIRE, motsMalgaches(demandeMemoire(d, t))), t.length); attendu.forEach((l, k) => l.forEach((x) => { n++; const ok = m?.[k]?.some((y) => new RegExp(x, "i").test(y)); bons += Boolean(ok); if (!ok) console.log("MANQUE", x, "clip", k + 1, JSON.stringify(m?.[k])); })); }
console.log(`mémoire : ${bons}/${n}`); if (bons < n - 1) process.exit(1);
