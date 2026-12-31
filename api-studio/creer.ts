// Une demande d'un programme, menée comme la page du menu la mène : mêmes étapes, mêmes fonctions, mêmes titres (le studio
// reconnaît ses menus au titre du projet). Voir schema.ts pour les champs.
import { lireReglages, PREFIXE_ANIMATION } from "@/lib/animation-types";
import { PREFIXE_CHANGEMENT } from "@/lib/changeur-voix";
import { PREFIXE_CLIP, lireReglagesClip } from "@/lib/clip-types";
import { PREFIXE_COMBAT, lireReglagesCombat } from "@/lib/combat-types";
import { TAILLE_FILM, cheminFilm } from "@/lib/film-choix";
import { CAMERAS, GENRES, type Genre, genreChoisi } from "@/lib/genres";
import * as I from "@/lib/interview";
import type { Interview } from "@/lib/interview";
import { type Role, TYPES as TYPES_INTERVIEW, type TypeInterview } from "@/lib/interview-types";
import { type GesteProduit, actionLieux, actionProduit } from "@/lib/produit-en-main";
import { promptRapide } from "@/lib/risques";
import { SUITE_MODELE_MAX, parolesDuTexte } from "@/lib/serie";
import type { RepliqueRapide } from "@/lib/serie-rapide";
import { genreDecrit, langueParlee, voixAuto } from "@/lib/voix-auto";
import { lancerCombat } from "../src/app/(studio)/action-combat/actions";
import { lancerAnimation } from "../src/app/(studio)/animation-voix/actions";
import { lancerChangementVoix } from "../src/app/(studio)/changer-voix/actions";
import { lancerClip } from "../src/app/(studio)/clip-musical/actions";
import { confierFilm, creerFilm } from "../src/app/(studio)/films/actions";
import * as A from "../src/app/(studio)/interview/actions";
import { lancerLipsync } from "../src/app/(studio)/lipsync/actions";
import { creerVoixDuTexte, enregistrerVoixImportee } from "../src/app/(studio)/projets/[id]/plans/voix-off-actions";
import { creerProjetRapide, lancerClipRapide, lancerSerieRapide, poserParolesRapide } from "../src/app/(studio)/rapide/actions";
import { demanderImagesPub, validerImagesPub } from "../src/app/(studio)/rapide/produit-actions";
import { type Fichier, envoyerImage, envoyerImageEntiere, envoyerPhotoSerree, envoyerPlanche, envoyerPremiereImage, envoyerSon, envoyerVideo, formatDe, lireSon } from "./fichiers";
import { type Autre, type Lu, Refus } from "./schema";
import { requireProfile } from "./session";

export type Phase = Record<string, unknown>;
export type Dire = (x: { projet?: string; etape?: string }) => void;

export const ou = <T,>(r: T | { erreur: string | null }): T => {
  if (r && typeof r === "object" && "erreur" in r && r.erreur) throw new Error(r.erreur);
  return r as T;
};
const mots = (t: string, n = 6) => t.trim().split(/\s+/).slice(0, n).join(" ");
const attendre = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

// Où vont les fichiers : dans le projet, ou nulle part quand on vérifie seulement la demande
type Poser = { photo: (f: Fichier) => Promise<string>; son: (f: Fichier) => Promise<string>; video: (f: Fichier) => Promise<string>; premiere: (f: Fichier) => Promise<string> };
const FICTIF: Poser = {
  photo: async (f) => `x/photos/${f.id}`, son: async (f) => `x/voix/${f.id}`, video: async (f) => `x/mouvements/${f.id}`, premiere: async (f) => `x/photos/${f.id}`,
};
// Un fichier cité deux fois n'est rangé qu'une fois
function poserDans(projet: string): Poser {
  const faits = new Map<string, Promise<string>>();
  const une = (cle: string, f: Fichier, envoyer: (p: string, f: Fichier) => Promise<string>) => {
    if (!faits.has(cle + f.id)) faits.set(cle + f.id, envoyer(projet, f));
    return faits.get(cle + f.id)!;
  };
  return { photo: (f) => une("p", f, envoyerImage), son: (f) => une("s", f, envoyerSon), video: (f) => une("v", f, envoyerVideo), premiere: (f) => une("i", f, envoyerPremiereImage) };
}

async function creerProjet(titre: string, format: string, dire: Dire) {
  const { id } = ou(await creerProjetRapide(titre, format)) as { id: string };
  dire({ projet: id });
  return id;
}

export async function voixDuStudio() {
  const { supabase } = await requireProfile();
  const { data } = await supabase.from("voix").select("id, nom, langue, genre, reglages, reference_path").order("par_defaut", { ascending: false }).order("nom");
  return (data ?? []) as { id: string; nom: string; langue: string; genre: string; reglages: { naturelle?: boolean } | null; reference_path: string | null }[];
}

// ------------------------------------------------------------------ création (rapide, film, publicité…)
type Creation = {
  texte?: string; images?: Fichier[]; lieux?: Fichier[]; produits?: Fichier[]; gestes_produit?: (GesteProduit | "visible")[]; audio?: Fichier; video_gestes?: Fichier; suite?: Autre;
  genre?: Genre | "auto"; camera?: string; format?: string; qualite?: "480" | "720" | "1080"; moteur?: "auto" | "ltx" | "rapide" | "max"; duree?: number; videos?: "auto" | number;
  homme_a?: "gauche" | "droite"; validation?: boolean;
};

function lireCreation(v: Creation) {
  const { images = [], lieux = [], produits = [] } = v;
  const texte = v.texte ?? "";
  // Comme la page générale : un texte qui ressemble à une publicité ou à de l'action reste une « histoire » ; ces deux
  // méthodes se demandent par leur nom
  const vu = genreChoisi(v.genre, texte);
  const genre: Genre = (!v.genre || v.genre === "auto") && (vu === "publicite" || vu === "action") ? "histoire" : vu;
  const pub = genre === "publicite";
  const plusieurs = images.length > 1 || lieux.length > 1 || produits.length > 1;
  const gestes = v.gestes_produit?.length ? v.gestes_produit : (["auto"] as const);
  const seulementVisible = gestes[0] === "visible" && !plusieurs && !v.audio;
  const gestesUtiles = (gestes[0] === "visible" ? ["auto"] : gestes.filter((g) => g !== "visible")) as GesteProduit[];
  // Publicité avec un produit ou plusieurs photos : d'abord l'image des personnes avec les produits, une par lieu
  const enMain = pub && !v.video_gestes && !v.suite && images.length > 0 && (plusieurs || (produits.length > 0 && !seulementVisible));
  const lieuxUtiles = v.audio ? Math.min(1, lieux.length) : lieux.length;
  return { images, lieux, produits, texte, genre, pub, plusieurs, gestesUtiles, enMain, lieuxUtiles, camera: CAMERAS.find((c) => c.id === v.camera)?.texte ?? "" };
}

function verifierCreation(v: Creation) {
  const c = lireCreation(v);
  if (v.suite && (c.images.length || v.audio || v.video_gestes)) throw new Refus("« suite » part de la dernière image de la vidéo d'avant : sans images, audio ni video_gestes");
  if (!v.suite && !c.images.length) throw new Refus("« images » : la photo des personnes manque");
  if (v.audio && v.video_gestes) throw new Refus("« audio » et « video_gestes » ne vont pas ensemble : le type « animation-voix » fait les deux");
  if (v.video_gestes && (c.lieux.length || c.produits.length)) throw new Refus("« video_gestes » : une seule photo, sans lieux ni produits");
  if (c.plusieurs && !c.pub) throw new Refus("Plusieurs images, lieux ou produits : seulement avec « genre » publicite");
  if (!c.pub && (v.gestes_produit || v.validation !== undefined)) throw new Refus("« gestes_produit » et « validation » : seulement avec « genre » publicite");
  if (!v.audio && !c.texte && !c.enMain) throw new Refus("« texte » : dites ce qui se passe dans la vidéo");
}

async function creation(v: Creation, dire: Dire): Promise<Phase> {
  const c = lireCreation(v);
  const format = v.format ?? (v.suite ? await formatDuProjet(v.suite.projet!) : await formatDe(c.images[0]));
  if (c.enMain) {
    const projet = await creerProjet(`Publicité ${mots(c.texte, 5)}`, format, dire);
    dire({ etape: "Images avec le produit" });
    const lieux: string[] = [];
    for (const f of c.lieux.slice(0, c.lieuxUtiles)) lieux.push(await envoyerImage(projet, f));
    const r = ou(
      await demanderImagesPub(projet, {
        photo: await envoyerPlanche(projet, c.images), personnes: c.images.length, produit: c.produits.length ? await envoyerPlanche(projet, c.produits) : undefined, produits: c.produits.length, lieux, geste: c.gestesUtiles[0],
      }),
    ) as { sceneIds: string[]; produits: number };
    return { images: r.sceneIds, nombre: r.produits };
  }
  const titre = v.suite ? `${(await titreDuProjet(v.suite.projet!)).replace(/^Suite · /, "")} · suite` : v.audio ? mots(c.texte || v.audio.nom) : mots(c.texte);
  const projet = await creerProjet(titre, format, dire);
  await filmer(projet, v, dire, c.images.length ? { photo: await envoyerImage(projet, c.images[0]) } : {});
  return {};
}

// Images de publicité acceptées (par le programme, ou d'office) : les vidéos partent d'elles
export async function suiteCreation(projet: string, v: Creation, phase: Phase, dire: Dire): Promise<Phase> {
  const ids = phase.images as string[];
  const { supabase } = await requireProfile();
  const { data } = await supabase.from("photos").select("scene_id, image_path, status, created_at").in("scene_id", ids).eq("status", "terminee").order("created_at", { ascending: false });
  const departs = ids.map((id) => data?.find((x) => x.scene_id === id)?.image_path as string | undefined);
  if (departs.some((x) => !x)) throw new Error("Une image manque.");
  ou(await validerImagesPub(projet, ids));
  await filmer(projet, v, dire, { photo: departs[0], departs: departs as string[] }, Number(phase.nombre) || 0);
  return {};
}

async function filmer(projet: string, v: Creation, dire: Dire, de: { photo?: string; departs?: string[] }, nombre = 0) {
  const c = lireCreation(v);
  const infosPub = c.enMain ? [c.produits.length ? actionProduit(c.gestesUtiles, nombre || c.produits.length) : "", actionLieux(c.lieuxUtiles)].filter(Boolean).join(" ") : "";
  const histoire = [c.texte, infosPub].filter(Boolean).join("\n");
  if (v.audio) {
    dire({ etape: "Lancement de la vidéo" });
    const gestes = histoire && c.camera ? `${histoire}, ${c.camera}` : histoire;
    return void ou(await lancerLipsync(projet, { photo: de.photo!, gestes, voix: { mode: "audio", chemin: await envoyerSon(projet, v.audio), duree: v.audio.duree, nom: v.audio.nom } }));
  }
  const qualite = v.qualite ?? "1080";
  const vitesse = v.moteur ?? "auto";
  const secondes = v.duree ?? 5;
  if (v.video_gestes) {
    dire({ etape: "Lancement de la vidéo" });
    await envoyerVideo(projet, v.video_gestes, `${projet}/mouvements/projet.mp4`);
    const { paroles, reste } = parolesDuTexte(c.texte);
    const suffixe = [GENRES[c.genre].mouvement, c.camera].filter(Boolean).join(", ");
    const duree = v.video_gestes.duree;
    return void ou(
      await lancerClipRapide(projet, {
        photo: de.photo!, prompt: promptRapide(reste || c.texte) + (suffixe ? `, ${suffixe}` : ""), qualite, vitesse, nombre: 1, duree: secondes, modele: true,
        suiteModele: duree > secondes + 0.5 ? Math.min(SUITE_MODELE_MAX, Math.ceil((duree - 0.5) / secondes)) : 1,
        parole: await paroleModele(paroles, v.homme_a ?? "gauche"),
      }),
    );
  }
  dire({ etape: "L'IA prépare les vidéos et les paroles" });
  const enPlus = (l: Fichier[]) => (c.enMain || v.suite || !l.length ? undefined : envoyerImage(projet, l[0]));
  const r = ou(
    await lancerSerieRapide(projet, {
      ...de, lieu: await enPlus(c.lieux), produit: await enPlus(c.produits), suiteDe: v.suite?.projet ?? undefined, histoire, suffixe: c.camera, genre: c.genre,
      clips: v.videos ?? "auto", qualite, vitesse, duree: secondes, hommeA: v.homme_a ?? "gauche",
    }),
  ) as { paroles: Parameters<typeof poserParolesRapide>[1][] };
  for (const [i, x] of r.paroles.entries()) {
    dire({ etape: `Voix des vidéos : ${i + 1} / ${r.paroles.length}` });
    ou(await poserParolesRapide(projet, x));
  }
}

// Gestes recopiés : les paroles du texte, avec la voix de qui parle
async function paroleModele(paroles: ReturnType<typeof parolesDuTexte>["paroles"], hommeA: "gauche" | "droite") {
  if (!paroles.length) return undefined;
  const texte = paroles.map((x) => x.texte).join("\n");
  const voix = await voixDuStudio();
  const voixDe = (g: "homme" | "femme") => voixAuto(voix, langueParlee(texte), g)?.id ?? "";
  if (new Set(paroles.map((x) => x.qui)).size === 1) return { texte, voixId: voixDe(paroles[0].qui) };
  const repliques: RepliqueRapide[] = paroles.map((x) => ({ texte: x.texte, voixId: voixDe(x.qui), personne: (x.qui === "homme") === (hommeA === "gauche") ? "gauche" : "droite" }));
  return { texte, voixId: repliques[0].voixId, repliques };
}

const champProjet = async (id: string, champ: "title" | "aspect_ratio") => {
  const { supabase } = await requireProfile();
  const { data } = await supabase.from("projects").select("title, aspect_ratio").eq("id", id).maybeSingle();
  if (!data) throw new Error("La vidéo à continuer est introuvable.");
  return String(data[champ] ?? "");
};
const titreDuProjet = (id: string) => champProjet(id, "title");
const formatDuProjet = (id: string) => champProjet(id, "aspect_ratio");

// ------------------------------------------------------------------ lip-sync
type Lipsync = { image: Fichier; audio?: Fichier; paroles?: string; voix?: string; gestes?: string; format?: string };
function verifierLipsync(v: Lipsync) {
  if (Boolean(v.audio) === Boolean(v.paroles)) throw new Refus("Donnez « audio » (une voix déposée) ou « paroles » (le texte à dire), l'un des deux");
}
async function lipsync(v: Lipsync, dire: Dire): Promise<Phase> {
  const gestes = v.gestes ?? "";
  const projet = await creerProjet(`Lip-sync · ${mots(v.paroles || v.audio!.nom)}`, v.format ?? (await formatDe(v.image)), dire);
  const photo = v.image.genre === "video" ? await envoyerPremiereImage(projet, v.image) : await envoyerImage(projet, v.image);
  const voix = v.audio
    ? { mode: "audio" as const, chemin: await envoyerSon(projet, v.audio), duree: v.audio.duree, nom: v.audio.nom }
    : { mode: "texte" as const, texte: v.paroles!, voixId: v.voix ?? voixAuto(await voixDuStudio(), langueParlee(v.paroles!), genreDecrit(gestes) ?? genreDecrit(v.paroles!))?.id ?? "" };
  ou(await lancerLipsync(projet, { photo, gestes, voix }));
  return {};
}

// ------------------------------------------------------------------ Animation & Voix
type Animation = Lu & { image?: Fichier; image_fin?: Fichier; images_cles?: { image: Fichier; t: number }[]; scenes?: boolean; actions?: unknown[]; video_gestes?: Fichier; video?: Fichier; suite?: Autre; audio?: Fichier; musique?: Fichier; volume_musique?: string; texte?: string; duree?: number; format?: string };
async function reglagesAnimation(v: Animation, p: Poser, format: string) {
  const cles: { photo: string; t: number }[] = [];
  for (const c of v.images_cles ?? []) cles.push({ photo: await p.photo(c.image), t: c.t });
  return {
    ...(v.video ? { source: await p.video(v.video) } : { photo: v.image && (await p.photo(v.image)), fin: v.image_fin && (await p.photo(v.image_fin)), gestes: v.video_gestes && (await p.video(v.video_gestes)) }),
    cles, scenes: v.scenes, actions: v.actions ?? [], voix: v.audio && (await p.son(v.audio)), musique: v.musique && (await p.son(v.musique)), volumeMusique: v.volume_musique, synchro: v.synchro, prompt: v.texte, negatif: v.negatif,
    duree: v.duree ?? v.audio?.duree, resolution: v.resolution, format, fps: v.fps, seed: v.graine, mouvement: v.mouvement,
    etapes: v.etapes, guidage: v.guidage, etapesBouche: v.etapes_bouche, guidageBouche: v.guidage_bouche,
  };
}
async function verifierAnimation(v: Animation) {
  if ([v.image, v.video, v.suite].filter(Boolean).length !== 1) throw new Refus("Donnez « image » (à animer), « video » (bouche refaite) ou « suite » (à continuer), un seul des trois");
  const g = await reglagesAnimation(v, FICTIF, v.format ?? "16:9");
  const r = lireReglages(v.suite ? { ...g, photo: "x/photos/suite" } : g, "x");
  if (typeof r === "string") throw new Refus(r);
}
async function animation(v: Animation, dire: Dire): Promise<Phase> {
  const format = v.format ?? (v.video ? "origine" : v.suite ? await formatDuProjet(v.suite.projet!) : await formatDe(v.image));
  const nom = v.video ? v.video.nom : v.texte || (v.actions as { texte: string }[] | undefined)?.[0]?.texte || "Images clés";
  const projet = await creerProjet(`${PREFIXE_ANIMATION}${mots(nom)}`, format, dire);
  const poser = poserDans(projet);
  // Rien n'est coupé : la photo reste entière dans le format, comme dans le menu
  if (v.photo_entiere !== false) {
    const faits = new Map<string, Promise<string>>();
    poser.photo = (f) => faits.get(f.id) ?? faits.set(f.id, envoyerImageEntiere(projet, f, format)).get(f.id)!;
  }
  ou(await lancerAnimation(projet, { ...(await reglagesAnimation(v, poser, format)), ...(v.suite ? { suite: v.suite.projet } : {}) }));
  return {};
}

// ------------------------------------------------------------------ Action & Combat
type Combat = Lu & { texte?: string; sequences?: { texte: string }[]; image?: Fichier; personnages?: { image: Fichier; nom?: string; description?: string }[]; video_gestes?: Fichier; transformer?: boolean; suite?: Autre; audio?: Fichier; duree?: number; format?: string };
async function reglagesCombat(v: Combat, p: Poser, format: string) {
  const personnages: Lu[] = [];
  for (const x of v.personnages ?? []) personnages.push({ photo: await p.photo(x.image), nom: x.nom, description: x.description });
  return {
    demande: v.texte, sequences: (v.sequences ?? []).map(({ texte, ...s }) => ({ demande: texte, ...s })), personnages, transformer: v.transformer === true,
    photo: v.transformer && v.video_gestes ? await p.premiere(v.video_gestes) : v.image && (await p.photo(v.image)), reference: v.video_gestes && (await p.video(v.video_gestes)), son: v.audio && (await p.son(v.audio)),
    categorie: v.categorie, effets: v.effets, camera: v.camera, intensite: v.intensite, negatif: v.negatif, personne: v.personne, moteur: v.moteur, qualite: v.qualite,
    duree: v.duree ?? (v.video_gestes ? Math.min(600, v.video_gestes.duree) : undefined), vitesse: v.vitesse, resolution: v.resolution, format, fps: v.fps, bruitage: v.bruitage, seed: v.graine,
  };
}
async function verifierCombat(v: Combat) {
  if (v.suite && (v.image || v.personnages?.length || v.video_gestes)) throw new Refus("« suite » part de la dernière image de la vidéo d'avant : sans image, personnages ni video_gestes");
  if (v.transformer && !v.video_gestes) throw new Refus("« transformer » : ajoutez « video_gestes »");
  if (v.transformer && v.image) throw new Refus("« transformer » part de la vidéo elle-même : sans « image »");
  const g = await reglagesCombat(v, FICTIF, v.format ?? "16:9");
  const r = lireReglagesCombat({ ...g, ...(v.suite ? { photo: "x/photos/suite" } : {}) }, "x");
  if (typeof r === "string") throw new Refus(r);
}
async function combat(v: Combat, dire: Dire): Promise<Phase> {
  const format = v.format ?? (v.suite ? await formatDuProjet(v.suite.projet!) : await formatDe(v.image ?? v.video_gestes ?? v.personnages?.[0]?.image));
  const projet = await creerProjet(`${PREFIXE_COMBAT}${mots(v.texte || v.sequences?.[0]?.texte || "")}`, format, dire);
  ou(await lancerCombat(projet, { ...(await reglagesCombat(v, poserDans(projet), format)), ...(v.suite ? { suite: v.suite.projet! } : {}) }));
  return {};
}

// ------------------------------------------------------------------ Clip musical
type Clip = Lu & { audio: Fichier; images: Fichier[]; video_gestes?: Fichier; format?: string };
async function reglagesClip(v: Clip, p: Poser, format: string) {
  const photos: string[] = [];
  for (const f of v.images) photos.push(await p.photo(f));
  return {
    chanson: await p.son(v.audio), photos, gestes: v.video_gestes && (await p.video(v.video_gestes)), dureeGestes: v.video_gestes?.duree, debut: v.debut, fin: v.fin,
    demande: v.texte, paroles: v.paroles, melange: v.repartition, rythme: v.rythme, decors: v.decors, qualite: v.qualite, danse: v.danse, format, seed: v.graine,
  };
}
async function verifierClip(v: Clip) {
  const r = lireReglagesClip(await reglagesClip(v, FICTIF, "16:9"), "x");
  if (typeof r === "string") throw new Refus(r);
  if (r.debut >= v.audio.duree) throw new Refus(`« debut » : la chanson dure ${v.audio.duree.toFixed(0)} secondes`);
}
async function clip(v: Clip, dire: Dire): Promise<Phase> {
  const format = v.format ?? (await formatDe(v.images[0]));
  const projet = await creerProjet(`${PREFIXE_CLIP}${v.audio.nom.replace(/\.[^.]+$/, "")}`, format, dire);
  ou(await lancerClip(projet, await reglagesClip(v, poserDans(projet), format)));
  return {};
}

// ------------------------------------------------------------------ interview
type Entretien = {
  sorte?: TypeInterview; personnes: { image?: Fichier; nom?: string; role?: Role; sexe?: "femme" | "homme"; voix?: string; cote?: "gauche" | "droite"; tenue?: string; accessoires?: string }[];
  audio?: Fichier; texte_voix?: string; sujet?: string; script?: { personne?: number; texte: string }[]; langue?: string; lieu?: Fichier; garder_decor?: boolean; duree?: number; secondes?: number;
  reglages?: Record<string, string>; format?: Interview["format"]; titre?: string;
};
async function etatInterview(v: Entretien, p: Poser): Promise<Interview> {
  const type = v.sorte ?? "temoignage";
  const base = I.nouvelleInterview(type);
  const d = TYPES_INTERVIEW[type];
  if (v.personnes.length > d.max) throw new Refus(`« personnes » : ${d.max} au plus pour « ${type} »`);
  const personnes: Interview["personnes"] = [];
  for (const [k, x] of v.personnes.entries()) {
    const role = x.role ?? d.personnes[k] ?? d.roles.at(-1)!;
    if (!d.roles.includes(role)) throw new Refus(`« personnes[${k}].role » : ${d.roles.join(", ")}`);
    const neuve = I.nouvellePersonne(role, personnes.filter((q) => q.role === role).length, x.sexe);
    personnes.push({ ...neuve, nom: x.nom || neuve.nom, voixId: x.voix ?? "", cote: x.cote ?? "", tenue: x.tenue ?? "", accessoires: x.accessoires ?? "", photo: x.image ? await p.photo(x.image) : "" });
  }
  const etat = I.lireInterview({
    ...base, personnes, source: v.audio ? "audio" : "texte", sujet: v.sujet ?? "", texteVoix: v.texte_voix ?? "", langue: v.langue ?? base.langue, format: v.format ?? base.format,
    duree: v.duree ?? base.duree, secondes: v.secondes ?? base.secondes, decorPhoto: v.garder_decor !== false && !v.lieu, photoLieu: v.lieu ? await p.photo(v.lieu) : "",
    audio: v.audio ? { chemin: "x", nom: v.audio.nom, duree: v.audio.duree, creationId: "x" } : null,
    reglages: { ...base.reglages, ...Object.fromEntries(Object.entries(v.reglages ?? {}).map(([k, t]) => [k, { v: t, auto: false }])) },
    script: (v.script ?? []).map((l) => ({ id: crypto.randomUUID(), qui: personnes[(l.personne ?? 1) - 1]?.id, texte: l.texte })),
  })!;
  if ((v.script ?? []).some((l) => !personnes[(l.personne ?? 1) - 1])) throw new Refus("« script » : une ligne est donnée à une personne qui n'existe pas");
  const manque = I.manques(etat);
  if (manque.length) throw new Refus(manque.join(" "));
  return etat;
}
async function verifierInterview(v: Entretien) {
  if (v.audio && (v.sujet || v.script?.length)) throw new Refus("Avec « audio », l'IA suit la voix : sans « sujet » ni « script »");
  await etatInterview(v, FICTIF);
}
// La même chaîne que « Tout générer » dans l'atelier (interview/[id]/atelier.tsx)
async function interview(v: Entretien, dire: Dire): Promise<Phase> {
  const projet = await A.creerInterview(v.sorte ?? "temoignage").then(
    () => "",
    (e: { adresse?: string }) => /^\/interview\/([0-9a-f-]{36})$/.exec(e?.adresse ?? "")?.[1] ?? "",
  );
  if (!projet) throw new Error("L'interview n'a pas pu être créée.");
  dire({ projet, etape: "Écoute de la voix off" });
  let e = await etatInterview(v, poserDans(projet));
  if (v.audio) {
    const chemin = await envoyerSon(projet, v.audio);
    const { id } = ou(await enregistrerVoixImportee(projet, { chemin, nom: v.audio.nom, duree: v.audio.duree })) as { id: string };
    e = { ...e, audio: { chemin, nom: v.audio.nom.slice(0, 160), duree: v.audio.duree, creationId: id } };
  }
  ou(await A.sauverInterview(projet, e, v.titre));
  // 1. Le script : entendu dans la voix, donné, ou écrit par l'IA
  if (e.source === "audio") {
    const { jobId } = ou(await A.ecouterVoix(projet, e.audio!.creationId, e.langue)) as { jobId: string };
    for (let k = 0; ; k++) {
      if (k > 400) throw new Error("L'écoute de la voix off est trop longue.");
      await attendre(Number(process.env.API_ECOUTE_MS || 3000));
      const r = ou(await A.suivreEcoute(projet, e.audio!.creationId, jobId, e.personnes[0].id)) as { script?: Interview["script"] };
      if (!r.script) continue;
      e = { ...e, script: r.script, sequences: [] };
      if (e.texteVoix.trim()) e = { ...e, script: I.poserTexte(e, e.texteVoix) };
      break;
    }
  } else if (!e.script.length) {
    dire({ etape: "L'IA écrit le script" });
    e = (ou(await A.ecrireScript(projet, e)) as { etat: Interview }).etat;
  }
  // 2. Photos regardées, deuxième cadrage, découpage, mise en scène
  dire({ etape: "L'IA regarde les photos et prépare le tournage" });
  e = (ou(await A.analyser(projet, e)) as { etat: Interview }).etat;
  for (const [k, x] of v.personnes.entries()) {
    const p = e.personnes[k];
    if (!e.decorPhoto || !I.visible(p) || !x.image || p.serre) continue;
    // Sans ce deuxième cadrage, l'interview se fait simplement sur la photo entière
    try {
      const { boite } = await A.trouverVisage(projet, p.photo, p.cote);
      const serre = boite && (await envoyerPhotoSerree(projet, x.image, boite, e.format));
      if (serre) e = { ...e, personnes: e.personnes.map((q) => (q.id === p.id ? { ...q, serre } : q)) };
    } catch {
      continue;
    }
  }
  e = { ...e, sequences: I.decouper(e) };
  if (!e.sequences.length) throw new Error("Le script est vide.");
  for (let k = 0; k < e.sequences.length; k += I.LOT) {
    dire({ etape: `Mise en scène : séquences ${k + 1} à ${Math.min(e.sequences.length, k + I.LOT)} sur ${e.sequences.length}` });
    e = (ou(await A.realiser(projet, e, Array.from({ length: Math.min(I.LOT, e.sequences.length - k) }, (_, i) => k + i))) as { etat: Interview }).etat;
  }
  // 3. Voix découpée, images, vidéos
  if (v.audio) {
    const couper = await lireSon(v.audio);
    for (const s of e.sequences.filter((x) => x.debut !== undefined)) {
      const chemin = await couper(projet, s.debut!, s.fin!);
      e = { ...e, sequences: e.sequences.map((q) => (q.id === s.id ? { ...q, son: { chemin, debut: s.debut!, fin: s.fin! } } : q)) };
    }
  }
  dire({ etape: "Préparation des images" });
  const r = ou(await A.preparer(projet, e, true));
  if (!("etat" in r)) throw new Error("Les séquences n'ont pas pu être préparées.");
  e = r.etat;
  for (const [k, s] of e.sequences.entries()) {
    dire({ etape: `Envoi des vidéos : ${k + 1} sur ${e.sequences.length}` });
    ou(await A.produire(projet, s.id));
  }
  ou(await A.sauverInterview(projet, { ...e, enRoute: false, etape: 10 }));
  return {};
}

// ------------------------------------------------------------------ film long
type Film = { titre?: string; scenario: string; personnages?: { nom: string; image: Fichier; sexe?: "femme" | "homme"; voix?: string }[]; lieux?: { nom: string; image: Fichier }[]; duree?: number; format?: string };
function verifierFilm(v: Film) {
  if (!v.personnages?.length && !v.lieux?.length) throw new Refus("Ajoutez au moins une photo, dans « personnages » ou « lieux »");
}
async function film(v: Film, dire: Dire): Promise<Phase> {
  const { id } = ou(await creerFilm({ titre: v.titre ?? "", format: v.format ?? "16:9", scenario: v.scenario })) as { id: string };
  dire({ projet: id, etape: "Envoi des photos" });
  const refs: Parameters<typeof confierFilm>[1] = [];
  for (const p of v.personnages ?? []) refs.push({ nom: p.nom, genre: "personnage", chemin: await envoyerImage(id, p.image), sexe: p.sexe, voix: p.voix });
  for (const l of v.lieux ?? []) refs.push({ nom: l.nom, genre: "lieu", chemin: await envoyerImage(id, l.image) });
  ou(await confierFilm(id, refs, v.duree ?? 0));
  return { realisateur: true };
}

// ------------------------------------------------------------------ montage
type Montage = { videos: (Fichier | Autre)[]; musique?: Genre; format?: string; titre?: string };
async function montage(v: Montage, dire: Dire): Promise<Phase> {
  const format = v.format ?? "16:9";
  const projet = await creerProjet(`Montage · ${v.titre || `${v.videos.length} vidéos`}`, format, dire);
  const chemins: string[] = [];
  for (const x of v.videos) chemins.push("chemin" in x ? await envoyerVideo(projet, x) : x.type === "film-long" ? cheminFilm(x.projet!) : x.principal!);
  return monter(projet, { chemins, format, musique: v.musique ? GENRES[v.musique].musique : "" });
}
export async function monter(projet: string, m: { chemins: string[]; format: string; musique: string }): Promise<Phase> {
  const { supabase } = await requireProfile();
  const [{ data: liens }, { data: depot }] = await Promise.all([
    supabase.storage.from("medias").createSignedUrls(m.chemins, 3 * 3600),
    supabase.storage.from("medias").createSignedUploadUrl(cheminFilm(projet), { upsert: true }),
  ]);
  const videos = m.chemins.map((c) => liens?.find((l) => l.path === c)?.signedUrl);
  if (videos.some((x) => !x) || !depot?.signedUrl) throw new Error("Une vidéo à assembler est introuvable.");
  const [largeur, hauteur] = TAILLE_FILM[m.format] ?? TAILLE_FILM["16:9"];
  const cle = `${projet.slice(0, 8)}-montage-${Date.now()}`;
  const r = await fetch(`${process.env.GPU_LOCAL_URL}/film`, {
    method: "POST", headers: { Authorization: `Bearer ${process.env.GPU_LOCAL_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ cle, videos, upload_url: depot.signedUrl, largeur, hauteur, musique: m.musique }),
  });
  if (!r.ok) throw new Error(`Le PC a refusé le montage (${r.status}).`);
  return { cle, montage: m };
}

// ------------------------------------------------------------------ voix
type Voix = { texte: string; voix?: string; sexe?: "femme" | "homme"; emotion?: number; personnes?: { nom: string; voix: string }[] };
async function voix(v: Voix, dire: Dire): Promise<Phase> {
  const projet = await creerProjet(`Voix · ${mots(v.texte)}`, "16:9", dire);
  const id = v.voix ?? voixAuto(await voixDuStudio(), langueParlee(v.texte), v.sexe ?? genreDecrit(v.texte))?.id ?? "";
  ou(await creerVoixDuTexte(projet, id, v.texte, v.emotion ?? 0.5, Object.fromEntries((v.personnes ?? []).map((p) => [p.nom, p.voix]))));
  return {};
}
type Changement = { audio: Fichier; profil?: string; voix?: string; force?: number };
function verifierChangement(v: Changement) {
  if (Boolean(v.profil) === Boolean(v.voix)) throw new Refus("Donnez « profil » ou « voix », l'un des deux");
}
async function changement(v: Changement, dire: Dire): Promise<Phase> {
  const nom = v.audio.nom.replace(/\.[^.]+$/, "").slice(0, 40) || "Voix";
  const projet = await creerProjet(`${PREFIXE_CHANGEMENT}${nom}`, "16:9", dire);
  ou(await lancerChangementVoix(projet, { chemin: await envoyerSon(projet, v.audio), nom, cible: v.voix ? { type: "voix", voixId: v.voix } : { type: "profil", profil: v.profil!, force: v.force ?? 1 } }));
  return {};
}

type Conduite = { verifier?: (v: never) => void | Promise<void>; lancer: (v: never, dire: Dire) => Promise<Phase> };
export const CONDUITES: Record<string, Conduite> = {
  creation: { verifier: verifierCreation, lancer: creation },
  lipsync: { verifier: verifierLipsync, lancer: lipsync },
  "animation-voix": { verifier: verifierAnimation, lancer: animation },
  combat: { verifier: verifierCombat, lancer: combat },
  "clip-musical": { verifier: verifierClip, lancer: clip },
  interview: { verifier: verifierInterview, lancer: interview },
  "film-long": { verifier: verifierFilm, lancer: film },
  montage: { lancer: montage },
  voix: { lancer: voix },
  "changer-voix": { verifier: verifierChangement, lancer: changement },
};
