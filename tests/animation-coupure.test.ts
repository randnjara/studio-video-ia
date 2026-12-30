// Le site peut être coupé (erreur 503) juste après avoir lancé un calcul : son numéro doit déjà être noté, sinon le même
// calcul repart au passage suivant (vu le 30/12/2026 : cinq fois le même).
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const lib = new URL("../src/lib/", import.meta.url).href;
registerHooks({
  resolve(nom, contexte, suite) {
    if (nom === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (nom === "@/lib/session") return { url: new URL("../realisateur/session.ts", import.meta.url).href, shortCircuit: true };
    if (nom.startsWith("@/lib/")) return { url: `${lib}${nom.slice(6)}.ts`, shortCircuit: true };
    if (/^\.\.?\//.test(nom) && contexte.parentURL?.startsWith(lib) && !/\.\w+$/.test(nom)) return suite(`${nom}.ts`, contexte);
    return suite(nom, contexte);
  },
});
Object.assign(process.env, { GPU_LOCAL_URL: "http://pc.test", GPU_LOCAL_TOKEN: "essai", NEXT_PUBLIC_SUPABASE_URL: "http://base.test", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "essai", NEXT_PUBLIC_SUPABASE_ANON_KEY: "essai", SUPABASE_SERVICE_ROLE_KEY: "essai" });

type Ligne = { controle: { animation: { v: number; etape: string; ecran: { job?: string } } } };
const ligne: Ligne = {
  controle: {
    animation: {
      v: 0, etape: "ecran", debut: 0, reglages: { photo: "p1/photos/a.jpg" }, clips: [], corrections: [], bouche: { ok: true }, sansEcran: "p1/essais/t-sans-ecran.mp4",
      ecran: { genre: "video", coins: [[0.2, 0.1], [0.8, 0.1], [0.8, 0.5], [0.2, 0.5]], jeu: "p1/mouvements/j.mp4", depart: 0, remplir: true },
    } as unknown as Ligne["controle"]["animation"],
  },
};
// La base : une écriture ne passe que si la version est celle attendue
const maj = (neuf: Ligne) => {
  let bonne = true;
  const q = {
    eq: (champ: string, v: string) => ((bonne &&= champ !== "controle->animation->>v" || String(ligne.controle.animation.v) === v), q),
    select: async () => (bonne ? (Object.assign(ligne, structuredClone(neuf)), { data: [{ id: "t" }] }) : { data: [] }),
  };
  return q;
};
const signe = async () => ({ data: { signedUrl: "http://fichier.test/x" }, error: null });
const supabase = { from: () => ({ update: maj }), storage: { from: () => ({ createSignedUrl: signe, createSignedUploadUrl: signe }) } };

let lances = 0;
let noteAvant: string | undefined;
globalThis.fetch = (async (url: string) => {
  if (String(url).endsWith("/run")) return Response.json({ id: `local-${++lances}` });
  noteAvant ??= ligne.controle.animation.ecran.job;
  return Response.json({ status: "IN_QUEUE" });
}) as typeof fetch;

const { avancerAnimation } = await import("@/lib/animation-voix" as string);
const passer = () => avancerAnimation(supabase, "p1", { takeId: "t", controle: structuredClone(ligne.controle), video: "p1/essais/t.mp4" });
assert.equal(await passer(), "attendre");
assert.equal(noteAvant, "local-1", "le numéro du calcul est noté avant toute autre demande");
assert.equal(await passer(), "attendre");
assert.equal(lances, 1, "le calcul n'est lancé qu'une fois");
console.log("animation coupée : ok");
