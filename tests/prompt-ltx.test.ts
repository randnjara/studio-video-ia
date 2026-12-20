// Prompt court de LTX : l'action seule, sans les règles du studio. Lancer : npm run test:lipsync
import { detecterGenre, GENRES } from "../src/lib/genres.ts";
import { promptLtx, vitesseLtx } from "../src/lib/prompt-ltx.ts";
import { estCombat, demandeUnCombat, parleDeCombat } from "../src/lib/combat.ts";
import { gestesNets, reparerCombat, seRelever, garderVivants, sansRalenti, appliquerRelecture, consigneSerie, combatMou, TENUE_SERIE, coupsDe, planifier } from "../src/lib/serie.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};

// Le son demandé à LTX pour les combats, vérifié à part
const sansSon = (t: string) => t.replace(/ Live sound recorded on location: .*$/, "");
vrai(/ Live sound recorded on location: .*smack/.test(promptLtx("He kicks.")) && promptLtx(promptLtx("He kicks.")) === promptLtx("He kicks."), "combat : son des coups demandé, une seule fois");
vrai(!/Live sound/.test(promptLtx("She walks along the beach.")), "hors combat : son inchangé");

const action = "The man on the left kicks the other man. He steps back.";
const ancien = `**Prompt :** ${action} ${GENRES.action.mouvement}. ${TENUE_SERIE} Look, identical in every frame: The man wears black. The same number of people in every frame: nobody is duplicated, split in two or merged with another person.`;
vrai(sansSon(promptLtx(ancien)) === `${action} The camera stays wide and still, showing the whole bodies.`, `règles retirées d'un ancien plan : ${promptLtx(ancien)}`);
vrai(promptLtx("He walks. The camera follows him") === "He walks. The camera follows him.", "caméra déjà écrite : gardée");
vrai(promptLtx("A short walk. ".repeat(200)).length < 1300, "prompt trop long coupé à une phrase");

// Sans IA texte : l'action part sans les règles pour LTX, avec pour les autres moteurs
const ltx = await planifier("Il entre. Il sort.", 1, 5, [], {}, { ltx: true, mouvement: "X" });
const wan = await planifier("Il entre. Il sort.", 1, 5, [], {}, { mouvement: "X" });
vrai(ltx.plans[0].action === "Il entre. Il sort.", "LTX : action seule");
vrai(wan.plans[0].action.includes(TENUE_SERIE), "Wan : règles gardées");
vrai(sansSon(promptLtx("The man kicks., handheld tracking camera following the action")) === "The man kicks. The camera stays wide and still, showing the whole bodies.", `combat : caméra fixe : ${promptLtx("The man kicks., handheld tracking camera following the action")}`);
vrai(sansSon(promptLtx("He kicks. The camera stays wide and still., slow camera push-in")) === "He kicks. The camera stays wide and still.", "combat : pas d'avancée");
vrai(promptLtx("She runs, handheld tracking camera following the action").includes("handheld tracking"), "hors combat : choix gardé");
vrai(coupsDe("He throws a kick. The kick lands on the chest.") === 1, "un coup");
vrai(coupsDe("A double kick, a straight punch, then a hook and an uppercut.") > 2, "trop de coups");
vrai(promptLtx("He falls. The camera stays wide and still., handheld tracking camera following the action") === "He falls. The camera stays wide and still.", "caméra fixe écrite : pas de suivi en plus");
const sang = sansSon(promptLtx("Blood appears under his nose. The man punches. The head whips back. The camera stays wide."));
vrai(sang === "The man punches. The head whips back. Blood appears under his nose. The camera stays wide.", `sang après le coup : ${sang}`);
vrai(vitesseLtx("The man punches.", 5) === 1.5 && vitesseLtx("The man punches.", 5, true) === 1.5 && vitesseLtx("She walks.", 5) === 1.5 && vitesseLtx("The man punches.", 6) === 1.5 && vitesseLtx("The man punches.", 6, true) === 1, "vitesse : combat naturel, durée gardée");
// Relecture : seule la vidéo fausse change, ses paroles restent ; une correction douteuse est ignorée
const lus = [
  { action: "The woman on the left kicks the man on the right.", paroles: [{ qui: "homme" as const, texte: "Aza!" }] },
  { action: "The man on the right steps back.", paroles: [] },
];
const relus = appliquerRelecture(lus, 'Here: {"story":["a [b]"],"fix":[{"clip":1,"problem":"man","action":"The man on the left kicks the man on the right."},{"clip":2,"action":"No."},{"clip":9,"action":"The man falls."}]}');
vrai(relus.plans[0].action.startsWith("The man on the left") && relus.plans[0].paroles[0].texte === "Aza!", "relecture : correction posée, paroles gardées");
vrai(relus.plans[1].action === lus[1].action && relus.corrigees.join() === "1", "relecture : correction douteuse ignorée");
vrai(appliquerRelecture(lus, '{"fix":[]}').corrigees.length === 0 && appliquerRelecture(lus, "oops").plans === lus, "relecture : rien à changer");
vrai(combatMou("He throws a punch. The other man leans back to dodge the strike.") && combatMou("He kicks. The kick lands. The man bends. Both maintain their stance."), "combat mou : rien ne touche, ou pose");
vrai(!combatMou("He ducks. His punch lands on the jaw. The head whips back.") && !combatMou("She walks along the beach."), "combat net, ou pas un combat");
const foot = "The girl on the right kicks the red ball back to the boy. The boy stumbles and falls on the grass.";
vrai(vitesseLtx(foot, 5) === 2 && !promptLtx(foot).includes("smack") && coupsDe(foot) === 0, "ballon : pas un combat");
vrai(vitesseLtx("The man retracts his kicking leg from mid-air.", 5) === 1.5 && vitesseLtx("He kicks the man on the left in the chest.", 5) === 1.5 && coupsDe("He kicks the man on the left.") === 1, "vrai coup : combat");
vrai(["He follows up with an elbow strike to the face.", "He throws a quick jab that lands on the guard.", "A knee strike hits his ribs."].every((x) => vitesseLtx(x, 5) === 1.5), "jab, coude, genou : combat");
vrai(vitesseLtx("She leans her elbow on the table and strikes a match.", 5) === 1, "coude posé : pas un combat");
const gele = promptLtx("The high kick crosses the punch, causing a massive water explosion that freezes blood and droplets in the air. He steps back.");
vrai(!/freez|droplets/.test(gele) && gele.includes("a massive water explosion. He steps back."), "combat : rien ne fige l'image");
vrai(promptLtx("The lake is calm, frozen under the snow.").includes("frozen under the snow"), "hors combat : texte gardé");
vrai(vitesseLtx("The wheels turn quickly, kicking up small clouds of dust behind the vehicle.", 5) === 1, "la poussière soulevée n'est pas un combat");
vrai(vitesseLtx("The man kicks upward and the sole hits the stomach of the man on the right.", 5) === 1.5, "coup de pied vers le haut : combat");
// Tous les sujets : ces actions ne sont pas des combats (ni x3, ni bruits de coups)
for (const t of [
  "The fisherman puts a worm on the hook and throws the line into the sea.",
  "The woman hangs the coat on a hook behind the door.",
  "The waiter pours red fruit punch into a glass.",
  "The player raises his fist in the air to celebrate the goal.",
  "The singer holds the microphone in her fist and dances.",
  "The swimmer kicks her legs and glides through the pool.",
  "The baby kicks its legs and laughs in the cradle.",
  "The dancer kicks her leg high, then spins.",
  "The girl rides a kick scooter along the street.",
  "The nurse gives a jab in the arm of the patient.",
  "The boat fights the waves.",
  "The baker punches the dough down.",
  "The footballer kicks the ball into the net.",
  "The horse kicks and gallops away.",
  "The couple walks on the beach holding hands.",
  "The man hooks the trailer to the truck.",
  "The motorcyclist kicks the starter and the engine starts.",
  "Two men bump their fists and laugh.",
  "The firefighters spray water on the house.",
])
  vrai(!estCombat(t) && !promptLtx(t).includes("smack") && coupsDe(t) === 0, `pas un combat : ${t}`);
for (const t of [
  "The man on the left throws a punch that lands on the jaw of the man on the right.",
  "The woman kicks the man in the chest and he falls.",
  "Two boxers fight in the ring.",
  "The man on the left lands a hook on the cheek of the man on the right.",
  "His fist hits the ribs of the man on the right.",
])
  vrai(vitesseLtx(t, 5) === 1.5, `combat : ${t}`);
vrai(detecterGenre("Mihazakazaka ny alika") === "histoire" && detecterGenre("Les pompiers combattent le feu") === "histoire" && detecterGenre("Miady ny lehilahy roa") === "action", "genre : courir n'est pas se battre");
for (const t of ["Milomano ilay vehivavy", "Mandaka baolina ny ankizy", "Les pompiers combattent le feu", "The woman cooks rice."]) vrai(!parleDeCombat(t), `histoire sans combat : ${t}`);
for (const t of ["Miady ny lehilahy roa", "Mandaka ny lehilahy ankavanana", "Les deux hommes se battent", "Two boxers fight in the ring."]) vrai(parleDeCombat(t), `histoire de combat : ${t}`);
vrai(!/FIGHTS|Blood/.test(consigneSerie(1, 5, [], { ltx: true, combat: false }).systeme) && /FIGHTS/.test(consigneSerie(1, 5, [], { ltx: true }).systeme), "règles de combat seulement pour un combat");
vrai(!promptLtx("The man repairs the bike. The background of the workshop remains static. The camera stays still.").includes("static"), "décor figé retiré");
vrai(demandeUnCombat("Miady ny lehilahy roa") && demandeUnCombat("Two men fight.") && !demandeUnCombat("Le boxeur lace ses chaussures") && !demandeUnCombat("Les pompiers combattent le feu"), "combat demandé");
// Vitesse de la vraie vie, selon l'action
for (const [t, v] of [["The dog runs along the sand and jumps over a wave.", 2], ["The boy kicks the ball into the net.", 2], ["The bride spins and the guests clap.", 1.5], ["The old man stands up and hugs the girl.", 1.5], ["The hand pours the juice into the glass.", 1], ["She runs her fingers through her hair.", 1], ["The river runs behind the house.", 1], ["The woman dances in slow motion.", 1], ["The blue truck drives from left to right.", 1]] as const)
  vrai(vitesseLtx(t, 5) === v, `vitesse ${v} attendue : ${t} (${vitesseLtx(t, 5)})`);
vrai(vitesseLtx("She runs.", 5, true) === 1 && vitesseLtx("She runs.", 8) === 1, "voix ou clip long : vitesse d'origine");
vrai(sansRalenti("The cat slowly walks, gradually turning.", "Mandeha ny saka") === "The cat walks, turning." && sansRalenti("The cat slowly walks.", "Mandeha moramora ny saka").includes("slowly"), "ralenti seulement s'il est demandé");
// Film du 19/12/2026 : jambe qui change pendant un demi-tour, bras mélangés
const net3 = gestesNets("The man on the left charges forward and spins to deliver a back kick. His heel lands hard on the ribs.");
vrai(!/spins|back kick/.test(net3) && /back leg/.test(net3) && /lands hard/.test(net3), `coup de pied sans demi-tour : ${net3}`);
const net4 = gestesNets("The elbow lands hard on the face of the man on the right. The lip splits. He spits blood into the water while wiping his mouth with his forearm. He steps back.");
vrai(!/wip|spits/.test(net4) && /steps back/.test(net4), `celui qui est frappé ne s'essuie pas : ${net4}`);
const net5 = gestesNets("The man on the right in orange shorts throws a jab-cross combo at full speed. The man on the left in black trousers dodges the first punch but the second lands hard on his nose. His head snaps back.");
vrai(net5 === "The man on the right in orange shorts takes one quick step in and throws one fast straight punch at full speed. The fist lands hard on the nose of the man on the left in black trousers. His head snaps back. The fist comes straight back to the chin right after the hit. Then they are two steps apart, facing each other.", `un seul coup : ${net5}`);
const net6 = gestesNets("The man on the left, in black trousers, pivots to throw a strong side kick with his back leg. The man on the right throws a fast jab that misses as the man on the left ducks. The man on the right follows immediately with a cross punch from his front arm. His fist lands hard on the nose of the man on the left.");
vrai(!/misses|pivots|ducks/.test(net6) && /The man on the right throws a cross punch/.test(net6), `coup manqué retiré : ${net6}`);
vrai(gestesNets("The man on the right, in black shorts with orange side stripes, throws a jab that is dodged by the man on the left. Immediately after, he throws a cross punch that lands on the nose.") === "The man on the right, in black shorts with orange side stripes, takes one quick step in and throws a cross punch that lands on the nose.", "le nom passe au coup gardé");
vrai(!/misses/.test(gestesNets("The man on the right, in black shorts, throws a jab that misses as the man on the left, in black trousers, ducks slightly. Immediately, the man on the right throws a cross punch that lands on the nose of the man on the left.")), "coup manqué puis « Immediately, the man… »");
vrai(gestesNets("The man on the left throws a jab but the man on the right ducks. The man on the right throws a hook that lands on the jaw.").includes("ducks"), "esquive puis riposte de l'autre : gardée");
const p2 = (action: string) => ({ action, paroles: [] });
vrai(reparerCombat([p2("The man on the left drives an elbow strike into the face of the man on the right."), p2("The man on the right throws a punch. His fist lands on the nose of the man on the left.")], 2).length === 2, "un coup de coude dans le visage porte");
const net7 = gestesNets("The elbow lands on the face of the man on the right. After the hit, a split appears on his lower lip and he spits red blood into the water. He steps back.");
vrai(!/spits/.test(net7) && /blood stains the skin of the cheek/.test(net7) && /steps back/.test(net7), `sang craché retiré : ${net7}`);
vrai(gestesNets("The fist lands on his jaw. He spits blood into the river. He steps back.") === "The fist lands on his jaw. He steps back. After the hit, a small red cut shows on the cheek, close to the mouth.", "sang craché seul");
vrai(/takes two quick steps back, still on both feet, through the water with a low splash around their legs/.test(gestesNets("The kick lands on the torso, and the man staggers backward through the water with a big splash.")), "l'eau ne cache personne");
vrai(!/both feet/.test(gestesNets("The kick lands on the chest. The man staggers backward and falls to the ground.")), "chute demandée : gardée");
const net8 = gestesNets("The man on the left throws an elbow that lands on the jaw of the man on the right. The head whips back from the impact, and the body bends forward under the force. He steps back.");
vrai(!/forward/.test(net8) && /two steps apart/.test(net8), `séparés à la fin : ${net8}`);
vrai(!/step in/.test(gestesNets("The man on the left throws a side kick that lands on the ribs of the man on the right.")), "coup de pied : pas de pas en avant");
// Sang comme dans la vraie vie : de l'endroit touché, vers le bas, jamais d'un coup au corps
for (const [t, attendu, interdit] of [
  ["The man on the left throws a kick that lands on the ribs of the man on the right. After the hit, blood runs down his chest. He steps back.", /steps back/, /blood/],
  ["The man on the right throws a cross that lands on the nose of the man on the left. Blood sprays into the air. The camera stays still.", /under the nose of the man on the left is red with a little blood\. Then they are two steps apart, facing each other\. The camera/, /sprays/],
  ["The fist lands hard above the eye of the man on the right, while blood covers his face.", /eyebrow of the man on the right/, /covers/],
  ["The man on the right kneels with blood on his face. The man on the left throws a kick that lands on his chest.", /kneels with blood on his face/, /stains/],
  ["The woman cuts the man with a sword and blood runs down his arm. The blade lands on his shield.", /blood runs down his arm/, /After the hit/],
  ["The man on the right throws a cross that lands on the nose of the man on the left. The head snaps back. After the hit, blood appears under his nose.", /under the nose of the man on the left is red/, /nose of the man on the right/],
  ["The fist lands on the jaw of the woman on the left. She steps back.", /steps back/, /blood/],
] as const) {
  const r = gestesNets(t);
  vrai(attendu.test(r) && !interdit.test(r), `sang possible : ${r}`);
}
vrai(gestesNets("The girl wipes her face with a towel.").includes("wipes"), "hors coup : le geste reste");
// Film (5) du 19/12/2026 : phrases coupées, coup « landing » ignoré, main portée à la blessure, personne relevée d'un coup
const f5a = promptLtx(gestesNets("The man on the right in orange striped shorts throws a jab-cross at full speed while the man on the left in black trousers dodges the first punch and gets hit by the second one landing hard on his nose. The head of the man on the left snaps back, and water splashes around them as they stand facing each other."));
vrai(/The fist lands hard on the nose of the man on the left in black trousers\./.test(f5a) && /water splashes around them\. The fist comes straight back/.test(f5a) && !/dodges|as Then/.test(f5a), `phrase entière : ${f5a}`);
const f5b = promptLtx(gestesNets("The man on the left drives a strong side kick with his back leg, the sole landing flat against the ribs of the man on the right. The man on the right staggers backward. The man on the left slowly raises his hand to touch his bleeding cheek, looking at the blood on his fingers."));
vrai(!/touch|fingers|,\./.test(f5b) && /both feet\./.test(f5b) && /two steps apart/.test(f5b), `landing : ${f5b}`);
vrai(/The foot comes straight back down right after the hit\. Then they are/.test(f5b), `la jambe redescend : ${f5b}`);
vrai(gestesNets("The girl touches her cheek with her hand.").includes("touches"), "hors coup : la main reste");
const tombe = "The man on the left throws a hook that lands on the eyebrow of the man on the right. The man on the right drops to one knee in the water while the man on the left steps back.";
const releve = (a: string, b: string) => seRelever([p2(a), p2(b)])[1].action;
vrai(releve(tombe, "The two men stand apart.").startsWith("The man on the right pushes up from the ground, gets up"), "il se relève dans le clip suivant");
for (const [a, b] of [[tombe, "The man on the right kneels in the water."], [tombe, "The man on the right gets up."], [tombe + " The man on the right gets back up.", "The two men stand apart."], ["The woman walks on the grass.", "The woman smiles."], ["The man drops a stone into the water.", "The man smiles."], ["The old man sits down on the bench.", "The old man, seated, reads."]])
  vrai(releve(a, b) === b, `rien à relever : ${b}`);
vrai(seRelever([p2(tombe), { ...p2("The two men stand apart."), lieu: "a beach" }])[1].action === "The two men stand apart.", "autre lieu : rien");
vrai(/rise and fall/.test(garderVivants([p2("The man on the left and the man on the right stand apart and stare at each other.")])[0].action), "deux hommes qui se regardent respirent");
vrai(garderVivants([p2(tombe)])[0].action === tombe, "plan avec un coup : inchangé");
// Coup de poing : toujours poing fermé (plan 1 du 20/12/2026, frappé paume ouverte)
const P1 = "the man on the left, in black long trousers, takes one quick step in and throws a left straight punch at full speed toward the chest of the man on the right, in black shorts. The arm stops against his raised forearm. Immediately after, the man on the right, in black shorts, swings a right hook that lands hard on the jaw of the man on the left.";
const p1 = promptLtx(P1);
vrai(/^Both fighters keep their hands clenched into tight fists/.test(p1) && (p1.match(/tightly clenched fist/g) ?? []).length === 2, "coups de poing : poing fermé dit au début et à chaque coup");
vrai(promptLtx(p1) === p1, "poing fermé : dit une seule fois");
vrai(/right hook with a tightly clenched fist that lands hard on the jaw/.test(p1), "poing fermé : la cible reste");
for (const t of ["The man on the left slaps the man on the right on the cheek.", "The man on the left throws a palm strike at the man on the right.", "The man on the left throws a roundhouse kick at the man on the right.", "The man on the left throws a right hook kick at the man on the right.", "The woman drinks a glass of fruit punch.", "She walks along the beach."])
  vrai(!/clenched/.test(promptLtx(t)), `pas de poing ajouté : ${t}`);
vrai(/^Both fighters keep their hands clenched/.test(promptLtx("The man on the left punches the man on the right on the jaw.")), "« punches » : poing fermé aussi");
vrai(/^The boxer throws a jab with a tightly clenched fist/.test(promptLtx("The boxer throws a jab at the heavy bag.")), "seul : pas de « both fighters »");
const teep = promptLtx("The man on the left, in black long trousers, lifts his right knee high and drives his sole flat into the belly of the man on the right, in black shorts with orange side stripes, a fast push kick. The impact drives the man on the right back one step. The camera stays wide and still, showing the whole bodies.");
vrai(/a fast push kick\. Only the man on the left lifts a leg; the man on the right keeps both feet on the ground\. The impact/.test(teep), "daka : ilay mandaka ihany no manangana tongotra");
vrai(!/Only the/.test(promptLtx("The man on the right swings his leg low in a sweep kick and the man on the left falls into the water.")), "balayage : ilay lavo tsy voatery hijanona");
vrai(!/Only the/.test(promptLtx("The man on the left kicks the man on the right in the belly. The man on the right kicks back at the thigh of the man on the left.")), "samy mandaka : tsy kitihina");
vrai(!/Only the/.test(promptLtx("The man on the left punches the man on the right on the jaw.")), "totohondry : tsy kitihina");
console.log("prompt-ltx : OK");
