// Réalisateur du film long : tourne sur le PC, à côté de la passerelle (lancé par surveillance-passerelle.ps1).
// Il exécute directement le code TypeScript du studio (src/lib), sans construction ni copie : une amélioration du studio
// vaut aussitôt pour les films. Un seul à la fois : le port 8011 sert de verrou.
import { appendFileSync, readFileSync, renameSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ici = dirname(fileURLToPath(import.meta.url));
const racine = join(ici, "..");
const donnees = join(homedir(), "serveur-ia-local");

const journal = join(donnees, "realisateur.log");
try {
  if (statSync(journal).size > 2_000_000) renameSync(journal, `${journal}.1`);
} catch {}
globalThis.noter = (texte) => {
  const ligne = `${new Date().toLocaleString("fr-FR")} ${texte}`;
  console.log(ligne);
  appendFileSync(journal, `${ligne}\n`);
};

const lire = (fichier) =>
  Object.fromEntries(
    readFileSync(fichier, "utf8")
      .split(/\r?\n/)
      .flatMap((l) => (/^\s*[A-Z_]+=/.test(l) ? [[l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^(["'])(.*)\1$/, "$2")]] : [])),
  );
const site = lire(join(racine, ".env.production"));
const passerelle = lire(join(racine, "passerelle", "passerelle.env"));
const base = lire(join(homedir(), "serveur-supabase", "projet", ".env"));
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: site.NEXT_PUBLIC_SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: base.SERVICE_ROLE_KEY,
  GPU_LOCAL_URL: `http://127.0.0.1:${passerelle.PASSERELLE_PORT || 8000}`,
  GPU_LOCAL_TOKEN: passerelle.GPU_LOCAL_TOKEN,
  DOSSIER_DONNEES: donnees,
});

// La base et le stockage sont sur ce PC : les appels ne sortent pas sur Internet (les liens signés, eux, gardent
// l'adresse publique, comme ceux du site)
const distante = process.env.NEXT_PUBLIC_SUPABASE_URL;
const appel = globalThis.fetch;
globalThis.fetch = (cible, options) =>
  appel(typeof cible === "string" && cible.startsWith(`${distante}/`) ? `http://127.0.0.1:8100${cible.slice(distante.length)}` : cible, options);

// « @/lib/x » → src/lib/x.ts ; les modules propres au site (session du navigateur) sont remplacés
registerHooks({
  resolve(nom, contexte, suite) {
    if (nom === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (nom === "@/lib/session") return { url: pathToFileURL(join(ici, "session.ts")).href, shortCircuit: true };
    if (nom.startsWith("@/")) return { url: pathToFileURL(join(racine, "src", `${nom.slice(2)}.ts`)).href, shortCircuit: true };
    if (/^\.\.?\//.test(nom) && contexte.parentURL?.startsWith(pathToFileURL(join(racine, "src")).href) && !/\.\w+$/.test(nom)) return suite(`${nom}.ts`, contexte);
    return suite(nom, contexte);
  },
});

const verrou = createServer();
verrou.once("error", () => {
  console.log("Réalisateur déjà en marche.");
  process.exit(0);
});
verrou.listen(8011, "127.0.0.1", async () => {
  process.on("unhandledRejection", (e) => noter(`Erreur : ${e?.message ?? e}`));
  const { boucle } = await import("./boucle.ts");
  noter("Réalisateur prêt");
  await boucle();
});
