"use client";

import {
  ArrowUp,
  AudioLines,
  Clapperboard,
  CornerDownRight,
  Eraser,
  FileAudio,
  ImageIcon,
  Layers,
  Loader2,
  PersonStanding,
  Plus,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ViderFormulaire } from "@/components/vider-formulaire";
import { useBrouillon } from "@/lib/brouillon";
import { dureeEtCalcul, envoyerVoix, lireDureeVoix } from "@/lib/envoi-audio";
import { envoyerPhoto, planche } from "@/lib/envoi-photo";
import { avecReprise } from "@/lib/renvoi-site";
import { langueParlee } from "@/lib/voix-auto";
import { promptRapide } from "@/lib/risques";
import { HISTOIRE_MAX, SUITE_MODELE_MAX, parolesDuTexte } from "@/lib/serie";
import { dureeVideo, envoyerParMorceaux } from "@/lib/envoi-gros-fichier";

// Voix audio déposée : ce que fait la personne pendant qu'elle parle (même limite que le menu « Lip-sync »)
const GESTES_MAX = 1000;

// Vidéo de gestes : jusqu'à 500 Mo (envoyée par morceaux), soit plusieurs minutes filmées au téléphone
const MODELE_MAX_MO = 500;
import { CAMERAS, type ChoixGenre, GENRES, type Genre, detecterGenre } from "@/lib/genres";
import type { RepliqueRapide } from "@/lib/serie-rapide";
import { GESTES_PRODUIT, type GesteProduit, LIEUX_MAX, actionLieux, actionProduit } from "@/lib/produit-en-main";
import { demanderImagesPub, refaireImagePub, suivreImagesPub, validerImagesPub } from "./produit-actions";
import { lancerLipsync } from "../lipsync/actions";
import { creerProjetRapide, lancerClipRapide, lancerSerieRapide, poserParolesRapide } from "./actions";
import { useTechnique } from "@/components/technique";

// Le genre (drame, publicité, mariage…) apprend au réalisateur IA la méthode pro de cette sorte de vidéo (genres.ts) ;
// la caméra complète la phrase en anglais (le modèle vidéo comprend surtout l'anglais).
const FORMATS = [
  { id: "16:9", libelle: "16:9" },
  { id: "9:16", libelle: "9:16" },
  { id: "1:1", libelle: "1:1" },
] as const;

function Puces<T extends string>({
  titre,
  options,
  valeur,
  choisir,
}: {
  titre: string;
  options: readonly { id: T; libelle: string }[];
  valeur: T;
  choisir: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-28 shrink-0 text-sm font-semibold whitespace-nowrap">{titre}</span>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => choisir(o.id)}
          className={`rounded-full border px-4 py-1.5 text-sm transition ${
            valeur === o.id ? "degrade border-transparent font-semibold text-white shadow-sm" : "border-ligne bg-surface-2/60 hover:border-accent"
          }`}
        >
          {o.libelle}
        </button>
      ))}
    </div>
  );
}

// Réglage en ligne du composeur (« 720P », « 16:9 »…) : un menu déroulant sans cadre
function Choix<T extends string>({
  titre,
  options,
  valeur,
  choisir,
}: {
  titre: string;
  options: readonly { id: T; libelle: string }[];
  valeur: T;
  choisir: (v: T) => void;
}) {
  return (
    <select
      value={valeur}
      onChange={(e) => choisir(e.target.value as T)}
      title={titre}
      aria-label={titre}
      className="cursor-pointer appearance-none rounded-lg bg-transparent px-2 py-1 font-medium text-encre/85 outline-none hover:bg-surface-2"
    >
      {options.map((o) => (
        <option key={o.id} value={o.id} className="bg-surface text-encre">
          {o.libelle}
        </option>
      ))}
    </select>
  );
}

// Publicité et action ont leur page à part : la page générale ne les devine pas
const A_PART = new Set<string>(["publicite", "action"]);

// Temps de calcul mesurés sur la RTX 4090 (11/12/2026, avec SageAttention), modèle déjà chargé : 480p 5 s ≈ 75 s,
// 480p 10 s ≈ 135 s, 720p 5 s ≈ 160 s ; + finitions (fluidité). Mouvement max ≈ 6 fois plus.
function tempsEstime(qualite: "480" | "720" | "1080", secondes: number, vitesse: "auto" | "rapide" | "max" | "ltx", modele: boolean) {
  // LTX-2.3 (15/12/2026) : 5 s en 720p avec le son ≈ 3 min, chargement compris
  if ((vitesse === "ltx" || vitesse === "auto") && !modele) return `${Math.max(3, Math.round((3 * secondes) / 5))} min`;
  // Au-delà de 5 s, le 720p et le 1080p sont faits en 480p puis agrandis (voir tropLong720)
  const base = qualite === "480" || modele || secondes > 5 ? 75 : 160;
  const longueur = secondes <= 5 ? 1 : secondes <= 8 ? 1.5 : 1.85;
  const finitions = qualite === "1080" ? 60 : 20;
  const total = base * longueur * (vitesse === "max" ? 6 : 1) + finitions;
  return total < 90 ? "1 min" : total < 3600 ? `${Math.round(total / 60)} min` : `${(total / 3600).toFixed(1)} h`;
}

type Fichier = { f: File; url: string };
// Publicité : une image par lieu (les personnes avec les produits), et ce qui a servi à la faire
type UneImage = { sceneId: string; etat: "en_cours" | "terminee" | "echouee"; chemin?: string; url?: string; erreur?: string };
type ImagesPub = { photos: Fichier[]; produits: Fichier[]; lieux: Fichier[]; geste: string; format: string; projet: string; nombre: number; images: UneImage[] };

export type VoixRapide = { id: string; nom: string; langue: string; genre: "femme" | "homme" | "autre" };

// Paroles : environ 2,5 mots par seconde ; au-delà de 5 s, la vidéo est ralentie pour suivre la voix
const MOTS_PAR_SECONDE = 2.5;

// Chaque style a son menu à part (/creer/<style>) : le même formulaire, genre fixé, sans les autres styles
export type Specialite = Genre;

const TEXTE_VIDE: Partial<Record<Specialite | "libre", string>> = {
  libre: "Décrivez le contenu que vous souhaitez créer avec Studio Vidéo IA.",
  publicite: "Décrivez la publicité : ce que fait la personne avec le produit, l'ambiance, ce qu'elle dit entre guillemets…",
  action: "Racontez la scène d'action : qui se bat ou poursuit qui, où, comment ça se termine…",
  drame: "Racontez la scène : qui, où, ce qui se passe entre les personnages, ce qu'ils disent entre guillemets…",
  mariage: "Décrivez l'événement : les mariés ou les invités, le lieu, les moments à montrer…",
  temoignage: "Ce que la personne raconte face caméra (entre guillemets) et son ton…",
  clip: "Décrivez le clip : la danse ou le chant, l'ambiance, la musique…",
  vlog: "Décrivez le souvenir ou la journée à montrer…",
  explication: "Ce que la personne explique ou montre, étape par étape…",
  histoire: "Racontez l'histoire : qui, où, ce qui se passe, comment ça se termine…",
};

export function CreationRapide({
  voix,
  lipsync,
  episodes = [],
  specialite,
  choisirOutil,
}: {
  voix: VoixRapide[];
  lipsync: boolean;
  episodes?: { id: string; title: string }[];
  specialite?: Specialite;
  choisirOutil?: (o: Outil) => void;
}) {
  const router = useRouter();
  const entree = useRef<HTMLInputElement>(null);
  const entreeModele = useRef<HTMLInputElement>(null);
  const [modele, setModele] = useState<File | null>(null);
  const [apercuModele, setApercuModele] = useState<string | null>(null);
  const [dureeModele, setDureeModele] = useState(0);
  // Publicité : autant de photos de personnes, de lieux et de produits que l'on veut ; une de chaque dans les autres menus
  const maintes = specialite === "publicite";
  const [photos, setPhotos] = useState<Fichier[]>([]);
  const fichier = photos[0]?.f ?? null;
  // Photos en plus (facultatives) : le lieu, gardé tel quel, et un produit / objet à montrer
  const [lieux, setLieux] = useState<Fichier[]>([]);
  const [produits, setProduits] = useState<Fichier[]>([]);
  const ajouter = (avant: Fichier[], fichiers: FileList | File[] | null) => {
    const neufs = [...(fichiers ?? [])].filter((f) => f.type.startsWith("image/")).map((f) => ({ f, url: URL.createObjectURL(f) }));
    return !neufs.length ? avant : maintes ? [...avant, ...neufs] : neufs.slice(0, 1);
  };
  const ajouterLieux = (fichiers: FileList | null) => {
    const tous = ajouter(lieux, fichiers);
    setLieux(tous.slice(0, LIEUX_MAX));
    if (tous.length > LIEUX_MAX) setErreur(`Une publicité a ${LIEUX_MAX} vidéos au plus : les ${LIEUX_MAX} premiers lieux sont gardés.`);
  };
  const entreeLieu = useRef<HTMLInputElement>(null);
  const entreeProduit = useRef<HTMLInputElement>(null);
  const [texte, setTexte] = useState("");
  const genre: ChoixGenre = specialite ?? "auto";
  // Publicité : ce que la personne fait du produit de la photo ; « visible » = seulement dans le décor, comme avant
  const [gestes, setGestes] = useState<(GesteProduit | "visible")[]>(["auto"]);
  // Plusieurs gestes à la suite (tenir, puis montrer…) ; « Auto » et « Seulement visible » restent seuls
  const basculerGeste = (g: GesteProduit | "visible") =>
    setGestes((l) => {
      if (g === "auto" || g === "visible") return [g];
      const autres = l.filter((x) => x !== "auto" && x !== "visible" && x !== g);
      const suite = l.includes(g) ? autres : [...autres, g];
      return suite.length ? suite : ["auto"];
    });
  const [image, setImage] = useState<ImagesPub | null>(null);
  const [voulu, setVoulu] = useState<Record<string, string>>({});
  const [camera, setCamera] = useState<(typeof CAMERAS)[number]["id"]>("auto");
  const [format, setFormat] = useState<(typeof FORMATS)[number]["id"]>("16:9");
  const [qualite, setQualite] = useState<"480" | "720" | "1080">("720");
  // Vitesse : « rapide » (4 étapes) ou « max » (mouvement fort, 20 étapes, bien plus lent)
  // Moteur : « auto » = le studio choisit (LTX pour l'image et le son, LongCat pour la parole, VACE pour les gestes)
  const technique = useTechnique();
  const [vitesse, setVitesse] = useState<"auto" | "rapide" | "max" | "ltx">("auto");
  // Durée du clip, en une seule prise : le serveur vidéo va jusqu'à 10 s (161 images à 16 images/s)
  const [duree, setDuree] = useState<"5" | "8" | "10">("5");
  const secondesClip = Number(duree);
  // Vidéo de gestes plus longue qu'un clip : autant de clips qui s'enchaînent (12 au plus)
  const clipsDuModele = modele && dureeModele > secondesClip + 0.5 ? Math.min(SUITE_MODELE_MAX, Math.ceil((dureeModele - 0.5) / secondesClip)) : 1;
  // Paroles écrites dans le prompt : quand un homme et une femme se parlent, le côté de chacun sur la photo
  const [hommeA, setHommeA] = useState<"gauche" | "droite">("gauche");
  // Nombre de vidéos enchaînées (chacune part de la dernière image de la précédente) : « auto » = l'IA décide
  const [longueur, setLongueur] = useState<"auto" | "1" | "3" | "6" | "12">("auto");
  const [suiteDe, setSuiteDe] = useState("");
  // Voix audio déposée : la personne de la photo dit cette voix, la vidéo dure toute la voix (même moteur que « Lip-sync »)
  const entreeVoix = useRef<HTMLInputElement>(null);
  const [voixAudio, setVoixAudio] = useState<{ f: File; url: string; duree: number } | null>(null);
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const enFichiers = (l: File[]) => l.map((f) => ({ f, url: URL.createObjectURL(f) }));
  const brouillon = useBrouillon(`creer-${specialite ?? "libre"}`, {
    photos: [photos.map((x) => x.f), (l: File[]) => setPhotos(enFichiers(l))], lieux: [lieux.map((x) => x.f), (l: File[]) => setLieux(enFichiers(l))], produits: [produits.map((x) => x.f), (l: File[]) => setProduits(enFichiers(l))],
    modele: [modele, (f: File | null) => (setModele(f), setApercuModele(f ? URL.createObjectURL(f) : null))], dureeModele: [dureeModele, setDureeModele], texte: [texte, setTexte], gestes: [gestes, setGestes], camera: [camera, setCamera], format: [format, setFormat], qualite: [qualite, setQualite], vitesse: [vitesse, setVitesse], duree: [duree, setDuree], hommeA: [hommeA, setHommeA], longueur: [longueur, setLongueur],
    voixAudio: [voixAudio && { f: voixAudio.f, duree: voixAudio.duree }, (v: { f: File | null; duree: number } | null) => setVoixAudio(v?.f ? { f: v.f, duree: v.duree, url: URL.createObjectURL(v.f) } : null)],
    suiteDe: [suiteDe, (id: string) => setSuiteDe(episodes.some((e) => e.id === id) ? id : "")],
  });

  const choisirPhoto = (f: File | null | undefined) => {
    if (!f || !f.type.startsWith("image/")) return;
    const premiere = !maintes || !photos.length;
    setPhotos((l) => ajouter(l, [f]));
    if (!premiere) return;
    // Le format suit la photo : portrait → 9:16, paysage → 16:9, carrée → 1:1
    const img = new Image();
    img.onload = () => {
      const r = img.width / img.height;
      setFormat(r > 1.2 ? "16:9" : r < 0.83 ? "9:16" : "1:1");
    };
    img.src = URL.createObjectURL(f);
  };

  // Genre deviné d'après le texte en mode Auto : affiché sur la puce pour que l'on voie ce que l'IA va suivre
  // Page générale : un texte qui ressemble à une publicité ou à de l'action reste ici une « histoire » (menus à part)
  const devine = detecterGenre(texte);
  const genreVu = genre === "auto" ? (!specialite && A_PART.has(devine) ? "histoire" : devine) : genre;
  const cameraTexte = CAMERAS.find((c) => c.id === camera)?.texte ?? "";
  const prompt = [promptRapide(texte), GENRES[genreVu].mouvement, cameraTexte].filter(Boolean).join(", ");
  // Vidéo modèle (une seule vidéo, sans le réalisateur) : la qualité de mouvement du genre est ajoutée au texte
  const suffixeModele = [GENRES[genreVu].mouvement, cameraTexte].filter(Boolean).join(", ");
  // Paroles repérées dans le prompt (entre guillemets) : aperçu de qui parle ; l'IA du PC fait le vrai découpage
  const { paroles } = parolesDuTexte(texte);
  // Publicité avec un produit, ou plusieurs photos : d'abord l'image des personnes avec les produits (une par lieu), puis
  // la vidéo depuis ces images. Une voix audio fait une seule vidéo : elle se passe dans le premier lieu.
  const plusieurs = photos.length > 1 || lieux.length > 1 || produits.length > 1;
  const seulementVisible = gestes[0] === "visible" && !plusieurs && !voixAudio;
  const gestesUtiles = gestes[0] === "visible" ? (["auto"] as GesteProduit[]) : (gestes as GesteProduit[]);
  const enMain = maintes && !modele && !suiteDe && photos.length > 0 && (plusieurs || (produits.length > 0 && !seulementVisible));
  const lieuxUtiles = voixAudio ? Math.min(1, lieux.length) : lieux.length;
  // Les images ne valent que pour les photos, le geste et le format avec lesquels elles ont été faites
  const imageFaite =
    enMain && image && image.photos === photos && image.produits === produits && image.lieux === lieux && image.geste === gestesUtiles[0] && image.format === format &&
    image.images.length >= Math.max(1, lieuxUtiles) ? image : null;
  const imagesUtiles = imageFaite?.images.slice(0, Math.max(1, lieuxUtiles)) ?? [];
  const imagesPretes = imagesUtiles.length > 0 && imagesUtiles.every((x) => x.chemin);
  const imagesEnCours = imagesUtiles.some((x) => x.etat === "en_cours");
  const infosPub = enMain
    ? [produits.length ? actionProduit(gestesUtiles, imageFaite?.nombre || produits.length) : "", actionLieux(lieuxUtiles)].filter(Boolean).join(" ")
    : "";
  const histoire = [texte.trim(), infosPub].filter(Boolean).join("\n");
  const tropLong = Boolean(voixAudio) && histoire.length > GESTES_MAX;
  const pret = Boolean(voixAudio ? fichier && !tropLong && !etape : (fichier || suiteDe) && histoire && !etape);

  // Les images se font sur le PC : on regarde toutes les 5 s
  const suivies = image?.images.filter((x) => x.etat === "en_cours").map((x) => x.sceneId).join(",") ?? "";
  const projetSuivi = image?.projet;
  useEffect(() => {
    if (!suivies || !projetSuivi) return;
    const t = setInterval(() => {
      suivreImagesPub(projetSuivi, suivies.split(","))
        .then((etats) => setImage((i) => (i?.projet === projetSuivi ? { ...i, images: i.images.map((x) => (x.etat === "en_cours" && etats[x.sceneId] ? { ...x, ...etats[x.sceneId] } : x)) } : i)))
        .catch(() => undefined);
    }, 5000);
    return () => clearInterval(t);
  }, [suivies, projetSuivi]);

  async function creerImages() {
    if (!enMain) return;
    setErreur(null);
    try {
      setEtape("Envoi des photos…");
      const projet = await creerProjetRapide(`Publicité ${texte.trim().split(/\s+/).slice(0, 5).join(" ")}`, format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      const envoyer = async (l: Fichier[]) => envoyerPhoto(projet.id, await planche(l.map((x) => x.f)));
      const [photo, produit, places] = await Promise.all([
        envoyer(photos),
        produits.length ? envoyer(produits) : undefined,
        Promise.all(lieux.slice(0, lieuxUtiles).map((x) => envoyerPhoto(projet.id, x.f))),
      ]);
      setEtape("L'IA regarde les photos…");
      const r = await demanderImagesPub(projet.id, { photo, personnes: photos.length, produit, produits: produits.length, lieux: places, geste: gestesUtiles[0] });
      if ("erreur" in r) throw new Error(r.erreur);
      setVoulu({});
      setImage({ photos, produits, lieux, geste: gestesUtiles[0], format, projet: projet.id, nombre: r.produits, images: r.sceneIds.map((sceneId) => ({ sceneId, etat: "en_cours" })) });
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
    }
    setEtape(null);
  }

  async function refaireImage(sceneIds: string[]) {
    if (!imageFaite) return;
    setErreur(null);
    setEtape("Nouvelle image…");
    for (const id of sceneIds) {
      const r = await refaireImagePub(imageFaite.projet, id, voulu[id] ?? "").catch(() => ({ erreur: "La demande n'est pas partie. Réessayez." }));
      if ("erreur" in r) setErreur(r.erreur);
      else setImage((i) => i && { ...i, images: i.images.map((x) => (x.sceneId === id ? { sceneId: id, etat: "en_cours" } : x)) });
    }
    setEtape(null);
  }

  // Projet et photo de départ : les images validées, sinon un nouveau projet et la photo envoyée
  async function depart(titre: string): Promise<{ id: string; photo?: string; departs?: string[] }> {
    if (imageFaite && imagesPretes) {
      const r = await validerImagesPub(imageFaite.projet, imageFaite.images.map((x) => x.sceneId));
      if ("erreur" in r) throw new Error(r.erreur);
      const departs = imagesUtiles.map((x) => x.chemin!);
      return { id: imageFaite.projet, photo: departs[0], departs };
    }
    const projet = await creerProjetRapide(titre, format);
    if ("erreur" in projet) throw new Error(projet.erreur);
    return projet;
  }

  // Vidéo modèle (gestes recopiés, VACE) : une seule vidéo, paroles du prompt posées dessus avec la voix de qui parle
  function paroleModele() {
    if (paroles.length === 0) return undefined;
    const tout = paroles.map((x) => x.texte).join("\n");
    const langue = langueParlee(tout);
    const meme = voix.filter((v) => v.langue === langue || v.langue.startsWith(`${langue}-`));
    const voixDe = (g: "homme" | "femme") => (meme.find((v) => v.genre === g) ?? meme[0] ?? voix[0])?.id ?? "";
    if (new Set(paroles.map((x) => x.qui)).size === 1) return { texte: tout, voixId: voixDe(paroles[0].qui) };
    const repliques: RepliqueRapide[] = paroles.map((x) => ({
      texte: x.texte,
      voixId: voixDe(x.qui),
      personne: (x.qui === "homme") === (hommeA === "gauche") ? "gauche" : "droite",
    }));
    return { texte: tout, voixId: repliques[0].voixId, repliques };
  }

  // Voix audio déposée : une seule vidéo, de la durée de la voix ; le texte (facultatif) dit ce que fait la personne
  async function creerAvecVoix(v: { f: File; duree: number }) {
    if (!fichier) return;
    try {
      setEtape("Création du projet…");
      const projet = await depart((texte.trim() || v.f.name).split(/\s+/).slice(0, 6).join(" "));
      setEtape("Envoi de la photo…");
      const photo = projet.photo ?? (await envoyerPhoto(projet.id, fichier));
      setEtape("Envoi de la voix…");
      const chemin = await envoyerVoix(projet.id, v.f);
      setEtape("Lancement de la vidéo…");
      const gestes = histoire && cameraTexte ? `${histoire}, ${cameraTexte}` : histoire;
      const r = await avecReprise(() => lancerLipsync(projet.id, { photo, gestes, voix: { mode: "audio", chemin, duree: v.duree, nom: v.f.name } }));
      if ("erreur" in r) throw new Error(r.erreur);
      brouillon.vider();
      router.push(`/projets/${projet.id}/clips?lances=1`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
      setEtape(null);
    }
  }

  async function creer() {
    if (!pret) return;
    if (enMain && !imagesPretes) return imageFaite ? refaireImage(imagesUtiles.filter((x) => x.etat === "echouee").map((x) => x.sceneId)) : creerImages();
    setErreur(null);
    if (voixAudio) return creerAvecVoix(voixAudio);
    try {
      setEtape("Création du projet…");
      const ancien = episodes.find((e) => e.id === suiteDe);
      const titre = ancien ? `${ancien.title.replace(/^Suite · /, "")} · suite` : histoire.split(/\s+/).slice(0, 6).join(" ");
      const projet = await depart(titre);
      let photo = projet.photo;
      let lieu: string | undefined;
      let produit: string | undefined;
      if (!photo && !suiteDe && fichier) {
        setEtape("Envoi de la photo…");
        photo = await envoyerPhoto(projet.id, fichier);
        if (!modele && lieux.length) lieu = await envoyerPhoto(projet.id, lieux[0].f);
        if (!modele && produits.length) produit = await envoyerPhoto(projet.id, produits[0].f);
      }
      if (modele && photo) {
        setEtape("Envoi de la vidéo modèle…");
        await envoyerParMorceaux(`${projet.id}/mouvements/projet.mp4`, modele, (pct) => setEtape(`Envoi de la vidéo modèle… ${pct} %`));
        setEtape("Lancement de la vidéo…");
        const r = await lancerClipRapide(projet.id, {
          photo,
          prompt: promptRapide(parolesDuTexte(texte).reste || texte) + (suffixeModele ? `, ${suffixeModele}` : ""),
          qualite,
          vitesse,
          nombre: 1,
          duree: secondesClip,
          modele: true,
          suiteModele: clipsDuModele,
          parole: paroleModele(),
        });
        if ("erreur" in r) throw new Error(r.erreur);
        brouillon.vider();
        return router.push(`/projets/${projet.id}/clips?lances=1`);
      }
      setEtape("L'IA prépare les vidéos et les paroles…");
      const r = await lancerSerieRapide(projet.id, {
        photo,
        departs: projet.departs,
        lieu,
        produit,
        suiteDe: suiteDe || undefined,
        histoire,
        suffixe: cameraTexte,
        genre: specialite ?? genreVu,
        clips: longueur === "auto" ? "auto" : Number(longueur),
        qualite,
        vitesse,
        duree: secondesClip,
        hommeA,
      });
      if ("erreur" in r) throw new Error(r.erreur);
      // Voix et bouches : une vidéo à la fois
      for (const [i, x] of r.paroles.entries()) {
        setEtape(`Voix des vidéos : ${i + 1} / ${r.paroles.length}…`);
        const v = await poserParolesRapide(projet.id, x);
        if ("erreur" in v) throw new Error(v.erreur);
      }
      brouillon.vider();
      router.push(`/projets/${projet.id}/clips?lances=${r.clips}`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
      setEtape(null);
    }
  }

  // Une image (photo de départ) ou une vidéo (gestes recopiés), par le même dépôt
  const choisirFichier = (f: File | null | undefined) => {
    if (!f) return;
    if (f.type.startsWith("image/")) return choisirPhoto(f);
    if (f.type.startsWith("audio/")) return void choisirVoix(f);
    if (!f.type.startsWith("video/")) return;
    if (f.size > MODELE_MAX_MO * 1024 * 1024) return setErreur(`Vidéo modèle trop lourde (${MODELE_MAX_MO} Mo au plus).`);
    retirerVoix();
    setModele(f);
    setApercuModele(URL.createObjectURL(f));
    dureeVideo(f).then(setDureeModele);
  };
  const retirerModele = () => (setModele(null), setApercuModele(null), setDureeModele(0));
  const retirerVoix = () => {
    if (voixAudio) URL.revokeObjectURL(voixAudio.url);
    setVoixAudio(null);
  };
  // La voix remplace la vidéo de gestes et la suite d'épisode : ces façons de faire ne se mélangent pas
  async function choisirVoix(f: File | null | undefined) {
    if (!f) return;
    if (!lipsync) return setErreur("Le serveur lip-sync n'est pas prêt : la voix ne peut pas être ajoutée.");
    setErreur(null);
    try {
      const duree = await lireDureeVoix(f);
      if (duree < 0.5) throw new Error("La voix est trop courte ou illisible.");
      retirerVoix();
      retirerModele();
      setSuiteDe("");
      setVoixAudio({ f, url: URL.createObjectURL(f), duree });
      setOnglet("voix");
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Audio illisible.");
    }
  }
  const zoneTexte = useRef<HTMLTextAreaElement>(null);
  // Onglets du composeur : ce qui s'ajoute au texte (photo seule, photos de référence, gestes d'une vidéo, suite)
  const [onglet, setOnglet] = useState<"texte" | "voix" | "reference" | "gestes" | "suite">("texte");
  const onglets = [
    { id: "texte" as const, libelle: "Image et texte", Icone: ImageIcon },
    ...(lipsync ? [{ id: "voix" as const, libelle: "Voix audio", Icone: FileAudio }] : []),
    { id: "reference" as const, libelle: "Référence", Icone: Layers },
    { id: "gestes" as const, libelle: "Gestes d'une vidéo", Icone: PersonStanding },
    ...(episodes.length ? [{ id: "suite" as const, libelle: "Suite d'épisode", Icone: CornerDownRight }] : []),
  ];
  const vignette = "relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-ligne bg-surface-2/50 text-sourdine transition hover:border-accent hover:text-encre";
  const Vignette = ({ url, video, libelle, ajouter, retirer }: { url?: string | null; video?: boolean; libelle: string; ajouter: () => void; retirer?: () => void }) => (
    <div className="flex flex-col items-center gap-1">
      <button type="button" onClick={ajouter} className={`${vignette} ${url ? "border-solid border-accent" : ""}`} title={libelle}>
        {url ? (
          video ? <video src={url} muted autoPlay loop playsInline className="size-full object-cover" /> : <img src={url} alt={libelle} className="size-full object-cover" />
        ) : (
          <Plus className="size-6" aria-hidden />
        )}
        {url && retirer && (
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => (e.stopPropagation(), retirer())}
            onKeyDown={(e) => e.key === "Enter" && (e.stopPropagation(), retirer())}
            className="absolute top-1 right-1 rounded-full bg-black/70 p-0.5 text-white"
            aria-label={`Retirer : ${libelle}`}
          >
            <X className="size-3.5" />
          </span>
        )}
      </button>
      <span className="text-xs text-sourdine">{libelle}</span>
    </div>
  );
  // Les photos déjà mises, puis (publicité) toujours un « + » pour en ajouter
  const vignettes = (liste: Fichier[], poser: (l: Fichier[]) => void, libelle: string, champ: React.RefObject<HTMLInputElement | null>) => (
    <>
      {liste.map((x, k) => (
        <Vignette key={x.url} url={x.url} libelle={liste.length > 1 ? `${libelle} ${k + 1}` : libelle} ajouter={() => champ.current?.click()} retirer={() => poser(liste.filter((y) => y !== x))} />
      ))}
      {(maintes || !liste.length) && <Vignette libelle={liste.length ? `+ ${libelle}` : libelle} ajouter={() => champ.current?.click()} />}
    </>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-3">
        <RailOutils actif="video" choisir={choisirOutil} />
        <div
          className="carte flex min-w-0 flex-1 flex-col gap-3 p-3 md:p-4"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            choisirFichier(e.dataTransfer.files?.[0]);
          }}
        >
          {/* Onglets */}
          <div className="flex gap-1 overflow-x-auto border-b border-ligne pb-2">
            {onglets.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setOnglet(o.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  onglet === o.id ? "bg-surface-2 text-encre" : "text-encre/70 hover:text-encre"
                }`}
              >
                <o.Icone className="size-4" aria-hidden /> {o.libelle}
              </button>
            ))}
          </div>
          {/* Voix audio : reste affichée dans tous les onglets tant qu'elle est choisie, car elle change la vidéo faite */}
          {(onglet === "voix" || voixAudio) && (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="bouton-discret" onClick={() => entreeVoix.current?.click()}>
                <Upload className="size-4" aria-hidden /> <span className="max-w-64 truncate">{voixAudio ? voixAudio.f.name : "Choisir un audio (MP3, WAV, M4A, WebM)"}</span>
              </button>
              {voixAudio ? (
                <>
                  <audio controls src={voixAudio.url} className="h-10 min-w-0 flex-1" />
                  <button type="button" onClick={retirerVoix} className="text-sourdine hover:text-encre" title="Retirer la voix" aria-label="Retirer la voix">
                    <X className="size-5" />
                  </button>
                </>
              ) : (
                <span className="text-sm text-sourdine">La personne de la photo dira cette voix, ses lèvres suivent.</span>
              )}
            </div>
          )}
          {/* Images à gauche, texte à droite */}
          <div className={specialite === "publicite" ? "flex flex-col gap-4 sm:flex-row" : "flex gap-4"}>
            <div className={`flex shrink-0 flex-wrap gap-2 ${specialite === "publicite" ? "sm:max-w-64" : ""}`}>
              {onglet !== "suite" && !maintes && <Vignette url={photos[0]?.url} libelle="Photo" ajouter={() => entree.current?.click()} />}
              {onglet !== "suite" && maintes && vignettes(photos, setPhotos, "Photo", entree)}
              {((onglet === "reference" && !voixAudio) || (specialite === "publicite" && onglet !== "gestes" && onglet !== "suite" && !suiteDe)) && !modele && (
                <>
                  {vignettes(lieux, setLieux, "Lieu", entreeLieu)}
                  {vignettes(produits, setProduits, "Produit", entreeProduit)}
                </>
              )}
              {onglet === "gestes" && <Vignette url={apercuModele} video libelle="Gestes" ajouter={() => entreeModele.current?.click()} retirer={retirerModele} />}
              {onglet === "suite" && (
                <label className="flex flex-col gap-1 text-xs text-sourdine">
                  Départ
                  <select value={suiteDe} onChange={(e) => (retirerVoix(), setSuiteDe(e.target.value))} className="champ max-w-60 text-sm">
                    <option value="">La photo (nouvel épisode)</option>
                    {episodes.map((e) => (
                      <option key={e.id} value={e.id}>
                        Suite de : {e.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="relative flex min-w-0 flex-1">
              <textarea
                id="scenario"
                ref={zoneTexte}
                value={texte}
                onChange={(e) => setTexte(e.target.value)}
                rows={4}
                maxLength={HISTOIRE_MAX}
                placeholder={onglet === "voix" || voixAudio ? "Ce que fait la personne pendant qu'elle parle (facultatif) : ex. elle montre le produit puis sourit." : (TEXTE_VIDE[specialite ?? "libre"] ?? TEXTE_VIDE.libre)}
                aria-label="Description de la vidéo"
                className="min-h-28 flex-1 resize-y bg-transparent pb-7 text-base outline-none placeholder:text-encre/45"
              />
              <span className="absolute right-1 bottom-1 flex items-center gap-2 text-sm text-sourdine">
                <span className={tropLong ? "text-alerte" : ""}>
                  {voixAudio ? histoire.length : texte.length}/{voixAudio ? GESTES_MAX : HISTOIRE_MAX}
                </span>
                {texte && (
                  <button type="button" onClick={() => setTexte("")} className="hover:text-encre" title="Effacer le texte" aria-label="Effacer le texte">
                    <Eraser className="size-4" />
                  </button>
                )}
              </span>
            </div>
          </div>
          {maintes && produits.length > 0 && !modele && !suiteDe && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Ce que la personne fait du produit">
              <span className="w-28 shrink-0 text-sm font-semibold">{produits.length > 1 ? "Les produits" : "Le produit"}</span>
              {[...GESTES_PRODUIT, ...(voixAudio || plusieurs ? [] : [{ id: "visible" as const, libelle: "Seulement visible" }])].map((o) => {
                const rang = seulementVisible ? (o.id === "visible" ? 0 : -1) : o.id === "visible" ? -1 : gestesUtiles.indexOf(o.id);
                return (
                  <button key={o.id} type="button" aria-pressed={rang >= 0} onClick={() => basculerGeste(o.id)} className={`rounded-full border px-4 py-1.5 text-sm transition ${rang >= 0 ? "degrade border-transparent font-semibold text-white shadow-sm" : "border-ligne bg-surface-2/60 hover:border-accent"}`}>
                    {rang >= 0 && gestesUtiles.length > 1 ? `${rang + 1}. ` : ""}{o.libelle}
                  </button>
                );
              })}
              <span className="text-xs text-sourdine">Plusieurs choix possibles : ils se suivent dans l&apos;ordre des clics.</span>
            </div>
          )}
          {enMain && voixAudio && lieux.length > 1 && <p className="text-sm text-sourdine">Avec une voix audio, la vidéo est d&apos;un seul tenant : elle se passe dans le lieu 1.</p>}
          {imageFaite && (
            <div className="flex flex-col gap-3 rounded-xl bg-surface-2/50 p-3">
              <div className="flex flex-wrap items-center gap-3">
                {imagesEnCours ? (
                  <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="size-5 animate-spin" aria-hidden /> Le PC fait {imagesUtiles.length > 1 ? `les images : ${imagesUtiles.filter((x) => x.chemin).length} sur ${imagesUtiles.length}` : "l'image"}. Gardez cette page ouverte.</p>
                ) : imagesPretes ? (
                  <>
                    <p className="font-semibold">{imagesUtiles.length > 1 ? "La vidéo passera d'une image à l'autre." : "La vidéo partira de cette image."} Regardez les visages, les mains et les produits.</p>
                    <button type="button" className="bouton" disabled={!pret} onClick={creer}>{imagesUtiles.length > 1 ? "Filmer avec ces images" : "Filmer avec cette image"}</button>
                  </>
                ) : <p className="text-sm">Refaites les images en échec pour continuer.</p>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {imagesUtiles.map((x, k) => x.etat !== "en_cours" && (
                  <div key={x.sceneId} className="flex flex-col gap-2">
                    {x.url ? <img src={x.url} alt={`Image de départ ${k + 1}`} className="max-h-96 max-w-full self-start rounded-lg" /> : <p className="message-erreur">{x.erreur}</p>}
                    <input className="champ text-sm" value={voulu[x.sceneId] ?? ""} maxLength={500} placeholder="Ce qui doit changer (facultatif) : ex. dans la main gauche" aria-label={`Ce qui doit changer, image ${k + 1}`} onChange={(e) => setVoulu({ ...voulu, [x.sceneId]: e.target.value })} />
                    <button type="button" className="bouton-discret self-start" disabled={Boolean(etape)} onClick={() => refaireImage([x.sceneId])}>Refaire l&apos;image</button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Réglages en ligne + envoi */}
          <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-t border-ligne pt-3 text-sm">
            {/* Moteur : au nom du studio */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/logo-neon.png" alt="" aria-hidden className="ml-1 h-6 w-auto rounded-md bg-[#0b0536]" />
            {voixAudio ? (
              <span className="px-2 font-medium text-encre/85">1080P ·</span>
            ) : (
              <>
                <Choix
                  titre="Calcul"
                  valeur={vitesse}
                  choisir={setVitesse}
                  options={[
                    { id: "auto", libelle: "Studio Vidéo IA" },
                    { id: "rapide", libelle: technique ? "Wan rapide" : "Calcul rapide" },
                    { id: "max", libelle: technique ? "Wan mouvement max" : "Mouvement fort" },
                  ]}
                />
                <span className="text-ligne">|</span>
                <Choix titre="Résolution" valeur={qualite} choisir={setQualite} options={[{ id: "480", libelle: "480P" }, { id: "720", libelle: "720P" }, { id: "1080", libelle: "1080P" }]} />
                <span className="text-sourdine">·</span>
              </>
            )}
            <Choix titre="Format" valeur={format} choisir={setFormat} options={FORMATS} />
            {!voixAudio && (
              <>
                <span className="text-sourdine">·</span>
                <Choix titre="Durée" valeur={duree} choisir={setDuree} options={[{ id: "5", libelle: "5s" }, { id: "8", libelle: "8s" }, { id: "10", libelle: "10s" }]} />
              </>
            )}
            {!modele && !voixAudio && (
              <>
                <span className="text-sourdine">·</span>
                <Choix
                  titre="Nombre de vidéos"
                  valeur={longueur}
                  choisir={setLongueur}
                  options={[
                    { id: "auto", libelle: "Vidéos auto" },
                    { id: "1", libelle: "Vidéo ×1" },
                    { id: "3", libelle: "Vidéos ×3" },
                    { id: "6", libelle: "Vidéos ×6" },
                    { id: "12", libelle: "Vidéos ×12" },
                  ]}
                />
              </>
            )}
            <span className="text-ligne">|</span>
            <Choix titre="Caméra" valeur={camera} choisir={setCamera} options={CAMERAS.map((c) => ({ id: c.id, libelle: c.id === "auto" ? "Caméra auto" : c.libelle }))} />
            <span className="ml-auto flex items-center gap-3">
              <span className="text-xs text-sourdine">{etape ?? (voixAudio ? dureeEtCalcul(voixAudio.duree) : `≈ ${tempsEstime(qualite, secondesClip, vitesse, Boolean(modele))} par vidéo`)}</span>
              <button
                type="button"
                onClick={creer}
                disabled={!pret || imagesEnCours}
                title={pret ? (enMain && !imagesPretes ? "Créer l'image de départ" : "Créer la vidéo") : tropLong ? `Texte trop long avec une voix (${GESTES_MAX} caractères au plus)` : voixAudio ? "Ajoutez la photo de la personne" : "Ajoutez une photo et un texte"}
                aria-label="Créer la vidéo"
                className="degrade flex size-10 items-center justify-center rounded-full shadow-[0_6px_20px_-6px_var(--accent)] transition disabled:opacity-35 disabled:shadow-none"
              >
                {etape ? <Loader2 className="size-5 animate-spin" /> : <ArrowUp className="size-5" />}
              </button>
            </span>
          </div>
          <input ref={entree} type="file" accept="image/*,video/mp4,video/quicktime,video/webm" multiple={maintes} className="hidden" onChange={(e) => { const l = [...(e.target.files ?? [])]; choisirFichier(l[0]); if (maintes && l[0]?.type.startsWith("image/") && l.length > 1) setPhotos((x) => ajouter(x, l.slice(1))); e.target.value = ""; }} />
          <input ref={entreeVoix} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" className="hidden" onChange={(e) => { void choisirVoix(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={entreeLieu} type="file" accept="image/*" multiple={maintes} className="hidden" onChange={(e) => { ajouterLieux(e.target.files); e.target.value = ""; }} />
          <input ref={entreeProduit} type="file" accept="image/*" multiple={maintes} className="hidden" onChange={(e) => { setProduits(ajouter(produits, e.target.files)); e.target.value = ""; }} />
          <input ref={entreeModele} type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => choisirFichier(e.target.files?.[0])} />
        </div>
      </div>
      {erreur && <p className="px-1 text-sm text-alerte">{erreur}</p>}
      <ViderFormulaire brouillon={brouillon} inactif={Boolean(etape)} />
      {paroles.length > 0 && !voixAudio && (
        <div className="flex flex-col gap-2 rounded-xl bg-surface-2/50 p-3 text-sm">
          <p className="font-semibold">Paroles repérées (voix et bouches faites d&apos;office)</p>
          {paroles.map((x, i) => (
            <p key={i}>
              <span className="font-semibold">{x.qui === "femme" ? "Femme" : "Homme"} :</span> {x.texte}
            </p>
          ))}
          {new Set(paroles.map((x) => x.qui)).size > 1 && (
            <Puces
              titre="L'homme est à"
              options={[
                { id: "gauche", libelle: "gauche" },
                { id: "droite", libelle: "droite" },
              ]}
              valeur={hommeA}
              choisir={setHommeA}
            />
          )}
        </div>
      )}
    </div>
  );
}

export type Outil = "video" | "voix" | "lipsync";
const OUTILS = [
  { id: "video", titre: "Vidéo", Icone: Clapperboard },
  { id: "lipsync", titre: "Lip-sync", Icone: AudioLines },
] as const;

// Barre d'outils à gauche du formulaire : Vidéo et Lip-sync (la voix a sa page dans le menu de gauche). Sur l'accueil (choisir donné), l'outil s'ouvre sur
// place, au même endroit ; ailleurs (pages des styles), elle mène à l'accueil avec l'outil ouvert.
export function RailOutils({ actif, choisir }: { actif: Outil; choisir?: (o: Outil) => void }) {
  const classe = (oui: boolean) =>
    `group relative flex size-12 items-center justify-center rounded-xl transition ${oui ? "degrade shadow-[0_0_14px_rgb(190_60_255/0.6)]" : "text-encre/75 hover:bg-surface-2 hover:text-encre"}`;
  // Nom de l'outil, affiché à droite du bouton pendant que la souris est dessus
  const contenu = (titre: string, Icone: (typeof OUTILS)[number]["Icone"]) => (
    <>
      <Icone className="size-5" />
      <span className="pointer-events-none absolute top-1/2 left-full z-20 ml-3 -translate-y-1/2 rounded-lg bg-encre px-2.5 py-1 text-sm font-medium whitespace-nowrap text-surface opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        {titre}
      </span>
    </>
  );
  return (
    <div className="carte hidden shrink-0 flex-col items-center gap-3 self-start p-2 md:flex">
      {OUTILS.map(({ id, titre, Icone }) =>
        choisir ? (
          <button key={id} type="button" aria-label={titre} onClick={() => choisir(id)} className={classe(id === actif)}>
            {contenu(titre, Icone)}
          </button>
        ) : (
          <Link prefetch={false} key={id} href={id === "video" ? "/rapide#creation" : `/rapide?outil=${id}#creation`} aria-label={titre} className={classe(id === actif)}>
            {contenu(titre, Icone)}
          </Link>
        ),
      )}
    </div>
  );
}
