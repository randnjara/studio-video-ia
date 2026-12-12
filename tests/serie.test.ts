// Série : découpage d'une histoire en vidéos qui s'enchaînent. Lancer : npm run test:lipsync
import { consigneSerie, decouperHistoire, partiesDeReponse } from "../src/lib/serie.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};

const p = partiesDeReponse('Voici :\n["He walks in.", "He sits down.", "He smiles."]', 3);
vrai(p?.length === 3 && p[1] === "He sits down.", "réponse JSON lue");
vrai(partiesDeReponse('["a", "b"]', 3) === null, "trop peu de morceaux refusé");
vrai(partiesDeReponse("pas de JSON", 3) === null, "réponse sans JSON refusée");
vrai(partiesDeReponse('[{"prompt": "a"}, {"prompt": "b"}]', 2)?.[1] === "b", "objets acceptés");

const d = decouperHistoire("Il entre. Il s'assoit. Elle arrive. Ils se battent. Il tombe. Elle part.", 3);
vrai(d.length === 3 && d[0] === "Il entre. Il s'assoit." && d[2] === "Il tombe. Elle part.", "phrases réparties dans l'ordre");
const court = decouperHistoire("Ils se battent.", 3);
vrai(court.length === 3 && court.every(Boolean), "histoire courte : chaque vidéo a un texte");
vrai(consigneSerie(6, 5, ["x"]).demande.includes("Previous episode"), "épisode précédent donné à l'IA");
console.log("serie : OK");
const peu = decouperHistoire("A. B. C. D.", 6);
vrai(peu[0] === "A." && peu[1].endsWith("A.") && peu[2] === "B." && peu[5] === "D.", "moins de phrases que de vidéos : ordre gardé");
console.log("serie (peu de phrases) : OK");
