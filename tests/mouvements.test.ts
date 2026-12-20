// Bibliothèque des mouvements : chaque nom de la liste de l'utilisateur (20/12/2026) est reconnu. Lancer : npm run test:lipsync
import { consigneMouvements, enMotsClairs, GESTES_MAX, MOUVEMENTS, mouvementsDe, type Famille } from "../src/lib/mouvements.ts";
import { coupsDe, consigneSerie, gestesNets } from "../src/lib/serie.ts";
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

vrai(/The fist comes straight back/.test(gestesNets("The man on the left throws a palm strike. The heel of his open hand lands on the chest of the man on the right. The man on the right stumbles back.")), "paume : la main revient, pas le pied");
console.log(`mouvements : OK (${total} noms demandés, ${MOUVEMENTS.length} mouvements, ${noms.length} noms)`);
