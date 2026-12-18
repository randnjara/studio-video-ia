// Création en un seul prompt : vidéos enchaînées, paroles et qui les dit. Lancer : npm run test:lipsync
import { consigneSerie, decouperHistoire, parolesDuTexte, partiesDeReponse } from "../src/lib/serie.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};

const p = partiesDeReponse('Voici :\n["He walks in.", "He sits down.", "He smiles."]', 3);
vrai(p?.length === 3 && p[1].action === "He sits down." && p[1].paroles.length === 0, "réponse JSON (textes) lue");
vrai(partiesDeReponse('["a", "b"]', 3) === null, "trop peu de morceaux refusé");
vrai(partiesDeReponse("pas de JSON", 3) === null, "réponse sans JSON refusée");
const o = partiesDeReponse('[{"action": "a", "lines": [{"speaker": "woman", "text": "Tsy ho resinao aho!"}]}, {"action": "b", "lines": []}]', "auto");
vrai(o?.length === 2 && o[0].paroles[0].qui === "femme" && o[0].paroles[0].texte === "Tsy ho resinao aho!", "objets avec paroles, nombre auto");

const d = decouperHistoire("Il entre. Il s'assoit. Elle arrive. Ils se battent. Il tombe. Elle part.", 3);
vrai(d.length === 3 && d[0] === "Il entre. Il s'assoit." && d[2] === "Il tombe. Elle part.", "phrases réparties dans l'ordre");
const peu = decouperHistoire("A. B. C. D.", 6);
vrai(peu[0] === "A." && peu[1].endsWith("A.") && peu[2] === "B." && peu[5] === "D.", "moins de phrases que de vidéos : ordre gardé");
vrai(consigneSerie(6, 5, ["x"]).demande.includes("Previous episode"), "épisode précédent donné à l'IA");
vrai(consigneSerie("auto", 5).systeme.includes("Choose the number of clips"), "nombre auto demandé à l'IA");

const t = parolesDuTexte("Ilay vehivavy miteny hoe « Tsy ho resinao aho ! » dia mamaly ilay lehilahy : « Andao hojerentsika ! »");
vrai(t.paroles.length === 2 && t.paroles[0].qui === "femme" && t.paroles[1].qui === "homme", "qui parle repéré");
vrai(!t.reste.includes("resinao"), "paroles retirées de l'action");
console.log("serie : OK");

// Détails gardés d'une vidéo à l'autre : une phrase, n'importe quel sujet, placée avant la caméra
{
  const { ajouterDetails, phraseDetails } = await import("../src/lib/serie.ts");
  const attendu = (ok: boolean, quoi: string) => { if (!ok) throw new Error(quoi); };
  attendu(phraseDetails("NONE") === null && phraseDetails("") === null && phraseDetails(null) === null, "rien à dire : rien");
  attendu(phraseDetails('"The dog wears a red collar." Extra.') === "The dog wears a red collar.", "une seule phrase");
  attendu(phraseDetails("The car is blue with two white stripes") === "The car is blue with two white stripes.", "point final");
  attendu(phraseDetails("x ".repeat(200)) === null, "trop long : rien");
  attendu(phraseDetails("The seated man has no footwear visible.") === null, "une absence n'est pas écrite");
  attendu(phraseDetails("The man wears black shoes and holds his fists up.") === null, "une pose n'est pas écrite");
  attendu(phraseDetails("The man on the right is barefoot.") !== null, "pieds nus gardé");
  attendu(ajouterDetails("The dog runs. The camera stays wide.", "The dog wears a red collar.") === "The dog runs. The dog wears a red collar. The camera stays wide.", "avant la caméra");
  attendu(ajouterDetails("The dog runs.", "The dog wears a red collar.") === "The dog runs. The dog wears a red collar.", "sans caméra");
  console.log("détails gardés : OK");
}

// Phrase vague d'un long prompt : jamais filmée telle quelle, et la relecture ne la remet pas
{
  const { appliquerRelecture, combatMou } = await import("../src/lib/serie.ts");
  const bon = "The man on the left throws a punch. His fist lands on the jaw of the man on the right. The head of the man on the right whips back.";
  const vague = "The man on the left throws a punch that lands on the jaw. The head whips back. Both fighters continue exchanging individual punches.";
  if (combatMou(bon) || !combatMou(vague)) throw new Error("phrase vague repérée");
  const r = appliquerRelecture([{ action: bon, paroles: [] }], JSON.stringify({ fix: [{ clip: 1, action: vague }] }));
  if (r.plans[0].action !== bon) throw new Error("correction vague refusée");
  console.log("phrases vagues : OK");
}
