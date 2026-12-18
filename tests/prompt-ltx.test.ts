// Prompt court de LTX : l'action seule, sans les règles du studio. Lancer : npm run test:lipsync
import { GENRES } from "../src/lib/genres.ts";
import { promptLtx } from "../src/lib/prompt-ltx.ts";
import { TENUE_SERIE, planifier } from "../src/lib/serie.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};

const action = "The man on the left kicks the other man. He steps back.";
const ancien = `**Prompt :** ${action} ${GENRES.action.mouvement}. ${TENUE_SERIE} Look, identical in every frame: The man wears black. The same number of people in every frame: nobody is duplicated, split in two or merged with another person.`;
vrai(promptLtx(ancien) === `${action} The camera stays wide and still, showing the whole bodies.`, `règles retirées d'un ancien plan : ${promptLtx(ancien)}`);
vrai(promptLtx("He walks. The camera follows him") === "He walks. The camera follows him.", "caméra déjà écrite : gardée");
vrai(promptLtx("A short walk. ".repeat(200)).length < 1300, "prompt trop long coupé à une phrase");

// Sans IA texte : l'action part sans les règles pour LTX, avec pour les autres moteurs
const ltx = await planifier("Il entre. Il sort.", 1, 5, [], {}, { ltx: true, mouvement: "X" });
const wan = await planifier("Il entre. Il sort.", 1, 5, [], {}, { mouvement: "X" });
vrai(ltx.plans[0].action === "Il entre. Il sort.", "LTX : action seule");
vrai(wan.plans[0].action.includes(TENUE_SERIE), "Wan : règles gardées");
console.log("prompt-ltx : OK");
