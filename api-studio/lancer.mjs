// API du studio : exécute sur le PC, sans navigateur, les fonctions mêmes des menus (src/app/(studio)/*/actions.ts).
// Rien n'est recopié : une amélioration du studio vaut aussitôt pour les programmes.
// Lancé par passerelle/api.py : une commande JSON sur l'entrée, des lignes JSON sur la sortie (la dernière a « ok »).
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ici = dirname(fileURLToPath(import.meta.url));
const racine = join(ici, "..");

// La sortie est réservée aux réponses ; les messages du studio vont dans le journal de la passerelle
const dire = (x) => process.stdout.write(`${JSON.stringify(x)}\n`);
console.log = console.info = console.warn = console.error;

const lire = (fichier) =>
  existsSync(fichier)
    ? Object.fromEntries(
        readFileSync(fichier, "utf8")
          .split(/\r?\n/)
          .flatMap((l) => (/^\s*[A-Z_]+=/.test(l) ? [[l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^(["'])(.*)\1$/, "$2")]] : [])),
      )
    : {};
if (!process.env.API_STUDIO_ESSAI) {
  const passerelle = lire(join(racine, "passerelle", "passerelle.env"));
  process.env.NEXT_PUBLIC_SUPABASE_URL = lire(join(racine, ".env.production")).NEXT_PUBLIC_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = lire(join(homedir(), "serveur-supabase", "projet", ".env")).SERVICE_ROLE_KEY;
  process.env.SUPABASE_LOCAL = "http://127.0.0.1:8100";
  process.env.GPU_LOCAL_URL = `http://127.0.0.1:${passerelle.PASSERELLE_PORT || 8000}`;
  process.env.GPU_LOCAL_TOKEN = passerelle.GPU_LOCAL_TOKEN;
}

// La base et le stockage sont sur ce PC : les appels ne sortent pas sur Internet (les liens signés gardent l'adresse publique)
const distante = process.env.NEXT_PUBLIC_SUPABASE_URL;
const locale = process.env.SUPABASE_LOCAL;
const appel = globalThis.fetch;
if (locale) globalThis.fetch = (cible, options) => appel(typeof cible === "string" && cible.startsWith(`${distante}/`) ? `${locale}${cible.slice(distante.length)}` : cible, options);

const faux = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const REMPLACES = {
  "server-only": faux(""),
  "next/cache": faux("export const revalidatePath = () => {};"),
  // Une action qui change de page : l'adresse est rendue à celui qui l'a appelée
  "next/navigation": faux("export const redirect = (adresse) => { throw Object.assign(new Error('page'), { adresse }); };"),
  "@/lib/supabase/client": faux("export const createClient = () => { throw new Error('navigateur seulement'); };"),
  "@/lib/session": { url: pathToFileURL(join(ici, "session.ts")).href, shortCircuit: true },
};
registerHooks({
  resolve(nom, contexte, suite) {
    if (REMPLACES[nom]) return REMPLACES[nom];
    let base = null;
    if (nom.startsWith("@/")) base = pathToFileURL(join(racine, "src", nom.slice(2))).href;
    else if (/^\.\.?\//.test(nom) && contexte.parentURL?.startsWith("file:") && !contexte.parentURL.includes("/node_modules/") && !/\.\w+$/.test(nom)) base = new URL(nom, contexte.parentURL).href;
    if (base) for (const fin of [".ts", "/index.ts"]) if (existsSync(new URL(base + fin))) return { url: base + fin, shortCircuit: true };
    return suite(nom, contexte);
  },
});

// La passerelle s'arrête : cette commande aussi (elle la relancera), sinon deux lancements se suivraient
const parent = process.ppid;
setInterval(() => {
  try {
    process.kill(parent, 0);
  } catch {
    process.exit(1);
  }
}, 2000).unref();
process.stdout.on("error", () => process.exit(1));

const morceaux = [];
for await (const m of process.stdin) morceaux.push(m);
const commande = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
try {
  const { ORDRES } = await import("./ordres.ts");
  dire({ ok: true, ...(await ORDRES[commande.ordre](commande, dire)) });
} catch (e) {
  console.error(e?.stack ?? e);
  // Phrase du studio (« Ajoutez la photo… »), ou panne
  dire({ ok: false, erreur: String(e?.message ?? e).slice(0, 600), refus: e?.name === "Refus" });
}
process.exit(0);
