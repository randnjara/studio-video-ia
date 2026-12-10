// Ordre d'envoi des clips en attente : ordre du film d'abord, puis la date
// Lancer : npm run test:lipsync
import { aRegarder, ordreDuFilm } from "../src/lib/ordre-file.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};

// Ancien lot (plans 7 à 9, 04:22) et plan 6 relancé plus tard (18:07) : le plan 6 passe en premier
const ancien = "2026-12-02T04:22:00Z";
const file = [
  { id: "p8", pos: 8, created_at: ancien },
  { id: "p9", pos: 9, created_at: ancien },
  { id: "p6", pos: 6, created_at: "2026-12-02T18:07:00Z" },
  { id: "p7", pos: 7, created_at: ancien },
];
const ordre = ordreDuFilm(file, (e) => e.pos).map((e) => e.id).join(",");
vrai(ordre === "p6,p7,p8,p9", ordre);

// Deux essais d'un même plan : le plus ancien d'abord
const memePlan = ordreDuFilm(
  [
    { id: "b", pos: 3, created_at: "2026-12-02T10:00:00Z" },
    { id: "a", pos: 3, created_at: "2026-12-02T09:00:00Z" },
  ],
  (e) => e.pos,
)
  .map((e) => e.id)
  .join(",");
vrai(memePlan === "a,b", memePlan);

// La liste d'origine n'est pas modifiée
vrai(file[0].id === "p8", "liste d'origine intacte");

// « Visage fidèle puis lip-sync » sur 10 plans : VACE 1 à 6 faits ; restent les lip-sync 1 à 10 et les VACE 7 à 10.
// Les lip-sync attendent : le VACE du plan 7 doit être regardé (avant, les lip-sync 1 à 6 prenaient les 6 places)
const lot = "2026-12-10T05:02:00Z";
const reste = [
  ...Array.from({ length: 10 }, (_, i) => ({ id: `ls${i + 1}`, pos: i + 1, moteur: "lipsync", created_at: lot })),
  ...[7, 8, 9, 10].map((p) => ({ id: `v${p}`, pos: p, moteur: "fidele-480", created_at: lot })),
];
const regardes = aRegarder(reste, (e) => e.pos, 4, 6).map((e) => e.id).join(",");
vrai(regardes === "v7,v8,v9,v10", regardes);
// Plus aucun VACE en cours : les lip-sync passent, dans l'ordre du film
const ensuite = aRegarder(reste.filter((e) => e.moteur === "lipsync"), (e) => e.pos, 0, 6).map((e) => e.id).join(",");
vrai(ensuite === "ls1,ls2,ls3,ls4,ls5,ls6", ensuite);

console.log("file d'attente : ordre du film · OK");
