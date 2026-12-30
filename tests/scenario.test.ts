import { OBJET_TENU, accord, deProfil, dureeParlee, PLAN_PARLE, actionPlanParle, celuiQuiParle, consignePlanParle, consigneTient, cheminSansObjets, consigneSansObjets, recadrage, consigneObjets, lireObjets, lireTient, ajouterBloc, blocs, clipsDuTexte, consigneControle, consigneImage, contexteDePartie, ecartImage, consigneBlessures, quiDit, repliquesDuTexte, repliquesManquantes, sansBlessures, voixDuFilm, lignesDuScenario, lireAnalyse, partiesDuFilm, type Personnage, type Scene } from "../src/lib/scenario.ts";
const vrai = (x: unknown, quoi: string) => { if (!x) throw new Error(quoi); };

const long = "Rabe miditra ao an-trano. ".repeat(60);
const lignes = lignesDuScenario(`SÈNE 1\n\n${long}\nRasoa : « Salama e! »`);
vrai(lignes.every((l) => l.length <= 400) && lignes.join(" ").replace(/\s+/g, "") === `SÈNE 1${long}Rasoa : « Salama e! »`.replace(/\s+/g, ""), "rien n'est perdu en coupant");
const b = blocs(lignes, 900);
vrai(b[0][0] === 1 && b.at(-1)![1] === lignes.length && b.every((x, i) => i === 0 || x[0] === b[i - 1][1] + 1), "blocs sans trou");

const connus: Personnage[] = [{ nom: "Rabé", genre: "homme", description: "" }];
const rep = `Voici : {"characters":[{"name":"rabe","gender":"man","look":"tall"},{"name":"Rasoa","gender":"woman","look":"blue dress"}],
"scenes":[{"from":6,"to":7,"title":"B","place":"Tsena","present":[{"name":"Rasoa","state":""},{"name":"Inconnu"}]},{"from":2,"to":4,"title":"A","place":"Trano","continues":true,"present":[{"name":"RABE","state":"cut on left cheek"}]}]}`;
const r = lireAnalyse(rep, [1, 9], connus)!;
vrai(r.personnages.length === 2 && r.personnages[0].nom === "Rabé" && r.personnages[0].description === "tall" && r.personnages[1].genre === "femme", "personnages réunis");
vrai(r.scenes[0].de === 1 && r.scenes[0].a === 5 && r.scenes[1].de === 6 && r.scenes[1].a === 9, "scènes sans trou");
vrai(r.scenes[0].presents[0].nom === "Rabé" && r.scenes[1].presents.length === 1 && r.suite, "noms connus, blessure gardée");
const preuve = (proof: string) => lireAnalyse(JSON.stringify({ scenes: [{ from: 1, present: [{ name: "Rabe", proof, state: "x" }] }] }), [1, 2], connus, ["Lavo i Rabe.", "Maratra ny handriny!"])!.scenes[0].presents[0].etat;
vrai(preuve("maratra ny handriny") === "x" && preuve("shirt torn") === "" && preuve("") === "", "état sans preuve dans le texte : refusé");
vrai(lireAnalyse("désolé", [1, 2], []) === null && lireAnalyse('{"scenes":[]}', [1, 2], []) === null, "réponse illisible refusée");
const avant: Scene = { de: 1, a: 3, titre: "Z", lieu: "Trano", decor: "", moment: "", presents: [{ nom: "Rasoa", etat: "" }] };
const suite = ajouterBloc([avant], { ...r, scenes: r.scenes.map((s) => ({ ...s, de: s.de + 3, a: s.a + 3 })) });
vrai(suite.length === 2 && suite[0].a === 8 && suite[0].presents.length === 2, "scène prolongée d'un bloc à l'autre");

const texte = Array.from({ length: 200 }, (_, i) => `Ligne ${i} : il marche vers la porte et regarde dehors longtemps.`);
const scenes: Scene[] = [{ ...avant, de: 1, a: 150 }, { ...avant, de: 151, a: 200 }];
for (const s of [undefined, 60, 600, 3600]) {
  const p = partiesDuFilm(texte, scenes, s);
  vrai(p.map((x) => x.texte).join("\n") === texte.join("\n"), `texte entier (${s})`);
  vrai(p.every((x) => x.clips >= 1 && x.clips <= 12 && x.texte), `12 vidéos au plus (${s})`);
  if (s) vrai(Math.abs(p.reduce((t, x) => t + x.clips, 0) - s / 5) <= 1, `durée demandée (${s})`);
}
vrai(partiesDuFilm(texte, scenes, 600).some((x) => x.suite) && !partiesDuFilm(texte, scenes, 600)[0].suite, "parties qui se suivent");
vrai(clipsDuTexte("« Salama tompoko, manao ahoana ianareo »") === 1 && clipsDuTexte("") === 1, "estimation");
const ctx = contexteDePartie(r.scenes[0], r.personnages);
vrai(ctx.includes("Rabé (man), now: cut on left cheek"), "état transmis");
const img = consigneImage({ ...r.scenes[0], presents: [{ nom: "Rabé", etat: "cut" }, { nom: "Rasoa", etat: "" }] }, r.personnages, [{ nom: "Rabé", image: 1 }], 2, "16:9");
vrai(img.includes("Exactly 2 people") && img.includes("image 1") && img.includes("exactly the one of image 2") && img.includes("blue dress"), "image de départ");
const imgTrois = consigneImage({ ...r.scenes[0], presents: ["Rabé", "Rasoa", "Koto"].map((nom) => ({ nom, etat: "" })) }, r.personnages, ["Rabé", "Rasoa", "Koto"].map((nom, i) => ({ nom, image: 1, photo: i + 1 })), 2, "16:9");
vrai(imgTrois.includes("Image 1 is a casting sheet: separate photos of 3 different people") && imgTrois.includes("Rasoa in position 2 from the left: the woman of photo 2 from the left of image 1") && imgTrois.includes("Exactly 3 people") && !img.includes("casting sheet"), "trois personnages depuis une planche");
vrai(img.includes("never give one person's clothes") && consigneControle(r.scenes[1], r.personnages).includes("Rasoa, number 1 from the left: blue dress"), "chacun sa tenue");
vrai(ecartImage('{"people": 2, "check":[{"name":"Rabe","hair":true,"clothes":true,"shoes":true},{"name":"Rasoa","seen":"khaki shirt","hair":false,"clothes":false,"shoes":true}]}', 2)?.defauts.join() === "Rasoa : cheveux,Rasoa : tenue", "tenue échangée repérée");
vrai(ecartImage('{"people":3,"check":[]}', 2)?.ecart === 4 && ecartImage('{"people":2}', 2)?.ecart === 0 && ecartImage(null, 2) === null, "nombre de personnes");
const blesse = { presents: [{ nom: "Rabe", etat: "Wound on the forehead." }, { nom: "Rasoa", etat: "Carrying a basket." }] };
vrai(sansBlessures(blesse).presents.map((x) => x.etat).join("|") === "|Carrying a basket.", "blessure mise à part");
vrai(consigneBlessures(blesse, [], [{ nom: "Rabe", image: 2 }]).includes("on the left has this injury: Wound on the forehead.") && !consigneBlessures(blesse, [], [{ nom: "Rabe", image: 2 }]).includes("basket"), "seule la blessure est ajoutée");
vrai(ecartImage('{"people":1,"check":[{"name":"Rabe","hair":true,"clothes":true,"shoes":true,"feet":false,"state":false}]}', 1)?.defauts.join() === "Rabe : cadrage,Rabe : blessure ou état", "cadrage et blessure contrôlés");
vrai(repliquesManquantes("Rabe : « Misaotra anao, Rasoa. »\nRasoa : « Eny! »", ["Eny !"]).join() === "Misaotra anao, Rasoa.", "réplique oubliée repérée");
vrai(repliquesManquantes("Mitsiky izy roa.", []).length === 0 && repliquesManquantes("« Salama, e! »", ["Salama e!\nEny"]).length === 0, "aucune fausse alerte");
// Qui dit quoi vient du scénario, et chacun garde sa voix jusqu'à la fin
const deux = [{ nom: "Rabe", genre: "homme" as const, description: "" }, { nom: "Rasoa", genre: "femme" as const, description: "" }];
const seho = "Tonga i Rasoa.\nRasoa : « Salama e! Efa maraina be ianao vao miasa. »\nRabe : « Salama Rasoa. Avia hisakafo aloha. »\n« Andao ary », hoy Rasoa.\nRABE (mitsiky): Eny tokoa.";
vrai(repliquesDuTexte(seho, deux).map((x) => x.nom).join() === "Rasoa,Rabe,Rasoa,Rabe", "personnes lues dans le scénario");
vrai(quiDit("Salama e! Efa maraina be ianao vao miasa.", "Rabe", seho, deux)?.genre === "femme", "réplique rendue à Rasoa");
vrai(quiDit("Salama Rasoa.", "the man", seho, deux)?.nom === "Rabe" && quiDit("Avia hisakafo aloha.", undefined, seho, deux)?.nom === "Rabe", "réplique coupée en deux");
vrai(quiDit("Tsy ao", "rasoa", seho, deux)?.nom === "Rasoa" && quiDit("Tsy ao", "olona", seho, deux) === null, "réplique absente du scénario");
const vx = [{ id: "h1", genre: "homme" }, { id: "f1", genre: "femme" }, { id: "h2", genre: "homme" }, { id: "en", genre: "femme", autreLangue: true }];
const v1 = voixDuFilm(deux, {}, {}, vx);
vrai(v1.rabe === "h1" && v1.rasoa === "f1", "une voix de son genre");
const trois = [{ nom: "Koto", genre: "homme" as const, description: "" }, ...deux, { nom: "Soa", genre: "femme" as const, description: "" }];
const v2 = voixDuFilm(trois, {}, v1, vx);
vrai(v2.rabe === "h1" && v2.rasoa === "f1" && v2.koto === "h2" && v2.soa === "f1", "voix gardées quand un personnage arrive, jamais une autre langue");
vrai(voixDuFilm(deux, { rabe: "h2" }, v1, vx).rabe === "h2", "voix choisie respectée");
// Trois personnes ou plus : celle qui parle est seule dans son plan
vrai(celuiQuiParle(`${PLAN_PARLE}:Dada be`) === "Dada be" && celuiQuiParle("nouvelle-scene") === null && celuiQuiParle("") === null && celuiQuiParle(undefined) === null, "plan de celui qui parle");
const rasoa = { nom: "Rasoa", genre: "femme" as const, description: "blue dress" };
const serre = consignePlanParle(rasoa, "16:9", "a round straw basket, with both hands");
vrai(serre.includes("the woman of image 1, alone. Exactly 1 person") && serre.includes("blue dress") && serre.includes("She holds a round straw basket, with both hands") && serre.includes("both arms wrapped around it") && !consignePlanParle(rasoa, "16:9", "a red cup, in one hand").includes("wrapped"), "image du plan serré");
vrai(consignePlanParle(rasoa, "16:9", null).includes("Her hands are empty") && consigneTient([rasoa]).includes("Rasoa, a woman: blue dress"), "mains vides");
const mains = '[{"person": "Rabe", "holds": "a red cup", "hands": 1}, {"person": "Rasoa", "holds": "a straw basket.", "hands": 2}, {"person": "Dadabe", "holds": "", "hands": 0}]';
vrai(lireTient(mains, "RABE") === "a red cup, in one hand" && lireTient(mains, "Rasoa") === "a straw basket, with both hands" && lireTient(mains, "Dadabe") === null && lireTient(mains, "Koto") === null && lireTient(null, "Rabe") === null, "objet tenu lu");
vrai(/Medium shot of one man, alone/.test(actionPlanParle(deux[0])) && !/Rabe/.test(actionPlanParle(deux[0])), "action du plan serré");
const enMain = actionPlanParle(rasoa, "a straw basket, with both hands");
vrai(enMain.includes("she holds a straw basket, with both hands") && enMain.includes(OBJET_TENU) && enMain.includes("both hands stay on it") && actionPlanParle(rasoa, "a red cup, in one hand").includes("only the free hand") && !actionPlanParle(rasoa).includes(OBJET_TENU), "objet tenu pendant la parole");
vrai(dureeParlee(2.26) === 3.06 && dureeParlee(9) === 9.8, "plan parlé à la durée de la voix");
vrai(deProfil('{"eyes": 1}') && !deProfil('{"eyes": 2}') && !deProfil(null), "visage de profil vu");
vrai(lireTient('[{"person": "Soa", "holds": "a basket", "hands": 1, "size": "big"}]', "Soa") === "a basket, with both hands" && lireTient('[{"person": "Soa", "holds": "a cup", "hands": 1, "size": "small"}]', "Soa") === "a cup, in one hand", "grand objet à deux bras");
vrai(accord(["a"]) === null && accord(["a", null]) === null && accord(["a", null, "b"])?.tient === "b" && accord([null, null])?.tient === null && accord([null, null]) !== null, "deux avis sur trois");
const cadre = recadrage('{"feet": true, "head_x": 50, "head_top": 6, "feet_bottom": 95}')!;
vrai(Math.abs(cadre.part - 0.5717) < 0.001 && Math.abs(cadre.x - 0.2141) < 0.001 && Math.abs(cadre.y - 0.01) < 0.001, "personne en pied rapprochée");
const bord = recadrage('{"feet": true, "head_x": 95, "head_top": 40, "feet_bottom": 98}')!;
vrai(bord.x + bord.part <= 1 && bord.y + bord.part <= 1, "cadre dans l'image");
vrai(recadrage('{"feet": false, "head_x": 50, "head_top": 6, "feet_bottom": 0}') === null && recadrage('{"feet": true, "head_x": 50}') === null && recadrage(null) === null, "plan déjà serré ou réponse illisible : image gardée");
// Image gardée en mémoire par LTX, sans les objets pris
const lus = '{"objects": ["a round basket on a wooden table"], "taken": ["a round basket"]}';
vrai(lireObjets(lus, "taken").join() === "a round basket" && lireObjets(lus).length === 1 && lireObjets('{"objects": ["x y z"]}', "taken").length === 0, "objets pris");
vrai(cheminSansObjets("a/photos/depart-12.jpg") === "a/photos/depart-12-sans.jpg" && consigneSansObjets(["a round basket"]).startsWith("Edit image 1: remove a round basket,"), "image sans objets");
vrai(consigneTient([rasoa], "She takes the cup.").includes("up to this film still: She takes the cup.") && !consigneTient([rasoa]).includes("up to this film still"), "objet caché");
// Objets de la scène
const objets = lireObjets('{"objects": ["a round basket on a wooden table.", "a red cup"]}');
vrai(objets.join("|") === "a round basket on a wooden table|a red cup" && lireObjets('{"objects": []}').length === 0 && lireObjets(null).length === 0 && consigneObjets({ texte: "abc" }).startsWith("abc"), "objets lus");
vrai(consigneImage(r.scenes[1], r.personnages, [], null, "16:9", null, objets).includes("seen only once each: a round basket") && consigneControle(r.scenes[1], r.personnages, objets).includes("2. a red cup") && !consigneControle(r.scenes[1], r.personnages).includes("Expected objects"), "objets demandés et contrôlés");
vrai(ecartImage('{"people": 1, "check": [], "objects": [{"object": "basket", "visible": false}, {"object": "cup", "visible": true}]}', 1)?.defauts.join() === "objet absent : basket", "objet absent");
console.log("scenario : OK");
