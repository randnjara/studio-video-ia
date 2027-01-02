// Le contrôle des clips sur de vraies vidéos déjà calculées : aucun calcul vidéo, seulement l'IA qui regarde. Les planches restent sur le
// PC (BANC) : node --experimental-strip-types tests/reel/controle.mjs [nom]
import { createServer } from "node:http"; import { existsSync, readFileSync } from "node:fs";
import { demander, lire } from "./ia.mjs"; import { CONSIGNE_CONTROLE_CLIP, CONSIGNE_INTRUS, demandeControleClip, ensemble, lireControleClip, lireIntrus, trancher } from "../../src/lib/controle-types.ts";
const BANC = process.env.BANC ?? "C:/Users/ADMIN/serveur-ia-local/qualite-videos";
const s = createServer((q, r) => { r.setHeader("Content-Type", "image/jpeg"); r.end(readFileSync(`${BANC}/controle/${q.url.slice(1)}`)); }).listen(Number(process.env.PORT ?? 18099), "127.0.0.1");
const juste = (a, d) => a.every((x) => x.split("|").some((y) => d?.includes(y))); // « a|b » : l'un ou l'autre
let vus = 0, rates = 0, fausses = 0, n = 0, regards = 0; const t0 = Date.now();
const un = async ([nom, attendu, impose, etat]) => {
  if ((process.argv[2] && !nom.includes(process.argv[2])) || !existsSync(`${BANC}/controle/${nom}.jpg`)) return;
  const e = impose ? null : JSON.parse(readFileSync(`${BANC}/interactions/${nom}-etat.json`, "utf8")), clips = (e?.animation ?? e)?.clips;
  const texte = impose ?? clips.map((c) => c.texte).join(" Then: "), url = `http://127.0.0.1:${process.env.PORT ?? 18099}/${nom}.jpg`;
  const regarder = async (consigne, lecture) => { const l = []; let r; while (!(r = trancher(l))) l.push(lecture(await demander(consigne, `${demandeControleClip(texte, etat)}\n(look ${l.length + 1})`, url)) ?? { defauts: [], illisible: true }); regards += l.length; return r; };
  const b = ensemble(await regarder(CONSIGNE_CONTROLE_CLIP, lireControleClip), await regarder(CONSIGNE_INTRUS, lireIntrus));
  // Comme dans le studio : un écran touché n'est pas jugé sur son action
  const d = b && clips?.some((c) => c.inter?.usage && c.inter.usage !== "aucun") ? b.defauts.filter((x) => x !== "action") : b?.defauts;
  n++; if (attendu.length) (juste(attendu, d) ? vus++ : rates++); const trop = (d ?? ["illisible"]).filter((x) => !attendu.join("|").includes(x)); if (trop.length && !attendu.length) fausses++;
  if (trop.length || !juste(attendu, d) || b?.doute) console.log(nom, impose ?? "", "attendu", attendu, "vu", d, b?.note ?? "", b?.doute ? `(en partie : ${b.doute})` : "");
};
// Trois cas à la fois : la passerelle les range, et le temps mort entre deux questions disparaît
const cas = lire("controle.json"); await Promise.all([0, 1, 2].map(async () => { while (cas.length) await un(cas.shift()); }));
s.close(); console.log(`contrôle : ${vus}/${vus + rates} défauts vus, ${fausses} fausse(s) alerte(s) sur ${n} planches, ${regards} regards, ${Math.round((Date.now() - t0) / 1000)} s`); process.exit(rates > 1 || fausses > 2 ? 1 : 0);
