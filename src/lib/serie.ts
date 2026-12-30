// Série : une seule histoire (un prompt) découpée en vidéos qui s'enchaînent. Chaque vidéo part de la dernière image
// de la précédente (prise unique, voir photoDeDepart) ; ici, seul le texte de chaque vidéo est écrit : par l'IA du PC
// (LM Studio, via la passerelle), sinon par un découpage simple de l'histoire. Testable seul
// (tests/serie.test.ts).
import { sangPossible } from "./sang.ts";
import { demandeUnCombat, estCombat, parleDeCombat, sansObjets } from "./combat.ts";
import { consigneMouvements, coupsNommes, ecarts, enMotsClairs, montre, mouvementsDe, nommerLeCoup, repartition } from "./mouvements.ts";

type Env = Record<string, string | undefined>;

// Longueur maximale du texte « Décrivez toute la vidéo » : une longue histoire de plusieurs pages, lue en entier par Qwen
export const HISTOIRE_MAX = 20000;
// Vidéo de gestes longue : découpée en 12 clips au plus (2 min en clips de 10 s)
export const SUITE_MODELE_MAX = 12;

export const CLIPS_SERIE = [3, 6, 12] as const;

// Marque d'une vidéo qui ouvre une nouvelle scène (colonne « intention » du plan) : elle part de sa propre image,
// faite avec les mêmes personnes, et non de la dernière image de la vidéo d'avant
export const NOUVELLE_SCENE = "nouvelle-scene";
// Nom de la photo de l'utilisateur comme référence des personnes, cité dans la description des nouvelles images
export const REF_PERSONNES = "personnes";

// Ajouté à chaque vidéo d'une série : les mêmes personnes et le même lieu que l'image de départ, image nette
export const TENUE_SERIE =
  "Exactly the same people (same faces, same gender, same clothes) and the same place and colours as in the first frame. Same framing as the first frame (bodies visible head to feet stay visible), no zoom. Sharp, clear image, no motion blur.";

// Méthode du genre (genres.ts), passée en texte pour garder ce fichier sans import
// ltx : les vidéos sont faites par LTX-2.3 (image et son) : l'action est écrite à sa manière (voir ECRITURE_LTX)
// combat : faux quand l'histoire n'en parle pas (voir planifier) ; les règles de combat ne sont alors pas données
// photo : ce que montre la photo de départ (decrireApparence), lu par l'IA qui écrit, pour nommer les bonnes personnes
export type Mise = { methode?: string; mouvement?: string; ltx?: boolean; photo?: string; combat?: boolean; gestes?: string; parleSeul?: boolean };

// Prompt court pour LTX-2.3 (essai du 18/12/2026, même photo, même graine) : le long prompt plein de règles (« no zoom,
// no cut, same face… ») donnait des poses figées, des sauts et un gros plan ; un court paragraphe anglais qui raconte
// l'action dans l'ordre donne un mouvement continu et un plan large tenu. Les règles restent ici, pour l'IA qui écrit :
// elles ne partent plus dans le prompt de la vidéo.
const ECRITURE_LTX = [
  "HOW TO WRITE each \"action\" (these rules win over any other rule above):",
  "- 50 to 90 words of plain English in the present tense, events in chronological order. SHORT sentences, one event per sentence, each one starting with the full name of who does it. Never \"he\", \"his opponent\" or \"who\" when two people are visible. Never timecodes, lists or markdown.",
  "- Name each person by side and by ONE main garment (trousers, shorts, dress, shirt; never the shoes) EXACTLY as the photo shows it, the main colour of the cloth first, then its pattern (\"black shorts with orange side stripes\", never \"orange striped shorts\" when the cloth is black). When the user's words give only a part of it (the stripes), write the full garment as the photo shows it (pattern to follow: \"the <man|woman|girl…> on the <left|right>, in <colour> <garment>\"; no side when the person is alone). When the user's text itself describes the clothes or their colour, the user's words win over the description of the photo. Write the name in full at least twice in every clip and the same in every clip.",
  "- The story can be about anything: people, children, animals, a product, a vehicle, food, a landscape. An animal or a thing is named by what it is and its colour. Take everything from THIS photo and THIS story; the examples in these rules are only examples, never copy their words, people, place or moves when the story does not have them.",
  "- The user's text may be a long brief with headings, numbered steps and rules: film ONLY its events, in their order. Rules, descriptions and quality demands are never written as an action. When the text leaves a choice (\"blocks or dodges\"), choose ONE. A vague line (\"they continue exchanging punches\") becomes precise moves.",
  "- First sentence: the opening state, exactly as the previous clip ended (the first clip: as in the photo).",
  "- Not a fight: ONE main action per clip (two small ones at most), continuous from the first to the last sentence, with its natural result: which hand or part moves, what it touches, what changes. Nothing aggressive, nothing the story does not ask for.",
  "- FIGHTS: a clip films ALL the strikes the user's text gives for that moment, however many there are, in the text's order, each one landing with its own short reaction; there is no limit on the number of strikes in a clip. Strikes that one sentence of the text puts together (\"jab, cross, then hook\", a combination, a flurry) stay together in the same clip. Never add a strike the text does not give. A punch that is dodged and a second that lands is written as the one that lands (the missed arm would stay stretched behind the neck and go through the body). Say which arm or leg moves, where it lands, and how the body that is hit reacts: the head snaps to the side, the body bends, the person steps back.",
  "- Arms and legs, any subject: one arm or one leg makes a whole move, the same one from its start to its end. Two people's arms never cross or tangle, unless the story makes them hold each other. Water, dust, smoke or a splash stays low and never hides anyone: everybody in the first image is still clearly seen in the last one.",
  "- FIGHTS, hands: a punch (\"totohondry\", jab, hook, uppercut) is ALWAYS a closed fist, the fingers folded tight, and it is the fist that lands (\"The fist lands on the jaw\"). Never write an open hand, spread fingers, a palm or a push for a punch. Only when the user's text itself says slap, \"tehamaina\", gifle or palm is the hand open.",
  "- FIGHTS, kicks: say once which leg (\"his back leg\"); that same leg leaves the ground, the sole stops flat on the front of the body and pushes the other person one step back, out of reach, then the same leg comes straight down. The body never spins around: a spinning kick or a back kick of the text is written as a strong side kick with the back leg.",
  "- FIGHTS, distance: before the strike the two people are one arm's length apart; if the previous clip ended with the bodies touching, the first sentence makes one of them step back. The fist or foot comes from the front, stops ON the skin and comes straight back the way it came: never past the head, behind the neck, around or through the body.",
  "- FIGHTS: after the contact the arm or leg comes back and one step separates the two bodies. The person who is hit never wipes or touches their own face in that clip, and spits nothing.",
  "- FIGHTS, the most important rule: in EVERY clip one strike LANDS on the body or the face and its effect is seen (\"the fist lands on the jaw\", \"the head whips back\", \"the man stumbles two steps back\"). When a strike of the text is blocked or dodged, leave it out and write the counter-attack that LANDS. A fight where everything is blocked or dodged looks like two people posing. The attacker changes from clip to clip. Only if the user's text says that nobody is hit, or that a given strike is blocked and nothing follows, do you obey the text instead.",
  "- FIGHTS: a step of the story with no strike that lands (a leg coming down, a step back, a guard, a block, a dodge, a recovery) is NEVER a clip of its own: it is the first sentence of the clip where the next strike lands. This is true for the very first clip too. Only the last clip may show the end of the fight without a strike.",
  "- FIGHTS: except in the last clip, the last event keeps the fight alive: the two fighters are turned to each other, eyes on each other, one of them already moving in for the next strike. They never stop, never walk away, never turn to the camera.",
  "- Every clip is different: never the same strike by the same person on the same place as in an earlier clip. When you choose the number of clips, stop when the story is told: 4 to 6 clips for a fight, unless the text holds more distinct strikes. The last clip ALWAYS shows the ending the text gives (who wins, who falls or kneels, how it stops): leave out a middle strike rather than the ending. When the text gives no ending, do not invent a winner: the last clip is one more exchange with a strike that lands, and both stay on their feet.",
  "- FIGHTS: each clip is filmed over ten seconds and played fast, so the bodies move from the first to the last sentence: attack, contact, reaction, step. Never a pose: never \"holds\", \"maintains\", \"remains\", \"stays in position\", \"faces\", \"gripping each other\", \"reset their stances\", \"muscles tense\"; never words that stop the picture: \"freezes\", \"frozen\", \"suspended in the air\", \"slow motion\". After a hit the arm or the leg comes back at once.",
  "- FIGHTS, first clip: if the photo already shows a kick or a punch in the air, do not write it again: the first sentence finishes it (it passes, the leg comes down), and the other one strikes back at once.",
  "- Fights are FAST: \"at full speed\", \"instantly\", \"snaps\", \"whips back\". Never slow, never slow motion.",
  "- FIGHTS, order inside the strike: the fist or foot moves, it lands, THEN the body reacts. Never describe the reaction or the wound before the contact.",
  "- Blood, only in a fight and only if the user's text does not refuse it: never in the sentence of the strike, never \"spray\" or \"splatter\" (the model would show it before the hit). One short separate sentence after the reaction, naming the exact place: \"After the hit, a little blood appears under the nose of the man on the left, on his upper lip.\" A strike that is blocked or dodged leaves no blood. Blood behaves as in real life: only from the place that was hit, only a small red stain ON the skin just below it (nose to upper lip, lip to chin, eyebrow to cheek), never a line, a thread or a drop in the air. A hit on the chest, ribs, stomach, arm or leg draws no blood at all. Never blood that flies, spurts, is spat, hangs in the air, covers the body or colours the water.",
  "- More moves in the user's text than the clips can hold: keep the most important ones in order and leave out the others. When you choose the number of clips, give each exchange or main action its own clip.",
  "- FIGHTS: both people stay on their own side and stay standing, unless the user's text makes one fall; a fall is the only event of its clip.",
  "- The last move leads into the next clip: the next clip starts from that exact position and goes on.",
  "- FIGHTS: one short detail of the surroundings reacting (whatever THIS place really has: cloth, hair, leaves, dust, steam, water, light).",
  "- Not a fight: the whole picture lives with the action, not only the main subject. One short sentence says what the action itself sets in motion where it touches (the ground, water, cloth, hair, an object, the turning wheels of a vehicle). One more short sentence says what keeps moving around it during the whole clip: the other people or animals of the photo each go on with a small activity of their own, said with a verb of movement (never \"stand\", \"stand nearby\", \"watch\", \"stay\"); the leaves, the water, the smoke or the traffic move. Only what THIS photo really shows, never a new thing or person. The place stays the one of the photo: never write that the subject passes other trees, houses or streets, unless the user's text asks to go there.",
  "- Not a fight: every move is possible in real life, cause first, then its effect: a hand closes on the thing before it lifts it, feet push on the ground, a vehicle rolls because its wheels turn, a heavy thing moves slowly, a light one quickly.",
  "- Last sentence, the camera, always calm. A fight or big movements: \"The camera stays wide and still, showing both full bodies.\" Anything else: \"The camera stays still.\", keeping the framing of the photo, unless the user's text asks for a camera move",
  "- Say only what IS seen. Never write what must not happen (no \"no zoom\", \"no cut\", \"same face\", \"not blurry\"), no quality words (cinematic, realistic, 4K), no copy of the user's instructions about quality or rules.",
].join("\n");
// Hors combat : les règles de combat ne partent pas, l'IA les appliquait à une nageuse ou à un chat
const ECRITURE_LTX_CALME = ECRITURE_LTX.split("\n")
  .filter((l) => !/^- (?:FIGHTS|Fights are FAST|Blood)/.test(l))
  .map((l) =>
    l.startsWith("- Every clip is different")
      ? "- Every clip is different: never the same action twice. When you choose the number of clips, stop when the story is told. The last clip ALWAYS shows the ending the text gives; when the text gives none, do not invent one."
      : l.replace("- Not a fight: ", "- ").replace("Never \"he\", \"his opponent\" or \"who\"", "Never \"he\", \"she\" or \"who\"").replace("A fight or big movements", "Big movements").replace("showing both full bodies", "showing the whole bodies"),
  )
  .concat("- Something or someone that travels (a vehicle, a runner, an animal, a boat): say from which side of the picture to which side, or towards what, how fast (it goes the way its front or face points in the photo), and that it is STILL moving in the last sentence, unless the user's text makes it stop. Even in the last clip nothing freezes into a final pose: the last image is still alive.")
  .concat("- Real time: everyone and everything moves at the speed of real life, like people filmed with a phone. A run is quick, a jump lasts less than a second, a step takes half a second, a hand takes an object at once. Never \"slowly\", \"gradually\" or \"slow motion\" unless the user's text asks for it.")
  .concat("- Nobody hits, pushes or hurts anyone. Never write that the place, the background or a person \"remains static\", \"stays still\" or \"does not move\".")
  .join("\n");

// Le malgache est mal compris par l'IA texte : les mots d'action courants, traduits d'avance
export const LEXIQUE_MALGACHE =
  "Malagasy words, translate exactly: havia / ankavia = left, havanana / ankavanana = right, lehilahy = man, vehivavy = woman, fasika = sand, vato = stone, zaza = child, mpiady = fighter, miady = fight, mandaka / daka = kick, misakana = block, mamely = hit, strike, totohondry = punch (closed fist), tehamaina = slap, takolaka = cheek, saoka = chin, orona = nose, vava = mouth, maso = eye, handrina = forehead, tenda = throat, hatoka = nape, tehezana = ribs, fe = thigh, kiho = elbow, mamaly = strike back, answer, mihemotra = step back, mandroso = step forward, mitsambikina = jump, mihazakazaka = run, mandeha = go, move (a person walks, a vehicle drives), mijoro = stand, mipetraka = sit, mianjera / lavo = fall, mitsangana = stand up, misintona = pull, manosika = push, mihodina = turn around, mitazona = hold, misambotra = grab, miala = dodge, move away, manenjika = chase, mandihy = dance, mihira = sing, miteny / miresaka = speak, mitomany = cry, mihomehy = laugh, mitsiky = smile, tezitra = angry, malahelo = sad, tanana = hand, arm, tongotra = leg, foot, ongotra = leg, foot, loha = head, tarehy = face, tratra = chest, kibo = belly, lamosina = back, soroka = shoulder, lohalika = knee, rano = water, rà = blood, rivotra = wind, vato = stone, miparitaka = splash, spread, haingana = fast, miadana = slowly, mafy / mahery = hard, strong, avy eo = then, sady = while, ary = and, fa = but, samy = both, mifanatrika = face each other, mamboatra / manamboatra = repair, make, hoho = nail, maka = take, pick up, mametraka = put down, put in, manainga = lift, manome = give, mandray = receive, take, mitondra = carry (a vehicle: drive), manokatra = open, manidy = close, mandraraka = pour, misotro = drink, mihinana = eat, mahandro = cook, manasa = wash, mamafa = wipe, sweep, manoratra = write, mamaky = read, mamihina = hug, manoroka = kiss, milomano = swim, manidina = fly, matory = sleep, miasa = work, milalao = play, mivarotra = sell, mividy = buy, fiara / tomobila = car, vehicle (the one in the photo), kamiao = truck, moto = motorbike, bisikileta = bicycle, sambo / lakana = boat, lalana = road, tsena = market, trano = house, lakozia = kitchen, varavarana = door, latabatra = table, seza = chair, harona = basket, kitapo = bag, vilany = pot, lovia = plate, vera = glass, sotro = spoon, antsy = knife, boky = book, finday = phone, baolina = ball, voasary = orange (the fruit), paoma = apple, akondro = banana, voankazo = fruit, vary = rice, mofo = bread, hena = meat, sakafo = food, alika = dog, saka = cat, omby = zebu, cow, akoho = chicken, vorona = bird, soavaly = horse, trondro = fish, hazo = tree, ravina = leaf, voninkazo = flower, vovoka = dust, afo = fire, setroka = smoke, orana = rain, ranomasina = sea, tendrombohitra = mountain, mena = red, manga = blue (as a fruit: mango), maitso = green, mavo = yellow, fotsy = white, mainty = black. The thing named in the text stays that thing, even if the photo shows others next to it.";

// Une vidéo de la création : ce qui se passe (anglais, pour le modèle vidéo) et ce qui y est dit, par qui
// qui : homme ou femme (pour la voix) ; nom : la personne qui parle, toujours le même d'une vidéo à l'autre (une voix
// par personne) ; cote : où elle est dans l'image quand d'autres personnes y sont aussi (sa bouche seule bouge)
export type Parole = { qui: "homme" | "femme"; texte: string; nom?: string; cote?: "gauche" | "droite" };
// lieu : seulement quand le texte demande une nouvelle scène (autre lieu ou autre moment) ; la vidéo commence alors
// par une coupe, sur une nouvelle image faite avec les mêmes personnes (voir lancerSerieRapide)
// tenue : seulement quand le texte demande d'autres vêtements ; sinon les vêtements de la photo restent
export type PlanCree = { action: string; paroles: Parole[]; lieu?: string; tenue?: string };
// Nombre de vidéos : imposé, ou « auto » (l'IA le choisit d'après l'histoire et les paroles)
export type Longueur = number | "auto";
export const MOTS_PAR_SECONDE = 2.2;

// Consigne donnée à l'IA texte, « réalisateur » : à partir d'un seul prompt, les vidéos qui s'enchaînent (chacune
// commence exactement où la précédente s'arrête, rien ne se répète) et, pour chacune, les paroles et qui les dit.
export function consigneSerie(n: Longueur, secondes: number, suiteDe: string[] = [], mise: Mise = {}): { systeme: string; demande: string } {
  const actions = secondes >= 8 ? "2 or 3 short actions" : "1 or 2 short actions";
  const mots = Math.floor(secondes * MOTS_PAR_SECONDE);
  const combien =
    n === "auto"
      ? `Choose the number of clips yourself (1 to 12): enough to tell the whole story and say every line, no more.`
      : `Split the story into exactly ${n} clip${n > 1 ? "s" : ""}.`;
  const systeme = [
    `You are the director of a short video made with an image-to-video model (${mise.ltx ? "LTX-2.3, which also makes the sound" : "Wan"}): a film, an advert, a music clip, a vlog, anything the user's text asks for. The user's text is the only order: follow it exactly. The video is a sequence of clips, one single continuous shot per clip, starting from the user's photo.`,
    "People: exactly the people of the photo and of the text — one person alone, two, or a whole group. Never add or remove anyone the text does not bring in or send away.",
    `Each clip lasts ${secondes} seconds and starts EXACTLY on the last frame of the previous clip, unless it opens a new scene (see "scene" below).`,
    combien,
    mise.ltx
      ? `For each clip give: "action", the English prompt of that clip written as below; and "lines", what is said aloud during that clip.`
      : `For each clip give: "action", one English prompt (40 to 80 words) describing only what happens during that clip (${actions}, in order, with concrete body movements, facial expressions and camera movement); and "lines", what is said aloud during that clip.`,
    ...(mise.methode ? [mise.methode] : []),
    ...(mise.ltx ? [mise.combat === false ? ECRITURE_LTX_CALME : ECRITURE_LTX] : []),
    ...(mise.gestes ? [mise.gestes] : []),
    "Lines:",
    "- Only what the user asks to be SAID (quoted text, or after \"says\", \"miteny\", \"dit\", \"manao hoe\"…). Never invent dialogue. No lines → empty list.",
    "- Each line: {\"speaker\": who says it, a short name kept the same in every clip (their name if the text gives one, else \"the old man\", \"the girl\", \"man 2\"…), \"gender\": \"man\" or \"woman\", \"position\": \"left\", \"right\" or \"alone\" (where that person stands in the image; \"alone\" when nobody else is visible), \"text\": the exact words in their ORIGINAL language (Malagasy stays Malagasy, never translate, never correct)}.",
    "- At most two different people speak in one clip: when more people talk, give the next ones their own clips.",
    ...(mise.parleSeul
      ? ["- A clip with lines is a closer shot of the ONE person who speaks, alone in the picture: one speaker per clip, and no walking, taking, giving or other event of the story in it. Every event of the story happens in the clips WITHOUT lines, which show everybody and go on exactly from the previous clip without lines.",
         // L'action finie, LTX en inventait une autre jusqu'à la fin : celui qui a donné l'objet partait vers la caméra (30/12/2026)
         "- The last sentence of a clip without lines tells what each person does until its end, at the place where they are now: who holds the object, who looks at whom. Nobody walks away or begins another gesture unless the story says so."]
      : []),
    `- At most ${mots} words of lines per clip (${secondes} s). Longer speech goes on to the next clips, cut between sentences.`,
    "- When someone speaks, the action says it: \"the woman speaks to the man, ...\" while the rest of the movement goes on.",
    "Actions:",
    "- Never repeat an action of a previous clip: each clip continues the story from where the previous one stopped.",
    "- The last movement of a clip may still be in progress when the clip ends; the next clip begins by finishing it.",
    "- The people and the place already exist in the first frame: never invent clothes, hair, colours, time of day or setting details. Call them simply \"the man\", \"the woman\", \"the boy\"…, the same way in every clip.",
    "- Same place and light by default. A short move (a few steps, into the next room) happens by walking or by the camera following, never a cut.",
    "Scenes:",
    "- Only when the user's text clearly sends the story to ANOTHER place or ANOTHER moment (\"then at home\", \"the next day\", \"later at the market\", \"avy eo tany an-trano\", \"ny ampitson'iny\", \"puis au bureau\", \"cut to\"…), the FIRST clip of that new part gets \"scene\": one English sentence describing its opening image — the place, the light, the time of day, where each person stands and what they are doing at the first instant (whole bodies visible). The studio makes that image with the same people, and the clip starts there with a cut; the clips after it continue from it.",
    "- Clothes: the people keep the clothes of the photo for the whole video. Only when the user's text asks for other clothes (\"now in a wedding dress\", \"miakanjo lamba mena\", \"en costume\"…), the first clip where they wear them gets \"scene\" (same place if the place does not change) AND \"outfit\": one English sentence describing exactly the new clothes of each person.",
    "- Never add a \"scene\" or an \"outfit\" the user did not ask for: nothing in the text changes the place, the moment or the clothes = no scene at all, everything stays as in the photo. Never on the first clip.",
    `- ${LEXIQUE_MALGACHE}`,
    "- Malagasy places, translate exactly: riandrano = waterfall, ranomasina = sea, renirano / ony = river, farihy = lake, ala = forest, tendrombohitra = mountain, tanimbary = rice field, tanàna = town or village, tsena = market, trano = house, lalana = road, fasika / morontsiraka = beach.",
    "- The story may be written in Malagasy or French: translate the actions faithfully. Keep its tone: a fight stays a real fight (attacks, kicks, blocks, falls), an advert stays bright and appealing, a sad scene stays sad.",
    "- No new person appears suddenly: they enter the frame. Every person stays fully visible in the frame during the whole clip (never leaves it, never hidden).",
    mise.ltx ? "- Clear movements that the eye can follow; calm scenes keep a natural pace. Never orbit, swing or spin around the people." : "- Moderate, readable pace: clear movements that a camera can follow, no frantic flurries. Camera steady or moving slowly (slow pan, gentle sideways tracking); never orbit, swing or spin around the people.",
    "- Keep the SAME FRAMING as the first frame in every clip (whole bodies visible from head to feet when they are in the first frame). Never zoom in, never push in, never a close-up, never let the people walk closer to the camera (otherwise their clothes and bodies get reinvented).",
    "- Faces stay visible: nobody turns their back for long, lies face down or hides behind the other one; a fall ends with the person getting up or sitting, face visible.",
    "- No text, no subtitles, no scene numbers inside the actions.",
    'Answer ONLY with a JSON array, one object per clip, nothing else: [{"action": "...", "lines": [{"speaker": "woman", "text": "..."}]}] (add "scene": "..." only on a clip that opens a new scene, and "outfit": "..." only when the text changes the clothes).',
  ].join("\n");
  const avant = suiteDe.length
    ? `Previous episode (already filmed; the first new clip starts on its last frame):\n${suiteDe.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n\n`
    : "";
  const photo = mise.photo ? `The photo (first frame of the first clip): ${mise.photo}\n\n` : "";
  return { systeme, demande: `${photo}${avant}Story to film${suiteDe.length ? " (next episode)" : ""}:\n` };
}

const genre = (x: unknown): Parole["qui"] =>
  /^(woman|femme|vehivavy|girl|she|f)/i.test(String(x ?? "").trim()) ? "femme" : "homme";

// Réponse de l'IA → les vidéos (null si elle n'est pas utilisable). n : nombre imposé, ou « auto »
export function partiesDeReponse(reponse: string, n: Longueur): PlanCree[] | null {
  const debut = reponse.indexOf("[");
  const fin = reponse.lastIndexOf("]");
  if (debut < 0 || fin <= debut) return null;
  try {
    const liste = JSON.parse(reponse.slice(debut, fin + 1));
    if (!Array.isArray(liste)) return null;
    const plans = liste
      .map((x): PlanCree => {
        if (typeof x === "string") return { action: x, paroles: [] };
        const o = (x ?? {}) as { action?: unknown; prompt?: unknown; lines?: unknown; scene?: unknown; outfit?: unknown };
        const action = String(o.action ?? o.prompt ?? Object.values(o).find((v) => typeof v === "string") ?? "");
        const paroles = (Array.isArray(o.lines) ? o.lines : [])
          .map((l: { speaker?: unknown; gender?: unknown; position?: unknown; text?: unknown }): Parole => {
            const nom = String(l?.speaker ?? "").trim().toLowerCase().slice(0, 60);
            const pos = String(l?.position ?? "").toLowerCase();
            return {
              qui: genre(l?.gender ?? l?.speaker),
              texte: String(l?.text ?? "").trim(),
              ...(nom ? { nom } : {}),
              ...(pos.startsWith("left") || pos.startsWith("gauche") ? { cote: "gauche" as const } : {}),
              ...(pos.startsWith("right") || pos.startsWith("droite") ? { cote: "droite" as const } : {}),
            };
          })
          .filter((l: Parole) => l.texte);
        const lieu = typeof o.scene === "string" ? o.scene.replace(/\s+/g, " ").trim().slice(0, 500) : "";
        const tenue = typeof o.outfit === "string" ? o.outfit.replace(/\s+/g, " ").trim().slice(0, 400) : "";
        return { action, paroles, ...(lieu ? { lieu } : {}), ...(lieu && tenue ? { tenue } : {}) };
      })
      .map((p) => ({ ...p, action: p.action.replace(/\s+/g, " ").trim() }))
      .filter((p) => p.action)
      // Jamais de nouvelle scène sur la première vidéo : elle part de la photo de l'utilisateur
      .map((p, i) => (i === 0 && p.lieu ? { action: p.action, paroles: p.paroles } : p));
    if (n === "auto") return plans.length ? plans.slice(0, 12) : null;
    if (plans.length < n) return null;
    return plans.slice(0, n);
  } catch {
    return null;
  }
}

// Paroles écrites dans le prompt (« … » ou "…"), avec qui les dit (le dernier homme / la dernière femme nommés avant)
export function parolesDuTexte(texte: string): { reste: string; paroles: Parole[] } {
  const paroles: Parole[] = [];
  let qui: Parole["qui"] = "homme";
  const motif = /(«[^»]+»|"[^"]+"|“[^”]+”)/g;
  let dernier = 0;
  let m: RegExpExecArray | null;
  while ((m = motif.exec(texte))) {
    const avant = texte.slice(dernier, m.index).toLowerCase();
    const f = Math.max(...["vehivavy", "femme", "woman", "she ", "elle "].map((x) => avant.lastIndexOf(x)));
    const h = Math.max(...["lehilahy", "homme", "man ", " he ", " il "].map((x) => avant.lastIndexOf(x)));
    if (f >= 0 || h >= 0) qui = f > h ? "femme" : "homme";
    paroles.push({ qui, texte: m[1].slice(1, -1).trim() });
    dernier = m.index + m[1].length;
  }
  return { reste: texte.replace(motif, " ").replace(/\s+/g, " ").trim(), paroles };
}

// Sans IA texte (occupée par une vidéo, ou réponse inutilisable) : les phrases de l'histoire réparties dans l'ordre
// sur les n vidéos ; une vidéo sans phrase à elle continue le mouvement de la précédente.
export function decouperHistoire(histoire: string, n: number): string[] {
  const phrases = histoire
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (phrases.length === 0) return [];
  const indice = (i: number) => Math.floor((i * phrases.length) / n);
  return Array.from({ length: n }, (_, i) => {
    const debut = indice(i);
    if (i > 0 && indice(i - 1) === debut) return `The action continues smoothly, without a cut: ${phrases[debut]}`;
    return phrases.slice(debut, Math.max(debut + 1, indice(i + 1))).join(" ");
  });
}

// Texte demandé à l'IA du PC par la passerelle (null si elle ne peut pas répondre maintenant)
export async function texteLocal(systeme: string, demande: string, env: Env = process.env, imageUrl?: string): Promise<string | null> {
  const url = env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  const jeton = env.GPU_LOCAL_TOKEN;
  if (!url || !jeton) return null;
  // Carte prise par une vidéo : la passerelle garde la demande 80 s (elle passe avant la vidéo suivante), puis répond
  // 503 ; on redemande, 9 min au plus (un combat x3 prend 6 à 8 min, puis le texte passe avant la suite) : sans le texte de
  // Qwen, l'histoire serait juste coupée en phrases. Le tunnel Cloudflare coupe toute réponse au-delà de 100 s.
  for (let essai = 0; essai < 7; essai++) {
    try {
      const r = await fetch(`${url}/texte`, {
        method: "POST",
        headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
        // Histoire longue (jusqu'à HISTOIRE_MAX) + méthode du genre : tout est lu par Qwen (contexte de 64k jetons)
        body: JSON.stringify({ systeme, demande, max_tokens: 16000, limite: 60000, delai: 900, attendre: true, ...(imageUrl ? { image_url: imageUrl } : {}) }),
        signal: AbortSignal.timeout(590_000),
      });
      if (r.ok) return ((await r.json()) as { texte?: string }).texte ?? null;
      const motif = await r.text();
      // Qwen retiré de la carte ou en train d'y revenir à cet instant (« HTTP Error 400 » ou « 500 », 18/12/2026) : on
      // redemande après quelques secondes
      const instant = /IA texte indisponible : HTTP Error (?:400|500)/.test(motif);
      if (instant) await new Promise((ok) => setTimeout(ok, 8000));
      // Coupure du tunnel (502, 504, 52x) : la passerelle garde le texte en préparation, la même demande le retrouve
      const coupure = [502, 504, 520, 521, 522, 523, 524, 530].includes(r.status) && !motif.includes("photo illisible");
      if (coupure) await new Promise((ok) => setTimeout(ok, 5000));
      const occupe = instant || coupure || (r.status === 503 && motif.includes("en pause"));
      if (!occupe) return null;
    } catch {
      return null;
    }
  }
  return null;
}

// Fiche de la photo (Qwen la regarde) : vêtements de chacun de la tête aux pieds, coiffure, et le lieu. Ajoutée à
// chaque vidéo LTX : sans elle, une vidéo qui part d'une image cadrée à la taille réinvente le bas (short devenu
// pantalon, essai du 15/12/2026) et le décor.
export async function decrireApparence(imageUrl: string, env: Env = process.env, avecLieu = true): Promise<string | null> {
  const r = await texteLocal(
    "You describe a photo for a video model. Plain English, no lists, no other text.",
    `Describe exactly what each person wears, from head to feet (colours, the main colour of the cloth first, then the colour and place of any stripes or print; type of garment, length: shorts or long trousers, shoes, accessories), and their hair, in one short sentence per person. If the photo has an animal, a vehicle, a product or another main thing, one short sentence for each: what it is, its colour, where it is and which way it faces. Never say that something is absent.${avecLieu ? " Then one short sentence describing the place." : " Do not describe the place or the background."}`,
    env,
    imageUrl,
  );
  const t = r?.replace(/\s+/g, " ").trim();
  return t && t.length > 20 ? t.slice(0, 900) : null;
}

// LTX : ce qui se perd d'un clip à l'autre (chaussures, bijoux, marque d'un produit, collier d'un animal…), en
// une phrase courte tirée de la photo, quel que soit le sujet. Le reste est tenu par la photo rappelée (photoDesPersonnes).
export const DETAILS_MAX = 260;
export async function decrireDetails(imageUrl: string, env: Env = process.env): Promise<string | null> {
  const demander = () => texteLocal(
    "You look at a photo and list the small details a video model tends to lose. Plain English, one sentence, no other text.",
    "In ONE sentence of at most 35 words, say what each main subject (person, animal, product, vehicle…) keeps on: for a person the footwear (or barefoot), then headwear, glasses, jewellery, badges or medals; for anything else its colour and distinctive marks. Name each subject by its side (\"the woman on the left\") when there are several. Only what IS there and clearly visible: never guess, never write that something is absent, hidden or not visible, just leave it out. No pose and no gesture (nothing about fists, arms, hands or standing), nothing held in the hands, no injury, no place, no face, no skin. If there is nothing to say, answer NONE.",
    env,
    imageUrl,
  );
  return phraseDetails(await demander()) ?? phraseDetails(await demander());
}

// Réponse de l'IA ramenée à une phrase utilisable, ou rien
export function phraseDetails(r: string | null | undefined): string | null {
  const t = r?.replace(/[*"]/g, "").replace(/\s+/g, " ").trim() ?? "";
  if (t.length < 12 || /^none\b/i.test(t)) return null;
  const phrase = (t.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? t).trim();
  if (phrase.length > DETAILS_MAX) return null;
  // Une absence (« no footwear visible ») ferait enlever les chaussures ; une pose figerait le mouvement ;
  // un objet tenu ou une blessure sont souvent inventés (« holds a small brown object ») et reviendraient partout : mieux vaut rien
  if (/\b(?:no|not|nothing|none|without|visible|hidden|fists?|raised|seated|sits?|sitting|stands?|standing|holds?|holding|carr(?:y|ies|ying)|objects?|something|cuts?|wounds?|blood|bruises?)\b/i.test(phrase)) return null;
  return /[.!?]$/.test(phrase) ? phrase : `${phrase}.`;
}

// La phrase des détails se place avant celle de la caméra, qui reste la dernière
export function ajouterDetails(action: string, details: string): string {
  const phrases = action.trim().split(/(?<=[.!?])\s+/);
  const camera = phrases.length > 1 && /\bcamera\b/i.test(phrases[phrases.length - 1]) ? phrases.pop() : undefined;
  return [...phrases, details, camera].filter(Boolean).join(" ");
}

// Photo du lieu donnée à part (Création rapide) : une ou deux phrases sur le décor, pour qu'il reste le même
export async function decrireLieu(imageUrl: string, env: Env = process.env): Promise<string | null> {
  const r = await texteLocal(
    "You describe a photo for a video model. Plain English, no lists, no other text.",
    "Describe this place in two short sentences: what kind of place it is, the main furniture and objects, the colours and the light.",
    env,
    imageUrl,
  );
  const t = r?.replace(/\s+/g, " ").trim();
  return t && t.length > 20 ? t.slice(0, 500) : null;
}

// Les vidéos de la création (actions et paroles), et si l'IA du PC les a écrites. Sans elle : les phrases réparties
// dans l'ordre, et les paroles entre guillemets posées sur les vidéos dans l'ordre aussi.
// Coups portés dans une action : au-delà de deux en 5 s, LTX les mélange (film du 18/12/2026 : 4 à 6 par vidéo)
const COUPS = /\b(?:kick(?:s|ing)?|punch(?:es|ing)?|hooks?|uppercuts?|jabs?|elbows? strikes?|knee strikes?|(?:palm|hand|forearm) strikes?|backfists?|hammer fists?|headbutts?|slaps?|blows?)\b/gi;
export const COUPS_MAX = 2;
// Plus de coups par vidéo quand l'histoire elle-même les met ensemble (une phrase « jab, cross, hook ») ou en donne plus
// que de vidéos (21/12/2026 : « tsy tokony ho voafetra »). Sinon la limite d'avant reste : elle évitait les mélanges.
export function coupsMaxPour(histoire: string, n: Longueur): number {
  const phrases = histoire.split(/(?<=[.!?\n])\s*/).filter((p) => p.trim());
  const ensemble = Math.max(0, ...phrases.map((p) => Math.max(coupsDe(p), coupsNommes(p).length)));
  const total = Math.max(coupsDe(histoire), coupsNommes(histoire).length);
  return Math.max(COUPS_MAX, ensemble, n === "auto" ? 0 : Math.ceil(total / n));
}
export function coupsDe(texte: string): number {
  const action = sansObjets(texte);
  // Sortes de coups différentes : « throws a kick. The kick lands » n'en fait qu'un ; « two punches » en fait deux
  const sortes = new Set((action.match(COUPS) ?? []).map((c) => c.toLowerCase().replace(/(?:es|s|ing)$/, "")));
  const rafales = action.match(/\b(?:two|double|three|several|rapid)\s+(?:\w+[\s-]+){0,2}(?:kicks?|punch(?:es)?|hooks|blows|strikes)\b/gi)?.length ?? 0;
  return sortes.size + rafales;
}

// Seconde lecture : Qwen compare chaque vidéo à l'histoire (qui fait quoi à qui, gauche / droite, homme / femme, ordre)
// et ne rend que les vidéos à corriger. Une vidéo fausse coûte jusqu'à 17 min de carte.
const RELECTURE = [
  "You check the prompts of a video against the user's story, before filming. The story may be in Malagasy, French or English. The story is always right.",
  LEXIQUE_MALGACHE,
  "Answer with ONLY one JSON object with these keys, in this order:",
  "1. \"story\": every move of the story, translated literally, one string each: \"WHO (left/right, man/woman/child) - does WHAT - to WHOM - lands, blocked or dodged - who falls or steps back\". In Malagasy the verb comes first and the one who acts comes after it: \"Mandaka ny lehilahy ankavanana\" = the man on the RIGHT kicks.",
  "2. \"clips\": the moves written in the clips, in the same form, read literally and without looking at the story.",
  "3. \"compare\": for each move of the story, one string: \"same\" or exactly what differs (who acts, side, man/woman, lands or blocked, who falls).",
  "4. \"fix\": one item per wrong clip, {\"clip\": number, \"action\": \"the whole corrected prompt\"}; [] if every clip is right. Every difference found in \"compare\" that makes a clip wrong must be fixed here. In \"action\", change only what is wrong and keep every other word, the length and the style, in English. When the one who acts changes, the one who is hit and reacts changes too; a blocked or dodged strike hurts nobody.",
  "A clip is wrong ONLY if it contradicts the story: the wrong person acts, is hit or falls; left and right swapped; man and woman or adult and child swapped; a different move (a kick instead of a punch); a hit that the story says is blocked or dodged, or the reverse; events in the wrong order; a garment that contradicts the photo.",
  "NOT wrong: extra details of movement, setting, reaction or camera; a story spread over several clips; small moves left out because a clip is short; wording and style. Never correct those.",
].join("\n");

// Corrections de la relecture → les vidéos. Une correction douteuse (numéro inconnu, texte tronqué ou gonflé, plus de
// coups qu'avant) est ignorée : la vidéo garde son premier texte. Paroles, lieux et tenues ne changent jamais.
const VAGUE = /\b(?:blocks or dodges|dodges or blocks|continues? (?:exchanging|fighting|to fight|to exchange)|keep (?:exchanging|fighting)|alternating between)\b/i;
export function appliquerRelecture(plans: PlanCree[], reponse: string): { plans: PlanCree[]; corrigees: number[] } {
  const corrigees: number[] = [];
  const sortie = [...plans];
  try {
    const lu = JSON.parse(reponse.slice(reponse.indexOf("{"), reponse.lastIndexOf("}") + 1)) as { fix?: unknown };
    const liste = lu.fix;
    for (const x of Array.isArray(liste) ? (liste as { clip?: unknown; action?: unknown }[]) : []) {
      const i = Number(x?.clip) - 1;
      const avant = plans[i];
      const action = typeof x?.action === "string" ? x.action.replace(/\s+/g, " ").trim() : "";
      if (!avant || !action || action === avant.action) continue;
      if (action.length < avant.action.length * 0.5 || action.length > avant.action.length * 1.6 + 100) continue;
      if (coupsDe(action) > Math.max(COUPS_MAX, coupsDe(avant.action))) continue;
      // Une phrase vague de l'histoire recopiée à la place d'un geste précis : plus personne n'est touché
      if (combatMou(action) && !combatMou(avant.action) && !/\b(?:blocks?|dodges?|ducks?|catches|avoids?)\b/i.test(action)) continue;
      if (porte(avant) && !TOUCHE.test(action)) continue;
      if (VAGUE.test(action) && !VAGUE.test(avant.action)) continue;
      sortie[i] = { ...avant, action };
      if (!corrigees.includes(i + 1)) corrigees.push(i + 1);
    }
  } catch {
    return { plans, corrigees: [] };
  }
  return { plans: sortie, corrigees };
}

export async function relire(histoire: string, plans: PlanCree[], suiteDe: string[] = [], env: Env = process.env, photo?: string, gestes = "") {
  const reponse = await texteLocal(
    gestes ? `${RELECTURE}\n${gestes}` : RELECTURE,
    [
      photo ? `The photo (first frame of the first clip): ${photo}` : "",
      suiteDe.length ? `Previous episode, already filmed:\n${suiteDe.map((p, i) => `${i + 1}. ${p}`).join("\n")}` : "",
      `Story:\n${histoire}`,
      `Clips to check:\n${plans.map((p, i) => `${i + 1}. ${p.action}`).join("\n")}`,
    ].filter(Boolean).join("\n\n"),
    env,
  );
  return reponse ? appliquerRelecture(plans, reponse) : { plans, corrigees: [] as number[] };
}

// Trois personnes ou plus : les vidéos qui parlent ne montrent que celle qui parle, il en reste moins pour l'action. Film d'essai
// du 30/12/2026 : le panier donné n'était dans aucune vidéo, et deux vidéos de sourires finissaient le film.
export const consigneEvenements = (histoire: string, plans: PlanCree[]) =>
  `Story:\n${histoire}\n\nClips:\n${plans.map((p, i) => `${i + 1}. ${p.paroles.length ? "[only the face of the speaker, no event is seen]" : p.action}`).join("\n")}\n\nList every physical event of the story, in order: someone goes somewhere, takes a thing, gives it to someone, sits, opens, leaves… (not the words said, not smiling, standing or looking). For each, the number of the clip that really shows it happening, or 0 when no clip shows it. An object seen later in the hands of someone else does not show that it was given. Answer with ONLY this JSON: [{"event": "who does what, in English", "clip": 0}]`;
export function evenementsManquants(reponse: string | null): string[] {
  return [...(reponse ?? "").matchAll(/\{[^{}]*"event"\s*:\s*"([^"]+)"[^{}]*"clip"\s*:\s*"?(\d+)[^{}]*\}/g)].flatMap((m) => (Number(m[2]) ? [] : [m[1].trim()]));
}

// Combat pour LTX : une vidéo où rien ne touche, ou qui tient la pose, sort figée (film du 18/12/2026 : 5 coups, tous
// bloqués ou esquivés, personne de touché)
const TOUCHE = /\b(?:lands?|hits?|slams?|connects?|crash(?:es)?|smash(?:es)?|drives? into|strikes? (?:the|his|her) (?:\w+ )?(?:man|woman|jaw|face|cheek|cheekbone|chin|nose|temple|chest|sternum|torso|ribs|stomach|belly|midsection|shoulder|head|thigh|leg|knee|body|side))\b/i;
const REACTION = /\b(?:whips?|snaps? (?:back|to)|stumbles?|staggers?|bends?|doubles? over|falls?|drops?|reels?|recoils?|knocked|thrown|folds?|collapses?|jerks?|lurch(?:es)?|buckles?)\b/i;
const POSE = /\b(?:holds? (?:his|her|their|the) (?:\w+ )?(?:position|stance|pose|ground)s?|maintains?|remains? standing|(?:holding|maintaining) (?:his|her|their) (?:\w+ )?(?:stance|guard|position)|ready to counter|prepares? for another|muscles tense|resets? their|gripping each other)\b/i;
export function combatMou(action: string): boolean {
  if (coupsDe(action) === 0) return false;
  return !TOUCHE.test(action) || !REACTION.test(action) || POSE.test(action) || VAGUE.test(action);
}

// Un combat : au moins la moitié des vidéos portent un coup
// « drives an elbow strike into the face » touche aussi : sans cela ce coup était fondu dans la vidéo suivante (19/12/2026)
const DANS_LE_CORPS = /\b(?:drives?|throws?|slams?|smash(?:es)?|sinks?|buries|delivers?|thrusts?|snaps?)\b[^.!?]*\b(?:into|against|onto|to)\s+(?:the|his|her)\s+(?:[\w-]+\s+)?(?:face|jaw|cheek|nose|head|temple|chin|mouth|neck|chest|ribs?|side|stomach|belly|abdomen|body|thigh|leg|knee|shoulder|back|arm|forearm)\b/i;
const porte = (p: PlanCree) => coupsDe(p.action) > 0 && (TOUCHE.test(p.action) || DANS_LE_CORPS.test(p.action));
// Ralenti que l'histoire ne demande pas : l'IA écrit volontiers « slowly », et LTX fait déjà les gestes trop lents
const LENTEUR_VOULUE = /\b(?:moramora|miadana|mitsitapitapy|lent(?:e|s|es|ement)?|ralentis?|doucement|slow(?:ly|er)?|slow[\s-]?motion)\b/i;
export const sansRalenti = (action: string, histoire: string) =>
  LENTEUR_VOULUE.test(histoire)
    ? action
    : action.replace(/,?\s+in\s+(?:a\s+)?(?:graceful\s+|smooth\s+)?slow[\s-]?motion\b/gi, "").replace(/(^|\s)(?:(?:very\s+)?slowly|gradually|slow[\s-]?motion)(?=[\s,.;!?]|$)/gi, "").replace(/^\s+/, "");
// LTX change de jambe quand le corps tourne sur lui-même, et mélange les bras quand celui qui est frappé s'essuie la bouche
// pendant que l'autre le touche encore (film du 19/12/2026, plans 3 et 4)
export const gestesNets = (action: string) => {
  let t = action
    .replace(/\b(?:and\s+)?(?:spins?|turns?|whirls?|rotates?|pivots?)(?:\s+(?:around|on\s+[^.,]*?))?\s+(?:to|and)\s+(?:deliver|throw|launch|land|unleash|execute|perform)s?\s+an?\s+(?:[\w-]+\s+){0,2}kick\b/gi, (m) => `${/^and/i.test(m) ? "and " : ""}throws a strong side kick with the back leg`)
    .replace(/\ban?\s+(?:(?:fast|powerful|high|strong)\s+)?(?:(?:spinning|jumping|reverse)\s+)+(?:[\w-]+\s+)?kick\b|\ban?\s+back[\s-]kick\b/gi, "a strong side kick with the back leg")
    .replace(/(with the back leg)\s+(?:with|using)\s+(?:his|her|the)\s+(?:back|rear)\s+leg\b/gi, "$1");
  // Deux coups dont un manqué : le bras manqué reste derrière la nuque et traverse le cou (plan 5)
  const VISE = "(?:man|woman|boy|girl|fighter)";
  t = t
    // « … while the man on the left dodges the first punch and gets hit by the second one landing on his nose » (film du 19/12/2026)
    .replace(new RegExp(String.raw`,?\s+(?:while|as|but|and)\s+(the (?:\w+ )?${VISE}\b(?:(?!\bthe (?:\w+ )?${VISE}\b)[^.])*?)\s+(?:dodges|ducks|avoids|blocks|slips)\s+(?:under\s+)?the first\b[^.]*?\b(?:and|but)\s+(?:(?:gets|is)\s+hit\s+by\s+)?the second(?:\s+(?:one|punch|strike))?\s+(?:that\s+|which\s+)?(?:lands|landing)\s+(hard\s+)?on\s+(?:his|her)\s+([\w-]+)`, "gi"), ". The fist lands $2on the $3 of $1")
    .replace(/\ban?\s+(?:(?:fast|quick|rapid|powerful)\s+)?(?:jab[\s-]cross|one[\s-]two|punch(?:ing)?)(?:\s+(?:combo|combination))?(?=\s+(?:at|toward|to|with|in)\b|[,.])/gi, (m) => (/jab|one/i.test(m) ? "one fast straight punch" : m))
    .replace(/(The (?:man|woman|boy|girl)\b[^.]*?)\s+(?:dodges|ducks|avoids|blocks|slips)\s+(?:under\s+)?the first[^.]*?\bbut the second\s+(?:\w+\s+)?lands\s+(hard\s+)?on\s+(?:his|her)\s+([\w-]+)/gi, "The fist lands $2on the $3 of $1")
    .replace(/ of The (?=man|woman|boy|girl)/g, " of the ");
  const phrases = t.split(/(?<=[.!?])\s+/);
  const NOM = /^(?:(?:immediately|instantly|then|next|right)(?: after(?:wards?)?)?,?\s+)?(The (?:\w+\s+)?(?:man|woman|boy|girl|fighter)(?: on the (?:left|right))?)(?:,[^,.]*,|\s+in\s+[^,.]*?(?=\s+(?:throws|launches|swings|fires|jabs|kicks|punches)\b))?/i;
  const LUI = /^(?:(?:immediately|instantly|right)(?: after(?:wards?)?)?,?\s+|then,?\s+)?(?:he|she)\b/i;
  const qui = (p: string) => p.match(NOM)?.[1].toLowerCase();
  const COUP = /\b(?:punch|jab|cross|hook|uppercut|kick|elbow|knee|strikes?)\b/i;
  // Le même lance un coup manqué puis un deuxième : seul le coup qui touche reste
  for (let i = 0; i < phrases.length - 1; i++) {
    const p = phrases[i];
    if (!/\b(?:miss(?:es)?|dodge[sd]|ducks|avoid(?:s|ed)|slips)\b/i.test(p) || !/\b(?:throws|launches|swings|fires|jabs|kicks|punches)\b/i.test(p) || !qui(p)) continue;
    const suivant = phrases[i + 1];
    if (LUI.test(suivant) && COUP.test(suivant)) phrases[i + 1] = suivant.replace(LUI, p.match(NOM)![0]);
    else if (!phrases.slice(i + 1).some((s) => qui(s) === qui(p) && COUP.test(s))) continue;
    // « Immediately, the man on the right… » : le nom complet, avec ses vêtements
    if (qui(suivant) === qui(p)) phrases[i + 1] = suivant.replace(NOM, () => p.match(NOM)![0]);
    phrases.splice(i--, 1);
  }
  t = phrases
    .join(" ")
    .replace(/\bfollows (?:up )?(?:immediately |instantly |at once )?with (an? )/gi, "throws $1");
  // « staggers backward » : LTX le faisait tomber, et il se relevait d'un coup dans le clip suivant
  if (!/\b(?:falls?|falling|collapses?|drops?|knocked down|to the ground|kneels?|one knee|knees)\b/i.test(t))
    t = t.replace(/\b(?:staggers|stumbles)\s+(?:(?:one|two|a few|several)\s+steps?\s+)?(?:backwards?|back|away)\b,?/i, "takes two quick steps back, still on both feet,");
  // Penché en avant, il tombait dans les bras de l'autre : les deux finissaient serrés et le clip suivant ne bougeait plus
  t = t.replace(/(?:,?\s+and)?\s+(?:the|his|her)\s+(?:body|torso|upper body)\s+(?:bends|leans|folds|doubles)\s+(?:forward|over)\b[^.,!?]*/gi, "").replace(/\b(?:bends|leans|doubles)\s+(?:forward|over)\b/gi, "leans back");
  // Une grande gerbe d'eau cache celui qui recule : il disparaît à la fin du clip (plans 3 du 19/12/2026)
  t = t.replace(/\b(?:an?\s+)?(?:huge|big|large|massive|giant|enormous|great)\s+(?:water\s+)?(?:splash(?:es)?|explosions? of water|water explosion|wave of water|cloud of (?:dust|smoke|sand))\b/gi, (m) => (/dust|smoke|sand/i.test(m) ? "a little dust at their feet" : "a low splash around their legs"));
  // « the sole landing flat against the ribs » est aussi un coup qui touche : sans lui, rien de ce qui suit ne s'appliquait
  if (!/\b(?:land(?:s|ing)?|hit(?:s|ting)?|strik(?:es?|ing)|connect(?:s|ing)?|slam(?:s|ming)?|smash\w*)\b/i.test(t)) return t;
  t = sangPossible(t
    .replace(/,?\s+(?:while|and|then)\s+wip(?:es|ing)\s[^.!?]*/gi, "")
    // Du sang craché devient une tige rouge qui reste accrochée à la bouche (essai du 19/12/2026)
    .replace(/(^|[.!?]\s+)[^.!?]*\b(?:spits?|coughs?)\b[^.!?]*\bblood\b[^.!?]*[.!?]/gi, (m, d: string) => `${d}A thin line of blood runs from the corner of the mouth.`)
    .split(/(?<=[.!?])\s+/)
    // Main portée à sa blessure : jouée à la vitesse du combat, elle cachait le visage et l'autre frappait de nouveau
    .filter((p, i) => i === 0 || !/\b(?:wip(?:es|ing)|(?:hands?|fingers?|palm|thumb)\b[^.]*\btouch(?:es|ing)?|touch(?:es|ing)?\b[^.]*\b(?:hands?|fingers?|palm|thumb))\b[^.]*\b(?:mouth|face|nose|lips?|blood|chin|cheek|jaw|brow|eyebrow|wound|cut)\b/i.test(p))
    .join(" "));
  // Les clips finissent à deux pas l'un de l'autre : sans un pas en avant écrit, LTX sautait d'un coup au contact (plan 4 du
  // 19/12/2026). Pas pour un coup de pied, qui part de loin
  t = t.replace(/^[^.!?]*/, (p) =>
    /\b(?:kick\w*|steps?|stepping|charg\w*|lung\w*|rush\w*|clos\w*|mov\w*|runs?|jump\w*|leap\w*|grab\w*|hold\w*|ground)\b/i.test(p)
      ? p
      : p.replace(/\b(throws|launches|swings|fires|drives|delivers)\b/i, "takes one quick step in and $1"));
  // Au milieu d'une phrase (« … as they stand facing each other. ») le mot de liaison part avec, la phrase garde son point
  t = t.replace(/(?<![.!?]),?\s+(?:as|while|and|until|with)\s+(?:both|the two|they)\b[^.!?]*\bfacing each other[^.!?]*(?=[.!?])/gi, "");
  t = t.replace(/(?<=[.!?])\s+(?:Both|The two|They)\b[^.!?]*\bfacing each other[^.!?]*[.!?]/gi, "");
  // Fin du clip : séparés, sinon le suivant part de deux corps serrés. Pas quand l'un tombe ou tient l'autre
  if (!/\b(?:falls?|collapses?|kneels?|(?:his|her|one) knees?|ground|floor|grabs?|holds?|clinch\w*|wrestl\w*|chok\w*|apart|step(?:s|ped)? forward)\b/i.test(t) && (t.match(/\bthe (?:\w+ )?(?:man|woman|boy|girl|fighter)\b/gi)?.length ?? 0) > 1)
    {
      // Le bras ou la jambe qui a touché restait tendu, posé sur l'autre : le geste est dit jusqu'au bout
      const dernier = [...t.matchAll(/\b(?:(kick\w*|foot|heel(?! of (?:his|her|the|an?) (?:open )?(?:hand|palm))|sole)|(punch\w*|jab|cross|hook|uppercut|fist|palm|hand strike|elbow))\b/gi)].pop();
      const retour = !dernier ? "" : dernier[1] ? " The foot comes straight back down right after the hit." : /palm|hand/i.test(dernier[0]) ? " The hand comes straight back to the chin right after the hit." : /elbow/i.test(dernier[0]) ? " The arm comes straight back to the guard right after the hit." : " The fist comes straight back to the chin right after the hit.";
      t = t.replace(/(?:\s+After the hit,|\s+The camera\b|$)/, (m) => `${retour}${m}`).replace(/(?:\s+The camera\b|$)/, (m) => ` Then they are two steps apart, facing each other.${m}`);
    }
  return t;
};
// Un clip commence là où le précédent finit. Quelqu'un finissait un genou à terre et le texte suivant le disait debout : il se
// relevait d'un coup, en deux images (fin du film du 19/12/2026). Il se relève maintenant au début du clip, comme dans la vraie vie.
const A_TERRE =
  /\b(?:(?:drops?|falls?|sinks?|is knocked)\s+(?:(?:back|backwards?|hard|down|heavily|flat)\s+)*(?:to|on|onto|into|in)\s+(?:(?:his|her|the|one|both)\s+)+(?:[\w-]+\s+)?(?:knees?|ground|floor|sand|grass|water|mud|snow|mat|back)|falls down|goes down|is knocked down|kneels|collapses|crouches|lies down|sits down on the (?:ground|floor|sand|grass))\b/i;
const DEBOUT = /\b(?:(?:gets?|stands?|rises?|pushes (?:him|her)self|climbs?|helps?[^.!?]*)\s+(?:back\s+)?(?:up|to (?:his|her) feet)|rises|on (?:his|her) feet)\b/i;
const ENCORE_BAS = /\b(?:knees?|kneel\w*|ground|floor|lies|lying|crouch\w*|sits?|sitting|seated|fallen|crawls?|asleep|sleeps?)\b/i;
export function seRelever(plans: PlanCree[]): PlanCree[] {
  return plans.map((p, i) => {
    if (!i || p.lieu || ENCORE_BAS.test(p.action) || DEBOUT.test(p.action)) return p;
    let bas = "";
    for (const bout of plans[i - 1].action.split(/(?<=[.!?])\s+|,?\s+while\s+/)) {
      // Le dernier nommé avant « drops to one knee » : celui qui tombe
      const m = bout.match(A_TERRE);
      if (m) bas = [...bout.slice(0, m.index).matchAll(/\bthe (?:[\w-]+ )?(?:man|woman|boy|girl|fighter|child)\b(?: on the (?:left|right))?/gi)].pop()?.[0] ?? bas;
      else if (DEBOUT.test(bout)) bas = "";
    }
    if (!bas) return p;
    return { ...p, action: `T${bas.slice(1)} pushes up from the ground, gets up and stands on both feet. ${p.action}` };
  });
}
// Plan sans coup dans un combat (« ils se regardent, épuisés ») : deux corps immobiles devant un décor vivant font une photo
const SOUFFLE = "Their shoulders and chests rise and fall with heavy breaths, they sway on tired legs and their arms move as they catch their breath.";
export const garderVivants = (plans: PlanCree[]) =>
  plans.map((p) =>
    coupsDe(p.action) > 0 || p.paroles.length > 0 || !/\b(?:stares?|staring|stands?|standing|faces?|facing|looks? at|watch(?:es)?)\b/i.test(p.action) || /\b(?:sway|walks?|runs?|steps?|raises|hugs?|shakes?|falls?)\b/i.test(p.action) || (p.action.match(/\b(?:man|woman|boy|girl|fighters?|men|women|both|they)\b/gi)?.length ?? 0) < 2
      ? p
      : { ...p, action: p.action.replace(/(?:\s+The camera\b|$)/, (m) => ` ${SOUFFLE}${m}`) });
export const histoireDeCombat = (plans: PlanCree[]) => plans.length > 0 && plans.filter((p) => coupsDe(p.action) > 0).length * 2 >= plans.length;
const libre = (p: PlanCree) => p.paroles.length === 0 && !p.lieu && !p.tenue;

// Vidéos d'un combat où aucun coup ne touche (18/12/2026 : le plan 1 ne montrait que la jambe qui redescend). La dernière
// peut montrer la fin du combat ; celles qui ont des paroles, un lieu ou une tenue à elles restent.
// « gardes » : vidéos qui montrent le coup que l'histoire y met (un « teep » écrit sans le mot « kick »), jamais fondues.
export function sansCoup(plans: PlanCree[], gardes: number[] = []): number[] {
  if (!histoireDeCombat(plans)) return [];
  return plans.flatMap((p, i) => (i < plans.length - 1 && libre(p) && !porte(p) && !gardes.includes(i) ? [i] : []));
}

// Vidéos qui refont une vidéo d'avant (mêmes suites de mots aux deux tiers)
export function repetees(plans: PlanCree[]): number[] {
  const paires = plans.map((p) => {
    const m = p.action.toLowerCase().match(/[a-zà-ÿ]+/g) ?? [];
    return new Set(m.slice(1).map((x, i) => `${m[i]} ${x}`));
  });
  return plans.flatMap((p, i) =>
    libre(p) && paires[i].size > 12 &&
    paires.slice(0, i).some((q) => {
      const communes = [...paires[i]].filter((x) => q.has(x)).length;
      return communes / (paires[i].size + q.size - communes) > 0.66;
    })
      ? [i]
      : [],
  );
}

// Ce que l'IA n'a pas corrigé elle-même : une vidéo sans coup devient la première phrase de la suivante ; une répétition
// est retirée quand le nombre de vidéos est libre.
export function reparerCombat(plans: PlanCree[], n: Longueur, gardes: number[] = []): PlanCree[] {
  let liste = plans;
  if (n === "auto") {
    const r = repetees(liste);
    liste = liste.filter((_, i) => !r.includes(i));
  }
  // Une vidéo gardée (coup prévu par l'histoire) ne se fond jamais dans la suivante
  for (let vides = sansCoup(liste, gardes); vides.length; vides = sansCoup(liste, gardes)) {
    const i = vides[vides.length - 1];
    const debut = liste[i].action.split(/(?<=[.!?])\s+/)[0];
    const suite = { ...liste[i + 1], action: porte(liste[i + 1]) ? `${debut} ${liste[i + 1].action}` : liste[i + 1].action };
    liste = [...liste.slice(0, i), suite, ...liste.slice(i + 2)];
  }
  return liste;
}

export async function planifier(
  histoire: string,
  n: Longueur,
  secondes: number,
  suiteDe: string[] = [],
  env: Env = process.env,
  mise: Mise = {},
): Promise<{ plans: PlanCree[]; parIA: boolean }> {
  // Une méthode de combat choisie à l'écran, la suite d'un combat ou un combat sur la photo comptent aussi
  const combat = parleDeCombat([histoire, ...suiteDe].join("\n")) || /GENRE: ACTION/.test(mise.methode ?? "") || /\bfight/i.test(mise.photo ?? "") ||
    mouvementsDe(histoire).some((m) => m.famille === "style" && m.nom !== "wrestling");
  const { systeme, demande } = consigneSerie(n, secondes, suiteDe, { ...mise, combat, gestes: consigneMouvements(histoire, combat, n) });
  // Une « action » d'un mot (« woman ») n'est pas une vidéo : redemandée comme une réponse illisible
  const lire = (r: string, combien: Longueur) => {
    // Combat : les noms techniques que les moteurs vidéo ne connaissent pas, en mots clairs (mouvements.ts)
    const p = partiesDeReponse(r, combien)?.map((x) => (combat ? { ...x, action: enMotsClairs(x.action) } : x)) ?? null;
    return mise.ltx && p?.some((x) => x.action.split(" ").length < 8) ? null : p;
  };
  let reponse = await texteLocal(systeme, demande + histoire, env);
  let parIA = reponse ? lire(reponse, n) : null;
  // Réponse illisible ou pas le bon nombre de vidéos : redemandée, deux fois au plus
  for (let i = 0; i < 2 && reponse && !parIA; i++) {
    const autre = await texteLocal(
      systeme,
      `${demande}${histoire}\n\nAnswer with ONLY the JSON array${n === "auto" ? "" : `, with exactly ${n} items: share the events between them, and when there are few events give each one more room`}.`,
      env,
    );
    if (!autre) break;
    reponse = autre;
    parIA = lire(autre, n);
  }
  // Toujours pas le nombre demandé, mais de vraies vidéos écrites : gardées, plutôt que rien
  if (mise.ltx && reponse && !parIA) parIA = lire(reponse, "auto");
  // Vidéos qui montrent le coup que l'histoire leur donne (mouvements.ts)
  const gardes = (l: PlanCree[]) => repartition(histoire, n).flatMap((m, i) => (l[i] && montre(m, l[i].action) ? [i] : []));
  // LTX : l'IA met souvent trop de coups dans une vidéo, ou un combat où personne n'est touché ; on lui rend sa copie une fois
  if (mise.ltx && parIA && combat) {
    const liste = (l: number[]) => l.map((i) => i + 1).join(", ");
    const ou = (l: PlanCree[], garde: (p: PlanCree) => boolean) => l.flatMap((p, i) => (garde(p) ? [i] : []));
    const coupsMax = coupsMaxPour(histoire, n);
    const defauts = (l: PlanCree[]) => ({
      // Plus de limite de coups par vidéo (21/12/2026 : « tsy tokony ho voafetra mihitsy ») : rien n'est « trop »
      trop: [] as number[],
      // Un combat demandé où personne ne frappe (« they stare at each other ») : toutes les vidéos sont à reprendre
      vides: demandeUnCombat(histoire) && l.every((p) => !coupsDe(p.action)) ? l.map((_, i) => i) : sansCoup(l, gardes(l)),
      mous: ou(l, (p) => combatMou(p.action)).filter((i) => !sansCoup(l, gardes(l)).includes(i)),
      doubles: repetees(l),
      // Le coup que l'histoire met dans cette vidéo n'y est pas (tassé dans une autre, ou remplacé par un coup inventé)
      manquants: ecarts(histoire, n, l.map((p) => p.action)),
    });
    const poids = (l: PlanCree[]) => { const d = defauts(l); return (d.trop.length + d.mous.length + 2 * d.vides.length + 2 * d.doubles.length + 2 * d.manquants.length) / l.length; };
    let texte = reponse;
    for (let tour = 0; tour < 2 && poids(parIA) > 0; tour++) {
      const { trop, vides, mous, doubles, manquants } = defauts(parIA);
      const corrigee = await texteLocal(
        systeme,
        `${demande}${histoire}\n\nYour previous answer:\n${texte}\n\n` +
          (trop.length ? `Too many strikes in clip ${liste(trop)}: at most ${coupsMax} per clip. ` : "") +
          (vides.length ? `No strike lands in clip ${liste(vides)}: nobody fights there. Put what it shows in the first sentence of a clip, then in the SAME clip one strike lands on the other person, with the reaction. ` : "") +
          (manquants.length ? `${manquants.map((e) => e.texte).join("; ")}. One move of the story per clip, in its order, done by the person the story names. ` : "") +
          (doubles.length ? `Clip ${liste(doubles)} repeats an earlier clip: ${n === "auto" ? "remove it, or " : ""}write a different strike, by the other person or on another part of the body. ` : "") +
          (mous.length ? `Nobody is hit, or the people hold a pose, in clip ${liste(mous)}: in each of them one strike lands (a block or a dodge is followed at once by a counter that lands), with the reaction of the body that is hit, unless the user's text forbids it. ` : "") +
          `Rewrite the whole JSON array${n === "auto" ? " (you may add or remove clips)" : ` with exactly ${n} clips`}: short sentences, keep the lines, scenes and outfits unchanged.`,
        env,
      );
      const mieux = corrigee ? lire(corrigee, n) : null;
      if (!mieux?.length || poids(mieux) >= poids(parIA)) break;
      parIA = mieux;
      texte = corrigee;
    }
  }
  if (mise.parleSeul && parIA && !combat) {
    let manque = evenementsManquants(await texteLocal("You check a list of film clips against its story, strictly. Answer with ONLY the JSON array.", consigneEvenements(histoire, parIA), env));
    for (let tour = 0; tour < 3 && manque.length; tour++) {
      const autre = await texteLocal(
        systeme,
        `${demande}${histoire}\n\nYour previous answer:\n${JSON.stringify(parIA.map((p) => ({ action: p.action, lines: p.paroles.map((l) => l.texte) })))}\n\nThese events of the story are in no clip: ${manque.join("; ")}. Each of them must be SEEN happening, from its start to its result, in a clip without lines, at its place in the story, before the lines that come after it. Two events that follow each other may share a clip. Remove or join the clips where nothing happens (people who only stand, look or smile). Rewrite the whole JSON array${n === "auto" ? "" : ` with exactly ${n} clips`}, with all the lines unchanged.`,
        env,
      );
      const mieux = autre ? lire(autre, n) : null;
      if (!mieux) continue;
      const reste = evenementsManquants(await texteLocal("You check a list of film clips against its story, strictly. Answer with ONLY the JSON array.", consigneEvenements(histoire, mieux), env));
      if (reste.length < manque.length) [parIA, manque] = [mieux, reste];
    }
  }
  if (parIA) parIA = (await relire(histoire, parIA, suiteDe, env, mise.photo, consigneMouvements(histoire, combat, n))).plans;
  // LTX : seulement l'action (les règles ajoutées derrière le figeaient, voir ECRITURE_LTX)
  if (mise.ltx && parIA) {
    const prevus = repartition(histoire, n);
    const nommes = combat ? parIA.map((p, i) => (prevus[i] && montre(prevus[i], p.action) ? { ...p, action: nommerLeCoup(prevus[i], p.action, estCombat) } : p)) : parIA;
    const plans = seRelever(reparerCombat(nommes, n, gardes(nommes)).map((p) => ({ ...p, action: combat ? gestesNets(sansRalenti(p.action, histoire)) : sansRalenti(p.action, histoire) })));
    return { plans: combat ? garderVivants(plans) : plans, parIA: true };
  }
  const avecTenue = (p: PlanCree) => mise.ltx ? p : ({ ...p, action: [p.action, mise.mouvement ? `${mise.mouvement}.` : "", TENUE_SERIE].filter(Boolean).join(" ") });
  if (parIA) return { plans: parIA.map(avecTenue), parIA: true };
  const { reste, paroles } = parolesDuTexte(histoire);
  const mots = paroles.reduce((t, p) => t + p.texte.split(/\s+/).length, 0);
  const combien =
    // Sans l'IA : assez de vidéos pour les paroles ET pour l'action (2 phrases par vidéo), 12 au plus
    n === "auto" ? Math.max(1, Math.min(12, Math.max(Math.ceil(mots / (secondes * MOTS_PAR_SECONDE)), Math.ceil((reste.match(/[.!?]/g)?.length ?? 1) / 2)))) : n;
  const actions = decouperHistoire(reste || histoire, combien);
  const plans = actions.map((action, i) => ({
    action,
    paroles: paroles.filter((_, j) => Math.min(combien - 1, Math.floor((j * combien) / Math.max(1, paroles.length))) === i),
  }));
  return { plans: plans.map(avecTenue), parIA: false };
}
