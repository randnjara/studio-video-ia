// Bibliothèque des mouvements de combat (demande du 20/12/2026). Elle ne change rien tant que l'histoire ne nomme aucun
// de ces mouvements : seuls ceux qu'elle nomme partent à l'IA qui écrit, avec ce que fait le corps. Une longue liste de
// règles fige LTX ; une précision courte au bon endroit l'aide (poing fermé, 20/12/2026).
// Sans import : testable seul (tests/mouvements.test.ts).
//
// AJOUTER UN MOUVEMENT : une ligne dans sa famille.
//   nom anglais ; autres noms (anglais, français, malgache) | ce que fait le corps | mots clairs pour le moteur
// La troisième partie est facultative : elle remplace un nom technique que les moteurs vidéo ne connaissent pas (sans y
// dire où le coup touche : l'histoire le dit déjà).
// « ! » en tête : LTX n'y arrive pas proprement aujourd'hui (il mélange les jambes quand le corps tourne ou vole) ; le studio
// écrit alors un coup proche qui se tient. Enlever le « ! » seulement après une vidéo d'essai réussie.

export type Famille = "pied" | "saute" | "poing" | "coude" | "genou" | "main" | "defense" | "lutte" | "acrobatie" | "reaction" | "style";
export type Mouvement = { nom: string; noms: string[]; geste: string; clair?: string; famille: Famille; limite: boolean };

const LISTES: Record<Famille, string> = {
  pied: `
front kick; coup de pied direct, coup de pied de face, mae geri, daka mahitsy | the knee lifts in front, the leg straightens and the ball of the foot hits straight ahead
snap kick; front snap kick | the knee lifts, the foot flicks out to the target and folds back at once | fast front kick
push kick; teep kick, teep, coup de pied poussant | the knee lifts high, the sole lands flat and pushes the other person back | push kick with the sole of the foot
side kick; coup de pied latéral, yoko geri, savate chassé, chassé latéral | the body turns sideways, the knee folds in, the leg drives out and the heel lands flat | side kick
reverse side kick | the back leg drives out sideways, heel first | side kick with the back leg
roundhouse kick; round kick, coup de pied circulaire, mawashi geri, savate fouetté, fouetté | the hip turns, the leg swings in a level arc and the shin lands from the side | roundhouse kick
low kick; coup de pied bas, savate coup de pied bas, daka ambany | the leg swings low and the shin lands on the side of the thigh
middle kick; mid kick, body kick, coup de pied moyen | the leg swings at waist height and the shin lands on the ribs
high kick; head kick, coup de pied haut, daka ambony | the leg swings up and the shin lands on the side of the head, the standing foot stays on the ground
axe kick; coup de pied marteau, coup de pied hache | the straight leg rises high in front, then the heel drops down on the shoulder
downward kick | the leg rises, then the heel comes down on the target
rising kick | the straight leg swings up from the ground in front of the body
hook kick; coup de pied crocheté, savate revers, ura mawashi geri | the leg passes beside the target and snaps back, the heel lands from the side
crescent kick; coup de pied en croissant | the straight leg sweeps across at head height, the side of the foot lands
inside crescent kick | the straight leg sweeps from outside to inside, the sole lands
outside crescent kick | the straight leg sweeps from inside to outside, the outer edge of the foot lands
oblique kick | the foot turns outwards and the sole stamps just above the knee of the front leg | low stamping kick
question mark kick; brazilian kick | the knee lifts as for a kick to the belly, then the leg turns over and the foot lands on the side of the head | high roundhouse kick
switch kick | the feet trade places in a small hop and the new back leg swings into the ribs | quick roundhouse kick
step-up kick | the back foot steps up to the front foot and the front leg kicks at once
sliding kick | the standing foot slides forward on the ground while the front leg drives out
sweep kick; balayage | the leg swings low along the ground and knocks the front foot away
double kick; double coup de pied | the same leg kicks low, then high, without coming down
triple kick; triple coup de pied | the same leg kicks three times, low, middle, high, the standing foot stays planted
alternating left and right kicks; alternating kicks, daka mifandimby | one leg kicks and comes down, then the other leg kicks
!back kick; ushiro geri, coup de pied arrière | a strong side kick with the back leg
!spinning back kick; coup de pied retourné, daka mihodina | a strong side kick with the back leg
!spinning hook kick; revers tournant | a strong side kick with the back leg
!spinning side kick | a strong side kick with the back leg
!spinning crescent kick | a strong side kick with the back leg
!spinning axe kick | a strong side kick with the back leg
!reverse roundhouse kick; spinning heel kick, spinning wheel kick | a strong side kick with the back leg`,
  saute: `
!jumping front kick; flying front kick, coup de pied sauté, daka mitsambikina | one quick step, then a strong front kick
!jumping side kick; flying side kick, coup de pied latéral sauté, yoko tobi geri | one quick step, then a strong side kick with the back leg
!jumping roundhouse kick; flying roundhouse kick | one quick step, then a strong high roundhouse kick
!jumping back kick | one quick step, then a strong side kick with the back leg
!jumping hook kick | one quick step, then a strong side kick with the back leg
!jumping crescent kick | one quick step, then a strong high roundhouse kick
!jumping axe kick | one quick step, then an axe kick, the heel drops on the shoulder
!spinning jump kick; jump spinning kick | one quick step, then a strong side kick with the back leg
!tornado kick | one quick step, then a strong high roundhouse kick
!360 kick; 360 degree kick | one quick step, then a strong high roundhouse kick
!540 kick; 540 degree kick | one quick step, then a strong high roundhouse kick
!720 kick; 720 degree kick | one quick step, then a strong high roundhouse kick
!butterfly kick; coup de pied papillon | one quick step, then a strong high roundhouse kick
!butterfly twist kick | one quick step, then a strong high roundhouse kick
!scissor kick; coup de pied en ciseaux | one quick step, then a strong high roundhouse kick
!bicycle kick | one quick step, then a strong front kick
!cartwheel kick | one quick step, then a strong high roundhouse kick
!flying double kick | one quick step, then a strong front kick
!flying triple kick | one quick step, then a strong front kick
!dropkick; drop kick | one quick step, then a strong push kick with the sole of the foot
!flash kick | one quick step, then a strong front kick
!aerial kick | one quick step, then a strong front kick
!backflip kick | one quick step, then a strong front kick
!frontflip kick; front flip kick | one quick step, then an axe kick, the heel drops on the shoulder
!wall-assisted kick; wall kick | one quick step, then a strong front kick
!running flying kick; flying kick, jump kick, jumping kick | a short run in, then a strong side kick with the back leg`,
  poing: `
straight punch; direct du gauche, direct du droit, coup de poing direct, totohondry mahitsy | the shoulder turns and the fist goes straight out from the chin to the target
jab; direct du bras avant | the front fist shoots straight out from the chin and comes back at once
cross; cross punch, direct du bras arrière | the back fist goes straight out from the chin while the back hip and shoulder turn in
reverse punch; gyaku zuki | the back fist drives straight out from the hip while the hip turns in | straight punch from the hip
vertical fist punch | the fist goes straight out with the thumb on top | straight punch
corkscrew punch | the fist goes straight out and turns palm down just before it lands | straight punch
hook; hook punch, crochet, crochet du gauche, crochet du droit | the elbow lifts to shoulder height and the fist swings level from the side with the turn of the hip
shovel hook | the fist comes up at an angle from the hip, half hook and half uppercut | short low hook
uppercut; coup de poing remontant, totohondry miakatra | the knees bend a little, then the fist drives up under the chin
rising punch | the fist drives upwards under the chin | uppercut
overhand punch; overhand | the back fist loops over the guard and comes down on the cheek | looping punch over the guard
swing punch; haymaker | the arm swings wide from far behind and the fist lands from the side | wide swinging punch
downward punch | the fist comes down from above on the target
hammer fist; coup de poing marteau, tettsui | the fist rises, then its little-finger side comes down on the target like a hammer
backfist; back fist, revers du poing, uraken | the elbow points at the target, the forearm whips out and the back of the fist lands
!spinning backfist; revers du poing tournant | a fast backfist with the front hand, the back of the fist lands on the cheek
superman punch | one leg kicks back as the body leaps forward low, and the fist lands straight | leaping straight punch
jumping punch | the feet leave the ground in a short hop forward and the fist lands from above | leaping straight punch
flying punch | the feet leave the ground in a short leap forward and the fist lands straight | leaping straight punch
running punch | two running steps, then the fist lands straight with the weight of the run
!spinning punch | a fast hook, the fist lands on the cheek
body punch; body shot, coup de poing au corps | the knees bend and the fist lands on the ribs or the belly
counter punch; coup de poing en contre | the head moves off the line of the attack and the fist lands in the same moment
chain punch; chain punches | short straight punches one after the other from the middle of the chest, one fist replacing the other
double punch; double coup de poing, totohondry indroa | one fist lands, then the other fist lands right after
triple punch; triple coup de poing, totohondry intelo | three short straight punches, left, right, left
alternating left and right punches; alternating punches, totohondry mifandimby | one fist lands and comes back, then the other fist lands
rapid punch combination; punch combination, combinaison de coups de poing, enchaînement de coups de poing | short quick punches, left then right, each fist comes back to the chin`,
  coude: `
horizontal elbow; coup de coude horizontal | the forearm folds tight and the elbow swings level into the cheek | level elbow strike
side elbow; coup de coude latéral | the arm folds and the elbow drives out sideways | sideways elbow strike
upward elbow; coup de coude remontant, rising elbow | the forearm folds tight and the elbow rises under the chin | rising elbow strike
downward elbow; coup de coude descendant | the arm rises, then the point of the elbow comes down on the shoulder | downward elbow strike
diagonal elbow | the elbow cuts down at an angle across the cheek | slanting elbow strike
forward elbow | one step in and the folded elbow drives straight ahead into the chest | straight elbow strike
backward elbow; back elbow, coup de coude arrière | the elbow drives straight back into the belly of the person behind | backward elbow strike
reverse elbow | the arm folds across the chest and the elbow swings back out into the cheek | level elbow strike
double elbow; double coup de coude | one elbow lands, then the other elbow lands right after
jumping elbow | a short hop in and the elbow comes down from above | downward elbow strike
flying elbow | a short leap in and the elbow comes down from above | downward elbow strike
elbow strike; coup de coude, kapoka kiho | the arm folds tight and the point of the elbow lands
!spinning elbow; coup de coude retourné, coup de coude tournant | a level elbow strike with the back arm`,
  genou: `
straight knee; coup de genou direct | the hips push forward and the knee drives straight into the belly | straight knee strike
rising knee; coup de genou remontant | the knee drives straight up in front of the body | rising knee strike
side knee; coup de genou latéral | the knee lifts out to the side and lands on the ribs | sideways knee strike
curved knee; curve knee | the knee swings in an arc from the side into the ribs | sideways knee strike
diagonal knee | the knee drives up at an angle into the ribs | slanting knee strike
switch knee | the feet trade places in a small hop and the new back knee drives into the belly | quick knee strike
double knee; double coup de genou | one knee lands, then the other knee lands right after
alternating knee strikes; alternating knees | one knee lands and comes down, then the other knee lands
flying knee; coup de genou sauté | one step, a leap forward and the knee lands on the chest | leaping knee strike
jumping knee | a short hop and the knee lands on the chest | leaping knee strike
knee strike; coup de genou, kapoka lohalika | the hips push forward and the knee lands on the body`,
  main: `
palm heel strike; palm strike, coup de paume, felatanana | the fingers fold back and the heel of the open palm lands straight on the chest or the chin | open palm strike
open hand strike | the open hand, fingers together, lands flat on the target
knife hand strike; knife hand, karate chop, shuto, tranchant de la main | the open hand, fingers tight together, cuts in and its outer edge lands on the side of the neck | open hand strike with the edge of the hand
ridge hand strike; ridge hand | the arm swings in and the thumb side of the open hand lands on the neck | open hand strike with the edge of the hand
backhand strike; backhand, revers de la main | the arm swings outwards and the back of the hand lands on the cheek
reverse slap | the arm swings back outwards and the back of the open hand lands on the cheek | backhand slap
slap; gifle, claque, tehamaina | the open palm swings from the side and lands on the cheek
double palm strike; double paume | both open palms push out together into the chest
!spinning palm strike | an open palm strike to the chest
forearm strike; coup d'avant-bras | the arm folds and the forearm lands across the chest
push strike; poussée | both hands land on the chest and push the other person back
shoulder strike; coup d'épaule, shoulder charge | one step in, the shoulder drives into the chest`,
  defense: `
high block; blocage haut, age uke, misakana ambony | the forearm rises above the forehead and stops the strike
low block; blocage bas, gedan barai, misakana ambany | the forearm sweeps down and stops the strike in front of the belly
middle block; blocage moyen | the forearm stops the strike in front of the chest
inside block | the forearm moves from outside to inside and stops the strike
outside block | the forearm moves from inside to outside and stops the strike
cross block; x block, blocage croisé | both forearms cross in front of the face and stop the strike
double block; blocage double | both forearms rise side by side and stop the strike
forearm block; blocage de l'avant-bras | the raised forearm stops the strike
knee block | the knee lifts in front of the body and stops the strike
kick block; leg check, shin block | the shin lifts and stops the kick
parry; parade | the open hand taps the strike aside just before it lands
slip; esquive rotative | the head moves a few centimetres to the side and the fist passes beside the ear
duck; se baisser, miondrika | the knees bend, the head drops and the strike passes above
dodge; esquive, esquiver | the body moves out of the way and the strike passes beside it
side step; sidestep, pas de côté | one quick step to the side, the strike passes in front
back step; backstep, pas en arrière | one quick step back, the strike stops short
forward step; pas en avant | one quick step forward with the guard up
bob and weave; bobbing and weaving | the knees bend and the head passes under the punch from one side to the other
kick catch; saisie de jambe | both hands catch the leg at the ankle and hold it against the side
high guard; garde haute | both fists stay high beside the temples, elbows close to the ribs
low guard; garde basse | both fists stay at belly height
guard; fighting stance, en garde | both fists in front of the chin, elbows close to the ribs, one foot in front of the other
shoulder roll; roulade sur l'épaule | one shoulder turns in front of the chin and the punch slides off it
forward roll; roulade avant | the hands touch the ground, the back rounds, the body rolls forward and stands up again
backward roll; roulade arrière | the body sits back, rolls over the shoulders and stands up again
side roll; roulade latérale | the body rolls sideways on the ground and gets up again
roll; roulade | the body tucks in, rolls on the ground and gets up again
!backflip dodge | a quick step back, the strike stops short
jump dodge; esquive sautée | both feet leave the ground in a short hop and the low kick passes under them
!spinning dodge | one quick step to the side, the strike passes in front
lean back; se pencher en arrière | the upper body leans back and the strike passes in front of the face
pivot; pivoter | the front foot turns on the spot and the body faces the other person from a new angle
defensive footwork | short quick steps back and to the side, the guard stays up
defensive retreat; reculer en garde | short steps back with the guard up
counter movement; contre-attaque | the strike is stopped and the answer leaves in the same moment
feint; feinte | the shoulder starts one strike, stops halfway, and the other hand strikes`,
  lutte: `
hip throw; projection de hanche, o goshi | one arm goes around the waist, the hip turns in below the other person and lifts them over onto their back
shoulder throw; projection d'épaule, seoi nage | the body turns in, pulls one arm over the shoulder and brings the other person over onto their back
arm throw | both hands hold one arm, the body turns and brings the other person down to the ground
leg sweep; balayage de jambe | the leg hooks behind the ankle and takes it away, the other person falls on their side
foot sweep; balayage du pied, de ashi barai | the sole of the foot pushes the ankle aside as the weight comes onto it, the other person falls on their side
trip throw; croche-pied, croc-en-jambe | one leg goes behind the knee while the hands push the chest, the other person falls on their back
takedown; amenée au sol | the arms go around the body and bring the other person down to the ground
double leg takedown; double leg | the body drops low, both arms go around the thighs, the shoulder pushes and the other person falls on their back
single leg takedown; single leg | both arms lift one leg at the knee and the other person falls on their back
suplex | the arms lock around the waist from the front and lift the other person over backwards
body slam | the arms lift the other person off the ground and bring them down hard on their back
wrestling throw; projection de lutte | the arms lock around the upper body and throw the other person to the ground
sacrifice throw; tomoe nage | the body falls back on purpose, a foot on the belly, and sends the other person over
ground grappling; lutte au sol, tolona amin'ny tany | on the ground, one holds the other by the arm and the shoulder and tries to stay on top
standing grappling; lutte debout, tolona mitsangana | both hold each other by the arms and the neck and push, heads side by side
clinch; corps à corps | both arms go around the neck of the other person, chest against chest
grip release; dégagement de saisie | the wrist turns towards the thumb and the hand comes free
ground escape | the hips push up, the body turns to the side and slides out from under
ground roll | on the ground, the body rolls over to the other side
ground-to-standing transition | one hand pushes on the ground, one foot comes under the body and the person stands up, guard up
reversal; renversement | the hips turn and the one below comes on top
escape; échapper à la prise | the body turns and slips out of the hold`,
  acrobatie: `
frontflip; front flip, salto avant, mitsimbadika mandroso | a run, both feet push off, the body tucks, turns once forward in the air and lands on both feet
backflip; back flip, salto arrière, mitsimbadika mihemotra | the knees bend, both feet push off, the body tucks, turns once backward in the air and lands on both feet
side flip; salto latéral | both feet push off, the body tucks, turns once sideways in the air and lands on both feet
cartwheel; faire la roue, fait la roue | one hand then the other touches the ground, the straight legs pass over one after the other, and the feet land one by one
aerial cartwheel; roue sans les mains | a cartwheel with no hand on the ground
butterfly twist | the body leaps almost flat, turns once around itself in the air and lands on one foot then the other
forward somersault; somersault, saut périlleux avant, saut périlleux | the body tucks, turns once forward in the air and lands on both feet
backward somersault; saut périlleux arrière | the body tucks, turns once backward in the air and lands on both feet
wall run; courir sur le mur | two or three quick steps up the wall, then both feet come back to the ground
wall jump | one foot pushes on the wall and the body leaps away from it
wall flip | one foot pushes high on the wall, the body turns once backward and lands on both feet
parkour jump; saut de parkour | a run, one foot pushes off the edge, the body flies across the gap and lands with bent knees
vault | one hand on the obstacle, the legs pass over it and the run goes on
sliding movement | a run, then one leg stretches out and the body slides along the ground on its side
diving roll; dive roll, roulade plongée | the body dives forward, the hands touch first, it rolls over the shoulders and stands up
spinning jump; saut tournant | both feet push off, the body turns once around itself upright and lands on both feet
kip-up; nip-up | lying on the back, the legs swing up and whip down, and the body springs back to its feet
ground recovery | one hand pushes on the ground and the person gets back to their feet at once
acrobatic landing | the feet touch the ground, the knees bend to absorb the weight and the body straightens
running jump; saut en courant | a short run, one foot pushes off and the body flies forward
long jump; saut en longueur | a fast run, one foot pushes off, the legs reach forward and both feet land together
high jump; saut en hauteur | a run, one foot pushes off and the body rises high`,
  reaction: `
impact reaction | the part that is hit moves away from the strike at once
head recoil | the head snaps away from the hit, then comes back
body recoil | the belly pulls in and the shoulders jolt back from the hit
backward stagger; reculer en titubant | two quick uneven steps back, arms out for balance
forward stagger | two quick uneven steps forward
side stagger | two quick uneven steps to the side
loss of balance; perte d'équilibre, very fifandanjana | the weight tips to one side, the arms go out and one foot steps quickly to catch it
backward fall; tomber en arrière, lavo mihemotra | the body falls back and lands on the back, arms beside it
forward fall; tomber en avant, lavo mandroso | the knees give way and the body falls forward onto the hands
side fall; tomber sur le côté | the body tips over and lands on the hip and the shoulder
knee drop; tomber à genoux, mandohalika | the legs give way and one knee lands on the ground
ground fall; tomber au sol, mianjera amin'ny tany | the body falls and lands on the ground
controlled stunt fall; stunt fall | the body rounds, lands on the back of the shoulders and slides a little
wall collision reaction; wall collision | the back hits the wall, the shoulders jolt and the person stays on their feet against it
ground collision reaction; ground collision | the back hits the ground, the body jolts once and a little dust rises
pain reaction; grimace de douleur | the eyes shut for an instant, the teeth clench and the shoulders tighten
facial expression reaction | the eyes widen, then the jaw tightens
defensive reaction | the arms come up in front of the face at once
recovery movement; se remettre en garde | the feet find their place and the fists come back to the chin
slow recovery; se relever lentement | one hand on the knee, the person gets up with effort
rapid recovery; se relever d'un bond | the person is back on both feet at once, guard up
exhaustion reaction; épuisé, exhausted, reraka | the shoulders drop, the arms hang heavy and the chest rises and falls
heavy breathing; essoufflé, sempotra | the mouth is open and the chest and the shoulders rise and fall fast
defeat reaction; vaincu, resy | one knee on the ground, the head drops and the arms hang
victory reaction; victorieux, nandresy | the chest lifts and one fist rises above the head`,
  style: `
boxing; boxe, boxe anglaise | fists high beside the chin, short quick steps, only punches, the head moves off the line
kickboxing; kick boxing | fists high, punches and roundhouse kicks
muay thai; boxe thaï, boxe thaïlandaise | upright stance, guard high, shins, knees and elbows
lethwei; boxe birmane | upright stance, fists, knees and elbows at close distance
taekwondo; tae kwon do | side stance, light bouncing feet, mostly high fast kicks
tang soo do | side stance, straight punches from the hip and high kicks
hapkido | close distance, the hands turn the wrist of the attacker, then a kick
karate; shotokan karate, shotokan | low stable stance, one sharp straight strike from the hip, then the fist pulls back
kyokushin karate; kyokushin | close distance, hard punches to the body and low kicks
kudo | one hand on the collar, punches and knees at close distance
kung fu; kungfu | low wide stances, flowing arms, crisp blocks
shaolin kung fu; shaolin | low wide stances, long sweeping arms, sharp stops
wing chun | upright narrow stance, both hands on the centre line, short straight punches
wushu | wide deep stances, long sweeping arms and legs
sanda; sanshou | fists high, side kicks, then a hold around the body and a throw
jeet kune do | side stance, strong hand in front, light feet, fast straight lead punch
savate; boxe française | upright stance, light feet, kicks with the tip of the foot
capoeira | the body sways from side to side low to the ground, one hand near the ground, wide circular legs
mma; mixed martial arts, arts martiaux mixtes | low guard, punches and low kicks, then holds
judo | both hands hold the sleeve and the collar, the body turns in and throws
wrestling; lutte, tolona | bent knees, low hips, hands reaching for the legs and the arms
brazilian jiu-jitsu; jiu-jitsu brésilien, bjj | the fight goes to the ground, hands control the arms
japanese jiu-jitsu; jiu-jitsu, jujitsu | one hand takes the wrist, the other the elbow, and the body turns to bring the other person down
aikido | the body turns with the attack, takes the wrist and leads the person round to the ground
sambo | the hands hold the arm and the shoulder, a leg hooks behind and brings the person down
combat sambo | punches and kicks, then a leg hooks behind and brings the person down
silat; pencak silat | low stance close to the ground, the hands lead the arm aside, then elbow and sweep
krav maga | straight direct strikes, block and counter in the same moment
pankration | punches and kicks, then holds on the ground
street fighting; combat de rue, bagarre de rue | rough and direct, wide punches, pushes and holds, no fixed stance
cinematic combat | wide readable strikes, one at a time, each with a clear reaction
hong kong action cinema style; hong kong action | fast crisp exchanges, strike, block and answer in rhythm
martial arts cinema style | clear stances, readable strikes, each answered at once
hollywood action style | heavy strikes with big reactions and steps back
realistic combat style; realistic combat, combat réaliste | compact strikes, guard up, short steps
acrobatic combat style; acrobatic combat, combat acrobatique | light quick feet, high kicks
fantasy combat style; fantasy combat | wide sweeping strikes, strong stances
superhero combat style; superhero combat | powerful strikes that push the other person several steps back`,
};

// Minuscules, sans accents, apostrophes droites ; tiret et espace se valent (« kip-up », « kip up »)
const simple = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").toLowerCase().replace(/[ \t-]+/g, " ");

export const MOUVEMENTS: Mouvement[] = (Object.entries(LISTES) as [Famille, string][]).flatMap(([famille, lignes]) =>
  lignes.trim().split("\n").map((ligne) => {
    const limite = ligne.startsWith("!");
    const [noms, geste, clair] = (limite ? ligne.slice(1) : ligne).split("|").map((x) => x.trim());
    const tous = noms.split(/[;,]/).map((x) => simple(x.trim())).filter(Boolean);
    return { nom: tous[0], noms: tous, geste, ...(clair ? { clair } : {}), famille, limite };
  }),
);

// Le nom le plus long d'abord : « spinning hook kick » n'est ni un « hook » ni un « hook kick »
const motif = (noms: string[], fin = "", drapeaux = "g") =>
  new RegExp(`(?<![\\w-])(?:${[...noms].sort((a, b) => b.length - a.length).map((n) => n.replace(/ /g, "[\\s-]+")).join("|")})${fin}(?![\\w-])`, drapeaux);
const PAR_NOM = new Map(MOUVEMENTS.flatMap((m) => m.noms.map((n) => [n, m] as const)));
const TOUS = motif([...PAR_NOM.keys()], "(?:e?s)?");

// Mouvements nommés par une histoire, dans l'ordre où elle les dit, chacun une fois
// « mot » : le nom tel que l'histoire l'écrit. Sans lui, l'IA ne savait pas que « teep » était le « push kick » de la liste
function reperer(histoire: string): { m: Mouvement; mot: string }[] {
  const trouves: { m: Mouvement; mot: string }[] = [];
  for (const [mot] of simple(histoire).matchAll(TOUS)) {
    const n = mot.replace(/\s+/g, " ");
    const m = PAR_NOM.get(n) ?? PAR_NOM.get(n.replace(/s$/, "")) ?? PAR_NOM.get(n.replace(/es$/, ""));
    if (m && !trouves.some((x) => x.m === m)) trouves.push({ m, mot: n });
  }
  return trouves;
}
export const mouvementsDe = (histoire: string): Mouvement[] => reperer(histoire).map((x) => x.m);

// Ce qui part à l'IA qui écrit : seulement les mouvements nommés. Trop nombreux, ils noieraient l'histoire.
// Hors combat : seulement les acrobaties (« cross », « guard » ou « roll » y veulent dire autre chose).
export const GESTES_MAX = 16;
// Les coups que l'histoire nomme, dans son ordre. Avec assez de vidéos, chacun a la sienne : sans cette répartition,
// l'IA tassait deux coups dans la première vidéo et en inventait un autre pour la suivante (essai teep + coude, 20/12).
const FAMILLES_DE_COUP: Famille[] = ["pied", "saute", "poing", "coude", "genou", "main", "lutte"];
const SIGNE: Partial<Record<Famille, RegExp>> = {
  pied: /\b(?:kick\w*|sole|foot|feet|heel|shin|stamp\w*|sweep\w*)\b/i,
  saute: /\b(?:kick\w*|sole|foot|feet|heel|shin|knee|jump\w*|leap\w*)\b/i,
  poing: /\b(?:punch\w*|fists?|jabs?|hooks?|uppercuts?|cross|backfists?)\b/i,
  coude: /\belbows?\b/i,
  genou: /\bknees?\b/i,
  main: /\b(?:palms?|hands?|slap\w*|chops?|fingers?|backfists?|forearms?)\b/i,
  lutte: /\b(?:throw\w*|sweep\w*|takedown|lifts?|tackl\w*|grab\w*|clinch\w*|chok\w*|locks?|slams?|trips?|pins?|falls?|ground)\b/i,
};
export const coupsNommes = (histoire: string): Mouvement[] => mouvementsDe(histoire).filter((m) => FAMILLES_DE_COUP.includes(m.famille));
// La vidéo montre-t-elle ce coup ? Le mot de sa famille ou un de ses noms suffit (l'IA écrit « push kick » pour « teep »).
export const montre = (m: Mouvement, texte: string) => SIGNE[m.famille]!.test(texte) || motif(m.noms, "(?:e?s)?", "i").test(simple(texte));
// Vidéo par vidéo : les coups que l'histoire y met. Assez de vidéos : un coup chacune. Plus de coups que de vidéos
// (21/12/2026 : pas de limite par vidéo) : ils se partagent dans l'ordre, une phrase de l'histoire par vidéo quand
// le compte tombe juste (« jab, cross, hook » ensemble), sinon à parts égales. Rien pour un seul coup.
export function groupes(histoire: string, n: number | "auto"): Mouvement[][] {
  const c = coupsNommes(histoire);
  if (c.length < 2 || c.length > GESTES_MAX) return [];
  // Les coups d'une même phrase restent ensemble, quel que soit le nombre de vidéos (pas de limite par vidéo)
  const lues = histoire.split(/(?<=[.!?\n])\s*/).map((p) => coupsNommes(p).filter((x) => c.includes(x))).filter((g) => g.length);
  const parPhrase = lues.flat().length === c.length ? lues : c.map((x) => [x]);
  if (n === "auto" || parPhrase.length <= n) return parPhrase;
  return Array.from({ length: n }, (_, i) => c.slice(Math.round((i * c.length) / n), Math.round(((i + 1) * c.length) / n)));
}
// Le premier coup de chaque vidéo (vérifications et mot simple du coup)
export const repartition = (histoire: string, n: number | "auto"): Mouvement[] => groupes(histoire, n).map((g) => g[0]);

// Un coup qui appartient à une autre vidéo, dit sans ambiguïté (« feet » ou « fists raised » ne comptent pas)
const NET: Partial<Record<Famille, RegExp>> = {
  pied: /\b(?:kick\w*|soles?)\b/i,
  saute: /\b(?:kick\w*|soles?)\b/i,
  poing: /\bpunch\w*/i,
  coude: /\belbows?\b/i,
  genou: /\bknee strikes?\b|\bknees? (?:lands?|drives?|slams?|into)\b/i,
  main: /\b(?:palm strikes?|slap\w*|chop\w*)\b/i,
  lutte: /\b(?:throws? (?:him|her|the)\b|sweep\w*|takedown)/i,
};
// Ce qui manque ou déborde, vidéo par vidéo : le coup prévu absent, ou le coup d'une autre vidéo tassé dedans
export function ecarts(histoire: string, n: number | "auto", actions: string[]): { i: number; texte: string }[] {
  const g = groupes(histoire, n);
  const liste = (l: Mouvement[]) => l.map((x) => `the ${x.nom}`).join(", ");
  return g.flatMap((ici, i) => {
    const a = actions[i];
    if (a === undefined) return [];
    const manque = ici.filter((m) => !montre(m, a));
    if (manque.length) return [{ i, texte: `clip ${i + 1} must show ${liste(ici)} of the story (missing: ${liste(manque)}), not another strike` }];
    const familles = new Set(ici.map((x) => x.famille));
    const j = g.findIndex((la, k) => k !== i && la.some((x) => !familles.has(x.famille) && NET[x.famille]!.test(a)));
    return j >= 0 ? [{ i, texte: `clip ${i + 1} shows only ${liste(ici)}; ${liste(g[j])} goes in clip ${j + 1}` }] : [];
  });
}

// Le coup écrit sans son mot (« drives his sole into the stomach ») : la vidéo partait à vitesse normale et sans bruit
// de coup, car le studio reconnaît un combat à ses mots. Le nom simple du coup est ajouté à la phrase qui le montre.
const MOT_SIMPLE: Partial<Record<Famille, string>> = { pied: "kick", saute: "kick", poing: "punch", coude: "elbow strike", genou: "knee strike", main: "palm strike" };
export function nommerLeCoup(m: Mouvement, action: string, reconnu: (t: string) => boolean): string {
  const mot = MOT_SIMPLE[m.famille];
  if (!mot || reconnu(action)) return action;
  const nom = /\b(?:kick|punch|strike)\b/i.test(m.nom) ? m.nom : mot;
  const phrases = action.split(/(?<=[.!?])\s+/);
  const i = phrases.findIndex((p) => SIGNE[m.famille]!.test(p));
  if (i < 0) return action;
  phrases[i] = phrases[i].replace(/[.!?]?$/, `, a fast ${nom}.`);
  return phrases.join(" ");
}

export function consigneMouvements(histoire: string, combat: boolean, n: number | "auto" = "auto"): string {
  const ligne = ({ m: x, mot }: { m: Mouvement; mot: string }) => `  ${mot.replace(/s$/, "") === x.nom.replace(/s$/, "") ? "" : `"${mot}" in the story = `}${x.nom}: ${x.geste}.`;
  const m = reperer(histoire).filter(({ m: x }) => combat || (x.famille === "acrobatie" && x.nom !== "vault"));
  const gestes = m.filter((x) => x.m.famille !== "style").slice(0, GESTES_MAX);
  const styles = m.filter((x) => x.m.famille === "style").slice(0, 3);
  return [
    ...(gestes.length
      ? [
          "- MOVES named in this story, and what the body does. Write each one in the clip where the story puts it, in the story's order, done by the person the story names, with the left or the right the story gives. In every clip write the plain word of the strike once (\"kick\", \"punch\", \"elbow strike\", \"knee strike\", \"slap\"…), then in a few words what the body does. A strike lands unless the story says it misses or is stopped. Every strike of the story that lands is filmed, on the part of the body the story gives; the strikes one sentence of the story puts together stay together in one clip, with no limit on their number. This list adds no move: use only what the story asks for.",
          ...gestes.map(ligne),
        ]
      : []),
    ...(combat && groupes(histoire, n).some((g) => g.length > 1)
      ? [
          `- MOVES OF EACH CLIP, in the story's order: ${groupes(histoire, n).map((g, i) => `clip ${i + 1} = ${g.map((x) => `the ${x.nom}`).join(", then ")}`).join("; ")}. A clip with several moves shows ALL of them, one after the other in this order, each one landing with its own short reaction; never fewer, never another strike in their place.`,
        ]
      : combat && repartition(histoire, n).length
      ? [
          `- ONE CLIP PER MOVE, in the story's order: ${repartition(histoire, n).map((x, i) => `clip ${i + 1} = the ${x.nom}`).join(", ")}. Each of these clips shows only its own move, done by the person the story names; never two of these moves in one clip, never another strike in their place.`,
        ]
      : []),
    ...(styles.length
      ? ["- FIGHTING STYLE asked by the story: it shapes the stance and the way to move, and never replaces a move the story names.", ...styles.map(ligne)]
      : []),
  ].join("\n");
}

// Pour le moteur vidéo : un nom technique qu'il ne connaît pas (« teep », « oblique kick ») devient des mots clairs.
// Un nom déjà clair, ou que le studio traite déjà, reste tel quel.
const CLAIRS = new Map(
  MOUVEMENTS.filter((m) => !m.limite).flatMap((m) => (m.clair ? m.noms.filter((n) => !simple(m.clair!).includes(n)).map((n) => [n, m.clair!] as const) : [])),
);
const A_ECLAIRCIR = motif([...CLAIRS.keys()], "(?: strikes?)?", "gi");
// « teep push kick » donnait « push kick with the sole of the foot push kick » : le nom répété juste après est retiré
const REDITES = [...new Set(CLAIRS.values())].map((c) => {
  const m = MOUVEMENTS.find((x) => x.clair === c)!;
  return new RegExp(`(${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\s+${motif(m.noms, "(?: strikes?)?", "").source}`, "gi");
});
export const enMotsClairs = (texte: string) => REDITES.reduce((t, r) => t.replace(r, "$1"), enMotsClairsBrut(texte));
const enMotsClairsBrut = (texte: string) =>
  texte.replace(A_ECLAIRCIR, (m) => {
    const n = simple(m);
    return CLAIRS.get(n) ?? CLAIRS.get(n.replace(/ strikes?$/, "")) ?? m;
  }).replace(/\b(an?) (?=(?:looping|leaping|low|level|straight|short|high|quick|wide|rising|downward|sideways|slanting|backward|open|uppercut|chop|fast|push|side|roundhouse|backhand)\b)/gi, (_, a: string) =>
    a.toLowerCase() === "an" ? (a[0] === "A" ? "A " : "a ") : `${a} `).replace(/\ba (?=(?:open|uppercut)\b)/g, "an ").replace(/\bA (?=(?:open|uppercut)\b)/g, "An ");
