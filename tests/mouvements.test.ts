// Bibliothèque des mouvements : chaque nom de la liste de l'utilisateur (20/12/2026) est reconnu. Lancer : npm run test:lipsync
import { consigneMouvements, ecarts, enMotsClairs, GESTES_MAX, groupes, montre, nommerLeCoup, MOUVEMENTS, mouvementsDe, repartition, type Famille } from "../src/lib/mouvements.ts";
import { COUPS_MAX, coupsDe, coupsMaxPour, consigneSerie, gestesNets, reparerCombat } from "../src/lib/serie.ts";
import { promptLtx } from "../src/lib/prompt-ltx.ts";
import { estCombat } from "../src/lib/combat.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};

// La liste demandée, famille par famille
const DEMANDE: [Famille[], string][] = [
  [["pied"], "Front Kick, Side Kick, Roundhouse Kick, Back Kick, Hook Kick, Axe Kick, Crescent Kick, Low Kick, Middle Kick, High Kick, Push Kick, Spinning Back Kick, Spinning Hook Kick, Reverse Roundhouse Kick, Double Kick, Triple Kick, Switch Kick, Sweep Kick, Oblique Kick, Question Mark Kick, Inside Crescent Kick, Outside Crescent Kick, Savate Fouetté, Savate Chassé, Savate Revers, Savate Coup de pied bas, Teep Kick, Snap Kick, Reverse Side Kick, Spinning Side Kick, Spinning Crescent Kick, Spinning Axe Kick, Step-up Kick, Sliding Kick, Rising Kick, Downward Kick, Alternating Left and Right Kicks"],
  [["saute"], "Jumping Front Kick, Jumping Side Kick, Flying Side Kick, Jumping Roundhouse Kick, Jumping Back Kick, Jumping Hook Kick, Jumping Crescent Kick, Tornado Kick, 360 Kick, 540 Kick, 720 Kick, Butterfly Kick, Butterfly Twist Kick, Scissor Kick, Bicycle Kick, Cartwheel Kick, Flying Double Kick, Flying Triple Kick, Jumping Axe Kick, Spinning Jump Kick, Dropkick, Flash Kick, Aerial Kick, Backflip Kick, Frontflip Kick, Wall-assisted Kick, Running Flying Kick"],
  [["poing"], "Jab, Cross, Straight Punch, Left Straight Punch, Right Straight Punch, Left Jab, Right Jab, Left Hook, Right Hook, Uppercut, Left Uppercut, Right Uppercut, Overhand Punch, Swing Punch, Hammer Fist, Backfist, Spinning Backfist, Superman Punch, Body Punch, Double Punch, Triple Punch, Chain Punch, Counter Punch, Shovel Hook, Corkscrew Punch, Jumping Punch, Reverse Punch, Vertical Fist Punch, Spinning Punch, Running Punch, Flying Punch, Rising Punch, Downward Punch, Alternating Left and Right Punches, Rapid Punch Combination"],
  [["coude"], "Horizontal Elbow, Upward Elbow, Downward Elbow, Reverse Elbow, Spinning Elbow, Jumping Elbow, Diagonal Elbow, Double Elbow, Side Elbow, Forward Elbow, Backward Elbow, Flying Elbow"],
  [["genou"], "Straight Knee, Flying Knee, Jumping Knee, Side Knee, Curved Knee, Switch Knee, Double Knee, Rising Knee, Diagonal Knee, Alternating Knee Strikes"],
  [["main"], "Palm Heel Strike, Open Hand Strike, Knife Hand Strike, Ridge Hand Strike, Backhand Strike, Slap, Reverse Slap, Double Palm Strike, Spinning Palm Strike, Forearm Strike, Push Strike, Shoulder Strike"],
  [["defense"], "High Block, Low Block, Middle Block, Inside Block, Outside Block, Cross Block, Double Block, Forearm Block, Knee Block, Kick Block, Parry, Slip, Duck, Dodge, Side Step, Back Step, Forward Step, Bob and Weave, Kick Catch, Guard, High Guard, Low Guard, Roll, Shoulder Roll, Forward Roll, Backward Roll, Side Roll, Backflip Dodge, Jump Dodge, Spinning Dodge, Lean Back, Pivot, Defensive Footwork, Defensive Retreat, Counter Movement, Feint"],
  [["lutte"], "Hip Throw, Shoulder Throw, Leg Sweep, Foot Sweep, Takedown, Double Leg Takedown, Single Leg Takedown, Suplex, Body Slam, Wrestling Throw, Arm Throw, Trip Throw, Sacrifice Throw, Ground Grappling, Escape, Reversal, Clinch, Grip Release, Ground Escape, Ground Roll, Standing Grappling, Ground-to-standing Transition"],
  [["acrobatie"], "Frontflip, Backflip, Side Flip, Cartwheel, Aerial Cartwheel, Butterfly Twist, Forward Somersault, Backward Somersault, Wall Run, Wall Jump, Wall Flip, Parkour Jump, Vault, Sliding Movement, Diving Roll, Spinning Jump, Kip-up, Ground Recovery, Acrobatic Landing, Running Jump, Long Jump, High Jump"],
  [["reaction"], "Impact Reaction, Head Recoil, Body Recoil, Backward Stagger, Forward Stagger, Side Stagger, Loss of Balance, Backward Fall, Forward Fall, Side Fall, Knee Drop, Ground Fall, Controlled Stunt Fall, Wall Collision Reaction, Ground Collision Reaction, Pain Reaction, Facial Expression Reaction, Defensive Reaction, Recovery Movement, Slow Recovery, Rapid Recovery, Exhaustion Reaction, Heavy Breathing, Defeat Reaction, Victory Reaction"],
  [["style"], "Boxing, Kickboxing, Muay Thai, Taekwondo, Karate, Kung Fu, Shaolin Kung Fu, Wing Chun, Wushu, Sanda, Capoeira, Savate, MMA, Judo, Wrestling, Brazilian Jiu-Jitsu, Japanese Jiu-Jitsu, Aikido, Silat, Jeet Kune Do, Krav Maga, Hapkido, Tang Soo Do, Kyokushin Karate, Shotokan Karate, Kudo, Sambo, Combat Sambo, Lethwei, Pankration, Street Fighting, Cinematic Combat, Hong Kong Action Cinema Style, Martial Arts Cinema Style, Hollywood Action Style, Realistic Combat Style, Acrobatic Combat Style, Fantasy Combat Style, Superhero Combat Style"],
];
let total = 0;
for (const [familles, noms] of DEMANDE)
  for (const nom of noms.split(", ")) {
    const m = mouvementsDe(`The man does a ${nom} now.`);
    vrai(m.length === 1 && familles.includes(m[0].famille), `reconnu, une seule fois, bonne famille : ${nom} → ${m.map((x) => x.nom).join(" + ") || "rien"}`);
    total++;
  }

// Chaque entrée est complète, aucun nom n'appartient à deux mouvements
const noms = MOUVEMENTS.flatMap((m) => m.noms);
vrai(new Set(noms).size === noms.length, `nom en double : ${noms.filter((n, i) => noms.indexOf(n) !== i).join(", ")}`);
vrai(MOUVEMENTS.every((m) => m.nom && m.geste && m.geste.length < 170), "chaque mouvement dit ce que fait le corps, en peu de mots");

// Malgache, français, anglais
const liste = (t: string) => mouvementsDe(t).map((m) => m.nom).join(" > ");
vrai(liste("Manao daka mihodina ilay lehilahy ankavia, dia mamaly amin'ny tehamaina ilay havanana.") === "spinning back kick > slap", "malgache, dans l'ordre");
vrai(liste("L'homme de gauche donne un coup de pied circulaire, puis un crochet du droit.") === "roundhouse kick > hook", "français, dans l'ordre");
vrai(liste("She throws two roundhouse kicks, then a left jab.") === "roundhouse kick > jab", "anglais, au pluriel");
vrai(liste("L’homme donne un coup d’épaule.") === "shoulder strike", "apostrophe courbe");
vrai(liste("Nianjera tamin'ny rindrina ilay lehilahy, il s'appuie contre le mur") === "", "« contre le mur » n'est pas un contre");

// Rien de nommé : la consigne est exactement celle d'avant
vrai(consigneMouvements("Mandeha eny amoron-dranomasina ilay vehivavy.", false) === "", "histoire calme : rien n'est ajouté");
vrai(consigneMouvements("The security guard crosses the road with a duck on a leash, then rolls up the cross.", false) === "", "hors combat : guard, duck, roll, cross ne sont pas des techniques");
vrai(/backflip: /.test(consigneMouvements("The dancer does a backflip on the beach.", false)), "hors combat : une acrobatie nommée est décrite");
vrai(consigneSerie(2, 5, [], { ltx: true, combat: true }).systeme === consigneSerie(2, 5, [], { ltx: true, combat: true, gestes: "" }).systeme, "sans mouvement nommé : consigne inchangée");
const c = consigneMouvements("Muay Thai: the man on the left throws a teep, the woman answers with an elbow strike.", true);
vrai(/MOVES named/.test(c) && /"teep" in the story = push kick: .*sole/.test(c) && /elbow strike: /.test(c) && /FIGHTING STYLE/.test(c) && !/hook:/.test(c), "combat : seulement ce que l'histoire nomme, et son style");
vrai(consigneMouvements(DEMANDE.map((d) => d[1]).join(", "), true).split("\n").length <= GESTES_MAX + 5, "une très longue liste ne noie pas l'histoire");

// Pour les moteurs : des mots clairs à la place d'un nom inconnu, le reste intact
vrai(enMotsClairs("The man on the left throws a teep at the stomach.") === "The man on the left throws a push kick with the sole of the foot at the stomach.", "teep");
vrai(enMotsClairs("He throws an overhand punch.") === "He throws a looping punch over the guard.", "article a / an");
vrai(/throws an uppercut to/.test(enMotsClairs("She throws a rising punch to the chin.")), "article an");
vrai(/a rising elbow strike under/.test(enMotsClairs("He lands an upward elbow strike under the chin.")), "coude, sans répéter strike");
for (const t of ["He throws a right hook to the jaw.", "She throws a roundhouse kick to the ribs.", "He throws a left straight punch.", "The man slaps him on the cheek.", "He throws a front kick."])
  vrai(enMotsClairs(t) === t, `nom déjà clair, intact : ${t}`);
vrai(estCombat("The man throws a palm strike at the chest of the woman.") && coupsDe("He lands a backfist on the cheek.") === 1, "paume et revers du poing sont des coups");
const p = promptLtx("The man on the left throws a knife hand at the neck of the man on the right.");
vrai(/open hand strike with the edge/.test(p) && !/clenched/.test(p), "main ouverte demandée : pas de poing fermé ajouté");
vrai(/clenched fist/.test(promptLtx("The man on the left throws a corkscrew punch at the jaw of the man on the right.")), "coup de poing technique : poing fermé");
vrai(promptLtx(p) === p, "relu, le texte ne change plus");

vrai(/The hand comes straight back/.test(gestesNets("The man on the left throws a palm strike. The heel of his open hand lands on the chest of the man on the right. The man on the right stumbles back.")), "paume : la main revient, pas le pied");
const H2 = "Ilay lehilahy ankavia manao teep amin'ny kibon'ilay havanana. Avy eo ilay havanana mamaly amin'ny coup de coude amin'ny takolak'ilay ankavia.";
vrai(repartition(H2, 2).map((m) => m.famille).join() === "pied,coude", "teep puis coude : une vidéo chacun, dans l'ordre");
vrai(/clip 1 = the push kick, clip 2 = the elbow strike/.test(consigneMouvements(H2, true, 2)), "répartition écrite pour l'IA");
vrai(groupes(H2, 1)[0]?.length === 2 && repartition("The man throws a teep.", 3).length === 0, "une seule vidéo : les deux coups ensemble ; un seul coup : rien");
vrai(!/ONE CLIP PER MOVE/.test(consigneMouvements(H2, true, 1)) && /clip 1 = the push kick, then the elbow strike/.test(consigneMouvements(H2, true, 1)), "une seule vidéo : les deux coups dans la même");
const [teep, coude] = repartition(H2, 2);
vrai(montre(teep, "The sole of the foot lands flat on the belly.") && montre(coude, "The point of the elbow lands on the cheek."), "le coup demandé est reconnu");
vrai(!montre(coude, "The man on the left throws a fast closed-fist punch that lands on the jaw."), "un coup de poing inventé à la place du coude est vu");
const T1 = "The man on the left lifts his right knee high and drives his sole flat into the belly of the man on the right. The man on the right steps two steps back.";
const T2 = "The man on the right folds his left arm and drives his elbow hard into the cheek of the man on the left. The head of the man on the left snaps sideways.";
vrai(ecarts(H2, 2, [T1, T2]).length === 0, "teep puis coude bien répartis : rien à redire");
vrai(ecarts(H2, 2, [`${T1} He folds his left arm and drives his elbow into the cheek of the man on the left.`, T2])[0]?.i === 0, "coude tassé dans la vidéo du teep : vu");
vrai(ecarts(H2, 2, [T1, "The man on the left throws a fast closed-fist punch that lands squarely on the jaw of the man on the right."])[0]?.i === 1, "coup inventé à la place du coude : vu");
const avec = (a: string) => ({ action: a, paroles: [] });
vrai(reparerCombat([avec(T1), avec(T2)], 2, [0, 1]).length === 2, "un teep écrit sans « kick » n'est pas fondu dans la vidéo suivante");
vrai(/belly of the man on the right, a fast push kick\. The man/.test(nommerLeCoup(teep, T1, estCombat)) && estCombat(nommerLeCoup(teep, T1, estCombat)), "teep sans « kick » : le mot est ajouté, la vidéo reste un combat");
vrai(/elbow strike/.test(nommerLeCoup(coude, T2, estCombat)), "coude sans « strike » : nommé");
vrai(nommerLeCoup(teep, "The man on the left kicks the belly of the man on the right.", estCombat) === "The man on the left kicks the belly of the man on the right.", "déjà nommé : rien ne change");
vrai(coupsMaxPour(H2, 2) === COUPS_MAX && coupsMaxPour("The man on the left kicks the man on the right.", "auto") === COUPS_MAX, "histoire ordinaire : limite d'avant");
vrai(coupsMaxPour("The man on the left throws a jab, a cross, a hook and an uppercut, then a low kick.", 1) >= 5, "combinaison dans une phrase : pas de limite à 2");
vrai(coupsMaxPour("Teep. Elbow strike. Knee strike. Low kick. Uppercut. Slap.", 2) >= 3, "plus de coups que de vidéos : ils se partagent");
const COMBO = "Ilay lehilahy ankavia manao jab, cross, hook ary uppercut misesy amin'ny tavan'ilay havanana.";
vrai(groupes(COMBO, 1).length === 1 && groupes(COMBO, 1)[0].length === 4, "combinaison en une vidéo : les quatre coups ensemble");
vrai(/clip 1 = the jab, then the cross, then the hook, then the uppercut/.test(consigneMouvements(COMBO, true, 1)), "combinaison écrite pour l'IA");
const DEUX = "The man on the left throws a jab and a cross. The man on the right answers with a low kick, a knee strike and an elbow strike.";
vrai(groupes(DEUX, 2).map((g) => g.length).join() === "2,3", "deux phrases, deux vidéos : chaque phrase dans la sienne");
vrai(ecarts(DEUX, 2, ["The jab lands, then the cross lands on the jaw.", "The man on the right swings a low kick; his shin lands on the thigh."])[0]?.i === 1, "coups oubliés (genou, coude) : vus");
vrai(groupes(H2, 2).every((g) => g.length === 1), "assez de vidéos : un coup chacune, comme avant");
vrai(/The arm comes straight back/.test(gestesNets("The man on the right swings a low kick that lands on the thigh. Then he drives an elbow strike into the forehead of the man on the left. The man on the left staggers back.")), "fin sur un coude : le bras revient, pas le pied");
vrai(groupes(COMBO, 4).length === 1 && groupes(COMBO, 4)[0].length === 4, "combinaison avec 4 vidéos : toujours ensemble, pas coupée en 1 par vidéo");
vrai(groupes("Ilay ankavia manao teep. Ilay havanana manao jab, cross, hook, uppercut ary low kick.", 3).map((g) => g.length).join() === "1,5", "5 coups dans une phrase, 3 vidéos : pas de limite à 2");
vrai(!/foot push kick/.test(enMotsClairs("He executes a powerful teep push kick with that same leg.")), "nom technique suivi de son nom clair : pas répété");
console.log(`mouvements : OK (${total} noms demandés, ${MOUVEMENTS.length} mouvements, ${noms.length} noms)`);
