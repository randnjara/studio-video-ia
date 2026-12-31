// Menu « Omni Reference » : rôles des images, scènes écrites par le réalisateur IA, mémoire des lieux et des objets,
// demandes aux moteurs et contrôle des images. Sans import (tests/omni.test.ts).

export const PREFIXE_OMNI = "Omni · ";

export const ROLES = {
  personnage: "Personnage", visage: "Visage", vetement: "Vêtement", decor: "Décor", produit: "Produit", accessoire: "Accessoire", style: "Style visuel", storyboard: "Storyboard",
} as const;
export type Role = keyof typeof ROLES;
export const MOTEURS_OMNI = { auto: "Automatique", i2v: "Wan 2.2 (720p)", vace: "VACE (480p, suit les images)", sky: "SkyReels R2V (720p, plus lent)" } as const;
export type MoteurOmni = keyof typeof MOTEURS_OMNI;
export const FORMATS_OMNI = ["16:9", "9:16", "1:1"] as const;
export const DUREE_MIN = 1;
export const DUREE_MAX = 10; // ce que Wan et VACE calculent en une prise

// Une image donnée (« 1 » = @Image1) ou créée par le studio parce que l'histoire en a besoin (« N1 »)
export type RefOmni = {
  id: string; role?: Role; choisi?: boolean; chemin?: string;
  qui?: string; // nom court en anglais, sans les vêtements : « the young woman »
  habits?: string; // « a turquoise dress »
  look?: string; // description complète
  gens?: number; // personnes visibles sur l'image
  texte?: string; // inscriptions lues
  creee?: boolean;
};
export type GensScene = { id: string; tenue?: string; pose: string };
export type ObjetScene = { id: string; debut: string; fin: string };
export type SceneOmni = { lieu: string; gens: GensScene[]; foule?: string; objets: ObjetScene[]; cadre: string; action: string; camera: string };

export type ReglagesOmni = {
  refs: { chemin: string; role?: Role }[];
  script: string;
  durees: number[];
  moteur: MoteurOmni;
  format: (typeof FORMATS_OMNI)[number];
  son?: string;
  seed: number;
};

const nombre = (v: unknown) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
export const lireRole = (v: unknown): Role | undefined => (typeof v === "string" && Object.hasOwn(ROLES, v) ? (v as Role) : undefined);
export const lireMoteur = (v: unknown): MoteurOmni => (typeof v === "string" && Object.hasOwn(MOTEURS_OMNI, v) ? (v as MoteurOmni) : "auto");
export const dureeValable = (v: unknown) => {
  const d = nombre(v);
  return d !== undefined && d >= DUREE_MIN && d <= DUREE_MAX ? Math.round(d * 10) / 10 : undefined;
};

export function lireReglagesOmni(p: Partial<Record<keyof ReglagesOmni, unknown>>, projetId: string): ReglagesOmni | string {
  const fichier = (v: unknown, dossier: string) => (typeof v === "string" && v.startsWith(`${projetId}/${dossier}/`) && !v.includes("..") ? v : undefined);
  const donnees = Array.isArray(p.refs) ? (p.refs as { chemin?: unknown; role?: unknown }[]) : [];
  const refs = donnees.flatMap((r) => {
    const chemin = fichier(r?.chemin, "photos");
    return chemin ? [{ chemin, role: lireRole(r.role) }] : [];
  });
  if (!refs.length || refs.length !== donnees.length) return "Ajoutez au moins une image de référence.";
  const script = String(p.script ?? "").trim().slice(0, 20_000);
  if (!script) return "Écrivez l'histoire ou le script.";
  const brutes = Array.isArray(p.durees) ? p.durees : [];
  const durees = brutes.flatMap((d) => dureeValable(d) ?? []);
  if (!durees.length || durees.length !== brutes.length) return `Chaque scène dure entre ${DUREE_MIN} et ${DUREE_MAX} secondes. Pour plus long, ajoutez une scène.`;
  return {
    refs, script, durees, moteur: lireMoteur(p.moteur), son: fichier(p.son, "voix"), format: FORMATS_OMNI.find((f) => f === p.format) ?? "16:9",
    seed: Math.trunc(Math.min(2_147_483_647, Math.max(0, nombre(p.seed) ?? Math.floor(Math.random() * 2_000_000_000)))),
  };
}

// --- Lecture des réponses de l'IA texte ---
const net = (v: unknown, max = 900) => (typeof v === "string" ? v.replace(/[\r\n{}<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
function json(texte: string | null | undefined): Record<string, unknown> | null {
  const brut = (texte ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
  if (!brut) return null;
  try {
    return JSON.parse(brut) as Record<string, unknown>;
  } catch {
    return null;
  }
}
const liste = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((x) => x && typeof x === "object") : []);
const cleRef = (v: unknown) => String(v ?? "").replace(/^@?(image)?\s*/i, "").trim().toUpperCase();
const point = (t: string) => t.replace(/([^.!?])$/, "$1.");
const avecArticle = (t: string) => (/^(the|a|an)\s/i.test(t) ? t.replace(/^(a|an)\s/i, "the ") : `the ${t}`);

export const estPersonne = (r?: RefOmni) => r?.role === "personnage" || r?.role === "visage";
export const estObjet = (r?: RefOmni) => r?.role === "produit" || r?.role === "accessoire";

// --- 1. Chaque image est regardée ---
export const CONSIGNE_ANALYSE = `You look at ONE reference picture for a film and say what it is. Reply with ONE JSON object only, in English:
{"role": "...", "name": "...", "clothes": "...", "look": "...", "people": 0, "text": "..."}
- "role": "personnage" (a person, body or half body), "visage" (a close-up of a face only), "vetement" (clothes or shoes without a person wearing them, or a fashion picture meant for the garment), "decor" (a place, a room, a landscape), "produit" (a product for sale: bottle, box, phone...), "accessoire" (any other object: basket, bag, chair, vehicle...), "style" (a picture meant for its artistic look: painting, colour mood), "storyboard" (several drawn or framed panels telling a story).
- "name": a short name. For a person: sex and age WITHOUT clothes ("the young woman", "the bearded man"). For anything else: "the woven basket with a red band", "the kitchen".
- "clothes": for a person only, the clothes in a few words with colours ("a turquoise dress and white shoes"), else "".
- "look": everything needed to recognise it: for a person face, hair, skin tone, build, clothes; for a place its architecture, layout, colours; for an object shape, colours, size, material; for a storyboard what each panel shows, in order; for a style its colours, light and technique.
- "people": how many people are really visible.
- "text": the words and numbers really readable on it, copied exactly, "" if none. Never invent.`;
export const demandeAnalyse = (role?: Role) => `Describe this reference picture.${role ? ` Its role is already known: "${role}". Keep this role.` : ""}`;

export function lireAnalyse(texte: string | null | undefined, choisi?: Role): Partial<RefOmni> | null {
  const j = json(texte);
  const role = choisi ?? lireRole(j?.role);
  const qui = net(j?.name, 120);
  if (!j || !role || !qui) return null;
  return { role, qui: avecArticle(qui.replace(/[.]$/, "")), habits: net(j.clothes, 160).replace(/[.]$/, ""), look: net(j.look), gens: Math.max(0, Math.trunc(nombre(j.people) ?? 0)), texte: net(j.text, 200) };
}

// --- 2. Le réalisateur partage l'histoire en scènes ---
export const CONSIGNE_REALISATEUR = `You are the director of a film made by AI. You receive a script in ANY language (often Malagasy, French or English), the reference pictures with their numbers, and the list of scenes with their length in seconds. First understand the script fully. Reply with ONE JSON object only, texts in English:
{"new": [{"id": "N1", "role": "decor", "name": "the beach", "clothes": "", "look": "..."}],
 "scenes": [{"place": "3", "people": [{"id": "1", "outfit": "", "pose": "..."}], "crowd": "", "objects": [{"id": "4", "start": "...", "end": "..."}], "framing": "...", "action": "...", "camera": "..."}]}
Rules:
- Exactly the requested number of scenes, in the order of the story. The whole script is shared between them; a scene shorter than 8 seconds shows ONE single action done by ONE person, a scene of 8 seconds or more shows at most two. When the script has more, keep in the scene the action that matters most (first of all an object being moved), and let the rest happen BETWEEN two scenes: the next scene simply starts with the result (the person is already seated, the other one has already left).
- Use the reference pictures whenever they fit. Write a picture inside a text as @1, @2, @N1 and never describe its face, clothes, colours or shape again.
- "new": only what the story really needs and no picture shows: a place (role "decor"), a person ("personnage"), an object ("produit" or "accessoire"). One entry each, reused in every scene. "look" is a full precise description. People of a Malagasy story are written "Black Malagasy ... with medium brown skin and curly black hair" with their age and precise clothes. If no picture is a place, you MUST create one. Never create something that the picture of the place already contains (furniture, windows, shelves): name it with plain words.
- "place": the id of ONE place. The same place keeps the same id in every scene.
- "people": ONLY the people visible in this scene. Someone who left, or who is not in this moment of the story, is not listed. "pose": where the person is in the place, the posture and where they look at the FIRST instant of the scene, before the action, as a sentence that starts with a verb ("stands on the left of the table and looks at @2"). "outfit": the id of a garment picture they wear, "" otherwise; the same outfit in all scenes unless the script changes it.
- "crowd": "" unless the script wants unnamed people in the background.
- "objects": every referenced or new object present in this place, even when nobody touches it. "start" and "end": its exact position at the first and at the last instant, short, starting with a preposition ("on the middle of the table", "on the floor in front of the table", "in the right hand of @1"). An object that nobody holds is placed relative to the furniture and the walls, never relative to a person. When nobody moves it, both are identical. An object that was moved STAYS at its new position in all later scenes. "end" is "gone" only when it leaves the place for good.
- "framing": size of the shot, camera height and side, light ("medium shot at eye level, morning light"). Vary it from scene to scene, but the people and the objects of the scene must be visible, and so must the spot where an object is put down: use a wide shot that shows the floor when it goes to the floor.
- "action": the one action of the scene in ONE sentence (two sentences from 8 seconds), with present-tense verbs, only movements a camera can see. Nobody speaks on screen. Someone who leaves walks sideways and crosses the left or the right edge of the picture; someone who arrives is listed with the pose "stands at the right edge of the picture, just coming in" (or left), never as already in the middle of the place. Name a door only if the look of the place shows one. Do not add an action that the script does not want.
- "camera": one simple movement ("slow push-in", "slow pan to the right") or "fixed". Use "fixed" when an object is moved.`;

const ficheRef = (r: RefOmni) =>
  `@${r.id} (${r.role}): ${r.qui}${r.habits ? `, wearing ${r.habits}` : ""}. ${r.look ?? ""}${r.texte ? ` Text on it: "${r.texte}".` : ""}`;

export function demandeRealisateur(script: string, refs: RefOmni[], durees: number[]) {
  return `Reference pictures:\n${refs.map(ficheRef).join("\n")}\n\nScenes (${durees.length}):\n${durees.map((d, k) => `Scene ${k + 1}: ${d} seconds`).join("\n")}\n\nScript:\n${script.replace(/@image\s*(\d+)/gi, "@$1")}`;
}

// Une seule scène réécrite : le réalisateur sait ce qui précède, et où sont les objets
export function demandeUneScene(idee: string, script: string, refs: RefOmni[], scenes: (SceneOmni | undefined)[], k: number, duree: number) {
  const s = scenes[k];
  const avant = scenes.slice(0, k).flatMap((x, i) => (x ? [`Scene ${i + 1} at @${x.lieu}: ${x.action} At the end: ${x.objets.map((o) => `@${o.id} ${o.fin}`).join("; ") || "no object"}.`] : []));
  return `${demandeRealisateur(script, refs, [duree])}\n\nWrite ONLY scene ${k + 1} of the film again, as ONE scene. What the user wants in it now:\n${idee.replace(/@image\s*(\d+)/gi, "@$1")}\n${
    s ? `Before this change it was at @${s.lieu} with ${s.gens.map((g) => `@${g.id}`).join(", ") || "nobody"}: ${s.action}\n` : ""}${avant.length ? `What happened before:\n${avant.join("\n")}` : ""}`;
}

// Essais du 31/12/2026, même image, même graine : trois actions en 5 secondes font apparaître des gens en double (VACE et Wan) ;
// une seule action reste propre. Ce que l'IA écrit en trop est retiré, en gardant d'abord ce qui touche un objet déplacé.
export const actionsMax = (duree: number) => (duree >= 8 ? 2 : 1);
export function garderActions(action: string, duree: number, bouges: string[]) {
  const phrases = action.split(/(?<=[.;!])\s+|,?\s+(?:and then|then)\s+(?=@)/).map((x) => x.trim()).filter(Boolean);
  const touche = (x: string) => bouges.some((id) => new RegExp(`@${id}\\b`).test(x));
  const gardees = new Set([...phrases].sort((a, b) => Number(touche(b)) - Number(touche(a))).slice(0, actionsMax(duree)));
  return phrases.filter((x) => gardees.has(x)).map((x) => x.replace(/[;,]$/, ".")).join(" ");
}

// Réponse incomplète : null (elle est redemandée). « connues » : images données et déjà créées
export function lireScenes(texte: string | null | undefined, connues: RefOmni[], n: number, durees: number[] = []): { creees: RefOmni[]; scenes: SceneOmni[] } | null {
  const j = json(texte);
  const brutes = liste(j?.scenes);
  if (!j || brutes.length !== n) return null;
  // Les créations reçoivent des numéros libres : une scène refaite plus tard ne remplace jamais une ancienne création
  const noms = new Map(connues.map((r) => [r.id, r.id]));
  const dejaLa = new Map<string, string>(); // objet que la photo du lieu montre déjà : dit avec des mots, sinon il serait en double
  const lieux = connues.filter((x) => x.role === "decor").map((x) => (x.look ?? "").toLowerCase()).join(" ");
  let libre = connues.filter((r) => r.creee).length;
  const creees = liste(j.new).flatMap((x): RefOmni[] => {
    const [id, role, qui, look] = [cleRef(x.id), lireRole(x.role), net(x.name, 120), net(x.look)];
    if (!id || !look || !qui || !role || !["decor", "personnage", "produit", "accessoire"].includes(role)) return [];
    // Une création déjà faite, répétée par l'IA : la même image sert encore
    if (connues.some((r) => r.id === id && (!r.creee || (r.role === role && r.qui === avecArticle(qui.replace(/[.]$/, "")))))) return [];
    const mot = qui.toLowerCase().replace(/[.,]/g, "").split(/ (?:with|of|in|on|from|made) /)[0].split(" ").at(-1)!;
    if ((role === "produit" || role === "accessoire") && new RegExp(`\\b${mot.replace(/[^a-z-]/g, "")}\\b`).test(lieux)) {
      noms.delete(id);
      dejaLa.set(id, avecArticle(qui.replace(/[.]$/, "")));
      return [];
    }
    noms.set(id, `N${++libre}`);
    return [{ id: `N${libre}`, role, qui: avecArticle(qui.replace(/[.]$/, "")), habits: net(x.clothes, 160).replace(/[.]$/, ""), look, gens: role === "personnage" ? 1 : 0, creee: true }];
  });
  const refs = new Map([...connues, ...creees].map((r) => [r.id, r]));
  const ref = (v: unknown) => refs.get(noms.get(cleRef(v)) ?? "");
  // Les numéros écrits dans les textes suivent le même changement ; un numéro inconnu perd son « @ »
  const dit = (v: unknown, max?: number) => net(v, max).replace(/@(?:image\s*)?(N?\d+)|\bN\d+\b/gi, (tout, id?: string) => { const cle = cleRef(id ?? tout); const r = noms.get(cle); return r ? `@${r}` : (dejaLa.get(cle) ?? "it"); });
  const lieuxConnus = [...refs.values()].filter((r) => r.role === "decor");
  const scenes = brutes.map((x, k): SceneOmni | null => {
    const place = ref(x.place);
    const lieu = place?.role === "decor" ? place : lieuxConnus.length === 1 ? lieuxConnus[0] : undefined;
    const bouges = liste(x.objects).flatMap((o) => (net(o.start) !== net(o.end) && ref(o.id) ? [ref(o.id)!.id] : []));
    const action = garderActions(dit(x.action), durees[k] ?? 10, bouges);
    if (!lieu || !action) return null;
    const gens = liste(x.people).flatMap((g): GensScene[] => {
      const r = ref(g.id);
      const tenue = ref(g.outfit);
      return estPersonne(r) ? [{ id: r!.id, ...(tenue?.role === "vetement" ? { tenue: tenue.id } : {}), pose: dit(g.pose, 300) || "is in the place" }] : [];
    });
    // Quelqu'un agit sans être dans la liste (« @2 walks out ») : il est là au début de la scène
    for (const [, id] of action.matchAll(/(?:^|[.;,]\s*|\band |\bthen |\bwhile )@(N?\d+)\s+(?!is not|has left)/g))
      if (estPersonne(refs.get(id)) && !gens.some((g) => g.id === id)) gens.push({ id, pose: "stands in the place, whole body visible" });
    const objets = liste(x.objects).flatMap((o): ObjetScene[] => {
      const r = ref(o.id);
      const place = (v: unknown) => dit(v, 200).replace(/[.]$/, "").replace(/@(N?\d+)/g, (m, id: string) => (refs.get(id)?.role === "decor" ? "the place" : m));
      const debut = place(o.start);
      return estObjet(r) && debut ? [{ id: r!.id, debut, fin: place(o.end) || debut }] : [];
    });
    // Un objet posé par terre : le sol doit être dans l'image, sinon l'objet reste sur la table
    const parTerre = objets.some((o) => deplace(o) && /\b(floor|ground|sand|grass)\b/i.test(o.fin));
    const cadre = dit(x.framing, 300) || "medium shot at eye level";
    const unique = <T extends { id: string }>(l: T[]) => l.filter((a, i) => l.findIndex((b) => b.id === a.id) === i);
    return { lieu: lieu.id, gens: unique(gens), foule: dit(x.crowd, 200) || undefined, objets: unique(objets), cadre: parTerre && !/wide/i.test(cadre) ? "wide shot at eye level, whole bodies and the floor visible" : cadre, action, camera: dit(x.camera, 160) || "fixed" };
  });
  return scenes.every((s) => s) ? { creees, scenes: scenes as SceneOmni[] } : null;
}

// --- 3. Mémoire : un objet déplacé reste où il a été posé ---
export const parti = (position: string) => /^(gone|removed|not visible|out of|absent)/i.test(position);
// Tenu, porté, ou placé par rapport à quelqu'un : il est mis avec les personnes, pas dans le lieu vide
export const tenu = (position: string) => /@|\b(hands?|holding|holds|held|arms?|shoulders?|carr(y|ies|ied|ying)|wears?|worn|wearing|lap|fingers|wrist|neck)\b/i.test(position.replace(/hand[- ]side/gi, "side"));
const memePlace = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9@]+/g, " ").trim() === b.toLowerCase().replace(/[^a-z0-9@]+/g, " ").trim();
export const deplace = (o: ObjetScene) => !memePlace(o.debut, o.fin);

// Écrit d'après les scènes précédentes, sans faire confiance à l'IA texte : la position de départ d'un objet est toujours
// la dernière connue dans ce lieu, et un objet posé là reste visible même si la scène n'en parle pas.
export function continuite(scenes: SceneOmni[]): SceneOmni[] {
  const memoire = new Map<string, { lieu: string; position: string }>();
  return scenes.map((s) => {
    const presents = new Set(s.gens.map((g) => g.id));
    const tenable = (p: string) => !tenu(p) || [...p.matchAll(/@(N?\d+)/g)].every((m) => presents.has(m[1]));
    const objets = s.objets.flatMap((o): ObjetScene[] => {
      const m = memoire.get(o.id);
      if (m && parti(m.position) && m.lieu === s.lieu) return [];
      if (!m || m.lieu !== s.lieu || !tenable(m.position)) return [o];
      // L'IA croyait l'objet immobile à une autre place : il ne bouge pas
      return [{ id: o.id, debut: m.position, fin: deplace(o) ? o.fin : m.position }];
    });
    for (const [id, m] of memoire) if (m.lieu === s.lieu && !parti(m.position) && !tenu(m.position) && !objets.some((o) => o.id === id)) objets.push({ id, debut: m.position, fin: m.position });
    for (const o of objets) memoire.set(o.id, { lieu: s.lieu, position: o.fin });
    return { ...s, objets };
  });
}

// --- 4. Demandes aux moteurs ---
export type Pas = { prompt: string; refs: string[] }; // refs : « @1 » images, « P… » plaque, « F… » fiche, « - » résultat du pas d'avant
type Refs = Map<string, RefOmni>;
export const parId = (refs: RefOmni[]): Refs => new Map(refs.map((r) => [r.id, r]));

// Nom d'une référence dans une phrase ; la tenue choisie remplace les vêtements de la photo
export function nomRef(refs: Refs, id: string, tenue?: string) {
  const r = refs.get(id);
  if (!r) return "it";
  const habits = estPersonne(r) ? (tenue ? refs.get(tenue)?.qui : r.habits) : "";
  return `${r.qui}${habits ? ` in ${habits}` : ""}`;
}
export const nommer = (texte: string, refs: Refs, gens: GensScene[], image: (id: string) => string = () => "") =>
  texte.replace(/@(N?\d+)/g, (_, id: string) => `${nomRef(refs, id, gens.find((g) => g.id === id)?.tenue)}${image(id)}`);

const styleDe = (refs: Refs) => [...refs.values()].filter((r) => r.role === "style").map((r) => r.look).join(" ");
const FIN_IMAGE = "One single picture, not a collage, realistic sizes and perspective, no text added.";
const rendu = (refs: Refs) => (styleDe(refs) ? `Visual style of the whole picture: ${point(styleDe(refs))}` : "Photorealistic, natural light.");
const GARDER = "Keep the exact face, hair, skin tone, body shape and clothes of each person, the exact shape, colours, label and size of each object, and the exact architecture of the place.";

// Image d'une référence que personne n'a donnée (Wan 2.2 T2V)
export function promptCreation(r: RefOmni) {
  if (r.role === "decor") return `Photograph of an empty place with nobody in it: ${point(r.look!)} Static wide shot, the whole place is visible.`;
  if (estPersonne(r)) return `Photograph on a plain light grey background: one single person alone, standing, facing the camera, whole body visible from head to shoes: ${r.qui}, ${point(r.look!)} Nobody else. Static.`;
  return `Product photograph on a plain light grey background: one single object, ${r.qui}, ${point(r.look!)} Centered, whole object visible, nothing else. Static.`;
}

// Personne habillée avec un vêtement donné, ou corps entier d'après un visage : la même fiche sert à toutes les scènes
export const cleFiche = (g: GensScene, refs: Refs) => (g.tenue ? `F${g.id}+${g.tenue}` : refs.get(g.id)?.role === "visage" ? `F${g.id}` : null);
export function pasFiche(g: GensScene, refs: Refs): Pas[] {
  const corps = "Full body from head to shoes, standing, facing the camera, plain light grey background. One single person alone. Same face, same hair, same skin tone, same age as picture 1. One single photo, not a collage.";
  if (g.tenue) return [{ prompt: `The person of picture 1 now wears exactly ${refs.get(g.tenue)!.qui} of picture 2: same colours, same pattern, same cut. ${corps}`, refs: [`@${g.id}`, `@${g.tenue}`] }];
  return [{ prompt: `The person of picture 1${refs.get(g.id)!.habits ? `, wearing ${refs.get(g.id)!.habits}` : ", wearing simple everyday clothes and shoes"}. ${corps}`, refs: [`@${g.id}`] }];
}

// Plaque : le lieu d'origine, vide, avec les objets à leur place du moment. Toujours refaite depuis les images d'origine :
// partir d'une image de scène, avec ses personnes, dédoublait les gens (essai du 31/12/2026).
const poses = (s: SceneOmni) => s.objets.filter((o) => !tenu(o.debut) && !parti(o.debut));
export function clePlaque(s: SceneOmni, refs: Refs): string | null {
  const la = poses(s);
  if (!la.length && !refs.get(s.lieu)?.gens) return null; // la photo du lieu suffit
  return `P${s.lieu}|${la.map((o) => `${o.id}:${o.debut.toLowerCase()}`).sort().join("|")}`;
}
export function pasPlaque(s: SceneOmni, refs: Refs): Pas[] {
  const la = poses(s);
  const lots = la.length ? Array.from({ length: Math.ceil(la.length / 2) }, (_, i) => la.slice(i * 2, i * 2 + 2)) : [[]];
  return lots.map((lot, i) => ({
    prompt: `${i ? "Picture 1 stays identical, with nobody in it." : "The place of picture 1, empty, with nobody in it."} ${lot
      .map((o, k) => `${maj(nomRef(refs, o.id))} from picture ${k + 2} is ${nommer(o.debut, refs, s.gens)}. There is exactly one.`).join(" ")} ${GARDER} ${rendu(refs)} ${FIN_IMAGE}`.replace(/\s+/g, " "),
    refs: [i ? "-" : `@${s.lieu}`, ...lot.map((o) => `@${o.id}`)],
  }));
}
const maj = (t: string) => t[0].toUpperCase() + t.slice(1);
const combien = (n: number) => (n === 0 ? "There is nobody in the picture." : n === 1 ? "This is the only person in the picture." : `There are exactly ${n} people in the picture, each one only once.`);

// Image de départ : la plaque, puis les personnes et ce qu'elles tiennent, deux images à la fois (le moteur en lit trois).
// Essais du 31/12/2026 : dire les vêtements de l'une pendant qu'on place l'autre mélangeait les tenues ; un objet tenu,
// cité avant que son image soit donnée, était inventé ; un objet regardé mais déjà posé apparaissait une deuxième fois.
const sansRegard = (texte: string, la: ObjetScene[]) => texte.replace(/\b(looks?|looking|gaz(?:es|ing)|star(?:es|ing))\s+(?:down\s+|up\s+)?(?:at|towards?|on)\s+@(N?\d+)/gi, (tout, mot: string, id: string) => (la.some((o) => o.id === id) ? `${mot} down` : tout));
export function pasImage(s: SceneOmni, refs: Refs): Pas[] {
  type Ajout = { ref: string; id: string; pose?: string };
  const tenus = s.objets.filter((o) => tenu(o.debut) && !parti(o.debut));
  const deQui = (o: ObjetScene) => s.gens.find((g) => o.debut.includes(`@${g.id}`))?.id ?? s.gens[0]?.id;
  // Chacun est suivi de ce qu'il tient ; celui qui tient quelque chose passe en premier : l'objet arrive avec lui
  const porteurs = [...s.gens].sort((a, b) => Number(tenus.some((o) => deQui(o) === b.id)) - Number(tenus.some((o) => deQui(o) === a.id)));
  const ajouts: Ajout[] = porteurs.flatMap((g) => [{ ref: cleFiche(g, refs) ?? `@${g.id}`, id: g.id, pose: g.pose }, ...tenus.filter((o) => deQui(o) === g.id).map((o) => ({ ref: `@${o.id}`, id: o.id }))]);
  for (const o of tenus) if (!ajouts.some((a) => a.id === o.id)) ajouts.push({ ref: `@${o.id}`, id: o.id });
  const lots = ajouts.length ? Array.from({ length: Math.ceil(ajouts.length / 2) }, (_, i) => ajouts.slice(i * 2, i * 2 + 2)) : [[]];
  const la = poses(s);
  const court = (id: string) => refs.get(id)?.qui ?? "it";
  return lots.map((lot, i) => {
    const faits = lots.slice(0, i + 1).flat().map((a) => a.id);
    // Chacun par son nom court et le numéro de son image ; ce qui est déjà dans l'image 1 est dit « de l'image 1 »
    const dire = (texte: string) => sansRegard(texte, la).replace(/@(N?\d+)/g, (_, id: string) => {
      const k = lot.findIndex((a) => a.id === id);
      if (k >= 0) return `${court(id)} from picture ${k + 2}`;
      return faits.includes(id) || la.some((o) => o.id === id) ? `${court(id)} already in picture 1` : estPersonne(refs.get(id)) ? "the other side" : court(id);
    });
    const gens = s.gens.filter((g) => faits.includes(g.id)).length;
    return {
      prompt: [
        i ? "Add to picture 1, without changing anything already there:" : `In the place of picture 1. ${maj(point(dire(s.cadre)))}`,
        ...lot.map((a, k) => {
          const nom = `${maj(court(a.id))} from picture ${k + 2}`;
          const o = tenus.find((x) => x.id === a.id);
          return o ? `${nom} is ${dire(o.debut)}: exactly the object of picture ${k + 2}, only one.` : `${nom}, dressed exactly as in picture ${k + 2}, ${point(dire(a.pose!))}`;
        }),
        s.foule ? `In the background: ${point(nommer(s.foule, refs, s.gens))}` : combien(gens),
        gens > 1 ? "Each person keeps only their own clothes." : "",
        la.length ? `Already in picture 1, not moved and not added again: ${la.map((o) => `the one and only ${court(o.id).replace(/^the /i, "")}, ${nommer(o.debut, refs, s.gens)}`).join("; ")}.` : "",
        GARDER, rendu(refs), FIN_IMAGE,
      ].filter(Boolean).join(" "),
      refs: [i ? "-" : (clePlaque(s, refs) ?? `@${s.lieu}`), ...lot.map((a) => a.ref)],
    };
  });
}

// Un objet pris ou posé ailleurs : VACE regarde ses images jusqu'à la fin ; Wan seul a fait apparaître un objet en trop, deux fois sur deux (essais du 31/12/2026)
export const moteurDe = (s: SceneOmni, choix: MoteurOmni): Exclude<MoteurOmni, "auto"> => (choix !== "auto" ? choix : s.objets.some((o) => deplace(o) && !(tenu(o.debut) && tenu(o.fin))) ? "vace" : "i2v");
export const refsVace = (s: SceneOmni, refs: Refs) => [
  ...s.gens.map((g) => cleFiche(g, refs) ?? `@${g.id}`), ...[...s.objets].sort((a, b) => Number(deplace(b)) - Number(deplace(a))).map((o) => `@${o.id}`),
].slice(0, 3);

// SkyReels part des images de référence, sans image de départ : tout est redit, et le lieu (déjà meublé) vient en dernier
export function demandeSky(s: SceneOmni, refs: Refs) {
  const la = new Set(poses(s).map((o) => o.id));
  const quoi = (id: string) => nomRef(refs, id);
  return {
    refs: [...s.gens.map((g) => cleFiche(g, refs) ?? `@${g.id}`), ...s.objets.filter((o) => !la.has(o.id) && !parti(o.debut)).map((o) => `@${o.id}`)].slice(0, 3).concat(clePlaque(s, refs) ?? `@${s.lieu}`),
    prompt: [
      `${maj(quoi(s.lieu))}, ${point(nommer(s.cadre, refs, s.gens))}`,
      ...s.gens.map((g) => `${maj(nomRef(refs, g.id, g.tenue))} ${point(nommer(g.pose, refs, []))}`),
      ...s.objets.filter((o) => !parti(o.debut)).map((o) => `There is only one ${quoi(o.id).replace(/^the /i, "")}, ${point(nommer(o.debut, refs, s.gens))}`),
      s.foule ? `In the background: ${point(nommer(s.foule, refs, s.gens))}` : combien(s.gens.length), promptVideo(s, refs),
    ].filter(Boolean).join(" "),
  };
}
export const TAILLES_SKY = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [960, 960] } as const;

export const NEGATIF_OMNI = "extra people, duplicated person, duplicated object, object appearing, object disappearing, changing clothes, changing face, deformed hands, extra fingers, text, watermark, blurry";
const sortie = (action: string) => /\b(exits?|leaves?|walks? (away|out)|goes? (out|away)|out of (the )?(frame|room|picture|shot|view|kitchen|house))\b/i.test(action);
const passage = (action: string) => /\b(out of|into) (the )?(frame|room|picture|shot|view)|\b(enters?|exits?|leaves?|walks? (away|back|in|out)|arrives?|comes? (in|back)|goes? (out|away))\b/i.test(action);
export function promptVideo(s: SceneOmni, refs: Refs) {
  const bouge = s.objets.filter(deplace);
  const camera = /fixed|static|still/i.test(s.camera) ? "The camera is fixed." : `Camera: ${point(s.camera)}`;
  return [
    point(nommer(s.action, refs, s.gens)),
    ...bouge.map((o) => (parti(o.fin) ? "" : `At the end, ${nomRef(refs, o.id)} is ${nommer(o.fin, refs, s.gens)}.${tenu(o.debut) ? "" : " The spot where it stood before is empty."}`)),
    // Sans bord nommé, la personne s'effaçait comme un fantôme (essai du 31/12/2026)
    sortie(s.action) ? "The person who leaves keeps walking, solid and fully visible, until the edge of the picture hides them completely." : "",
    "Same people, same faces, same clothes, same objects and same place throughout.", bouge.some((o) => parti(o.fin)) || s.foule || passage(s.action) ? "" : "Nobody and nothing appears or disappears.", camera, styleDe(refs) ? rendu(refs) : "",
  ].filter(Boolean).join(" ");
}

// --- 5. Contrôle : l'IA regarde l'image et compte ---
export const CONSIGNE_CONTROLE = `You check ONE picture of a film. Look at it carefully and count what is REALLY there, not what should be there. Reply with ONE JSON object only:
{"people": 0, "twice": false, "persons": [{"n": 1, "clothes_seen": "...", "clothes_ok": true}], "objects": [{"n": 1, "count": 1, "seen": "...", "same": true, "position": true}], "problem": ""}
- "people": number of people visible, even partly. Pictures on a wall or a label do not count.
- "twice": true if the same person is visible two times.
- "persons": one entry per expected person who is visible, with the number "n". First write in "clothes_seen" the clothes really visible on that body, from neck to feet, then "clothes_ok": false if a garment is missing, has another colour, or if part of the body wears the clothes of someone else.
- "objects": one entry per object of the list, with its number "n". "count" = how many of it are visible anywhere: look on the furniture AND on the floor. "seen" = its real shape and colours; "same" = false if they do not match the list; "position" = true if it is where the list says.
- "problem": one short sentence in French about a clear visible defect (deformed body, missing hand, object floating in the air), "" if none.`;
export const demandeControle = (s: SceneOmni, refs: Refs, fin = false) => {
  const objets = objetsVus(s, fin);
  return `People expected:\n${s.gens.map((g, k) => `${k + 1}. ${nomRef(refs, g.id, g.tenue)}`).join("\n") || "none"}\nObjects to look for:\n${objets.map((o, k) => `${k + 1}. ${nomRef(refs, o.id)} (${refs.get(o.id)?.look ?? ""}): expected ${nommer(fin ? o.fin : o.debut, refs, s.gens)}`).join("\n") || "none"}`;
};
const objetsVus = (s: SceneOmni, fin: boolean) => s.objets.filter((o) => !parti(fin ? o.fin : o.debut));

// Défauts en phrases courtes ; liste vide : rien vu ; null : réponse illisible. En fin de scène, quelqu'un peut être sorti du cadre.
export function lireControle(texte: string | null | undefined, s: SceneOmni, refs: Refs, fin = false): string[] | null {
  const j = json(texte);
  const vus = nombre(j?.people);
  if (!j || vus === undefined) return null;
  const voulus = s.gens.length;
  const defauts: string[] = [];
  if (j.twice === true) defauts.push("la même personne est visible deux fois");
  if (!s.foule && (fin ? vus > voulus : vus !== voulus)) defauts.push(`${vus} personne(s) au lieu de ${voulus}`);
  const gens = liste(j.persons);
  s.gens.forEach((q, k) => { if (gens.find((x) => nombre(x.n) === k + 1)?.clothes_ok === false) defauts.push(`les vêtements de ${refs.get(q.id)?.creee ? (refs.get(q.id)?.qui ?? "quelqu'un") : `@Image${q.id}`} ont changé`); });
  const objets = liste(j.objects);
  objetsVus(s, fin).forEach((o, k) => {
    const vu = objets.find((x) => nombre(x.n) === k + 1);
    const n = nombre(vu?.count);
    const nom = (refs.get(o.id)?.creee ? "" : `@Image${o.id} : `) + (refs.get(o.id)?.qui ?? "objet");
    if (n === undefined) return;
    if (n > 1) defauts.push(`${nom} est visible ${n} fois`);
    else if (n === 0 && !fin) defauts.push(`${nom} manque`);
    else if (vu?.same === false) defauts.push(`${nom} a changé d'aspect`);
    else if (n === 1 && vu?.position === false) defauts.push(`${nom} n'est pas à sa place`);
  });
  const autre = net(j.problem, 160);
  if (autre) defauts.push(autre);
  return defauts;
}

// Minutes de calcul mesurées le 31/12/2026 : image 20 s, 5 s de Wan 720p 3 à 4 min, 5 s de VACE 4 min ; chargements en plus
export const minutesOmni = (durees: number[], moteur: MoteurOmni = "auto") => Math.round(3 + durees.reduce((s, d) => s + 1 + (moteur === "sky" ? 3 : 0.75) * d, 0));
