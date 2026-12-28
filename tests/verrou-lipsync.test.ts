// Lip Sync protégé : le code, les réglages et les images de ses moteurs ne changent pas sans une décision voulue.
// Un écart arrête les tests. Changement demandé par la personne : node --experimental-strip-types tests/verrou-lipsync.test.ts --ecrire
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const EMPREINTES = "tests/verrou-lipsync.json";
const texte = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const empreinte = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 24);
const morceau = (f: string, debut: string, fin: string) => {
  const t = texte(f);
  const a = t.indexOf(debut);
  const b = t.indexOf(fin, a + debut.length);
  if (a < 0 || b < 0) throw new Error(`Lip Sync : « ${debut} » introuvable dans ${f}`);
  return t.slice(a, b);
};

const actuelles: Record<string, string> = {};
for (const dossier of ["worker-latentsync", "worker-lipsync", "worker-longcat"])
  for (const f of readdirSync(dossier).sort())
    if (/(\.py|\.txt|^Dockerfile|^VERSION)$/.test(f) && !f.startsWith("test_")) actuelles[`${dossier}/${f}`] = empreinte(texte(`${dossier}/${f}`));
for (const f of ["src/lib/decoupe-audio.ts", "src/lib/envoi-audio.ts", "src/lib/source-lipsync.ts"]) actuelles[f] = empreinte(texte(f));
// Ce que « Animation & Voix » demande à LatentSync, et les images Docker des trois moteurs
actuelles["demande à LatentSync"] = empreinte(morceau("src/lib/animation-voix.ts", 'if (s.etape === "bouche") {', 'if (fini) s.etape = "pret";'));
actuelles["images Docker"] = empreinte([...texte("passerelle/passerelle.py").matchAll(/^ *"(?:lipsync|longcat|latentsync)": os\.environ\.get\("IMAGE_.*$/gm)].map((m) => m[0].trim()).join("\n"));

if (process.argv.includes("--ecrire") || !existsSync(EMPREINTES)) {
  writeFileSync(EMPREINTES, `${JSON.stringify(actuelles, null, 2)}\n`);
  console.log(`verrou lip-sync : ${Object.keys(actuelles).length} empreintes écrites`);
} else {
  const voulues = JSON.parse(texte(EMPREINTES)) as Record<string, string>;
  const ecarts = [...new Set([...Object.keys(voulues), ...Object.keys(actuelles)])].filter((k) => voulues[k] !== actuelles[k]);
  if (ecarts.length) {
    console.error(`Lip Sync modifié sans accord : ${ecarts.join(", ")}`);
    process.exit(1);
  }
  console.log(`verrou lip-sync : ok (${Object.keys(actuelles).length})`);
}
