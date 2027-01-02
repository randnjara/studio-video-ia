// Lecture d'un écran par la vraie IA : les bons gestes, dans l'ordre, avec l'arrivée d'un objet tiré
import { createServer } from "node:http"; import { readFileSync } from "node:fs";
import { demander, lire } from "./ia.mjs"; import { aLaSouris, CONSIGNE_USAGE, demandeUsage, dirigerPage, lireUsage } from "../../src/lib/interactions-types.ts";
const B = process.env.BANC_ECRANS ?? "C:/Users/ADMIN/serveur-ia-local/qualite-videos/ecrans";
const s = createServer((q, r) => { r.setHeader("Content-Type", "image/jpeg"); r.end(readFileSync(`${B}/${q.url.slice(1).split("?")[0]}`)); }).listen(18098, "127.0.0.1");
let bons = 0; const cas = lire("usage.json"), n = cas.length;
await Promise.all([0, 1, 2].map(async () => { while (cas.length) {
  const [photo, texte, demande, attendu] = cas.shift(); let u = null; for (let k = 0; k < 3 && !u; k++) { const brut = await demander(CONSIGNE_USAGE, demandeUsage(texte, false, demande, photo.startsWith("ordi")), `http://127.0.0.1:18098/${photo}.jpg?${k}`); u = lireUsage(brut); if (!u) console.log("redemandé", photo, brut.slice(-500)); } // comme dans le studio
  if (u && u !== "aucun" && attendu[0].startsWith("scroll")) u = dirigerPage(u, { page: "suite" });
  if (photo.startsWith("ordi") && u && u !== "aucun") console.log("souris :", u.commande, "|", aLaSouris(u).neutre);
  const vu = u && u !== "aucun" ? u.touches.map((t) => (t.geste ? `${t.geste}:${t.sens}${t.vers ? ">vers" : ""}` : "tap")) : [];
  const ok = vu.length === attendu.length && vu.every((v, k) => attendu[k].split("|").includes(v)); bons += ok;
  if (!ok) console.log("RATÉ", photo, demande, "attendu", attendu, "vu", JSON.stringify(u?.touches ?? u));
} }));
s.close(); console.log(`usage : ${bons}/${n}`); process.exit(bons < n - 1 ? 1 : 0);
