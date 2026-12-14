import { avancementVideo, essaiMontre, videosDuPlan } from "../src/lib/video-du-plan.ts";

function vrai(c: boolean, m: string) {
  if (!c) throw new Error(`Échec : ${m}`);
}
const e = (id: string, moteur: string, status: string, s: number) => ({ id, moteur, status, created_at: new Date(Date.UTC(2026, 11, 14, 8, 0, s)).toISOString() });

// Création rapide : mouvement + bouche lancés ensemble = une vidéo ; un ancien essai seul = une autre
const vieux = e("v", "fidele-480", "terminee", 0);
const mvt = e("m", "fidele-480", "terminee", 200);
const bouche = e("b", "lipsync", "en_cours", 201);
const g = videosDuPlan([bouche, vieux, mvt]);
vrai(g.length === 2 && g[0].length === 2 && g[0][0].id === "m" && g[1][0].id === "v", "groupes");
vrai(essaiMontre(g[0]).id === "b", "la bouche est montrée");
vrai(essaiMontre([mvt, { ...bouche, status: "echouee" }]).id === "m", "bouche échouée : le mouvement");
// Lip-sync relancé plus tard à la main : vidéo à part
vrai(videosDuPlan([mvt, e("b2", "lipsync", "terminee", 900)]).length === 2, "lip-sync tardif à part");

// Pourcentage de toute la vidéo
vrai(avancementVideo([{ ...mvt, status: "en_cours" }, bouche], { m: { pct: 50, etape: "calcul", enFile: false } })?.pct === 25, "étape 1 à moitié");
vrai(avancementVideo([mvt, bouche], { b: { pct: 50, etape: "calcul", enFile: false } })?.pct === 75, "étape 2 à moitié");
vrai(avancementVideo([mvt, bouche], {})?.libelle.includes("en attente") === true, "en attente");
vrai(avancementVideo([mvt], {}) === null, "fini : pas d'anneau");
console.log("video-du-plan : OK");
