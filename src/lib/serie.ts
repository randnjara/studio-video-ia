// Série : une seule histoire (un prompt) découpée en vidéos qui s'enchaînent. Chaque vidéo part de la dernière image
// de la précédente (prise unique, voir photoDeDepart) ; ici, seul le texte de chaque vidéo est écrit : par l'IA du PC
// (LM Studio, via la passerelle), sinon par un découpage simple de l'histoire. Sans import : testable seul
// (tests/serie.test.ts).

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
export type Mise = { methode?: string; mouvement?: string; ltx?: boolean };

// Smart Prompt Engine pour LTX-2.3 : ce que le modèle suit le mieux (guide de Lightricks et essais du 15/12/2026).
// Un seul paragraphe au présent, dans l'ordre chronologique ; gestes précis (quel bras, quelle jambe, où ça touche,
// le poids, la réaction de celui qui reçoit) ; une caméra simple ; puis les sons du clip. Pas de minutage, pas de drone.
const ECRITURE_LTX = [
  "Writing each \"action\" for LTX-2.3 (it makes the image AND the sound of the clip), like a professional cinematographer:",
  "- 60 to 120 words, ONE flowing paragraph in the present tense, events in chronological order. Never timecodes (no \"0-2s\").",
  "- Body mechanics, concretely: which arm or leg moves, where it lands (chest, forearm, shoulder), the weight shift, and the visible reaction of the one who receives it (steps back, head turns, guard drops). Fast but physically real: every strike has weight and contact, arms and legs stay solid and sharp.",
  "- 3 to 5 strikes or moves per clip (attacks, blocks, counters, reactions), never a whole fight: what fits in the clip's seconds, at real fight speed.",
  "- Faces: the expression of each person (anger, effort, pain, a smile).",
  "- Camera, one simple sentence: e.g. \"Steady eye-level medium-wide shot tracking the two fighters smoothly\". Never drone, overhead, high angle, crane, orbit, spin, sudden zoom or cut.",
  "- Same place from the first to the last frame: describe the place only as it already is in the image.",
  "- End with \"Sound:\" and the sounds of THIS clip (impacts, footsteps, breathing, cloth, the place's ambience such as the waterfall; music only if the user asks). Shouted or spoken lines go in \"lines\", not in the action.",
].join("\n");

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
    ...(mise.ltx ? [ECRITURE_LTX] : []),
    ...(mise.methode ? [mise.methode] : []),
    "Lines:",
    "- Only what the user asks to be SAID (quoted text, or after \"says\", \"miteny\", \"dit\", \"manao hoe\"…). Never invent dialogue. No lines → empty list.",
    "- Each line: {\"speaker\": who says it, a short name kept the same in every clip (their name if the text gives one, else \"the old man\", \"the girl\", \"man 2\"…), \"gender\": \"man\" or \"woman\", \"position\": \"left\", \"right\" or \"alone\" (where that person stands in the image; \"alone\" when nobody else is visible), \"text\": the exact words in their ORIGINAL language (Malagasy stays Malagasy, never translate, never correct)}.",
    "- At most two different people speak in one clip: when more people talk, give the next ones their own clips.",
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
    "- Malagasy places, translate exactly: riandrano = waterfall, ranomasina = sea, renirano / ony = river, farihy = lake, ala = forest, tendrombohitra = mountain, tanimbary = rice field, tanàna = town or village, tsena = market, trano = house, lalana = road, fasika / morontsiraka = beach.",
    "- The story may be written in Malagasy or French: translate the actions faithfully. Keep its tone: a fight stays a real fight (attacks, kicks, blocks, falls), an advert stays bright and appealing, a sad scene stays sad.",
    "- No new person appears suddenly: they enter the frame. Every person stays fully visible in the frame during the whole clip (never leaves it, never hidden).",
    "- Moderate, readable pace: clear movements that a camera can follow, no frantic flurries. Camera steady or moving slowly (slow pan, gentle sideways tracking); never orbit, swing or spin around the people.",
    "- Keep the SAME FRAMING as the first frame in every clip (whole bodies visible from head to feet when they are in the first frame). Never zoom in, never push in, never a close-up, never let the people walk closer to the camera (otherwise their clothes and bodies get reinvented).",
    "- Faces stay visible: nobody turns their back for long, lies face down or hides behind the other one; a fall ends with the person getting up or sitting, face visible.",
    "- No text, no subtitles, no scene numbers inside the actions.",
    'Answer ONLY with a JSON array, one object per clip, nothing else: [{"action": "...", "lines": [{"speaker": "woman", "text": "..."}]}] (add "scene": "..." only on a clip that opens a new scene, and "outfit": "..." only when the text changes the clothes).',
  ].join("\n");
  const avant = suiteDe.length
    ? `Previous episode (already filmed; the first new clip starts on its last frame):\n${suiteDe.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n\n`
    : "";
  return { systeme, demande: `${avant}Story to film${suiteDe.length ? " (next episode)" : ""}:\n` };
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
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
      // Histoire longue (jusqu'à HISTOIRE_MAX) + méthode du genre : tout est lu par Qwen (contexte de 64k jetons)
      body: JSON.stringify({ systeme, demande, max_tokens: 16000, limite: 60000, delai: 900, ...(imageUrl ? { image_url: imageUrl } : {}) }),
      signal: AbortSignal.timeout(590_000),
    });
    if (!r.ok) return null;
    const d = (await r.json()) as { texte?: string };
    return d.texte ?? null;
  } catch {
    return null;
  }
}

// Fiche de la photo (Qwen la regarde) : vêtements de chacun de la tête aux pieds, coiffure, et le lieu. Ajoutée à
// chaque vidéo LTX : sans elle, une vidéo qui part d'une image cadrée à la taille réinvente le bas (short devenu
// pantalon, essai du 15/12/2026) et le décor.
export async function decrireApparence(imageUrl: string, env: Env = process.env, avecLieu = true): Promise<string | null> {
  const r = await texteLocal(
    "You describe a photo for a video model. Plain English, no lists, no other text.",
    `Describe exactly what each person wears, from head to feet (colours, type of garment, length: shorts or long trousers, shoes, accessories), and their hair, in one short sentence per person.${avecLieu ? " Then one short sentence describing the place." : " Do not describe the place or the background."}`,
    env,
    imageUrl,
  );
  const t = r?.replace(/\s+/g, " ").trim();
  return t && t.length > 20 ? t.slice(0, 700) : null;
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
export async function planifier(
  histoire: string,
  n: Longueur,
  secondes: number,
  suiteDe: string[] = [],
  env: Env = process.env,
  mise: Mise = {},
): Promise<{ plans: PlanCree[]; parIA: boolean }> {
  const { systeme, demande } = consigneSerie(n, secondes, suiteDe, mise);
  const reponse = await texteLocal(systeme, demande + histoire, env);
  const parIA = reponse ? partiesDeReponse(reponse, n) : null;
  const avecTenue = (p: PlanCree) => ({ ...p, action: [p.action, mise.mouvement ? `${mise.mouvement}.` : "", TENUE_SERIE].filter(Boolean).join(" ") });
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
