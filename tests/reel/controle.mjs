// Le contrôle des clips sur de vraies vidéos déjà calculées : aucun calcul vidéo, seulement l'IA qui regarde. Les planches restent sur le
// PC (BANC) : node --experimental-strip-types tests/reel/controle.mjs [nom]
import { createServer } from "node:http"; import { existsSync, readFileSync } from "node:fs";
import { demander, lire } from "./ia.mjs"; import { CONSIGNE_CONFIRMER, CONSIGNE_CONTROLE_CLIP, aConfirmer, confirmes, demandeConfirmer, demandeControleClip, lireConfirmer, lireControleClip, reunir } from "../../src/lib/controle-types.ts";
const BANC = process.env.BANC ?? "C:/Users/ADMIN/serveur-ia-local/qualite-videos";
const s = createServer((q, r) => { r.setHeader("Content-Type", "image/jpeg"); r.end(readFileSync(`${BANC}/controle/${q.url.slice(1)}`)); }).listen(18099, "127.0.0.1");
const juste = (a, d) => a.every((x) => x.split("|").some((y) => d?.includes(y))); // « a|b » : l'un ou l'autre
let vus = 0, rates = 0, fausses = 0, n = 0; const t0 = Date.now();
for (const [nom, attendu, impose] of lire("controle.json")) {
  if ((process.argv[2] && !nom.includes(process.argv[2])) || !existsSync(`${BANC}/controle/${nom}.jpg`)) continue;
  const e = impose ? null : JSON.parse(readFileSync(`${BANC}/interactions/${nom}-etat.json`, "utf8")), clips = (e?.animation ?? e)?.clips;
  const texte = impose ?? clips.map((c) => c.texte).join(" Then: "), url = `http://127.0.0.1:18099/${nom}.jpg`;
  const l = []; for (const k of [1, 2]) l.push(lireControleClip(await demander(CONSIGNE_CONTROLE_CLIP, `${demandeControleClip(texte)}\n(look ${k})`, url)) ?? { defauts: [], illisible: true });
  let b = reunir(l); const avant = b.defauts;
  const doutes = aConfirmer(l, b);
  if (doutes.length) { const dits = doutes.map((x) => b.dits[x]), oui = lireConfirmer(await demander(CONSIGNE_CONFIRMER, demandeConfirmer(texte, dits), url), dits.length) ?? []; b = confirmes(b, doutes.filter((_, k) => !oui[k])); }
  // Comme dans le studio : un écran touché n'est pas jugé sur son action
  const d = b && clips?.some((c) => c.inter?.usage && c.inter.usage !== "aucun") ? b.defauts.filter((x) => x !== "action") : b?.defauts;
  n++; if (attendu.length) (juste(attendu, d) ? vus++ : rates++); const trop = (d ?? ["illisible"]).filter((x) => !attendu.join("|").includes(x)); if (trop.length && !attendu.length) fausses++;
  if (trop.length || !juste(attendu, d) || b?.doute) console.log(nom, impose ?? "", "attendu", attendu, "vu", d, `(affirmé : ${avant})`, b?.note ?? "", b?.doute ? `(en partie : ${b.doute})` : "");
}
s.close(); console.log(`contrôle : ${vus}/${vus + rates} défauts vus, ${fausses} fausse(s) alerte(s) sur ${n} planches, ${Math.round((Date.now() - t0) / 1000)} s`); process.exit(rates > 1 || fausses > 2 ? 1 : 0);
