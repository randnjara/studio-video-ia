// Genres de « Créer une vidéo » : le bon genre deviné d'après le prompt. Lancer : npm run test:lipsync
import { GENRES, detecterGenre, genreChoisi, genreDesPlans } from "../src/lib/genres.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};
vrai(detecterGenre("Lehilahy sy vehivavy miady kung-fu eo akaikin'ny riandrano") === "action", "combat");
vrai(detecterGenre("Mpivady eo am-baravaran'ny fiangonana, andro fanambadiana") === "mariage", "mariage");
vrai(detecterGenre("Dokam-barotra ho an'ny savony vaovao, vokatra tsara") === "publicite", "publicité");
vrai(detecterGenre("Ilay vehivavy mitomany satria namitaka azy ilay lehilahy, épisode 2") === "drame", "drame");
vrai(detecterGenre("Mandihy salegy izy telo mianadahy") === "clip", "clip");
vrai(detecterGenre("Un homme marche dans la rue") === "histoire", "rien de précis → histoire");
vrai(genreChoisi("publicite", "miady kung-fu") === "publicite", "choix imposé gardé");
vrai(genreChoisi("auto", "miady kung-fu") === "action", "auto → deviné");
vrai(genreDesPlans([`The couple smiles. ${GENRES.mariage.mouvement}. Exactly the same people`]) === "mariage", "genre retrouvé dans les plans");
vrai(GENRES.action.musique.includes("instrumental"), "musique instrumentale");
console.log("genres : OK");
