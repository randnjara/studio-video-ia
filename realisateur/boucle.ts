// Film long, étape par étape. Tout l'état est dans la base (films, film_parties) : après une coupure, la boucle relit la
// base et continue à la partie en cours. Les vidéos elles-mêmes sont envoyées et suivies par la file habituelle du
// studio (la passerelle appelle /api/file-locale toutes les 15 s).
import { execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat, statfs, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { SERVEURS_LOCAUX } from "@/lib/gpu-local";
import { cheminFilm, lancerFilm } from "@/lib/film";
import { ARRETE_A_LA_DEMANDE, arreterEssais } from "@/lib/production";
import { langueParlee } from "@/lib/voix-auto";
import { lancerPhotoRunPod, lireStatut } from "@/lib/runpod";
import { type Analyse, type Partie, type Personnage, type Scene, PAR_PLANCHE, ajouterBloc, accord, actionPlanParle, deProfil, CONSIGNE_CADRE, celuiQuiParle, cheminSansObjets, consigneSansObjets, consignePlanParle, consigneTient, lireTient, recadrage, blocs, consigneAnalyse, consigneBlessures, consigneControle, consigneImage, consigneObjets, consignePose, contexteDePartie, ecartImage, estBlessure, lignesDuScenario, lireAnalyse, lireObjets, memeNom, partiesDuFilm, quiDit, repliquesDuTexte, repliquesManquantes, sansBlessures, voixDuFilm } from "@/lib/scenario";
import { LEXIQUE_MALGACHE, decrireApparence, texteLocal } from "@/lib/serie";
import { creerSerie, poserParoles } from "@/lib/serie-rapide";
import { createAdminClient } from "@/lib/supabase/admin";

declare global {
  var noter: (texte: string) => void;
}

const supabase = createAdminClient();
const BUCKET = "medias";
const PAUSE_MS = 10_000;
const DISQUE_MIN = 8e9; // en dessous de 8 Go libres, le film s'arrête proprement
const FICHIER_MAX = 450e6; // le stockage du studio refuse plus de 500 Mo
const attendre = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const lancer = promisify(execFile);

type Reglages = { secondes?: number; personnages?: { nom: string; genre: "homme" | "femme"; voix?: string }[] };
type Fiches = { personnages?: Personnage[]; lieux?: string[]; lu?: { bloc: number; scenes: Scene[] }; images_lieux?: Record<string, string>; voix?: Record<string, string> };
type Film = { project_id: string; etat: string; etape: string; erreur: string; reglages: Reglages; fiches: Fiches; created_by: string };
type LignePartie = Partie & { id: string; film_id: string; position: number; etat: string; erreur: string; essais: number; image_path: string | null; projet_id: string | null };

// Pause : arrêt expliqué à l'écran (disque plein, plafond…). Attente : on réessaie plus tard, sans compter d'échec.
class Pause extends Error {}
class Attente extends Error {}

const majFilm = async (film: Film, champs: Partial<Film>, depuis?: string) => {
  let r = supabase.from("films").update({ ...champs, updated_at: new Date().toISOString() }).eq("project_id", film.project_id);
  // Un clic sur « Pause » entre-temps n'est pas écrasé
  if (depuis) r = r.eq("etat", depuis);
  const { error } = await r;
  if (error) throw new Error(error.message);
  Object.assign(film, champs);
};
const majPartie = async (p: LignePartie, champs: Partial<LignePartie>) => {
  const { error } = await supabase.from("film_parties").update({ ...champs, updated_at: new Date().toISOString() }).eq("id", p.id);
  if (error) throw new Error(error.message);
  Object.assign(p, champs);
};
const etape = async (film: Film, texte: string) => {
  if (film.etape !== texte) await majFilm(film, { etape: texte });
};
const projetDe = async (id: string) => {
  const { data, error } = await supabase.from("projects").select("id, title, workspace_id, aspect_ratio, scenario_text").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data;
};
const refsDe = async (id: string) =>
  ((await supabase.from("film_refs").select("nom, genre, image_path").eq("project_id", id).order("created_at")).data ?? []) as { nom: string; genre: string; image_path: string }[];
const lien = async (chemin: string) => {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(chemin, 6 * 3600);
  if (!data?.signedUrl) throw new Error(`Image introuvable : ${chemin}`);
  return data.signedUrl;
};

// ------------------------------------------------------------------ 1. lecture du scénario
async function analyser(film: Film) {
  const projet = await projetDe(film.project_id);
  const lignes = lignesDuScenario(projet.scenario_text ?? "");
  if (!lignes.length) return majFilm(film, { etat: "erreur", erreur: "Le scénario est vide." });
  const fiches = film.fiches;
  if (!fiches.personnages) {
    await etape(film, "Lecture des photos des personnages…");
    const refs = await refsDe(film.project_id);
    fiches.personnages = [];
    for (const r of refs.filter((x) => x.genre === "personnage")) {
      const donne = film.reglages.personnages?.find((x) => memeNom(x.nom) === memeNom(r.nom));
      const description = (await decrireApparence(await lien(r.image_path), process.env, false).catch(() => null)) ?? "";
      fiches.personnages.push({ nom: r.nom, genre: donne?.genre ?? "homme", description: description.replace(/\s+/g, " ").slice(0, 600).replace(/(?<=\.)[^.]*$/, "").trim() });
    }
    fiches.lieux = refs.filter((x) => x.genre === "lieu").map((x) => x.nom);
    await majFilm(film, { fiches });
  }
  const lieux = (fiches.lieux ??= []);
  const liste = blocs(lignes);
  fiches.lu ??= { bloc: 0, scenes: [] };
  while (fiches.lu.bloc < liste.length) {
    const borne = liste[fiches.lu.bloc];
    await etape(film, `Lecture du scénario : ${fiches.lu.bloc + 1} / ${liste.length}`);
    const { systeme, demande } = consigneAnalyse(lignes, borne, fiches.personnages, lieux, fiches.lu.scenes.at(-1));
    let lu: (Analyse & { suite: boolean }) | null = null;
    for (let i = 0; i < 3 && !lu; i++) {
      const r = await texteLocal(systeme, i ? `${demande}\n\nAnswer with ONLY the JSON object.` : demande);
      if (r === null) throw new Attente("L'IA du PC est occupée : la lecture reprendra toute seule.");
      lu = lireAnalyse(r, borne, fiches.personnages, lignes);
    }
    if (!lu) return majFilm(film, { etat: "erreur", erreur: "L'IA n'a pas réussi à lire le scénario. Cliquez sur « Relire »." });
    fiches.personnages = lu.personnages;
    fiches.lu = { bloc: fiches.lu.bloc + 1, scenes: ajouterBloc(fiches.lu.scenes, lu) };
    for (const s of lu.scenes) if (s.lieu && !lieux.some((l) => memeNom(l) === memeNom(s.lieu))) lieux.push(s.lieu);
    await majFilm(film, { fiches });
  }
  const parties = partiesDuFilm(lignes, fiches.lu.scenes, film.reglages.secondes);
  // Seulement les parties encore jamais lancées (une lecture coupée juste avant la fin)
  await supabase.from("film_parties").delete().eq("film_id", film.project_id).is("projet_id", null);
  const { error } = await supabase.from("film_parties").insert(parties.map((p, i) => ({ ...p, film_id: film.project_id, position: i + 1 })));
  if (error) throw new Error(error.message);
  await majFilm(film, { etat: "pret", etape: "", erreur: "" }, "analyse");
  noter(`Scénario lu : ${fiches.lu.scenes.length} scènes, ${parties.length} parties`);
}

// ------------------------------------------------------------------ 2. image de départ d'une partie
async function faireImage(prompt: string, references: string[], format: string, chemin: string): Promise<void> {
  const serveur = SERVEURS_LOCAUX.photo;
  const { data: depot, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(chemin, { upsert: true });
  if (error || !depot) throw new Error(error?.message ?? "dépôt de l'image");
  const id = await lancerPhotoRunPod({
    prompt,
    referenceUrls: await Promise.all(references.map(lien)),
    format,
    seed: Math.floor(Math.random() * 2_000_000_000),
    imagePath: chemin,
    uploadUrl: depot.signedUrl,
    serveur,
  });
  // Les vidéos des autres créations passent dans la même file : l'image attend son tour
  const debut = Date.now();
  while (Date.now() - debut < 5 * 3600_000) {
    await attendre(4000);
    const s = await lireStatut("photo", id, serveur).catch(() => null);
    if (s?.etat === "terminee") return;
    if (s?.etat === "echouee") throw new Error(`Image de départ : ${s.erreur}`);
  }
  throw new Error("Image de départ trop longue.");
}

// Photos côte à côte sur fond gris, chacune entière dans une case de même taille
async function planche(photos: string[], chemin: string) {
  const dossier = join(process.env.DOSSIER_DONNEES!, "films", `planche-${Date.now()}`);
  await mkdir(dossier, { recursive: true });
  try {
    const fichiers: string[] = [];
    for (const [i, photo] of photos.entries()) {
      const { data, error } = await supabase.storage.from(BUCKET).download(photo);
      if (error || !data) throw new Error(`Photo introuvable : ${photo}`);
      fichiers.push(join(dossier, `${i}`));
      await writeFile(fichiers[i], Buffer.from(await data.arrayBuffer()));
    }
    const cases = photos.map((_, i) => `[${i}]scale=744:1328:force_original_aspect_ratio=decrease,pad=744:1328:(ow-iw)/2:(oh-ih)/2:0xC8C8C8,setsar=1[c${i}]`).join(";");
    const sortie = join(dossier, "planche.jpg");
    await lancer(await ffmpeg(), ["-hide_banner", "-loglevel", "error", "-y", ...fichiers.flatMap((f) => ["-i", f]), "-filter_complex", `${cases};${photos.map((_, i) => `[c${i}]`).join("")}hstack=${photos.length}`, "-frames:v", "1", "-q:v", "2", sortie]);
    const { error } = await supabase.storage.from(BUCKET).upload(chemin, await readFile(sortie), { contentType: "image/jpeg", upsert: true });
    if (error) throw new Error(error.message);
    return chemin;
  } finally {
    await rm(dossier, { recursive: true, force: true });
  }
}

// Garde la partie voulue d'une image, à sa taille d'origine
async function recadrer(chemin: string, c: { x: number; y: number; part: number }) {
  const dossier = join(process.env.DOSSIER_DONNEES!, "films", `cadre-${Date.now()}`);
  await mkdir(dossier, { recursive: true });
  try {
    const { data, error } = await supabase.storage.from(BUCKET).download(chemin);
    if (error || !data) throw new Error(`Image introuvable : ${chemin}`);
    const [entree, sortie] = [join(dossier, "a"), join(dossier, "b.jpg")];
    await writeFile(entree, Buffer.from(await data.arrayBuffer()));
    const p = c.part.toFixed(4);
    await lancer(await ffmpeg(), ["-hide_banner", "-loglevel", "error", "-y", "-i", entree, "-vf", `crop=iw*${p}:ih*${p}:iw*${c.x.toFixed(4)}:ih*${c.y.toFixed(4)},scale=trunc(iw/${p}/2+0.5)*2:trunc(ih/${p}/2+0.5)*2:flags=lanczos`, "-frames:v", "1", "-q:v", "2", sortie]);
    const { error: e } = await supabase.storage.from(BUCKET).upload(chemin, await readFile(sortie), { contentType: "image/jpeg", upsert: true });
    if (e) throw new Error(e.message);
  } finally {
    await rm(dossier, { recursive: true, force: true });
  }
}

async function controler(p: LignePartie, personnages: Personnage[], chemin: string, objets: string[] = []) {
  const r = await texteLocal("You check film stills, strictly. Answer with ONLY one JSON object.", consigneControle(p, personnages, objets), process.env, await lien(chemin));
  return ecartImage(r, p.presents.length);
}

const objetsPris = new Map<string, string[]>();
async function imageDeDepart(film: Film, voulue: LignePartie, format: string): Promise<string> {
  const p = sansBlessures(voulue);
  const refs = await refsDe(film.project_id);
  const personnages = film.fiches.personnages ?? [];
  const photoDe = (nom: string) => refs.find((r) => r.genre === "personnage" && memeNom(r.nom) === memeNom(nom))?.image_path;
  const cle = memeNom(p.lieu);
  const photoLieu = refs.find((r) => r.genre === "lieu" && memeNom(r.nom) === cle)?.image_path ?? film.fiches.images_lieux?.[cle];
  const avec = p.presents.filter((x) => photoDe(x.nom)).slice(0, 6);
  // Le moteur d'images demande au moins une image en entrée : sans photo pour cette scène, une autre sert de départ
  const secours = refs[0]?.image_path;
  if (!avec.length && !photoLieu && !secours) throw new Pause("Ajoutez au moins une photo de personnage ou de lieu.");
  const pose = p.presents.length
    ? (await texteLocal("You prepare film stills. Answer with one plain English sentence, no other text.", consignePose(p), process.env).catch(() => null))?.replace(/\s+/g, " ").trim().slice(0, 350)
    : null;
  const vus = await texteLocal("You prepare film stills. Answer with ONLY one JSON object.", consigneObjets(p, LEXIQUE_MALGACHE, Boolean(photoLieu)), process.env, photoLieu ? await lien(photoLieu) : undefined).catch(() => null);
  const objets = lireObjets(vus);
  objetsPris.set(p.id, lireObjets(vus, "taken"));
  if (objets.length) noter(`Objets de « ${p.titre} » : ${objets.join(" ; ")}`);
  let meilleure = "";
  let ecart = Infinity;
  let defauts: string[] = [];
  const planches: Record<number, string> = {};
  for (let essai = 0; essai < 4 && ecart > 0; essai++) {
    const racine = `${film.project_id}/photos/partie-${p.id.slice(0, 8)}-${Date.now()}`;
    // Tous les personnages en une passe : une ou deux photos jointes telles quelles ; à partir de trois (ou après une image
    // refusée), en planches de trois, le lieu restant la dernière image (trois au plus)
    const images: string[] = [];
    let avecPhoto: { nom: string; image: number; photo?: number }[];
    if (avec.length > 2 || (essai && avec.length > 1)) {
      for (let i = 0; i < avec.length; i += PAR_PLANCHE) images.push((planches[i] ??= await planche(avec.slice(i, i + PAR_PLANCHE).map((x) => photoDe(x.nom)!), `${racine}-planche${i}.jpg`)));
      avecPhoto = avec.map((x, i) => ({ nom: x.nom, image: Math.floor(i / PAR_PLANCHE) + 1, photo: (i % PAR_PLANCHE) + 1 }));
    } else {
      images.push(...avec.map((x) => photoDe(x.nom)!));
      avecPhoto = avec.map((x, i) => ({ nom: x.nom, image: i + 1 }));
    }
    const imageLieu = photoLieu ? images.push(photoLieu) : null;
    const vide = !images.length;
    if (vide) images.push(secours!);
    const prompt = consigneImage(p, personnages, avecPhoto, imageLieu, format, pose, objets);
    const chemin = `${racine}.jpg`;
    await faireImage(vide ? `${prompt}\nA completely new image: keep nothing from image 1, neither its people nor its background.` : prompt, images, format, chemin);
    const vu = await controler(p, personnages, chemin, objets);
    const e = vu?.ecart ?? 0.5;
    if (vu?.defauts.length) noter(`Image de « ${p.titre} », essai ${essai + 1} : ${vu.defauts.join(", ")}`);
    if (e < ecart) [meilleure, ecart, defauts] = [chemin, e, vu?.defauts ?? []];
  }
  // Mieux vaut une partie à revoir que des vidéos avec la mauvaise personne ou la mauvaise tenue
  if (defauts.some((d) => !/(?:chaussures|cadrage|caché|état)$|^objet absent/.test(d))) throw new Error(`Image de départ refusée après 4 essais (${defauts.join(", ")}).`);
  // Lieu sans photo : la première image, vidée de ses personnes, devient sa référence pour les scènes suivantes
  if (!photoLieu && cle) {
    let lieu = meilleure;
    if (p.presents.length) {
      lieu = `${film.project_id}/photos/lieu-${Date.now()}.jpg`;
      await faireImage("Remove every person from image 1. Keep exactly the same place, furniture, objects, colours, light and framing; rebuild naturally what was behind the people. Photorealistic empty film set, no person, no text.", [meilleure], format, lieu);
    }
    film.fiches.images_lieux = { ...film.fiches.images_lieux, [cle]: lieu };
    await majFilm(film, { fiches: film.fiches });
  }
  if (!voulue.presents.some((x) => estBlessure(x.etat))) return meilleure;
  // Les blessures, seules, sur l'image déjà juste : trois images d'un coup (l'IA texte n'est rechargée qu'une fois), la
  // meilleure est gardée. Les personnes blessées d'abord parmi les deux photos jointes.
  const photos = [...voulue.presents].sort((a, b) => Number(estBlessure(b.etat)) - Number(estBlessure(a.etat))).filter((x) => photoDe(x.nom)).slice(0, 2);
  const consigne = consigneBlessures(voulue, personnages, photos.map((x, k) => ({ nom: x.nom, image: k + 2 })));
  const base = meilleure;
  const chemins = [1, 2, 3].map((k) => `${film.project_id}/photos/partie-${p.id.slice(0, 8)}-${Date.now()}-b${k}.jpg`);
  await Promise.all(chemins.map((c) => faireImage(consigne, [base, ...photos.map((x) => photoDe(x.nom)!)], format, c)));
  let blessee = "";
  let mieux = Infinity;
  for (const [k, c] of chemins.entries()) {
    const vu = await controler(voulue, personnages, c);
    if (vu?.defauts.length) noter(`Blessure de « ${p.titre} », image ${k + 1} : ${vu.defauts.join(", ")}`);
    const e = vu?.ecart ?? 0.5;
    if (e < mieux) [blessee, mieux] = [c, e];
  }
  return mieux <= ecart + 1 ? blessee : meilleure;
}

// ------------------------------------------------------------------ 3. une partie : image, écriture, vidéos
async function aUneDerniereImage(projet: string | null | undefined) {
  if (!projet) return false;
  const { data } = await supabase.from("takes").select("id, scenes!takes_scene_id_fkey!inner(project_id)").eq("scenes.project_id", projet).eq("status", "terminee").not("last_frame_path", "is", null).limit(1);
  return Boolean(data?.length);
}

// Les voix du film, fixées une fois et gardées dans sa fiche : Rabe a la même de la première à la dernière scène
async function voixDesPersonnages(film: Film, scenario: string) {
  const gens = film.fiches.personnages ?? [];
  const { data } = await supabase.from("voix").select("id, nom, langue, genre, reglages").order("par_defaut", { ascending: false });
  const langue = langueParlee(repliquesDuTexte(scenario, gens).map((x) => x.texte).join(" ") || scenario.slice(0, 2000));
  const liste = (data ?? []) as { id: string; nom: string; langue: string; genre: string; reglages: { naturelle?: boolean } | null }[];
  // Naturelles d'abord ; enfants et grands-parents en dernier
  const rang = (v: (typeof liste)[number]) => (v.reglages?.naturelle ? 0 : /grand-|enfant|fillette/i.test(v.nom) ? 2 : 1);
  const voixListe = liste.map((v) => ({ id: v.id, genre: v.genre, autreLangue: v.langue !== langue && !v.langue.startsWith(`${langue}-`), rang: rang(v) })).sort((a, b) => a.rang - b.rang);
  const choisies = Object.fromEntries((film.reglages.personnages ?? []).flatMap((x) => (x.voix ? [[x.nom.trim().toLowerCase(), x.voix]] : [])));
  const voix = voixDuFilm(gens, choisies, film.fiches.voix ?? {}, voixListe);
  if (JSON.stringify(voix) !== JSON.stringify(film.fiches.voix ?? {})) {
    film.fiches.voix = voix;
    await majFilm(film, { fiches: film.fiches });
  }
  return voix;
}

async function ecrirePartie(film: Film, p: LignePartie, precedente: LignePartie | undefined, total: number, relance = 0): Promise<void> {
  const ou = `Partie ${p.position} / ${total}`;
  const projet = await projetDe(film.project_id);
  // Coupure pendant l'écriture : un projet encore vide est repris ; commencé, il va à la corbeille et la partie repart
  if (p.projet_id) {
    const { count } = await supabase.from("scenes").select("id", { count: "exact", head: true }).eq("project_id", p.projet_id);
    if (count) {
      await arreterEssais(supabase, p.projet_id).catch(() => undefined);
      await supabase.from("projects").update({ deleted_at: new Date().toISOString() }).eq("id", p.projet_id);
      await majPartie(p, { projet_id: null });
    }
  }
  const continuer = p.suite && !p.image_path && (await aUneDerniereImage(precedente?.projet_id));
  if (!continuer && !p.image_path) {
    await etape(film, `${ou} : image de départ`);
    const image = await imageDeDepart(film, p, projet.aspect_ratio);
    const pris = objetsPris.get(p.id) ?? [];
    if (pris.length) {
      noter(`Objets pris dans « ${p.titre} » : ${pris.join(" ; ")}`);
      await faireImage(consigneSansObjets(pris), [image], projet.aspect_ratio, cheminSansObjets(image));
    }
    await majPartie(p, { image_path: image });
  }
  await etape(film, `${ou} : écriture des vidéos`);
  if (!p.projet_id) {
    const { data: neuf, error } = await supabase
      .from("projects")
      .insert({ title: `${projet.title.slice(0, 50)} · ${p.position}. ${p.titre}`.slice(0, 100), workspace_id: projet.workspace_id, aspect_ratio: projet.aspect_ratio, categorie: "film", created_by: film.created_by })
      .select("id")
      .single();
    if (error || !neuf) throw new Error(error?.message ?? "projet de la partie");
    await majPartie(p, { projet_id: neuf.id });
  }
  const id = p.projet_id!;
  await majPartie(p, { etat: "ecriture" });
  let photo: string | undefined;
  if (!continuer) {
    photo = `${id}/photos/depart-${Date.now()}.jpg`;
    const { error } = await supabase.storage.from(BUCKET).copy(p.image_path!, photo);
    if (error) throw new Error(`Image de départ : ${error.message}`);
    // Absente quand rien n'est pris dans la scène
    await supabase.storage.from(BUCKET).copy(cheminSansObjets(p.image_path!), cheminSansObjets(photo));
  }
  const gens = film.fiches.personnages ?? [];
  const voixDe = await voixDesPersonnages(film, projet.scenario_text ?? p.texte);
  const refs = await refsDe(film.project_id);
  const r = await creerSerie(supabase, film.created_by, id, {
    photo,
    suiteDe: continuer ? precedente!.projet_id! : undefined,
    histoire: `${contexteDePartie(p, film.fiches.personnages ?? [])}\n${p.texte}`,
    suffixe: "",
    clips: p.clips,
    qualite: "1080",
    vitesse: "auto",
    duree: 5,
    genre: "auto",
    voixDe,
    ...(p.presents.length > 2
      ? {
          parleSeul: (nom: string) => {
            const present = p.presents.some((x) => memeNom(x.nom) === memeNom(nom)) && refs.some((r) => r.genre === "personnage" && memeNom(r.nom) === memeNom(nom));
            return present ? (gens.find((x) => memeNom(x.nom) === memeNom(nom)) ?? null) : null;
          },
        }
      : {}),
    quiDit: (l) => {
      const x = quiDit(l.texte, l.nom, p.texte, gens);
      if (!x) return l;
      const place = p.presents.findIndex((y) => memeNom(y.nom) === memeNom(x.nom));
      // Côté donné par l'IA gardé si elle avait la bonne personne (elle suit les déplacements), sinon la place de départ
      const juste = memeNom(l.nom ?? "") === memeNom(x.nom) && l.qui === x.genre && l.cote;
      const cote = juste || p.presents.length < 2 || place < 0 ? l.cote : place < p.presents.length / 2 ? ("gauche" as const) : ("droite" as const);
      return { ...l, nom: x.nom.trim().toLowerCase(), qui: x.genre, ...(cote ? { cote } : {}) };
    },
  });
  if ("erreur" in r) {
    if (/Plafond/.test(r.erreur)) throw new Pause(r.erreur);
    if (/n'a pas répondu|en pause/.test(r.erreur)) throw new Attente(r.erreur);
    throw new Error(r.erreur);
  }
  // Une réplique oubliée : la partie est réécrite tout de suite, avant que ses vidéos ne passent sur la carte
  const oubliees = repliquesManquantes(p.texte, r.paroles.map((x) => x.parole.texte), gens);
  if (oubliees.length) {
    noter(`${ou} : réplique(s) oubliée(s) par l'IA : ${oubliees.join(" / ")}${relance < 2 ? ", partie réécrite" : ""}`);
    if (relance < 2) return ecrirePartie(film, p, precedente, total, relance + 1);
  }
  for (const [i, x] of r.paroles.entries()) {
    await etape(film, `${ou} : voix ${i + 1} / ${r.paroles.length}`);
    const echec = await poserParoles(supabase, film.created_by, id, [x.sceneId], x.parole, x.qualite, x.duree, x.action);
    if (echec) throw new Error(echec);
  }
  await majPartie(p, { etat: "videos", erreur: "" });
  noter(`${ou} « ${p.titre} » : ${r.clips} vidéos lancées`);
}

// Plans serrés sur celui qui parle : l'image est faite dès que le plan large d'avant est fini, depuis sa dernière image (ce
// que la personne tient, le lieu, la lumière) et depuis la photo de référence (le visage, la tenue)
async function imagesDesPlansParles(film: Film, p: LignePartie) {
  const { data, error } = await supabase.from("scenes").select("id, position, intention, motion_prompt, image_path, photos(status), takes!takes_scene_id_fkey(status, last_frame_path, created_at)").eq("project_id", p.projet_id!).order("position");
  if (error) throw new Error(error.message);
  type Plan = { id: string; position: number; intention: string; motion_prompt: string | null; image_path: string; photos: { status: string }[]; takes: { status: string; last_frame_path: string | null; created_at: string }[] };
  let large: Plan | undefined;
  for (const x of (data ?? []) as unknown as Plan[]) {
    const nom = celuiQuiParle(x.intention);
    if (!nom) {
      large = x;
      continue;
    }
    if (x.photos.some((f) => f.status === "terminee")) continue;
    if (large?.takes.some((t) => t.status === "en_cours")) return;
    const fin = large?.takes.filter((t) => t.status === "terminee" && t.last_frame_path).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.last_frame_path ?? x.image_path;
    const qui = film.fiches.personnages?.find((y) => memeNom(y.nom) === memeNom(nom));
    const ref = (await refsDe(film.project_id)).find((r) => r.genre === "personnage" && memeNom(r.nom) === memeNom(nom))?.image_path;
    if (!qui || !ref) throw new Error(`Photo de ${nom} introuvable`);
    const { aspect_ratio: format } = await projetDe(film.project_id);
    const presents = (film.fiches.personnages ?? []).filter((y) => p.presents.some((z) => memeNom(z.nom) === memeNom(y.nom)));
    // Une réponse sur sept donnait encore le panier à celui qui venait de le donner (30/12/2026) : deux réponses d'accord
    const avis: (string | null)[] = [];
    while (!accord(avis)) {
      const r = await texteLocal("You look at film stills, strictly. Answer with ONLY one JSON array.", consigneTient(presents, large?.motion_prompt ?? ""), process.env, await lien(fin));
      if (!r) throw new Attente("L'IA qui regarde les images est occupée.");
      avis.push(lireTient(r, qui.nom));
    }
    const tient = accord(avis)!.tient;
    noter(`Plan de ${qui.nom} : tient ${tient ?? "rien"}`);
    let meilleure = "";
    let mesure: string | null = null;
    let ecart = Infinity;
    for (let essai = 0; essai < 3 && ecart > 0; essai++) {
      const chemin = `${p.projet_id}/photos/parle-${x.position}-${Date.now()}.jpg`;
      await faireImage(consignePlanParle(qui, format, tient), [ref, fin], format, chemin);
      const vu = await controler({ ...p, presents: [{ nom: qui.nom, etat: "" }] }, [qui], chemin);
      // Plan serré : les pieds et les chaussures ne sont pas à l'image
      const defauts = (vu?.defauts ?? []).filter((d) => !/(?:chaussures|cadrage)$/.test(d));
      const vue = await texteLocal("You measure pictures. Answer with ONLY one JSON object.", CONSIGNE_CADRE, process.env, await lien(chemin));
      if (deProfil(vue)) defauts.push("visage de profil", "visage de profil"); // compte double : la bouche ne se verrait pas
      if (defauts.length) noter(`Plan de ${qui.nom}, essai ${essai + 1} : ${defauts.join(", ")}`);
      if (defauts.length < ecart) [meilleure, ecart, mesure] = [chemin, defauts.length, vue];
    }
    const cadre = recadrage(mesure);
    if (cadre) {
      noter(`Plan de ${qui.nom} : rapproché (${Math.round(cadre.part * 100)} % de l'image)`);
      await recadrer(meilleure, cadre);
    }
    const { error: e } = await supabase.from("photos").insert({ scene_id: x.id, status: "terminee", image_path: meilleure, cost_usd: 0, created_by: film.created_by, finished_at: new Date().toISOString() });
    if (e) throw new Error(e.message);
    const { error: e2 } = await supabase.from("scenes").update({ motion_prompt: actionPlanParle(qui, tient) }).eq("id", x.id);
    if (e2) throw new Error(e2.message);
  }
}

type Essai = { id: string; status: string; error: string | null; created_at: string; finished_at: string | null };
const montagesDemandes = new Map<string, number>();

async function suivrePartie(film: Film, p: LignePartie, total: number) {
  const ou = `Partie ${p.position} / ${total}`;
  await imagesDesPlansParles(film, p);
  const { data, error } = await supabase.from("scenes").select("id, position, takes!takes_scene_id_fkey(id, status, error, created_at, finished_at)").eq("project_id", p.projet_id!).order("position");
  if (error) throw new Error(error.message);
  const plans = (data ?? []) as unknown as { id: string; takes: Essai[] }[];
  if (!plans.length) return majPartie(p, { etat: "prevue" });
  const enCours = (x: { takes: Essai[] }) => x.takes.some((t) => t.status === "en_cours");
  const fini = (x: { takes: Essai[] }) => x.takes.some((t) => t.status === "terminee");
  if (plans.some(enCours)) return etape(film, `${ou} : vidéo ${Math.min(plans.length, plans.filter((x) => fini(x) && !enCours(x)).length + 1)} / ${plans.length}`);
  const dernier = (x: { takes: Essai[] }): Essai | undefined => [...x.takes].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const rates = plans.filter((x) => !fini(x));
  if (rates.some((x) => dernier(x)?.error === ARRETE_A_LA_DEMANDE)) throw new Pause("Vidéos annulées à la main : le film est en pause.");
  if (rates.length && p.essais < 2) {
    const ids = rates.flatMap((x) => dernier(x)?.id ?? []);
    if (ids.length) {
      await majPartie(p, { essais: p.essais + 1 });
      await supabase.from("takes").update({ status: "en_cours", runpod_job_id: null, error: null, finished_at: null }).in("id", ids);
      noter(`${ou} : ${ids.length} vidéo(s) ratée(s), refaite(s)`);
      return;
    }
  }
  const manque = rates.length ? `${rates.length} vidéo(s) manquante(s) : ouvrez la partie pour les refaire.` : "";
  if (rates.length === plans.length) return majPartie(p, { etat: "a_revoir", erreur: manque });
  // Vidéos finies : la file habituelle en fait le film de la partie ; demandé ici s'il tarde
  await etape(film, `${ou} : montage`);
  const fin = Math.max(...plans.flatMap((x) => x.takes.map((t) => Date.parse(t.finished_at ?? t.created_at))));
  const { data: fichiers } = await supabase.storage.from(BUCKET).list(`${p.projet_id}/film`, { limit: 5 });
  const monte = fichiers?.find((f) => f.name === "film.mp4");
  if (monte && Date.parse(monte.updated_at ?? monte.created_at ?? "") >= fin) {
    noter(`${ou} « ${p.titre} » : faite`);
    return majPartie(p, { etat: manque ? "a_revoir" : "faite", erreur: manque });
  }
  if (Date.now() - (montagesDemandes.get(p.id) ?? fin) > 6 * 60_000) {
    montagesDemandes.set(p.id, Date.now());
    const e = await lancerFilm(supabase, p.projet_id!);
    if (e) noter(`${ou} : montage : ${e}`);
  }
}

// ------------------------------------------------------------------ 4. le film entier
let cheminFfmpeg = "";
async function ffmpeg() {
  cheminFfmpeg ||= (await lancer(join(process.env.LOCALAPPDATA!, "Programs", "Python", "Python312", "python.exe"), ["-c", "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"])).stdout.trim();
  return cheminFfmpeg;
}
async function dureeDe(fichier: string) {
  const texte = await lancer(await ffmpeg(), ["-hide_banner", "-i", fichier]).then((r) => r.stderr, (e) => String(e.stderr));
  const m = texte.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  if (!m) throw new Error("Film assemblé illisible.");
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

// Les parties sortent du même montage (1080p, 30 images/s, H.264, AAC 48 kHz) : mises bout à bout sans perte d'image. Le
// son est réécrit, pour rester calé même après des dizaines de parties.
export async function mettreBoutABout(fichiers: string[], dossier: string, sortie: string) {
  const liste = join(dossier, "liste.txt");
  // Le son d'une partie dépasse ses images de quelques centièmes : sans « outpoint », l'image restait figée à chaque
  // raccord (essai du 20/12/2026 : 4 images, puis 2) et le film n'était plus à 30 images/s constantes
  const lignes: string[] = [];
  for (const f of fichiers) {
    const { stderr } = await lancer(await ffmpeg(), ["-hide_banner", "-i", f, "-map", "0:v:0", "-c", "copy", "-f", "null", "-"], { maxBuffer: 1e8 });
    const images = Number([...stderr.matchAll(/frame=\s*(\d+)/g)].pop()?.[1]);
    if (!images) throw new Error("Une partie du film est illisible.");
    lignes.push(`file '${f.replaceAll("\\", "/").replaceAll("'", "'\\''")}'`, `outpoint ${(images / 30).toFixed(6)}`);
  }
  await writeFile(liste, lignes.join("\n"));
  await lancer(await ffmpeg(), ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", liste, "-c:v", "copy", "-af", "aresample=async=1000", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", sortie], { maxBuffer: 1e8 });
}

async function assembler(film: Film, parties: LignePartie[]) {
  const projet = await projetDe(film.project_id);
  const dossier = join(process.env.DOSSIER_DONNEES!, "films", film.project_id);
  const morceaux = join(dossier, "morceaux");
  await rm(morceaux, { recursive: true, force: true });
  await mkdir(morceaux, { recursive: true });
  const fichiers: string[] = [];
  for (const p of parties) {
    if (!p.projet_id) continue;
    await etape(film, `Film complet : partie ${p.position} / ${parties.length}`);
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(cheminFilm(p.projet_id), 3600);
    const r = data?.signedUrl ? await fetch(data.signedUrl) : null;
    if (!r?.ok || !r.body) continue;
    const f = join(morceaux, `${String(p.position).padStart(4, "0")}.mp4`);
    await pipeline(Readable.fromWeb(r.body as never), createWriteStream(f));
    fichiers.push(f);
  }
  if (!fichiers.length) return majFilm(film, { etat: "erreur", etape: "", erreur: "Aucune partie n'est prête." });
  await etape(film, "Film complet : assemblage");
  const complet = join(dossier, "film-complet.mp4");
  await mettreBoutABout(fichiers, morceaux, complet);
  let aDeposer = complet;
  const taille = (await stat(complet)).size;
  if (taille > FICHIER_MAX) {
    // Trop lourd pour le stockage du site : une copie allégée pour le navigateur, l'original reste sur le PC
    await etape(film, "Film complet : copie pour le site");
    const debit = Math.floor((FICHIER_MAX * 0.95 * 8) / (await dureeDe(complet)) / 1000 - 128);
    aDeposer = join(dossier, "film-site.mp4");
    await lancer(await ffmpeg(), ["-hide_banner", "-loglevel", "error", "-y", "-i", complet, "-threads", "8", "-c:v", "libx264", "-preset", "medium", "-b:v", `${debit}k`, "-maxrate", `${Math.floor(debit * 1.4)}k`, "-bufsize", `${debit * 3}k`, "-r", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", aDeposer], { maxBuffer: 1e8 });
  }
  const { data: depot, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(cheminFilm(film.project_id), { upsert: true });
  if (error || !depot) throw new Error(error?.message ?? "dépôt du film");
  const r = await fetch(depot.signedUrl, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "x-upsert": "true", "Content-Length": String((await stat(aDeposer)).size) },
    body: Readable.toWeb(createReadStream(aDeposer)) as never,
    duplex: "half",
  } as RequestInit);
  if (!r.ok) throw new Error(`Dépôt du film refusé (${r.status})`);
  await rm(morceaux, { recursive: true, force: true });
  if (aDeposer !== complet) await rm(aDeposer, { force: true });
  const notes = [
    parties.length > fichiers.length && `${parties.length - fichiers.length} partie(s) sans vidéo, laissée(s) de côté.`,
    aDeposer !== complet && `Film en pleine qualité sur le PC : ${complet}`,
  ].filter(Boolean);
  await majFilm(film, { etat: "termine", etape: "", erreur: notes.join(" ") }, "assemblage");
  noter(`Film « ${projet.title} » : ${fichiers.length} parties, ${(taille / 1e6).toFixed(0)} Mo`);
}

// ------------------------------------------------------------------ boucle
const reseau = (e: unknown) => /fetch failed|ECONN|ETIMEDOUT|socket|network|\b50[234]\b/i.test(`${(e as Error)?.message} ${((e as Error)?.cause as Error)?.message ?? ""}`);

async function avancer(film: Film) {
  const { data, error } = await supabase.from("film_parties").select("*").eq("film_id", film.project_id).order("position");
  if (error) throw new Error(error.message);
  const parties = (data ?? []) as LignePartie[];
  if (film.etat === "assemblage") return assembler(film, parties);
  const i = parties.findIndex((p) => !["faite", "a_revoir"].includes(p.etat));
  if (i < 0) return majFilm(film, { etat: "assemblage" }, "en_cours");
  const p = parties[i];
  if (p.etat === "videos") return suivrePartie(film, p, parties.length);
  const disque = await statfs(process.env.DOSSIER_DONNEES!);
  if (disque.bavail * disque.bsize < DISQUE_MIN) throw new Pause("Le disque du PC est presque plein (moins de 8 Go) : libérez de la place, puis reprenez.");
  try {
    await ecrirePartie(film, p, parties[i - 1], parties.length);
  } catch (e) {
    if (e instanceof Pause || e instanceof Attente || reseau(e)) throw e;
    const erreur = e instanceof Error ? e.message : String(e);
    noter(`Partie ${p.position} : ${erreur}`);
    await majPartie(p, { essais: p.essais + 1, erreur: erreur.slice(0, 300), ...(p.essais >= 2 ? { etat: "a_revoir" } : {}) });
  }
}

export async function boucle() {
  for (;;) {
    let film: Film | undefined;
    try {
      const { data, error } = await supabase.from("films").select("*, projects!inner(deleted_at)").in("etat", ["analyse", "en_cours", "assemblage"]).is("projects.deleted_at", null).order("created_at");
      if (error) throw new Error(error.message);
      const films = (data ?? []) as unknown as Film[];
      // Les scénarios à lire passent d'abord (quelques minutes) ; un seul film avance à la fois
      film = films.find((f) => f.etat === "analyse") ?? films[0];
      if (film?.etat === "analyse") await analyser(film);
      else if (film) await avancer(film);
    } catch (e) {
      const texte = e instanceof Error ? e.message : String(e);
      if (!film) noter(`Base : ${texte}`);
      else if (e instanceof Pause) await majFilm(film, { etat: "pause", etape: "", erreur: texte }).catch(() => undefined);
      else {
        if (!(e instanceof Attente)) noter(`Film ${film.project_id.slice(0, 8)} : ${texte}`);
        await etape(film, e instanceof Attente ? texte : `Nouvel essai : ${texte.slice(0, 200)}`).catch(() => undefined);
      }
      await attendre(20_000);
    }
    await attendre(PAUSE_MS);
  }
}
