// Ordre d'envoi des clips en attente : ordre du film d'abord, puis la date
// Lancer : npm run test:lipsync
import { ordreDuFilm } from "../src/lib/ordre-file.ts";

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

console.log("file d'attente : ordre du film · OK");
