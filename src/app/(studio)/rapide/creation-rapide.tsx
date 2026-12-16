"use client";

import {
  ArrowUp,
  AudioLines,
  Clapperboard,
  CornerDownRight,
  Eraser,
  ImageIcon,
  Layers,
  Loader2,
  Mic,
  PersonStanding,
  Plus,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { langueDuTexte } from "@/lib/langue-texte";
import { promptRapide } from "@/lib/risques";
import { HISTOIRE_MAX, SUITE_MODELE_MAX, parolesDuTexte } from "@/lib/serie";
import { dureeVideo, envoyerParMorceaux } from "@/lib/envoi-gros-fichier";

// Vidéo de gestes : jusqu'à 500 Mo (envoyée par morceaux), soit plusieurs minutes filmées au téléphone
const MODELE_MAX_MO = 500;
import { type ChoixGenre, GENRES, type Genre, detecterGenre } from "@/lib/genres";
import { type RepliqueRapide, creerProjetRapide, lancerClipRapide, lancerSerieRapide, poserParolesRapide } from "./actions";

// Le genre (drame, publicité, mariage…) apprend au réalisateur IA la méthode pro de cette sorte de vidéo (genres.ts) ;
// la caméra complète la phrase en anglais (le modèle vidéo comprend surtout l'anglais).
const CAMERAS = [
  { id: "auto", libelle: "Auto", texte: "" },
  { id: "fixe", libelle: "Fixe", texte: "static camera, locked-off shot" },
  { id: "avance", libelle: "Avance", texte: "slow camera push-in" },
  { id: "suit", libelle: "Suit l'action", texte: "handheld tracking camera following the action" },
  { id: "tourne", libelle: "Tourne autour", texte: "camera slowly orbits around the subject" },
] as const;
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
// 480p 10 s ≈ 135 s, 720p 5 s ≈ 160 s ; + finitions (fluidité, netteté). Mouvement max ≈ 6 fois plus.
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
}: {
  voix: VoixRapide[];
  lipsync: boolean;
  episodes?: { id: string; title: string }[];
  specialite?: Specialite;
}) {
  const router = useRouter();
  const entree = useRef<HTMLInputElement>(null);
  const entreeModele = useRef<HTMLInputElement>(null);
  const [modele, setModele] = useState<File | null>(null);
  const [apercuModele, setApercuModele] = useState<string | null>(null);
  const [dureeModele, setDureeModele] = useState(0);
  const [fichier, setFichier] = useState<File | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  // Photos en plus (facultatives) : le lieu, gardé tel quel, et un produit / objet à montrer
  const [enPlus, setEnPlus] = useState<{ lieu?: { f: File; url: string }; produit?: { f: File; url: string } }>({});
  const entreeLieu = useRef<HTMLInputElement>(null);
  const entreeProduit = useRef<HTMLInputElement>(null);
  const [texte, setTexte] = useState("");
  const genre: ChoixGenre = specialite ?? "auto";
  // Publicité : ce qui est vendu, son prix et le message de fin (ajoutés au texte pour l'IA du PC)
  const [pub, setPub] = useState({ produit: "", prix: "", slogan: "" });
  const infosPub =
    specialite === "publicite"
      ? [
          pub.produit.trim() && `Produit vendu : ${pub.produit.trim()}${pub.prix.trim() ? `, au prix de ${pub.prix.trim()}` : ""}. Le produit est bien visible et mis en valeur.`,
          pub.slogan.trim() && `Dernière image : le produit bien visible, avec le message « ${pub.slogan.trim()} ».`,
        ]
          .filter(Boolean)
          .join(" ")
      : "";
  const histoire = [texte.trim(), infosPub].filter(Boolean).join("\n");
  const [camera, setCamera] = useState<(typeof CAMERAS)[number]["id"]>("auto");
  const [format, setFormat] = useState<(typeof FORMATS)[number]["id"]>("16:9");
  const [qualite, setQualite] = useState<"480" | "720" | "1080">("720");
  // Vitesse : « rapide » (4 étapes) ou « max » (mouvement fort, 20 étapes, bien plus lent)
  // Moteur : « auto » = le studio choisit (LTX pour l'image et le son, LongCat pour la parole, VACE pour les gestes)
  const [vitesse, setVitesse] = useState<"auto" | "rapide" | "max" | "ltx">("auto");
  // Durée du clip, en une seule prise : le serveur vidéo va jusqu'à 10 s (161 images à 16 images/s)
  const [duree, setDuree] = useState<"5" | "8" | "10">("5");
  const secondesClip = Number(duree);
  // Vidéo de gestes plus longue qu'un clip : autant de clips qui s'enchaînent (12 au plus)
  const clipsDuModele = modele && dureeModele > secondesClip + 0.5 ? Math.min(SUITE_MODELE_MAX, Math.ceil((dureeModele - 0.5) / secondesClip)) : 1;
  const [accord, setAccord] = useState(false);
  // Paroles écrites dans le prompt : quand un homme et une femme se parlent, le côté de chacun sur la photo
  const [hommeA, setHommeA] = useState<"gauche" | "droite">("gauche");
  // Nombre de vidéos enchaînées (chacune part de la dernière image de la précédente) : « auto » = l'IA décide
  const [longueur, setLongueur] = useState<"auto" | "1" | "3" | "6" | "12">("auto");
  const [suiteDe, setSuiteDe] = useState("");
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const choisirPhoto = (f: File | null | undefined) => {
    if (!f || !f.type.startsWith("image/")) return;
    setFichier(f);
    setApercu(URL.createObjectURL(f));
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
  const pret = Boolean((fichier || suiteDe) && histoire && accord && !etape);

  // Vidéo modèle (gestes recopiés, VACE) : une seule vidéo, paroles du prompt posées dessus avec la voix de qui parle
  function paroleModele() {
    if (paroles.length === 0) return undefined;
    const tout = paroles.map((x) => x.texte).join("\n");
    const langue = langueDuTexte(tout);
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

  async function creer() {
    if (!pret) return;
    setErreur(null);
    try {
      setEtape("Création du projet…");
      const ancien = episodes.find((e) => e.id === suiteDe);
      const titre = ancien ? `${ancien.title.replace(/^Suite · /, "")} · suite` : histoire.split(/\s+/).slice(0, 6).join(" ");
      const projet = await creerProjetRapide(titre, format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      let photo: string | undefined;
      let lieu: string | undefined;
      let produit: string | undefined;
      if (!suiteDe && fichier) {
        setEtape("Envoi de la photo…");
        photo = await envoyerPhoto(projet.id, fichier);
        if (!modele && enPlus.lieu) lieu = await envoyerPhoto(projet.id, enPlus.lieu.f);
        if (!modele && enPlus.produit) produit = await envoyerPhoto(projet.id, enPlus.produit.f);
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
        return router.push(`/projets/${projet.id}/clips?lances=1`);
      }
      setEtape("L'IA prépare les vidéos et les paroles…");
      const r = await lancerSerieRapide(projet.id, {
        photo,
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
    if (!f.type.startsWith("video/")) return;
    if (f.size > MODELE_MAX_MO * 1024 * 1024) return setErreur(`Vidéo modèle trop lourde (${MODELE_MAX_MO} Mo au plus).`);
    setModele(f);
    setApercuModele(URL.createObjectURL(f));
    dureeVideo(f).then(setDureeModele);
  };
  const retirerModele = () => (setModele(null), setApercuModele(null), setDureeModele(0));
  const zoneTexte = useRef<HTMLTextAreaElement>(null);
  // Onglets du composeur : ce qui s'ajoute au texte (photo seule, photos de référence, gestes d'une vidéo, suite)
  const [onglet, setOnglet] = useState<"texte" | "reference" | "gestes" | "suite">("texte");
  const onglets = [
    { id: "texte" as const, libelle: "Image et texte", Icone: ImageIcon },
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
  const outils = [
    { href: "/rapide", titre: "Vidéo", Icone: Clapperboard, actif: true },
    { href: "/voix", titre: "Voix", Icone: Mic, actif: false },
    { href: "/lipsync", titre: "Lip-sync", Icone: AudioLines, actif: false },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-3">
        <div className="carte hidden shrink-0 flex-col items-center justify-between gap-3 p-2 md:flex">
          {outils.map(({ href, titre, Icone, actif }) => (
            <Link
              key={titre}
              href={href}
              title={titre}
              aria-label={titre}
              className={`flex size-12 items-center justify-center rounded-xl transition ${actif ? "bg-encre text-surface" : "text-encre/75 hover:bg-surface-2 hover:text-encre"}`}
            >
              <Icone className="size-5" />
            </Link>
          ))}
        </div>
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
          {/* Images à gauche, texte à droite */}
          <div className="flex gap-4">
            <div className="flex shrink-0 flex-wrap gap-2">
              {onglet !== "suite" && <Vignette url={apercu} libelle="Photo" ajouter={() => entree.current?.click()} />}
              {onglet === "reference" && !modele && (
                <>
                  <Vignette url={enPlus.lieu?.url} libelle="Lieu" ajouter={() => entreeLieu.current?.click()} retirer={() => setEnPlus((e) => ({ ...e, lieu: undefined }))} />
                  <Vignette url={enPlus.produit?.url} libelle="Produit" ajouter={() => entreeProduit.current?.click()} retirer={() => setEnPlus((e) => ({ ...e, produit: undefined }))} />
                </>
              )}
              {onglet === "gestes" && <Vignette url={apercuModele} video libelle="Gestes" ajouter={() => entreeModele.current?.click()} retirer={retirerModele} />}
              {onglet === "suite" && (
                <label className="flex flex-col gap-1 text-xs text-sourdine">
                  Départ
                  <select value={suiteDe} onChange={(e) => setSuiteDe(e.target.value)} className="champ max-w-60 text-sm">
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
                placeholder={TEXTE_VIDE[specialite ?? "libre"] ?? TEXTE_VIDE.libre}
                aria-label="Description de la vidéo"
                className="min-h-28 flex-1 resize-y bg-transparent pb-7 text-base outline-none placeholder:text-encre/45"
              />
              <span className="absolute right-1 bottom-1 flex items-center gap-2 text-sm text-sourdine">
                {texte.length}/{HISTOIRE_MAX}
                {texte && (
                  <button type="button" onClick={() => setTexte("")} className="hover:text-encre" title="Effacer le texte" aria-label="Effacer le texte">
                    <Eraser className="size-4" />
                  </button>
                )}
              </span>
            </div>
          </div>
          {specialite === "publicite" && (
            <div className="grid gap-2 sm:grid-cols-3">
              <input className="champ text-sm" value={pub.produit} maxLength={120} placeholder="Produit vendu (ex. : plaque à induction)" aria-label="Produit vendu" onChange={(e) => setPub((x) => ({ ...x, produit: e.target.value }))} />
              <input className="champ text-sm" value={pub.prix} maxLength={40} placeholder="Prix (facultatif)" aria-label="Prix" onChange={(e) => setPub((x) => ({ ...x, prix: e.target.value }))} />
              <input className="champ text-sm" value={pub.slogan} maxLength={120} placeholder="Message de fin (facultatif)" aria-label="Message de fin" onChange={(e) => setPub((x) => ({ ...x, slogan: e.target.value }))} />
            </div>
          )}
          {/* Réglages en ligne + envoi */}
          <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-t border-ligne pt-3 text-sm">
            {/* Moteur : au nom du studio */}
            <span className="degrade ml-1 flex size-5 items-center justify-center rounded-md" aria-hidden>
              <Clapperboard className="size-3" />
            </span>
            <Choix
              titre="Moteur"
              valeur={vitesse}
              choisir={setVitesse}
              options={[
                { id: "auto", libelle: "Studio Vidéo IA" },
                { id: "rapide", libelle: "Wan rapide" },
                { id: "max", libelle: "Wan mouvement max" },
              ]}
            />
            <span className="text-ligne">|</span>
            <Choix titre="Résolution" valeur={qualite} choisir={setQualite} options={[{ id: "480", libelle: "480P" }, { id: "720", libelle: "720P" }, { id: "1080", libelle: "1080P" }]} />
            <span className="text-sourdine">·</span>
            <Choix titre="Format" valeur={format} choisir={setFormat} options={FORMATS} />
            <span className="text-sourdine">·</span>
            <Choix titre="Durée" valeur={duree} choisir={setDuree} options={[{ id: "5", libelle: "5s" }, { id: "8", libelle: "8s" }, { id: "10", libelle: "10s" }]} />
            {!modele && (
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
              <span className="text-xs text-sourdine">{etape ?? `≈ ${tempsEstime(qualite, secondesClip, vitesse, Boolean(modele))} par vidéo`}</span>
              <button
                type="button"
                onClick={creer}
                disabled={!pret}
                title={pret ? "Créer la vidéo" : "Ajoutez une photo, un texte et cochez l'accord"}
                aria-label="Créer la vidéo"
                className="degrade flex size-10 items-center justify-center rounded-full shadow-[0_6px_20px_-6px_var(--accent)] transition disabled:opacity-35 disabled:shadow-none"
              >
                {etape ? <Loader2 className="size-5 animate-spin" /> : <ArrowUp className="size-5" />}
              </button>
            </span>
          </div>
          <input ref={entree} type="file" accept="image/*,video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => choisirFichier(e.target.files?.[0])} />
          <input ref={entreeLieu} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f?.type.startsWith("image/")) setEnPlus((x) => ({ ...x, lieu: { f, url: URL.createObjectURL(f) } })); e.target.value = ""; }} />
          <input ref={entreeProduit} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f?.type.startsWith("image/")) setEnPlus((x) => ({ ...x, produit: { f, url: URL.createObjectURL(f) } })); e.target.value = ""; }} />
          <input ref={entreeModele} type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => choisirFichier(e.target.files?.[0])} />
        </div>
      </div>
      <label className="flex items-center gap-2 px-1 text-sm text-sourdine">
        <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
        J&apos;ai le droit d&apos;utiliser cette photo et l&apos;accord des personnes visibles.
      </label>
      {erreur && <p className="px-1 text-sm text-alerte">{erreur}</p>}
      {paroles.length > 0 && (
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
      <details className="px-1 text-xs text-sourdine">
        <summary className="cursor-pointer">Comment le studio fait la vidéo</summary>
        <div className="mt-2 flex flex-col gap-2">
          <p>
            Un seul texte suffit : l&apos;IA du PC choisit {longueur === "auto" ? "le nombre de vidéos" : `${longueur} vidéo${longueur === "1" ? "" : "s"}`} de{" "}
            {secondesClip} s, écrit les gestes de chacune et répartit les paroles. Chaque vidéo part de la dernière image de la
            précédente, sans coupure ; les voix (homme ou femme) et les bouches (lip-sync) sont faites d&apos;office. Les vidéos
            se font l&apos;une après l&apos;autre (≈ {tempsEstime(qualite, secondesClip, vitesse, false)} chacune
            {paroles.length ? ", plus quelques minutes pour les paroles" : ""}).
            {suiteDe ? " Épisode suivant : il part de la dernière image de l'épisode choisi." : ""}
          </p>
          <p>Référence : ajoutez la photo du lieu (gardé tel quel) et celle d&apos;un produit à montrer.</p>
          {modele && (
            <p>
              Contrôle du mouvement : les personnes de la photo refont tous les gestes de la vidéo modèle
              {clipsDuModele > 1
                ? ` (${Math.round(dureeModele)} s → ${clipsDuModele} clips de ${secondesClip} s qui s'enchaînent${dureeModele > SUITE_MODELE_MAX * secondesClip ? `, les ${SUITE_MODELE_MAX * secondesClip} premières secondes` : ""})`
                : ` (les ${secondesClip} premières secondes)`}{" "}
              (moteur Visage fidèle, 480p). Filmez-la au téléphone, cadrée comme la photo, corps entiers visibles.
            </p>
          )}
          {secondesClip > 5 && <p>Vidéo de {secondesClip} s en une seule prise : calcul environ {secondesClip === 8 ? "2" : "3"} fois plus long qu&apos;une vidéo de 5 s.</p>}
          {vitesse === "max" && <p>Mouvement max : 20 étapes au lieu de 4, environ 6 fois plus long.</p>}
          {vitesse === "auto" && !modele && (
            <p>Auto : images et son par LTX-2.3, paroles et bouches par LongCat ; Wan prend le relais si besoin.</p>
          )}
          {qualite === "1080" && <p>1080P : le clip est fait en 720p puis agrandi et affiné (Real-ESRGAN).</p>}
          {(genreVu === "action" || genreVu === "clip") && <p>Pour un combat, une photo où les deux corps sont entiers donne le meilleur résultat.</p>}
          {prompt && <p>Texte envoyé au modèle : {prompt}</p>}
        </div>
      </details>
    </div>
  );
}
