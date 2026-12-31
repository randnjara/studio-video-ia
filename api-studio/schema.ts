// Les demandes acceptées : une seule description, qui sert à relire la demande et à la montrer (GET /api/v1/options).
import { CADENCES, FORMATS as FORMATS_VIDEO, RESOLUTIONS } from "@/lib/animation-types";
import { PROFILS_VOIX } from "@/lib/changeur-voix";
import { DECORS, FORMATS_CLIP, GENRES_PLAN, MELANGES, QUALITES, RYTHMES } from "@/lib/clip-types";
import { CADENCES_COMBAT, CAMERAS as CAMERAS_COMBAT, CATEGORIES, EFFETS, FORMATS_COMBAT, INTENSITES, MOTEURS_COMBAT, RESOLUTIONS_COMBAT } from "@/lib/combat-types";
import { CAMERAS, GENRES } from "@/lib/genres";
import { REGLAGES, ROLES, TYPES as TYPES_INTERVIEW } from "@/lib/interview-types";
import { GESTES_PRODUIT, LIEUX_MAX } from "@/lib/produit-en-main";
import { SCENARIO_MAX } from "@/lib/scenario";
import { HISTOIRE_MAX } from "@/lib/serie";
import type { Fichier } from "./fichiers";

export class Refus extends Error {
  name = "Refus";
}

type Champ =
  | { genre: "image" | "audio" | "video" | "media" | "source" | "suite" | "vrai"; aide: string; requis?: true }
  | { genre: "texte"; max: number; aide: string; requis?: true }
  | { genre: "nombre"; min: number; max: number; entier?: true; aide: string; requis?: true }
  | { genre: "choix"; valeurs: readonly (string | number)[]; aide: string; requis?: true }
  | { genre: "liste"; de: Champ | Champs; max?: number; aide: string; requis?: true }
  | { genre: "objet"; de: Champs; aide: string; requis?: true };
export type Champs = Record<string, Champ>;

const image = (aide: string, plus = {}) => ({ genre: "image" as const, aide, ...plus });
const audio = (aide: string, plus = {}) => ({ genre: "audio" as const, aide, ...plus });
const video = (aide: string, plus = {}) => ({ genre: "video" as const, aide, ...plus });
const texte = (max: number, aide: string, plus = {}) => ({ genre: "texte" as const, max, aide, ...plus });
const nombre = (min: number, max: number, aide: string, plus = {}) => ({ genre: "nombre" as const, min, max, aide, ...plus });
const choix = (valeurs: readonly (string | number)[], aide: string, plus = {}) => ({ genre: "choix" as const, valeurs, aide, ...plus });
const vrai = (aide: string) => ({ genre: "vrai" as const, aide });
const liste = (de: Champ | Champs, aide: string, plus = {}) => ({ genre: "liste" as const, de, aide, ...plus });
const REQUIS = { requis: true as const };

const GRAINE = nombre(0, 2_147_483_647, "Même graine, mêmes réglages : même tirage", { entier: true });
const FORMAT = "Sans ce champ : celui de la photo";
const VOIX = texte(60, "Numéro d'une voix du studio (GET /voix) ; sans ce champ, choisie d'après la langue et la personne");

// Un type par menu du studio
export const TYPES: Record<string, { menu: string; champs: Champs }> = {
  creation: {
    menu: "Création rapide, Film & Série, Action, Histoire, Publicité, Événementiel, Musique, Témoignage, Vlog, Éducation",
    champs: {
      texte: texte(HISTOIRE_MAX, "L'histoire ou l'action, dans toutes les langues ; les paroles entre guillemets"),
      images: liste(image(""), "Photo des personnes ; plusieurs photos seulement en publicité"),
      lieux: liste(image(""), "Photo du lieu, gardé tel quel ; en publicité, une vidéo par lieu", { max: LIEUX_MAX }),
      produits: liste(image(""), "Photo du produit à montrer ; plusieurs seulement en publicité"),
      gestes_produit: liste(choix([...GESTES_PRODUIT.map((g) => g.id), "visible"], ""), "Publicité : ce que la personne fait du produit, dans l'ordre"),
      audio: audio("Voix déposée : la personne de la photo la dit, la vidéo dure toute la voix"),
      video_gestes: video("Vidéo dont les mouvements sont recopiés"),
      suite: { genre: "suite", aide: "Numéro d'une création finie : celle-ci part de sa dernière image" },
      genre: choix(["auto", ...Object.keys(GENRES)], "Méthode de réalisation ; auto : d'après le texte. Pour une publicité ou de l'action, le dire ici"),
      camera: choix(CAMERAS.map((c) => c.id), "Mouvement de caméra"),
      format: choix(FORMATS_VIDEO, FORMAT),
      qualite: choix(["480", "720", "1080"], "1080 si absent"),
      moteur: choix(["auto", "ltx", "rapide", "max"], "auto : le studio choisit (LTX, LongCat, VACE, Wan) ; rapide et max : Wan"),
      duree: choix([5, 8, 10], "Secondes de chaque vidéo ; LTX fait 5 s et en enchaîne plusieurs"),
      videos: choix(["auto", ...Array.from({ length: 12 }, (_, i) => i + 1)], "Nombre de vidéos enchaînées ; auto : d'après l'histoire"),
      homme_a: choix(["gauche", "droite"], "Dialogue : côté de l'homme sur la photo"),
      validation: vrai("Publicité : attendre votre accord sur les images avant de faire les vidéos"),
    },
  },
  lipsync: {
    menu: "Lip-sync",
    champs: {
      image: { genre: "media", aide: "Photo, ou vidéo dont la première image est prise", ...REQUIS },
      audio: audio("La voix à dire"),
      paroles: texte(600, "Ou le texte à dire par une voix du studio"),
      voix: VOIX,
      gestes: texte(100_000, "Ce que font les mains ; vide : gestes naturels"),
      format: choix(FORMATS_VIDEO, FORMAT),
    },
  },
  "animation-voix": {
    menu: "Animation & Voix",
    champs: {
      image: image("Image de départ"),
      image_fin: image("La vidéo se termine sur cette image"),
      photo_entiere: vrai("Rien n'est coupé : les bords manquants sont remplis par un décor flou (oui si absent). non : la photo remplit le cadre"),
      images_cles: liste({ image: image("", REQUIS), t: nombre(0, 3600, "Seconde", REQUIS) }, "Images par lesquelles la vidéo passe"),
      scenes: vrai("Chaque image clé commence une autre scène (autre personne, autre lieu), par une coupe nette"),
      actions: liste({ debut: nombre(0, 3600, "", REQUIS), fin: nombre(0, 3600, "", REQUIS), texte: texte(5000, "", REQUIS) }, "Ce que la personne fait, et quand"),
      video_gestes: video("Ses mouvements sont recopiés"),
      video: video("Vidéo déjà faite : seule la bouche est refaite sur la voix"),
      suite: { genre: "suite", aide: "Numéro d'une animation : celle-ci la continue" },
      audio: audio("Voix ; sans « duree », la vidéo dure autant qu'elle"),
      musique: audio("Musique de fond : personne ne la chante, elle passe sous la voix"),
      volume_musique: choix(["doux", "normal", "fort"], "normal si absent"),
      synchro: vrai("Bouche calée sur la voix (oui si absent)"),
      texte: texte(40_000, "Les mouvements"),
      negatif: texte(3000, "Ce qu'il ne faut pas voir"),
      duree: nombre(1, 3600, "Secondes"),
      resolution: choix(RESOLUTIONS, "1080p si absent"),
      format: choix([...FORMATS_VIDEO, "origine"], FORMAT),
      fps: choix(CADENCES, "30 si absent"),
      graine: GRAINE,
      mouvement: choix(["rapide", "fort"], "fort : plus ample, bien plus lent"),
      etapes: nombre(2, 50, "", { entier: true }),
      guidage: nombre(1, 10, ""),
      etapes_bouche: nombre(5, 50, "", { entier: true }),
      guidage_bouche: nombre(1, 3, ""),
    },
  },
  combat: {
    menu: "Action & Combat Studio",
    champs: {
      texte: texte(40_000, "Ce qui se passe"),
      sequences: liste(
        { texte: texte(5000, "", REQUIS), duree: nombre(1, 120, ""), moteur: choix(Object.keys(MOTEURS_COMBAT), ""), vitesse: nombre(0.25, 2, ""), camera: choix(Object.keys(CAMERAS_COMBAT), "") },
        "La scène séquence par séquence", { max: 200 },
      ),
      image: image("Image de départ"),
      personnages: liste({ image: image("", REQUIS), nom: texte(80, ""), description: texte(500, "") }, "Photos des personnages, sans image de départ", { max: 3 }),
      video_gestes: video("Vidéo dont les gestes sont recopiés"),
      transformer: vrai("La vidéo de gestes est redessinée d'après le texte"),
      personne: choix(["seule", "gauche", "droite", "plusieurs"], "Qui suivre dans la vidéo de gestes"),
      suite: { genre: "suite", aide: "Numéro d'une vidéo combat finie : celle-ci la continue" },
      categorie: choix(Object.keys(CATEGORIES), "Style de la scène"),
      effets: liste(choix(Object.keys(EFFETS), ""), "Effets"),
      camera: choix(Object.keys(CAMERAS_COMBAT), ""),
      intensite: choix(Object.keys(INTENSITES).map(Number), "1 faible à 4 intense et rapide ; sans ce champ : d'après le texte"),
      moteur: choix(Object.keys(MOTEURS_COMBAT), "auto si absent"),
      qualite: choix(["rapide", "haute"], ""),
      duree: nombre(1, 600, "5 s si absent, ou celle de la vidéo de gestes"),
      vitesse: nombre(0.25, 2, ""),
      resolution: choix(RESOLUTIONS_COMBAT, "1080p si absent"),
      format: choix(FORMATS_COMBAT, FORMAT),
      fps: choix(CADENCES_COMBAT, "30 si absent"),
      negatif: texte(3000, ""),
      bruitage: vrai("Bruits des coups et de l'action (oui si absent)"),
      audio: audio("Votre son, ajouté à la vidéo"),
      graine: GRAINE,
    },
  },
  "clip-musical": {
    menu: "Clip musical",
    champs: {
      audio: audio("La chanson", REQUIS),
      images: liste(image(""), "Photos de la personne qui chante", REQUIS),
      video_gestes: video("Danse à recopier"),
      debut: nombre(0, 7200, "Extrait : début, en secondes"),
      fin: nombre(0, 7200, "Extrait : fin"),
      texte: texte(20_000, "Histoire, lieux, ambiance"),
      paroles: texte(20_000, "Paroles de la chanson"),
      repartition: choix(Object.keys(MELANGES), ""),
      rythme: choix(Object.keys(RYTHMES), ""),
      decors: choix(Object.keys(DECORS), ""),
      qualite: choix(Object.keys(QUALITES), ""),
      danse: vrai("La personne danse aussi (oui si absent)"),
      format: choix(FORMATS_CLIP, FORMAT),
      graine: GRAINE,
    },
  },
  interview: {
    menu: "Atelier interview",
    champs: {
      sorte: choix(Object.keys(TYPES_INTERVIEW), "temoignage si absent"),
      personnes: liste(
        { image: image(""), nom: texte(60, ""), role: choix(Object.keys(ROLES), ""), sexe: choix(["femme", "homme"], ""), voix: VOIX, cote: choix(["gauche", "droite"], "Si deux personnes sont sur la même photo"), tenue: texte(400, ""), accessoires: texte(400, "") },
        "Les personnes, avec leur photo", REQUIS,
      ),
      audio: audio("Voix off : l'IA l'écoute et fait le reste"),
      texte_voix: texte(40_000, "Texte exact de la voix off (utile en malgache)"),
      sujet: texte(2000, "Sans voix off : l'IA écrit le script"),
      script: liste({ personne: nombre(1, 10, "Rang de la personne", { entier: true }), texte: texte(2000, "", REQUIS) }, "Sans voix off : votre script"),
      langue: texte(12, "mg si absent"),
      lieu: image("Photo d'un autre lieu"),
      garder_decor: vrai("Garder le décor de la photo (oui si absent)"),
      duree: nombre(5, 600, "Script écrit par l'IA : durée visée, en secondes"),
      secondes: nombre(3, 15, "Durée d'une séquence"),
      reglages: { genre: "objet", de: Object.fromEntries(Object.entries(REGLAGES).map(([k, r]) => [k, texte(r.long ? 2000 : 400, r.aide)])), aide: "Ce que vous voulez imposer ; le reste est choisi par l'IA" },
      format: choix(FORMATS_VIDEO, "Sans ce champ : celui de la sorte d'interview"),
      titre: texte(80, ""),
    },
  },
  "film-long": {
    menu: "Film & Série, film long",
    champs: {
      titre: texte(80, ""),
      scenario: texte(SCENARIO_MAX, "Le scénario complet", REQUIS),
      personnages: liste({ nom: texte(60, "", REQUIS), image: image("", REQUIS), sexe: choix(["femme", "homme"], ""), voix: VOIX }, "Nom comme dans le scénario"),
      lieux: liste({ nom: texte(60, "", REQUIS), image: image("", REQUIS) }, "Nom comme dans le scénario"),
      duree: nombre(0, 3600, "Secondes voulues ; 0 ou absent : d'après le scénario"),
      format: choix(FORMATS_VIDEO, "16:9 si absent"),
      validation: vrai("Attendre votre accord sur le découpage avant de faire les vidéos"),
    },
  },
  montage: {
    menu: "Vidéos assemblées",
    champs: {
      videos: liste({ genre: "source", aide: "" }, "Fichiers vidéo déposés, ou vidéos finies de l'API, dans l'ordre", { ...REQUIS, max: 60 }),
      musique: choix(Object.keys(GENRES), "Musique de fond de ce genre ; sans ce champ : aucune"),
      format: choix(FORMATS_VIDEO, "16:9 si absent"),
      titre: texte(80, ""),
    },
  },
  voix: {
    menu: "Studio d'enregistrement",
    champs: {
      texte: texte(20_000, "Texte à dire ; dialogue : une ligne par réplique, « Rabe : … »", REQUIS),
      voix: VOIX,
      sexe: choix(["femme", "homme"], "Pour le choix automatique de la voix"),
      emotion: nombre(0.25, 2, "0,5 si absent"),
      personnes: liste({ nom: texte(60, "", REQUIS), voix: texte(60, "", REQUIS) }, "Dialogue : la voix de chaque personne"),
    },
  },
  "changer-voix": {
    menu: "Changeur de voix",
    champs: {
      audio: audio("La voix à changer", REQUIS),
      profil: choix(PROFILS_VOIX.map((p) => p.id), "Nouvelle voix : âge et genre"),
      voix: texte(60, "Ou une voix du studio qui a un enregistrement (GET /voix, « copiable »)"),
      force: nombre(0.2, 1.5, "1 si absent"),
    },
  },
};

const plan = nombre(1, 1000, "Numéro du plan ou de la séquence (1 = premier)", { entier: true, requis: true });
// Ce que l'on peut faire d'une demande déjà lancée, et pour quels types
export const ACTIONS: Record<string, { types: string[]; aide: string; champs: Champs }> = {
  valider: { types: ["creation", "film-long"], aide: "Donner son accord (statut a_valider)", champs: {} },
  reessayer: { types: Object.keys(TYPES).filter((t) => !["voix", "changer-voix"].includes(t)), aide: "Refaire seulement ce qui manque", champs: {} },
  refaire: {
    types: ["creation", "interview", "animation-voix", "combat", "clip-musical", "film-long"],
    aide: "Refaire un plan (ou une image à valider, ou une partie de film) ; le reste est gardé, puis la vidéo est remontée",
    champs: { plan, texte: texte(18_000, "Ce qui doit s'y passer, ou changer"), moteur: choix(Object.keys(MOTEURS_COMBAT), "combat"), genre: choix(Object.keys(GENRES_PLAN), "clip-musical"), videos: nombre(1, 12, "film-long : nombre de vidéos de la partie", { entier: true }) },
  },
  corriger: {
    types: ["animation-voix"],
    aide: "Corriger une zone de l'image",
    champs: { plan, masque: image("Blanc sur la zone à corriger, noir ailleurs", REQUIS), texte: texte(40_000, "Ce qu'il faut voir dans la zone", REQUIS), image: image("Image de référence"), debut: nombre(0, 3600, "", REQUIS), fin: nombre(0, 3600, "", REQUIS), remplacer: vrai("") },
  },
  remonter: {
    types: ["combat"],
    aide: "Refaire le montage seul",
    champs: { vitesses: liste(nombre(0.25, 2, ""), "Une par séquence"), fps: choix(CADENCES_COMBAT, ""), resolution: choix(RESOLUTIONS_COMBAT, ""), bruitage: vrai("") },
  },
};

export type Autre = { type: string; projet: string | null; statut: string; principal: string | null };
export type Lu = Record<string, unknown>;

const NOMS = { image: "une image déposée", audio: "un son déposé", video: "une vidéo déposée", media: "une image ou une vidéo déposée" } as const;

function lire(c: Champ, v: unknown, ou: string, fichiers: Record<string, Fichier>, autres: Record<string, Autre>): unknown {
  const refus = (attendu: string): never => {
    throw new Refus(`« ${ou} » : ${attendu}`);
  };
  switch (c.genre) {
    case "image": case "audio": case "video": case "media": {
      const f = typeof v === "string" ? fichiers[v] : undefined;
      if (!f || (c.genre === "media" ? f.genre === "audio" : f.genre !== c.genre)) return refus(`numéro d'${NOMS[c.genre]} avec POST /api/v1/fichiers attendu`);
      return f;
    }
    case "source": {
      const x = typeof v === "string" ? (fichiers[v]?.genre === "video" ? fichiers[v] : autres[v]) : undefined;
      if (!x) return refus("numéro d'une vidéo déposée, ou d'une vidéo faite avec cette clé, attendu");
      if (!("chemin" in x) && !x.principal) return refus("cette vidéo n'est pas finie");
      return x;
    }
    case "suite":
      return typeof v === "string" && autres[v]?.projet ? autres[v] : refus("numéro d'une vidéo faite avec cette clé attendu");
    case "texte":
      if (typeof v !== "string") return refus("du texte est attendu");
      return v.trim().length > c.max ? refus(`${c.max} caractères au plus`) : v.trim();
    case "nombre":
      if (typeof v !== "number" || !Number.isFinite(v) || v < c.min || v > c.max || (c.entier && !Number.isInteger(v))) return refus(`un nombre${c.entier ? " entier" : ""} de ${c.min} à ${c.max} est attendu`);
      return v;
    case "vrai":
      return typeof v === "boolean" ? v : refus("true ou false");
    case "choix": {
      const bon = c.valeurs.find((x) => String(x) === String(v));
      return bon ?? refus(c.valeurs.join(", "));
    }
    case "liste": {
      if (!Array.isArray(v)) return refus("une liste est attendue");
      if (c.max && v.length > c.max) return refus(`${c.max} au plus`);
      const un = c.de;
      return v.map((x, i) => (typeof un.genre === "string" ? lire(un as Champ, x, `${ou}[${i}]`, fichiers, autres) : relire(un as Champs, x, fichiers, autres, `${ou}[${i}].`)));
    }
    case "objet":
      return relire(c.de, v, fichiers, autres, `${ou}.`);
  }
}

// La demande relue, chaque numéro de fichier remplacé par son fichier ; Refus avec la raison si quelque chose ne va pas
export function relire(champs: Champs, v: unknown, fichiers: Record<string, Fichier>, autres: Record<string, Autre>, avant = ""): Lu {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Refus(avant ? `« ${avant.slice(0, -1)} » : un objet est attendu` : "Un objet JSON est attendu");
  const recu = Object.entries(v as Lu).filter(([, x]) => x !== null && x !== undefined && x !== "");
  const inconnus = recu.filter(([k]) => !Object.hasOwn(champs, k)).map(([k]) => k);
  if (inconnus.length) throw new Refus(`Champs inconnus : ${inconnus.map((k) => avant + k).join(", ")}. Attendus : ${Object.keys(champs).join(", ")}`);
  const r: Lu = Object.fromEntries(recu.map(([k, x]) => [k, lire(champs[k], x, avant + k, fichiers, autres)]));
  for (const [k, c] of Object.entries(champs)) if (c.requis && (r[k] === undefined || (Array.isArray(r[k]) && !(r[k] as unknown[]).length))) throw new Refus(`« ${avant}${k} » manque : ${c.aide || c.genre}`);
  return r;
}
