// Série : une seule histoire (un prompt) découpée en vidéos qui s'enchaînent. Chaque vidéo part de la dernière image
// de la précédente (prise unique, voir photoDeDepart) ; ici, seul le texte de chaque vidéo est écrit : par l'IA du PC
// (LM Studio, via la passerelle), sinon par un découpage simple de l'histoire. Sans import : testable seul
// (tests/serie.test.ts).

type Env = Record<string, string | undefined>;

export const CLIPS_SERIE = [3, 6, 12] as const;

// Ajouté à chaque vidéo d'une série : les mêmes personnes et le même lieu du début à la fin, image nette
export const TENUE_SERIE =
  "Exactly the same people (same faces, same gender, same clothes) and the same place and colours as in the first frame. Same wide framing, whole bodies visible head to feet, no zoom. Sharp, clear image, no motion blur.";

// Consigne donnée à l'IA texte : N morceaux en anglais (le modèle vidéo comprend mieux l'anglais), chacun commence
// exactement où le précédent s'arrête : seule la fin d'une vidéo se raccorde au début de la suivante, rien ne se répète.
export function consigneSerie(n: number, secondes: number, suiteDe: string[] = []): { systeme: string; demande: string } {
  const actions = secondes >= 8 ? "2 or 3 short actions" : "1 or 2 short actions";
  const systeme = [
    "You write prompts for an image-to-video model (Wan). A story is filmed as consecutive video clips, one single continuous shot per clip.",
    `Each clip lasts ${secondes} seconds and starts EXACTLY on the last frame of the previous clip.`,
    `Split the story into exactly ${n} clips. For each clip write one English prompt (25 to 60 words) describing only what happens during that clip: ${actions}, in order, with concrete body movements, facial expressions and camera movement.`,
    "Rules:",
    "- Never repeat an action of a previous clip: each clip continues the story from where the previous one stopped.",
    "- The last movement of a clip may still be in progress when the clip ends; the next clip begins by finishing it.",
    "- The people and the place already exist in the first frame: never invent clothes, hair, colours, time of day or setting details. Call them simply \"the man\", \"the woman\", \"the boy\"…, the same way in every clip.",
    "- Same place and light, unless the story moves; then the move happens by walking or by the camera following, never a cut.",
    "- The story may be written in Malagasy or French: translate it faithfully. Keep its tone: a fight stays a real fight (attacks, kicks, blocks, falls), a sad scene stays sad.",
    "- No new person appears suddenly: they enter the frame. Every person stays fully visible in the frame during the whole clip (never leaves it, never hidden).",
    "- Moderate, readable pace: clear movements that a camera can follow, no frantic flurries. Camera steady or moving slowly (slow pan, gentle sideways tracking); never orbit, swing or spin around the people.",
    "- Keep the SAME WIDE FRAMING as the first frame in every clip: whole bodies visible from head to feet. Never zoom in, never push in, never a close-up, never let the people walk closer to the camera (otherwise their clothes and bodies get reinvented).",
    "- Faces stay visible: nobody turns their back for long, lies face down or hides behind the other one; a fall ends with the person getting up or sitting, face visible.",
    "- No text, no subtitles, no scene numbers inside the prompts.",
    `Answer ONLY with a JSON array of ${n} strings, nothing else.`,
  ].join("\n");
  const avant = suiteDe.length
    ? `Previous episode (already filmed; the first new clip starts on its last frame):\n${suiteDe.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n\n`
    : "";
  return { systeme, demande: `${avant}Story to film${suiteDe.length ? " (next episode)" : ""}:\n` };
}

// Réponse de l'IA → n prompts (null si elle n'est pas utilisable)
export function partiesDeReponse(reponse: string, n: number): string[] | null {
  const debut = reponse.indexOf("[");
  const fin = reponse.lastIndexOf("]");
  if (debut < 0 || fin <= debut) return null;
  try {
    const liste = JSON.parse(reponse.slice(debut, fin + 1));
    if (!Array.isArray(liste)) return null;
    const parties = liste
      .map((x) => (typeof x === "string" ? x : typeof x === "object" && x ? String(Object.values(x).find((v) => typeof v === "string") ?? "") : ""))
      .map((x) => x.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (parties.length < n) return null;
    return parties.slice(0, n);
  } catch {
    return null;
  }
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
export async function texteLocal(systeme: string, demande: string, env: Env = process.env): Promise<string | null> {
  const url = env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  const jeton = env.GPU_LOCAL_TOKEN;
  if (!url || !jeton) return null;
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
      body: JSON.stringify({ systeme, demande, max_tokens: 12000 }),
      signal: AbortSignal.timeout(290_000),
    });
    if (!r.ok) return null;
    const d = (await r.json()) as { texte?: string };
    return d.texte ?? null;
  } catch {
    return null;
  }
}

// Les n prompts de la série, et qui les a écrits
export async function promptsSerie(
  histoire: string,
  n: number,
  secondes: number,
  suiteDe: string[] = [],
  env: Env = process.env,
): Promise<{ parties: string[]; parIA: boolean }> {
  const { systeme, demande } = consigneSerie(n, secondes, suiteDe);
  const reponse = await texteLocal(systeme, demande + histoire, env);
  const parties = reponse ? partiesDeReponse(reponse, n) : null;
  return { parties: (parties ?? decouperHistoire(histoire, n)).map((p) => `${p} ${TENUE_SERIE}`), parIA: Boolean(parties) };
}
