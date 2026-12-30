// Film long : le scénario entier devient des scènes, puis des parties de 12 vidéos au plus (une partie = un projet du
// studio, fait par le même chemin que la création rapide). L'IA du PC lit le texte par blocs numérotés et répond par des
// numéros de lignes : aucune ligne ne peut être perdue ni réécrite. Sans import : testable seul (tests/scenario.test.ts).

export const SCENARIO_MAX = 400_000;
export const CLIPS_PAR_PARTIE = 12;
const BLOC_MAX = 7000; // caractères lus à la fois
const LIGNE_MAX = 400;

export type Personnage = { nom: string; genre: "homme" | "femme"; description: string };
// État d'un personnage au début d'une scène : tenue, blessures, objets portés (suivi d'une scène à l'autre)
export type Present = { nom: string; etat: string };
export type Scene = { de: number; a: number; titre: string; lieu: string; decor: string; moment: string; presents: Present[] };
export type Partie = { titre: string; lieu: string; decor: string; moment: string; presents: Present[]; texte: string; clips: number; suite: boolean };
export type Analyse = { personnages: Personnage[]; scenes: Scene[] };

export const memeNom = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Le texte en lignes courtes : une ligne très longue est coupée à ses fins de phrase
export function lignesDuScenario(texte: string): string[] {
  const sortie: string[] = [];
  for (const brut of texte.slice(0, SCENARIO_MAX).replace(/\r/g, "").split("\n")) {
    const ligne = brut.trim();
    if (!ligne) continue;
    if (ligne.length <= LIGNE_MAX) {
      sortie.push(ligne);
      continue;
    }
    let morceau = "";
    for (const phrase of ligne.match(/[^.!?…]+[.!?…]*["»”]?\s*|[.!?…]+/g) ?? [ligne]) {
      if (morceau && (morceau + phrase).length > LIGNE_MAX) {
        sortie.push(morceau.trim());
        morceau = "";
      }
      morceau += phrase;
    }
    if (morceau.trim()) sortie.push(morceau.trim());
  }
  return sortie;
}

// Blocs lus un par un (bornes comprises, numéros à partir de 1)
export function blocs(lignes: string[], max = BLOC_MAX): [number, number][] {
  const sortie: [number, number][] = [];
  let de = 1;
  let taille = 0;
  lignes.forEach((l, i) => {
    if (taille && taille + l.length > max) {
      sortie.push([de, i]);
      de = i + 1;
      taille = 0;
    }
    taille += l.length;
  });
  if (lignes.length) sortie.push([de, lignes.length]);
  return sortie;
}

export function consigneAnalyse(lignes: string[], [de, a]: [number, number], connus: Personnage[], lieux: string[], precedente?: Scene) {
  const systeme = [
    "You are the first assistant director of a film. You read one block of a screenplay, whose lines are numbered, and cut it into scenes.",
    "A new scene starts when the place changes, when time jumps, or when the people present change completely. A continuous conversation, fight or action in one place is ONE scene.",
    "Answer with ONLY one JSON object:",
    '{"characters":[{"name":"…","gender":"man|woman","look":"age, hair, build, usual clothes, in English"}],',
    '"scenes":[{"from":first line number,"to":last line number,"title":"short title in the language of the screenplay","place":"short place name","set":"the place in one English sentence: what is seen, indoor or outdoor","time":"morning|day|evening|night","continues":true or false,"present":[{"name":"…","proof":"the exact words of the screenplay that say it, copied; empty if none","state":"what those words change on this person, in English: wound and where, other clothes, dirt, object carried; empty if no proof"}]}]}',
    "Rules:",
    "- Scenes follow each other without any gap: every line number of the block belongs to exactly one scene.",
    "- Character names: exactly the known names below when it is the same person (also when the text uses a nickname, \"he\", \"the father\"…). Add only people who are visible on screen; never a narrator, never a crowd.",
    "- Same thing for places: reuse the exact known place name when it is the same place.",
    "- \"present\": every person visible in the scene, the most important first.",
    "- \"state\" is how the person looks at the very START of the scene, before its events: what happens during the scene shows from the next scene on. It carries on from scene to scene: a wound, other clothes, a bandage stay until the text heals, changes or removes them. Translate the proof word for word: never guess (a fall does not tear a shirt, a fight does not always wound).",
    "- The screenplay may be in Malagasy: maraina = morning, atoandro = day, hariva = evening, alina = night; ratra, maratra = wound, wounded; ra = blood; handrina = forehead, takolaka = cheek, loha = head, tanana = hand, sandry = arm, tongotra = leg or foot, molotra = lip, maso = eye; rovitra = torn; akanjo = clothes; lena = wet; mbola = still; lavo = falls.",
    "- \"continues\" is true only for the first scene of the block, when it is the rest of the previous scene.",
  ].join("\n");
  const demande = [
    connus.length ? `Known characters: ${connus.map((p) => `${p.nom} (${p.genre === "femme" ? "woman" : "man"}${p.description ? `, ${p.description}` : ""})`).join("; ")}.` : "No known character yet.",
    lieux.length ? `Known places: ${lieux.join("; ")}.` : "No known place yet.",
    precedente
      ? `Previous scene: "${precedente.titre}", place ${precedente.lieu}. State of the people at that moment: ${precedente.presents.map((p) => `${p.nom}: ${p.etat || "as usual"}`).join("; ") || "nobody"}.`
      : "This is the beginning of the film.",
    "",
    "Block:",
    ...lignes.slice(de - 1, a).map((l, i) => `${de + i}. ${l}`),
  ].join("\n");
  return { systeme, demande };
}

const texteDe = (v: unknown, max = 300) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

// Réponse de l'IA pour un bloc, remise d'aplomb : scènes triées, sans trou ni recouvrement, noms connus gardés
export function lireAnalyse(reponse: string, [de, a]: [number, number], connus: Personnage[], lignes: string[] = []): (Analyse & { suite: boolean }) | null {
  const debut = reponse.indexOf("{");
  const fin = reponse.lastIndexOf("}");
  if (debut < 0 || fin <= debut) return null;
  let brut: { characters?: unknown; scenes?: unknown };
  try {
    brut = JSON.parse(reponse.slice(debut, fin + 1));
  } catch {
    return null;
  }
  const objets = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object") : []);
  const personnages = [...connus];
  const nomConnu = (nom: string) => personnages.find((p) => memeNom(p.nom) === memeNom(nom))?.nom;
  for (const c of objets(brut.characters)) {
    const nom = texteDe(c.name, 60);
    if (!memeNom(nom)) continue;
    const deja = personnages.find((p) => memeNom(p.nom) === memeNom(nom));
    const description = texteDe(c.look);
    if (deja) deja.description ||= description;
    else personnages.push({ nom, genre: /^(?:wom|fem|girl)/i.test(texteDe(c.gender)) ? "femme" : "homme", description });
  }
  // Un état n'est gardé que si sa preuve est vraiment dans le scénario : l'IA inventait une chemise déchirée (19/12/2026)
  const texteLu = ` ${memeNom(lignes.slice(0, a).join(" "))} `;
  const prouve = (preuve: string) => !lignes.length || (memeNom(preuve).length > 2 && texteLu.includes(memeNom(preuve)));
  const lues = objets(brut.scenes)
    .map((s) => ({
      de: Math.round(Number(s.from)),
      suite: s.continues === true,
      titre: texteDe(s.title, 90),
      lieu: texteDe(s.place, 60),
      decor: texteDe(s.set),
      moment: texteDe(s.time, 20).toLowerCase(),
      presents: objets(s.present).flatMap((p) => {
        const nom = nomConnu(texteDe(p.name, 60));
        return nom ? [{ nom, etat: prouve(texteDe(p.proof)) ? texteDe(p.state) : "" }] : [];
      }),
    }))
    .filter((s) => Number.isFinite(s.de) && s.de >= de && s.de <= a)
    .sort((x, y) => x.de - y.de)
    .filter((s, i, l) => i === 0 || s.de > l[i - 1].de);
  if (!lues.length) return null;
  lues[0].de = de;
  const scenes = lues.map(({ suite: _, ...s }, i) => ({
    ...s,
    titre: s.titre || s.lieu || `Scène ${i + 1}`,
    a: i + 1 < lues.length ? lues[i + 1].de - 1 : a,
    presents: s.presents.filter((p, k, l) => l.findIndex((q) => q.nom === p.nom) === k),
  }));
  return { personnages, scenes, suite: lues[0].suite };
}

// Toutes les scènes du film, bloc après bloc ; la première scène d'un bloc peut prolonger la dernière du précédent
export function ajouterBloc(scenes: Scene[], bloc: Analyse & { suite: boolean }): Scene[] {
  const [premiere, ...reste] = bloc.scenes;
  const derniere = scenes[scenes.length - 1];
  if (!bloc.suite || !derniere || !premiere) return [...scenes, ...bloc.scenes];
  const nouveaux = premiere.presents.filter((p) => !derniere.presents.some((q) => q.nom === p.nom));
  return [...scenes.slice(0, -1), { ...derniere, a: premiere.a, presents: [...derniere.presents, ...nouveaux] }, ...reste];
}

// Nombre de vidéos de 5 s d'un texte : les paroles à leur vitesse, les gestes à environ 16 mots par vidéo
export function clipsDuTexte(texte: string): number {
  const dits = [...texte.matchAll(/[«“"]([^»”"]+)[»”"]/g)].map((m) => m[1]);
  // Format scénario : « NOM : réplique »
  const apresNom = texte.split("\n").flatMap((l) => l.match(/^[\p{L}][\p{L}' .-]{0,30}\s*:\s*(.+)$/u)?.[1] ?? []).filter((l) => !/[«“"]/.test(l));
  const mots = (l: string[]) => l.join(" ").split(/\s+/).filter(Boolean).length;
  const parles = mots(dits) + mots(apresNom);
  const total = mots([texte]);
  return Math.max(1, Math.ceil(parles / 11 + Math.max(0, total - parles) / 16));
}

// Les scènes deviennent des parties de 12 vidéos au plus. Durée demandée : les vidéos sont partagées selon la place de
// chaque scène dans le texte ; sinon la longueur du texte décide.
export function partiesDuFilm(lignes: string[], scenes: Scene[], secondes?: number): Partie[] {
  const texte = (s: Scene) => lignes.slice(s.de - 1, s.a).join("\n");
  const naturels = scenes.map((s) => clipsDuTexte(texte(s)));
  const somme = naturels.reduce((x, y) => x + y, 0);
  const voulu = secondes ? Math.max(scenes.length, Math.round(secondes / 5)) : somme;
  // Plus forts restes : la somme tombe juste, et chaque scène garde au moins une vidéo
  const exacts = naturels.map((n) => (n * voulu) / somme);
  const clips = exacts.map((x) => Math.max(1, Math.floor(x)));
  const ordre = exacts.map((x, i) => [x - Math.floor(x), i]).sort((x, y) => y[0] - x[0]);
  for (let reste = voulu - clips.reduce((x, y) => x + y, 0), k = 0; reste > 0 && ordre.length; reste--, k++) clips[ordre[k % ordre.length][1]]++;
  return scenes.flatMap((s, i) => {
    const l = lignes.slice(s.de - 1, s.a);
    // Pas plus de morceaux que de lignes : un texte d'une ligne ne se coupe pas
    const n = Math.min(Math.ceil(clips[i] / CLIPS_PAR_PARTIE), l.length);
    const poids = l.map((x) => x.length);
    const total = poids.reduce((x, y) => x + y, 0);
    const morceaux: string[][] = Array.from({ length: n }, () => []);
    let vu = 0;
    l.forEach((x, k) => {
      const restantes = l.length - k;
      let m = Math.min(n - 1, Math.floor((vu / total) * n));
      // Chaque morceau reçoit au moins une ligne
      const vides = morceaux.findIndex((y) => !y.length);
      if (vides >= 0 && (m > vides || n - vides >= restantes)) m = vides;
      morceaux[m].push(x);
      vu += poids[k];
    });
    const base = Math.floor(clips[i] / n);
    return morceaux.map((x, m) => ({
      titre: n > 1 ? `${s.titre} (${m + 1}/${n})` : s.titre,
      lieu: s.lieu,
      decor: s.decor,
      moment: s.moment,
      presents: s.presents,
      texte: x.join("\n"),
      clips: Math.min(CLIPS_PAR_PARTIE, base + (m < clips[i] % n ? 1 : 0)),
      suite: m > 0,
    }));
  });
}

// Ce que l'IA des vidéos reçoit avant le texte de la partie : qui est là, où, et dans quel état
export function contexteDePartie(p: Pick<Partie, "lieu" | "decor" | "moment" | "presents">, personnages: Personnage[]): string {
  const qui = p.presents.map((x) => {
    const f = personnages.find((y) => y.nom === x.nom);
    return `${x.nom} (${f?.genre === "femme" ? "woman" : "man"})${x.etat ? `, now: ${x.etat}` : ""}`;
  });
  const cotes = ["on the left", "on the right"];
  return [
    `[Scene notes, do not say aloud. Place: ${p.lieu}${p.decor ? `, ${p.decor}` : ""}${p.moment ? `, ${p.moment}` : ""}.`,
    qui.length === 2 ? `On the photo: ${qui.map((q, i) => `${q}, stands ${cotes[i]}`).join("; ")}.` : qui.length ? `On the photo, from left to right: ${qui.join("; ")}.` : "Nobody is on the photo.",
    "Wounds, clothes and objects stay the same during the whole scene unless the text changes them.]",
  ].join(" ");
}

// Image de départ d'une partie, faite avec les photos d'origine : personnages (2 par passe), puis lieu
// Blessures à part : demandées avec tout le reste, elles donnaient des traits gravés puis un visage couvert de sang (essais du
// 20/12/2026). L'image est faite sans elles, contrôlée, et elles sont ajoutées seules, en dernier.
export const estBlessure = (etat: string) => /\b(?:wound\w*|cuts?|injur\w+|bleed\w*|blood\w*|scratch\w*|graz\w+|bruis\w+)\b/i.test(etat);
export const sansBlessures = <T extends Pick<Partie, "presents">>(p: T): T => ({ ...p, presents: p.presents.map((x) => (estBlessure(x.etat) ? { ...x, etat: "" } : x)) });

// Phrases courtes et affirmatives : « thin line », « size of a coin », « not a tattoo » étaient dessinés à la lettre.
// avecPhoto : photos d'origine données en plus, pour que cette dernière passe ne change pas les visages.
export function consigneBlessures(p: Pick<Partie, "presents">, personnages: Personnage[], avecPhoto: { nom: string; image: number }[]): string {
  const n = p.presents.length;
  const qui = (x: Present) => {
    const i = p.presents.indexOf(x);
    const genre = personnages.find((y) => y.nom === x.nom)?.genre === "femme" ? "woman" : "man";
    return `the ${genre}${n === 1 ? "" : n === 2 ? (i ? " on the right" : " on the left") : ` in position ${i + 1} from the left`}`;
  };
  const photos = avecPhoto.flatMap((y) => {
    const x = p.presents.find((z) => z.nom === y.nom);
    return x ? [`The face, hair, clothes and shoes of ${qui(x)} are exactly those of image ${y.image}.`] : [];
  });
  return [
    ...p.presents.filter((x) => estBlessure(x.etat)).map((x) => `Edit image 1: ${qui(x)} has this injury: ${x.etat.trim().replace(/[.\s]+$/, "")}. It is a small fresh red graze with a little blood, realistic skin.`),
    ...photos,
    "Keep everything else of image 1 unchanged.",
  ].join(" ");
}

// Place et posture de chacun à la première seconde, demandées à l'IA texte (le scénario est souvent en malgache)
export const consignePose = (p: Pick<Partie, "texte" | "presents">) =>
  `${p.texte.slice(0, 1500)}\n\nPeople who must ALL be visible in the first frame, from left to right: ${p.presents.map((x) => x.nom).join(", ")}.\nIn ONE English sentence of at most 40 words, say the posture and position of each of them at the very FIRST second of this scene, before anything happens (standing, sitting on what, kneeling, what they hold). Use their names. An object belongs only to the person the scene gives it to; nobody's face or mouth is covered. Never mention clothes, hair, injuries or feelings.`;

// Planche : les photos de plusieurs personnages côte à côte dans une seule image (trois au plus, dans l'ordre des places). Essai
// du 30/12/2026, trois personnages : ajoutés un par un, un inconnu prenait la place du deuxième, puis le troisième
// remplaçait le deuxième (aucune image juste sur 4) ; tous d'un coup depuis la planche : 4 images justes sur 4.
export const PAR_PLANCHE = 3;

// Objets dont la scène a besoin (pris, donnés, ouverts…), visibles dès la première image. Film d'essai du 30/12/2026 : ni la table
// ni le panier à prendre n'étaient sur une image pourtant juste pour les trois personnes.
export const consigneObjets = (p: Pick<Partie, "texte">, lexique = "", lieuVu = false) =>
  `${lexique ? `${lexique}\n\n` : ""}${p.texte.slice(0, 1500)}${lieuVu ? "\n\nThe picture shows the place of this scene: an object that is already in it is named as it looks there (kind, material, colours) and where it is there." : ""}\n\nWhich objects do the people of this scene take, give, open, carry, use or sit on, that already exist at the very FIRST second? At most 3, only those the text names, each with where it is at that first second, in at most 12 English words ("a round basket on a wooden table"). Never people, clothes, buildings or the ground. Then "taken": among them, only what is picked up, given or carried away during the scene, named alone, without what it rests on ("a round basket"); never furniture people sit on or doors. Answer with ONLY this JSON: {"objects": ["…"], "taken": ["…"]}. Nothing: {"objects": [], "taken": []}.`;
export function lireObjets(r: string | null, cle: "objects" | "taken" = "objects"): string[] {
  const liste = r?.match(new RegExp(`"${cle}"\\s*:\\s*\\[([^\\]]*)\\]`))?.[1] ?? "";
  return [...liste.matchAll(/"([^"]{3,120})"/g)].map((m) => m[1].replace(/[.\s]+$/, "").trim()).filter(Boolean).slice(0, 3);
}
export function consigneImage(
  p: Pick<Partie, "lieu" | "decor" | "moment" | "presents">,
  personnages: Personnage[],
  avecPhoto: { nom: string; image: number; photo?: number }[],
  imageLieu: number | null,
  format: string,
  pose?: string | null,
  objets: string[] = [],
): string {
  const ligne = p.presents.map((x, i) => {
    const photo = avecPhoto.find((y) => y.nom === x.nom);
    const f = personnages.find((y) => y.nom === x.nom);
    const place = p.presents.length === 1 ? "" : p.presents.length === 2 ? (i ? " on the right" : " on the left") : ` in position ${i + 1} from the left`;
    return (
      (photo?.photo
        ? `${x.nom}${place}: the ${f?.genre === "femme" ? "woman" : "man"} of photo ${photo.photo} from the left of image ${photo.image}, with the same face, hairstyle, body, clothes and shoes${f?.description ? ` (${f.description})` : ""}`
        : photo
          ? `${x.nom}${place}: the ${f?.genre === "femme" ? "woman" : "man"} of image ${photo.image} and of no other image: the face, hairstyle, body, clothes and shoes of image ${photo.image}${f?.description ? ` (${f.description})` : ""}`
          : `${x.nom}${place}: a ${f?.genre === "femme" ? "woman" : "man"}${f?.description ? `, ${f.description}` : ""}`) + (x.etat ? `, with this state now: ${x.etat}` : "")
    );
  });
  const n = p.presents.length;
  const planches = [...new Set(avecPhoto.filter((x) => x.photo).map((x) => x.image))];
  return [
    `Photorealistic cinematic film still, ${format} frame.`,
    ...planches.map((k) => `Image ${k} is a casting sheet: separate photos of ${avecPhoto.filter((x) => x.image === k).length} different people, side by side. Nothing of its background or of its panels remains.`),
    n ? `Exactly ${n} ${n > 1 ? "people" : "person"} in the image: ${ligne.join("; ")}.` : "No person in the image.",
    imageLieu
      ? `The place is exactly the one of image ${imageLieu}: same architecture, ground, plants, furniture, objects and colours${p.moment ? `, but lit as at this time of day: ${p.moment}, the people and the place still clearly readable` : " and light"}. Ignore any person in image ${imageLieu}.`
      : `The place: ${p.lieu}${p.decor ? `, ${p.decor}` : ""}. Do not keep the background of the photos of the people.`,
    p.moment ? `Time: ${p.moment}.` : "",
    objets.length ? `Clearly visible, not hidden by anyone and seen only once each: ${objets.join("; ")}. The people leave free space around ${objets.length > 1 ? "these objects" : "this object"}.` : "",
    // Essai du 19/12/2026 : la femme en robe jaune portait la chemise et le pantalon de l'homme d'à côté
    n > 1 ? "Each person keeps their OWN outfit and hairstyle: never give one person's clothes, shoes or hair to another, never dress two people alike." : "",
    // Essai du 20/12/2026 : personnes accroupies cadrées de près, têtes coupées dès qu'elles se levaient
    n > 2 ? "All of them are at the same distance from the camera, at the same scale, side by side with space between them." : "",
    n ? "Wide shot: every person's whole body is visible from head to feet, with space around them, each person seen only once, faces sharp and clearly lit. The feet and shoes of everyone are inside the frame. The camera is far enough back that a person who is sitting, kneeling or crouching could stand up and still have the whole head inside the frame, with empty space above." : "",
    n ? `Opening moment: ${pose || "everyone stands naturally, as at the start of the scene."} This is about posture and position only, never about clothes. Every face is fully visible from forehead to chin, turned towards the camera or three-quarter: no hand, cloth or object covers a face or a mouth.` : "",
    "One single photo filling the whole frame: no collage, no text, no watermark. Natural anatomy: two arms, two hands, five fingers.",
    avecPhoto.length ? "Keep every face exactly as in its reference photo: do not beautify, rejuvenate or mix the faces." : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// Trois personnes ou plus à l'image : la vidéo qui parle ne montre que celle qui parle, de plus près, comme au cinéma. Le
// moteur de parole ne connaît que deux côtés (gauche, droite), et dans le plan large celui qui parle pouvait être de dos, tout
// petit, le visage changé (film d'essai du 30/12/2026).
// « intention » du plan : PLAN_PARLE:<nom> ; son image est faite par le réalisateur, depuis la fin du plan large d'avant.
export const PLAN_PARLE = "plan-parle";
export const celuiQuiParle = (intention?: string | null) => (intention?.startsWith(`${PLAN_PARLE}:`) ? intention.slice(PLAN_PARLE.length + 1) : null);

// LTX garde la première image en mémoire pendant les vidéos enchaînées, pour les visages et les tenues. Un objet pris depuis y est
// encore à sa place d'avant, et il revenait en double (film d'essai du 30/12/2026 : deux paniers ; un seul avec l'image sans objet).
// Cette image sans objet est rangée à côté de l'autre.
export const cheminSansObjets = (image: string) => image.replace(/\.jpg$/, "-sans.jpg");
export const consigneSansObjets = (pris: string[]) =>
  `Edit image 1: remove ${pris.join(" and ")}, with everything in or on ${pris.length > 1 ? "them" : "it"}. What ${pris.length > 1 ? "they rest" : "it rests"} on stays at the same place and is completely empty there; what was behind is rebuilt.\nEverything else is unchanged: the same people at the same place, with the same faces, hairstyles, clothes, shoes and poses, the same furniture, place, light and colours. No text, no watermark.`;

// Ce que chacun tient à la fin du plan large (demandé à l'IA qui voit l'image) : l'objet doit rester dans ses mains. Tous dans la même
// question : un par un, le même panier était donné à deux personnes. avant : ce que montrait le plan ; de dos à la dernière image,
// la personne « ne tenait rien » (30/12/2026)
export const consigneTient = (gens: Personnage[], avant = "") =>
  `${avant ? `What just happened, up to this film still: ${avant.slice(0, 1200)}\n\n` : ""}Look at this film still. The people:\n${gens.map((x) => `- ${x.nom}, a ${x.genre === "femme" ? "woman" : "man"}: ${x.description}`).join("\n")}\nFor each of them: what object do they hold or carry in their hands, right now? Clothes, and an object on a table, do not count. One object is in the hands of ONE person only. When two people touch the same object, a hand-over is ending: it belongs to the one who RECEIVES it in what just happened, never to the one who gives it. When hands are hidden or a person is seen from behind, answer from what just happened: an object they took and did not give or put down is still in their hands. Answer with ONLY this JSON, one entry per person: [{"person": "the name", "holds": "the object in 4 to 12 words: material, shape, colours, or empty", "hands": 0, 1 or 2, "size": "small" when it fits in one hand (cup, phone, letter, key), "big" when it is as large as a basket, a box or a cake}].`;
// Un grand objet se porte à deux bras, même quand une seule main se voit (Soa et son panier, 30/12/2026)
export function lireTient(r: string | null, nom: string): string | null {
  const sien = [...(r ?? "").matchAll(/\{[^{}]*\}/g)].map((m) => m[0]).find((o) => memeNom(o.match(/"person"\s*:\s*"([^"]*)"/)?.[1] ?? "") === memeNom(nom));
  const objet = sien?.match(/"holds"\s*:\s*"([^"]*)"/)?.[1].replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();
  if (!sien || !objet || /^(?:none|nothing|empty|no\b|n\/a)/i.test(objet) || /"hands"\s*:\s*0/.test(sien)) return null;
  return `${objet.slice(0, 160)}, ${/"hands"\s*:\s*1\b/.test(sien) && !/"size"\s*:\s*"big"/.test(sien) ? "in one hand" : "with both hands"}`;
}

// Deux réponses du même avis (tient quelque chose, ou rien) : la dernière des deux. null : il faut redemander
export function accord(avis: (string | null)[]): { tient: string | null } | null {
  for (const pris of [true, false]) {
    const memes = avis.filter((x) => Boolean(x) === pris);
    if (memes.length > 1) return { tient: memes[memes.length - 1] };
  }
  return null;
}

// Image 1 : la photo de référence de la personne ; image 2 : la dernière image du plan large. Dans l'autre ordre, le plan large
// servait de base et la personne y était ajoutée une deuxième fois (30/12/2026 : 1 image juste sur 6, contre 6 sur 6)
export function consignePlanParle(x: Personnage, format: string, tient: string | null): string {
  const [qui, il, son] = x.genre === "femme" ? ["woman", "She", "Her"] : ["man", "He", "His"];
  return [
    `Photorealistic cinematic film still, ${format} frame, medium shot from the hips up of the ${qui} of image 1, alone. Exactly 1 person in the image.`,
    `Same face, age, hairstyle, body and clothes as in image 1${x.description ? ` (${x.description})` : ""}.`,
    tient ? `${il} holds ${tient}, at the height of the waist: the same object as in image 2.${/with both hands$/.test(tient) ? ` ${il} carries it hugged against the belly: one forearm passes under it and bears its weight, the other hand is flat on its side, both arms wrapped around it. No hand is on its handle or its top.` : ""} This object is seen only once in the picture.` : `${son} hands are empty, the arms relaxed along the body.`,
    "The background of image 1 is replaced by the place of image 2: same architecture, ground, plants, furniture, colours and light, slightly out of focus. The people of image 2 are not in this picture: nobody behind, nobody beside.",
    `The person is near the middle of the frame, the head fully inside the frame with space above it. The chest and the face are turned to the camera, both eyes fully visible, never in profile, even when the person is seen from the side in image 2; the person looks at someone just beside the camera, mouth closed, about to speak. No hand or object covers the face.`,
    "Nothing is added: no jewellery that is not in image 1, no furniture or object that is not in image 2, no dark or blurred shape in front of the camera or at the edges.",
    "One single photo filling the whole frame: no collage, no text, no watermark. Natural anatomy: two arms, two hands, five fingers. Keep the face exactly as in image 1: do not beautify, rejuvenate or change it.",
  ].join("\n");
}

// Le lieu vu de loin impose souvent la personne en pied (30/12/2026 : 3 images sur 3, même avec la photo coupée à la taille) :
// l'image est alors recadrée autour d'elle, à la même proportion
export const CONSIGNE_CADRE = `Look at the person in this picture. In percent of the picture (0 = left or top edge, 100 = right or bottom edge), answer with ONLY this JSON: {"feet": true or false (are the feet visible?), "head_x": the middle of the head from the left, "head_top": the top of the hair from the top, "feet_bottom": the lowest point of the feet from the top, or 0 when they are not visible, "eyes": how many eyes of the person are clearly visible, 0, 1 or 2}.`;
// De profil, la bouche qui parle ne se voit pas (essai du 30/12/2026 : Rabe tourné comme à la fin du plan large)
export const deProfil = (r: string | null) => /"eyes"\s*:\s*"?[01]\b/.test(r ?? "");
export function recadrage(r: string | null): { x: number; y: number; part: number } | null {
  const n = (cle: string) => Number(r?.match(new RegExp(`"${cle}"\\s*:\\s*"?(\\d+(?:\\.\\d+)?)`))?.[1] ?? NaN) / 100;
  const [tete, haut, pieds] = [n("head_x"), n("head_top"), n("feet_bottom")];
  // Les hanches se calculent : demandées, une tunique longue les faisait placer à son ourlet
  const hanches = haut + 0.53 * (pieds - haut);
  if (!/"feet"\s*:\s*true/.test(r ?? "") || !(tete >= 0 && tete <= 1) || !(haut >= 0 && pieds <= 1 && pieds - haut > 0.35)) return null;
  // Un peu d'air au-dessus de la tête et un peu sous les hanches ; jamais moins de la moitié de l'image, pour garder un visage net
  const y = Math.max(0, haut - 0.05);
  const part = Math.min(1, Math.max(0.5, hanches + 0.05 - y));
  return part > 0.85 ? null : { part, y: Math.min(y, 1 - part), x: Math.min(Math.max(0, tete - part / 2), 1 - part) };
}

// Ce que fait la personne pendant sa réplique (les gestes de l'histoire sont dans les autres vidéos)
// Le plan serré dure sa réplique, un souffle en plus : à 5 s fixes, la personne restait muette 2,4 à 3,2 s (30/12/2026)
export const dureeParlee = (voix: number) => Math.round((voix + 0.8) * 100) / 100;

// tient : l'objet en main (voir lireTient). Les gestes de conversation du studio ouvraient les deux mains et le panier flottait
// devant Rabe (30/12/2026) : OBJET_TENU fait partir le plan sans ces gestes (voir production.ts)
export const OBJET_TENU = "The object never leaves the hand that holds it";
export function actionPlanParle(x: Personnage, tient: string | null = null): string {
  const [qui, il, son] = x.genre === "femme" ? ["woman", "She", "her"] : ["man", "He", "his"];
  return `Medium shot of one ${qui}, alone in the frame. ${il} speaks to someone standing just beside the camera, with clear lip movements, a lively look, natural blinking and small movements of the head and shoulders. ${tient ? `From the first to the last frame ${il.toLowerCase()} holds ${tient}. ${OBJET_TENU}: the fingers stay closed around it and carry its weight${/in one hand$/.test(tient) ? ", only the free hand makes one small gesture" : ", both hands stay on it, the arms rest, only the head, the face and the shoulders accompany the words"}.` : `What is in ${son} hands stays in ${son} hands.`} The plants and the light behind move softly. The camera stays still.`;
}

// Contrôle de l'image de départ : la bonne personne à la bonne place, avec ses cheveux, sa tenue et ses chaussures
export function consigneControle(p: Pick<Partie, "presents">, personnages: Personnage[], objets: string[] = []): string {
  const qui = p.presents.flatMap((x, i) => {
    const f = personnages.find((y) => y.nom === x.nom);
    return f?.description ? [`${i + 1}. ${x.nom}, number ${i + 1} from the left: ${f.description}${x.etat ? ` Allowed change: ${x.etat}.` : ""}`] : [];
  });
  return [
    "Look at this film still and compare it with what was asked.",
    qui.length ? `Expected people:\n${qui.join("\n")}` : "",
    objets.length ? `Expected objects: ${objets.map((o, i) => `${i + 1}. ${o}`).join("; ")}. Add to the JSON "objects": [{"object": "…", "visible": true or false}], one per expected object; false when it is not in the picture.` : "",
    'Answer with ONLY this JSON: {"people": number of people really visible (not statues, drawings or reflections), "check": [{"name": "…", "seen": "what this person really wears and their hair, in a few words", "hair": true or false, "clothes": true or false, "shoes": true or false, "feet": true or false, "face": true or false, "state": true or false}]}',
    "true means the same garment type and colour, the same hairstyle, the same kind of shoes; small differences of light are fine; true when that part is hidden.",
    '"feet" is true only when the feet or shoes of this person are inside the frame. "face" is false when a hand, a cloth or an object hides part of the face, or when the person is seen from behind. "state" is false when an allowed change is missing, or when an injury looks like a drawing, engraved lines or a tattoo instead of real broken skin, or covers much more skin than described; true when there is no allowed change.',
  ]
    .filter(Boolean)
    .join("\n");
}

// Écart entre l'image et la demande : 0 = juste ; null = réponse illisible
export function ecartImage(reponse: string | null, attendus: number): { ecart: number; defauts: string[] } | null {
  const n = reponse?.match(/"people"\s*:\s*(\d+)/)?.[1];
  if (!reponse || n === undefined) return null;
  const defauts: string[] = Number(n) === attendus ? [] : [`${n} personne(s) au lieu de ${attendus}`];
  for (const m of reponse.matchAll(/\{[^{}]*"name"\s*:\s*"([^"]*)"[^{}]*\}/g))
    for (const [cle, nom] of [["hair", "cheveux"], ["clothes", "tenue"], ["shoes", "chaussures"], ["feet", "cadrage"], ["face", "visage caché"], ["state", "blessure ou état"]]) if (new RegExp(`"${cle}"\\s*:\\s*false`).test(m[0])) defauts.push(`${m[1]} : ${nom}`);
  for (const m of reponse.matchAll(/\{[^{}]*"object"\s*:\s*"([^"]*)"[^{}]*"visible"\s*:\s*false[^{}]*\}/g)) defauts.push(`objet absent : ${m[1]}`);
  return { ecart: 3 * Math.abs(Number(n) - attendus) + defauts.length, defauts };
}

// Répliques du scénario avec la personne qui les dit : « Rasoa : « … » », « Rasoa : … », ou « … », hoy Rasoa. L'IA se trompait
// de personne d'une scène à l'autre (20/12/2026 : Rasoa avec une voix d'homme) ; le scénario, lui, le dit.
const lettres = (t: string) => t.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");
export function repliquesDuTexte(texte: string, personnages: Pick<Personnage, "nom">[]): { nom: string | null; texte: string }[] {
  const connu = (t: string) => {
    const mots = ` ${memeNom(t.replace(/\([^)]*\)/g, " "))} `;
    return [...personnages].sort((a, b) => b.nom.length - a.nom.length).find((x) => memeNom(x.nom) && mots.includes(` ${memeNom(x.nom)} `))?.nom ?? null;
  };
  return texte.split("\n").flatMap((ligne) => {
    const citees = [...ligne.matchAll(/«([^»]+)»|“([^”]+)”|"([^"]+)"/g)].map((m) => {
      const avant = ligne.slice(0, m.index).match(/([^.!?»”":]{1,80}):\s*$/)?.[1];
      const apres = ligne.slice(m.index + m[0].length).match(/^[\s,]*(?:hoy|dit|said|says)\s+([^.!?«“"]{1,60})/i)?.[1];
      return { nom: (avant && connu(avant)) || (apres && connu(apres)) || null, texte: (m[1] ?? m[2] ?? m[3]).trim() };
    });
    if (citees.length) return citees.filter((x) => lettres(x.texte));
    const m = ligne.match(/^\s*([^:]{1,60}):\s*(\S.*)$/);
    const nom = m && memeNom(m[1].replace(/\([^)]*\)/g, " ")).split(" ").length <= 4 ? connu(m[1]) : null;
    return nom ? [{ nom, texte: m![2].trim() }] : [];
  });
}

export function quiDit(replique: string, propose: string | undefined, texte: string, personnages: Personnage[]): Personnage | null {
  const dite = lettres(replique);
  const noms = dite ? repliquesDuTexte(texte, personnages).flatMap((x) => (x.nom && (lettres(x.texte).includes(dite) || dite.includes(lettres(x.texte))) ? [x.nom] : [])) : [];
  const voulu = noms.find((n) => memeNom(n) === memeNom(propose ?? "")) ?? noms[0] ?? propose;
  return voulu ? (personnages.find((x) => memeNom(x.nom) === memeNom(voulu)) ?? null) : null;
}

// Répliques du scénario que l'IA n'a mises dans aucune vidéo (essai du 20/12/2026 : « Misaotra anao, Rasoa. » n'était que dans
// la description, sans la voix du personnage)
export function repliquesManquantes(texte: string, dites: string[], personnages: Pick<Personnage, "nom">[] = []): string[] {
  const tout = lettres(dites.join(" "));
  return repliquesDuTexte(texte, personnages).map((x) => x.texte).filter((x) => !tout.includes(lettres(x)));
}

// Une voix par personnage pour tout le film : celle choisie, sinon une voix de son genre encore libre, dans l'ordre reçu
// (les naturelles d'abord), jamais une voix d'une autre langue. Une voix déjà donnée ne change plus.
export function voixDuFilm(
  personnages: Personnage[],
  choisies: Record<string, string>,
  deja: Record<string, string>,
  voix: { id: string; genre: string; autreLangue?: boolean }[],
): Record<string, string> {
  const existe = (id?: string) => (id && voix.some((v) => v.id === id) ? id : undefined);
  const r: Record<string, string> = {};
  const cle = (x: Personnage) => x.nom.trim().toLowerCase();
  for (const x of personnages) {
    const id = existe(choisies[cle(x)]) ?? existe(deja[cle(x)]);
    if (id) r[cle(x)] = id;
  }
  for (const x of personnages) {
    if (r[cle(x)]) continue;
    const genre = voix.filter((v) => v.genre === x.genre && !v.autreLangue);
    const prises = Object.values(r);
    const id = (genre.find((v) => !prises.includes(v.id)) ?? genre[0] ?? voix[0])?.id;
    if (id) r[cle(x)] = id;
  }
  return r;
}
