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

// Échecs : la partie se lance seule après la bouche quand l'échiquier est lu ; si elle échoue, la vidéo sort quand même
const { partieDe, mainsNommees } = await import("@/lib/animation-voix" as string);
const { surTelephone } = await import("@/lib/interactions" as string);
const coins = [[0.2, 0.1], [0.8, 0.1], [0.8, 0.5], [0.2, 0.5]];
const plateau = `....k...${".".repeat(48)}....K..R`;
const vu = { coins, plateau, retourne: false };
assert.equal(partieDe({ clips: [{}] }), undefined);
assert.equal(partieDe({ clips: [{ echecs: { raison: "cachée" } }] }), undefined);
assert.deepEqual(partieDe({ clips: [{ echecs: vu }] }), { genre: "echecs", ...vu, avant: [] });
const suite = { depart: plateau, coups: [{ de: "h1", vers: "h8" }], plateau: "x", blancs: false };
assert.deepEqual(partieDe({ clips: [{ echecs: vu }], precedent: { partie: suite } }).avant, suite.coups);
assert.deepEqual(partieDe({ clips: [{ echecs: vu }], precedent: { partie: { ...suite, depart: "autre" } } }).avant, []);

assert.deepEqual(["Milalao amin'ny finday izy", "She taps her smartphone", "sur son téléphone", "The woman clicks with the mouse", "microphone à la main"].map(surTelephone), [true, true, true, false, false]);

assert.equal(mainsNommees("manondro amin'ny tanany havanana"), "manondro amin'ny tanany (the person's own RIGHT one)");
assert.equal(mainsNommees("ny sandriny ankavia"), "ny sandriny (the person's own LEFT one)");
assert.equal(mainsNommees("ny tanany ankavanana"), "ny tanany (the person's own RIGHT one)");
assert.match(mainsNommees("hanao veloma"), /wave goodbye/);
assert.equal(mainsNommees("Mandeha miankavanana ilay fiara"), "Mandeha miankavanana ilay fiara");

const { sansCoteInvente, brasSansCote, lireBras, brasDuBonCote } = await import("../src/lib/animation-types.ts");
const invente = "She raises her right arm, which is on the left side of the picture, and points at the screen behind her to her right. Her other arm hangs still.";
assert.equal(sansCoteInvente("Manondro ny écran ilay vehivavy", invente), "She raises her nearest arm and points at the screen behind her. Her other arm hangs still.");
assert.equal(sansCoteInvente("Manondro amin'ny tanany havanana", invente), invente);
assert.equal(sansCoteInvente("Manaova veloma", "He raises his right arm and waves."), "He raises his right arm and waves.");

const montre = sansCoteInvente("Manondro", invente);
assert.ok(brasSansCote(montre) && !brasSansCote(invente) && !brasSansCote("He raises one arm and waves."));
const cote = lireBras('{"personne":[300,300,480,500],"cible":[600,200,800,300],"face":true}');
assert.deepEqual([cote, lireBras('{"personne":[300,0,480,500],"cible":[370,0,420,99]}'), lireBras('{"personne":null}'), lireBras("rien")], [{ cote: "right", face: true }, "aucun", null, null]);
assert.deepEqual(lireBras('```json [ {"bbox_2d": [217, 358, 590, 1000], "label": "personne"}, {"bbox_2d": [692, 264, 770, 312], "label": "cible"} ] ```'), { cote: "right", face: true });
assert.deepEqual(lireBras('[{"label":"personne","bbox":[600,0,900,900],"face":false},{"label":"cible","bbox":[100,0,200,90]}]'), { cote: "left", face: false });
assert.equal(brasDuBonCote(montre, cote!), "She raises her left arm, the one on the right side of the picture, and points at the screen behind her. Her other arm hangs still.");
assert.match(brasDuBonCote("She raises one arm, and points.", { cote: "right", face: false }), /raises the right arm, the one on the right side of the picture, and points/);

// Dominos : même chemin, avec la place de chaque domino
const { lireEchiquier } = await import("@/lib/animation-types" as string);
const pose = { jeu: "dominos", coins, plateau: "35 55/13", taille: [10, 9], tuiles: [[1, 1, 0, 3, 5, 1, 2, 0], [3, 1, 1, 5, 5, 1, 2, 0], [2, 7, 1, 1, 3, 1, 2, 1]] };
assert.deepEqual(lireEchiquier(pose), { ...pose, retourne: false });
assert.equal(lireEchiquier({ ...pose, tuiles: [[1, 2]] }), null);
assert.deepEqual(lireEchiquier({ jeu: "dominos", raison: "x" }), { jeu: "dominos", raison: "x" });
assert.deepEqual(partieDe({ clips: [{ echecs: lireEchiquier(pose) }], precedent: { partie: { depart: "35 55/13", coups: [{ de: "13", vers: "0m" }], plateau: "35 55/13", blancs: false } } }).avant, [{ de: "13", vers: "0m" }]);

const remettre = () => Object.assign(ligne, { controle: { animation: { v: 0, etape: "bouche", debut: 0, reglages: { photo: "p1/photos/a.jpg", prompt: "e1 e2", duree: 5, resolution: "1080p", seed: 1 }, clips: [{ video: "p1/v.mp4", ok: true, echecs: vu }], corrections: [], bouche: { job: "b" } } } });
const travaux: Record<string, unknown>[] = [];
let sortie: object = { status: "COMPLETED", output: {} };
globalThis.fetch = (async (url: string, o?: { body?: string }) => {
  if (String(url).endsWith("/run")) return travaux.push(JSON.parse(o!.body!).input), Response.json({ id: "jeu" });
  return Response.json(String(url).endsWith("/jeu") ? sortie : { status: "COMPLETED", output: {} });
}) as typeof fetch;
(supabase.storage as unknown as { from: () => object }).from = () => ({ createSignedUrl: signe, createSignedUploadUrl: signe, copy: async () => ({ error: null }) });
remettre();
sortie = { status: "COMPLETED", output: { partie: { coups: [{ de: "h1", vers: "h8", t: 1 }], plateau: "y".repeat(64), blancs: false } } };
assert.equal(await passer(), "pret");
assert.deepEqual([travaux[0].mode, (travaux[0].partie as { plateau: string; texte: string }).plateau, (travaux[0].partie as { texte: string }).texte], ["ecran", plateau, "e1 e2"]);
assert.deepEqual((ligne.controle.animation.ecran as { apres?: object }).apres, { depart: plateau, coups: [{ de: "h1", vers: "h8" }], plateau: "y".repeat(64), blancs: false });
travaux.length = 0;
remettre();
(ligne.controle.animation.clips[0] as unknown as { echecs: object }).echecs = lireEchiquier(pose);
assert.equal(await passer(), "pret");
assert.deepEqual([(travaux[0].partie as { jeu: string }).jeu, (travaux[0].partie as { tuiles: object }).tuiles], ["dominos", pose.tuiles]);
remettre();
sortie = { status: "FAILED", error: "panne" };
assert.equal(await passer(), "pret");
const apres = ligne.controle.animation as unknown as { ecran?: object; sansEcran?: string; clips: { echecs: object }[] };
assert.deepEqual([apres.ecran, apres.sansEcran, apres.clips[0].echecs], [undefined, undefined, { raison: "panne" }]);
// Musique de fond : posée après tout le reste, sur une copie ; la bouche ne la reçoit jamais
const { reessayer, changerEcran } = await import("@/lib/animation-voix" as string);
const { lireReglages } = await import("@/lib/animation-types" as string);
const lus = lireReglages({ photo: "p1/photos/a.jpg", prompt: "x", duree: 5, musique: "p1/voix/m.mp3", volumeMusique: "zz" }, "p1");
assert.deepEqual([lus.voix, lus.synchro, lus.musique, lus.volumeMusique], [undefined, false, "p1/voix/m.mp3", "normal"]);
assert.equal(lireReglages({ photo: "p1/photos/a.jpg", prompt: "x", duree: 5, musique: "p2/voix/m.mp3" }, "p1").musique, undefined);
travaux.length = 0;
remettre();
Object.assign(ligne.controle.animation, { reglages: lus, bouche: {} });
(ligne.controle.animation as unknown as { clips: object[] }).clips = [{ video: "p1/v.mp4", ok: true }];
sortie = { status: "COMPLETED", output: {} };
assert.equal(await passer(), "pret");
assert.deepEqual(travaux.map((t) => t.mode), [undefined, "musique"]);
assert.ok(!("audio_url" in travaux[0]) && travaux[1].voix === false && travaux[1].volume === "normal");
const avecMusique = ligne.controle.animation as unknown as { sansMusique: string };
assert.equal(avecMusique.sansMusique, "p1/essais/t-sans-musique.mp4");
assert.deepEqual([changerEcran(avecMusique, "fini.mp4", { genre: "video" }).sansEcran, reessayer({ ...avecMusique, etape: "musique" }).etape, reessayer(avecMusique).sansMusique], [avecMusique.sansMusique, "musique", undefined]);
// Rien n'oblige à donner une voix : vidéo importée seule (elle garde son son), durée qui suit la dernière image clé
const { dureeSansVoix } = await import("@/lib/animation-types" as string);
const importee = lireReglages({ source: "p1/mouvements/v.mp4", duree: 5 }, "p1");
assert.deepEqual([typeof importee, importee.synchro], ["object", false]);
travaux.length = 0;
remettre();
Object.assign(ligne.controle.animation, { reglages: importee, bouche: {}, clips: [{ video: "p1/mouvements/v.mp4", ok: true }] });
assert.equal(await passer(), "pret");
assert.deepEqual(travaux.map((t) => [t.mode, Boolean(t.son_url), Boolean(t.musique_url)]), [[undefined, false, false], ["musique", true, false]]);
assert.deepEqual([dureeSansVoix(5, [], [], true), dureeSansVoix(5, [2.5, 3.8], [], true), dureeSansVoix(5, [5], [], true), dureeSansVoix(5, [7, NaN], [], false), dureeSansVoix(5, [], [{ debut: 3, fin: 9 }, { debut: 6, fin: 8 }], false)], [5, 5, 6, 7, 8]);
// Scènes différentes : chaque image ouvre la sienne par une coupe, écrite d'après sa photo et sa part de la demande
const { decouper, partsDeLaDemande } = await import("@/lib/animation-types" as string);
const film = lireReglages({ photo: "p1/photos/a.jpg", cles: [{ photo: "p1/photos/b.jpg", t: 5 }, { photo: "p1/photos/c.jpg", t: 10 }], scenes: true, prompt: "Plan 01 — Prisca\nElle rit.\n\nPlan 02 — Mario\nIl joue.\n\nPlan 03 — Sylvia\nElle dort.", duree: 17 }, "p1");
const plansFilm = decouper(film) as { debut: number; duree: number; depart?: string; fin?: string }[];
assert.deepEqual(plansFilm.map((x) => [x.debut, x.duree, x.depart?.slice(-5), x.fin]), [[0, 5, "a.jpg", undefined], [5, 5, "b.jpg", undefined], [10, 3.5, "c.jpg", undefined], [13.5, 3.5, undefined, undefined]]);
assert.deepEqual((decouper({ ...film, scenes: undefined }) as { fin?: string }[]).map((x) => x.fin?.slice(-5)), ["b.jpg", "c.jpg", undefined, undefined]);
assert.equal(partsDeLaDemande(film.prompt, 3)![1], "Plan 02 — Mario\nIl joue.");
assert.deepEqual([partsDeLaDemande(film.prompt, 2), partsDeLaDemande("a\nb\nc", 3), partsDeLaDemande("a b", 2)], [null, ["a", "b", "c"], null]);
const demandes: string[] = [];
globalThis.fetch = (async (url: string, o?: { body?: string }) => {
  if (!String(url).endsWith("/texte")) return Response.json(String(url).endsWith("/run") ? { id: "x" } : { status: "IN_QUEUE" });
  const { demande } = JSON.parse(o!.body!) as { demande: string };
  const n = Number(demande.match(/Number of clips: (\d+)/)?.[1] ?? 0);
  if (n) demandes.push(demande);
  return Response.json({ texte: n ? JSON.stringify({ clips: Array.from({ length: n }, (_, k) => `texte ${demandes.length}.${k}`) }) : '{"objets":[]}' });
}) as typeof fetch;
remettre();
Object.assign(ligne.controle.animation, { etape: "texte", reglages: film, bouche: {}, clips: plansFilm });
for (let i = 0; i < 6; i++) await passer();
assert.deepEqual((ligne.controle.animation as unknown as { clips: { texte: string }[] }).clips.map((c) => c.texte), ["texte 1.0", "texte 2.0", "texte 3.0", "texte 3.1"]);
assert.ok(demandes[1].includes("Il joue.") && !/Elle rit|Elle dort/.test(demandes[1]));
console.log("animation coupée, échecs automatiques : ok");
