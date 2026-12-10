// Calage peu fiable : voix malgache mal reconnue (projet DADADA 2 : 57 plans, 284,5 s de voix, estimés à 286 s ;
// Whisper donnait 76 s et 73 s aux plans 23-24 et 0,3 s aux plans 39 à 57).
// Lancer : npm run test:lipsync
import { fiabiliserCalage, type Cale } from "../src/lib/calage.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};

const n = 57;
const estimees = Array.from({ length: n }, (_, i) => [5, 4.5, 5, 5.5, 5][i % 5]);
const total = estimees.reduce((a, b) => a + b, 0);
const voix = 284.5;
const k = voix / total;
const plans = estimees.map((d, i) => ({ id: `s${i + 1}`, duration_s: d }));

// Les 22 premiers plans bien reconnus, au bon endroit
let t = 0;
const cales: Cale[] = plans.map((p, i) => {
  const d = estimees[i] * k;
  const c: Cale = { scene_id: p.id, debut: t, fin: t + d, duree: d, trouves: 8, total: 10, manquants: [], statut: "ok" };
  t += d;
  return c;
});
// Puis Whisper se perd : 23-24 avalent presque toute la fin, 25 à 57 tombent à 0,3 s (non trouvés pour la plupart)
const debut23 = cales[22].debut;
cales[22] = { ...cales[22], fin: debut23 + 76.3, duree: 76.3, trouves: 3, total: 10 };
cales[23] = { ...cales[23], debut: debut23 + 76.3, fin: debut23 + 149.5, duree: 73.2, trouves: 2, total: 10 };
let u = debut23 + 149.5;
for (let i = 24; i < n; i++) {
  const d = i % 3 ? 0.3 : 2.2;
  cales[i] = { ...cales[i], debut: u, fin: u + d, duree: d, trouves: i % 3 ? 0 : 1, total: 8, statut: i % 3 ? "non_trouve" : "approx" };
  u += d;
}

const { cales: sur, estimes } = fiabiliserCalage(plans, cales, voix);
vrai(sur.length === n, "un calage par plan");
// Plans bien reconnus : gardés tels quels
for (let i = 0; i < 22; i++) vrai(!estimes.has(`s${i + 1}`) && Math.abs(sur[i].debut - cales[i].debut) < 0.01, `plan ${i + 1} gardé`);
// Plus aucune durée absurde
for (const c of sur) vrai(c.fin - c.debut > 1 && c.fin - c.debut < 12, `${c.scene_id} : ${(c.fin - c.debut).toFixed(2)} s`);
// Contigus, dans l'ordre, jusqu'à la fin de la voix
for (let i = 1; i < n; i++) vrai(Math.abs(sur[i].debut - sur[i - 1].fin) < 0.01, `raccord ${i}`);
vrai(Math.abs(sur[n - 1].fin - voix) < 0.01, `fin de la voix : ${sur[n - 1].fin}`);
vrai(estimes.size === n - 22, `plans estimés : ${estimes.size}`);
// Proche de l'estimation remise à l'échelle
vrai(Math.abs(sur[30].fin - sur[30].debut - estimees[30] * k) < 0.5, "plan 31 au prorata");

// Calage propre : rien n'est touché
let v = 0;
const propres: Cale[] = plans.map((p, i) => {
  const d = estimees[i] * k;
  const c: Cale = { scene_id: p.id, debut: v, fin: v + d, duree: d, trouves: 9, total: 10, manquants: [], statut: "ok" };
  v += d;
  return c;
});
const r = fiabiliserCalage(plans, propres, voix);
vrai(r.estimes.size === 0, "calage propre : aucun plan estimé");
console.log("OK");
