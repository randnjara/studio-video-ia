// La demande comprise par son sens, comparée aux anciennes listes de mots : node --experimental-strip-types tests/reel/sens.mjs
import { demander, lire } from "./ia.mjs"; import { CONSIGNE_SENS, demandeSens, lireSens, sensDeSecours } from "../../src/lib/interactions-types.ts"; import { motsMalgaches } from "../../src/lib/objets-photo.ts";
const juste = (s, [, , ecran, tactile, page, trace]) => [s?.ecran === Boolean(ecran), !ecran || tactile === null || s?.tactile === Boolean(tactile), !ecran || (s?.page ?? null) === page, s?.trace === Boolean(trace)];
const cas = lire("sens.json"), n = [0, 0], pts = [[0, 0, 0, 0], [0, 0, 0, 0]], t0 = Date.now();
for (const c of cas) {
  const s = lireSens(await demander(CONSIGNE_SENS, motsMalgaches(demandeSens(c[0], c[1])))), avant = sensDeSecours(c[0]);
  const [a, b] = [juste(avant, c), juste(s, c)];
  a.forEach((x, k) => (pts[0][k] += x)); b.forEach((x, k) => (pts[1][k] += x)); n[0] += a.every(Boolean); n[1] += b.every(Boolean);
  if (!b.every(Boolean)) console.log("FAUX", c[0], "|", JSON.stringify(s));
}
console.log(`mots : ${n[0]}/${cas.length} entièrement justes ${pts[0]} | sens : ${n[1]}/${cas.length} ${pts[1]} (écran, doigt, page, trace) ${Math.round((Date.now() - t0) / 1000)} s`);
if (n[1] < cas.length * 0.9) process.exit(1);
