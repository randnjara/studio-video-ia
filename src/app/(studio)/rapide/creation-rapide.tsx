"use client";

import Link from "next/link";
import { ICONES_GENRES } from "@/components/icones-genres";
import {
  Camera,
  Clapperboard,
  Clock,
  CloudUpload,
  CornerDownRight,
  FileText,
  Gauge,
  ImageIcon,
  Layers,
  type LucideIcon,
  Monitor,
  MonitorPlay,
  Play,
  Settings,
  Sparkles,
  SquarePen,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { langueDuTexte } from "@/lib/langue-texte";
import { promptRapide } from "@/lib/risques";
import { HISTOIRE_MAX, SUITE_MODELE_MAX, parolesDuTexte } from "@/lib/serie";
import { dureeVideo, envoyerParMorceaux } from "@/lib/envoi-gros-fichier";

// Vidéo de gestes : jusqu'à 500 Mo (envoyée par morceaux), soit plusieurs minutes filmées au téléphone
const MODELE_MAX_MO = 500;
import { type ChoixGenre, GENRES, type Genre, LISTE_GENRES, detecterGenre } from "@/lib/genres";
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

// Réglage en pilule (« ⭐ Genre : Auto ▾ ») : un menu déroulant compact
function Pilule<T extends string>({
  Icone,
  titre,
  options,
  valeur,
  choisir,
}: {
  Icone: LucideIcon;
  titre: string;
  options: readonly { id: T; libelle: string }[];
  valeur: T;
  choisir: (v: T) => void;
}) {
  return (
    <label className="pilule">
      <Icone className="size-4 shrink-0 text-accent" aria-hidden />
      <span className="whitespace-nowrap">{titre} :</span>
      <select value={valeur} onChange={(e) => choisir(e.target.value as T)} className="max-w-56">
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.libelle}
          </option>
        ))}
      </select>
    </label>
  );
}

// Cartes « Choisissez un style de vidéo » : un clic ouvre la page à part de ce style (dégradé et icône du genre)
// Publicité et action ont leur menu à part (16/12) : la page générale ne les propose plus
const STYLES = ["action", "drame", "publicite", "temoignage", "vlog", "explication", "histoire", "mariage", "clip"] as const satisfies readonly (typeof LISTE_GENRES)[number][];
const A_PART = new Set<string>(["publicite", "action"]);
const FONDS: Record<(typeof LISTE_GENRES)[number], string> = {
  action: "from-orange-700 to-stone-900",
  drame: "from-rose-800 to-slate-900",
  publicite: "from-violet-700 to-indigo-950",
  temoignage: "from-amber-600 to-stone-800",
  vlog: "from-sky-500 to-teal-800",
  explication: "from-blue-600 to-slate-900",
  histoire: "from-amber-800 to-zinc-900",
  mariage: "from-pink-400 to-rose-900",
  clip: "from-fuchsia-600 to-purple-950",
};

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
  // Réglages repliés : une photo et un texte suffisent, le studio décide du reste
  const [options, setOptions] = useState(false);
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
  const zoneReglages = useRef<HTMLDivElement>(null);
  const zoneStyles = useRef<HTMLElement>(null);
  const rail = [
    { Icone: ImageIcon, titre: "Photo ou vidéo de départ", agir: () => entree.current?.click(), actif: true },
    { Icone: FileText, titre: "Scénario", agir: () => zoneTexte.current?.focus() },
    ...(specialite ? [] : [{ Icone: Layers, titre: "Styles de vidéo", agir: () => zoneStyles.current?.scrollIntoView({ behavior: "smooth", block: "center" }) }]),
    { Icone: Settings, titre: "Paramètres", agir: () => zoneReglages.current?.scrollIntoView({ behavior: "smooth", block: "center" }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="carte flex gap-5 p-3 md:p-4">
        <div className="hidden shrink-0 flex-col gap-3 border-r border-ligne pr-4 md:flex">
          {rail.map(({ Icone, titre, agir, actif }) => (
            <button
              key={titre}
              type="button"
              onClick={agir}
              title={titre}
              aria-label={titre}
              className={`flex size-14 items-center justify-center rounded-2xl transition ${
                actif ? "degrade shadow-[0_6px_24px_-8px_var(--accent)]" : "text-encre/80 hover:bg-surface-2 hover:text-encre"
              }`}
            >
              <Icone className="size-6" />
            </button>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <div
              className="relative flex min-h-36 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-ligne bg-surface-2/30 p-4 text-center transition hover:border-accent"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                choisirFichier(e.dataTransfer.files?.[0]);
              }}
            >
              {apercu || apercuModele ? (
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {apercu && (
                    <button type="button" onClick={() => entree.current?.click()} className="relative size-28 overflow-hidden rounded-xl" title="Changer la photo">
                      <img src={apercu} alt="Photo de départ" className="size-full object-cover" />
                      <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-xs text-white">Photo</span>
                    </button>
                  )}
                  {(["lieu", "produit"] as const).map((k) =>
                    enPlus[k] ? (
                      <div key={k} className="relative size-28 overflow-hidden rounded-xl border-2 border-accent">
                        <img src={enPlus[k].url} alt={k === "lieu" ? "Lieu" : "Produit"} className="size-full object-cover" />
                        <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-xs text-white">{k === "lieu" ? "Lieu" : "Produit"}</span>
                        <button type="button" onClick={() => setEnPlus((e) => ({ ...e, [k]: undefined }))} className="absolute top-1 right-1 rounded-full bg-black/70 p-0.5 text-white" aria-label={k === "lieu" ? "Retirer la photo du lieu" : "Retirer la photo du produit"}>
                          <X className="size-4" />
                        </button>
                      </div>
                    ) : null,
                  )}
                  {apercuModele && (
                    <div className="relative size-28 overflow-hidden rounded-xl border-2 border-accent">
                      <video src={apercuModele} muted autoPlay loop playsInline className="size-full object-cover" />
                      <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-xs text-white">Gestes</span>
                      <button type="button" onClick={retirerModele} className="absolute top-1 right-1 rounded-full bg-black/70 p-0.5 text-white" aria-label="Retirer la vidéo de gestes">
                        <X className="size-4" />
                      </button>
                    </div>
                  )}
                  <div className="flex flex-col gap-2">
                    <button type="button" onClick={() => entree.current?.click()} className="bouton-discret px-3 py-1.5 text-sm">
                      {apercu ? "Changer la photo" : "Ajouter la photo"}
                    </button>
                    {apercu && !modele && !suiteDe && (
                      <>
                        <button type="button" onClick={() => entreeLieu.current?.click()} className="bouton-discret px-3 py-1.5 text-sm" title="Facultatif : le lieu où se passe la vidéo, gardé tel quel (sauf si le texte demande d'en changer)">
                          + Photo du lieu
                        </button>
                        <button type="button" onClick={() => entreeProduit.current?.click()} className="bouton-discret px-3 py-1.5 text-sm" title="Facultatif : un produit ou un objet à montrer dans la vidéo">
                          + Produit / objet
                        </button>
                      </>
                    )}
                    {!modele && (
                      <button type="button" onClick={() => entreeModele.current?.click()} className="bouton-discret px-3 py-1.5 text-sm" title="Facultatif : une vidéo dont les gestes seront recopiés">
                        + Gestes d&apos;une vidéo
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => entree.current?.click()} className="flex w-full items-center justify-center gap-6">
                  <span className="flex flex-col items-center gap-2">
                    <CloudUpload className="size-11 text-accent" aria-hidden />
                    <span className="text-lg font-semibold">Ajouter une image ou une vidéo</span>
                    <span className="text-sm text-encre/75">Glissez-déposez ou cliquez pour parcourir</span>
                  </span>
                  <span className="degrade hidden size-20 shrink-0 -rotate-6 items-center justify-center rounded-2xl shadow-[0_8px_30px_-8px_var(--accent)] sm:flex" aria-hidden>
                    <ImageIcon className="size-10" />
                  </span>
                </button>
              )}
              <p className="text-xs text-sourdine">Image : JPG, PNG · lieu et produit en photos à part (facultatif) · vidéo de gestes (facultative) : MP4, {MODELE_MAX_MO} Mo au plus</p>
              <input ref={entree} type="file" accept="image/*,video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => choisirFichier(e.target.files?.[0])} />
              <input ref={entreeLieu} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f?.type.startsWith("image/")) setEnPlus((x) => ({ ...x, lieu: { f, url: URL.createObjectURL(f) } })); e.target.value = ""; }} />
              <input ref={entreeProduit} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f?.type.startsWith("image/")) setEnPlus((x) => ({ ...x, produit: { f, url: URL.createObjectURL(f) } })); e.target.value = ""; }} />
              <input ref={entreeModele} type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => choisirFichier(e.target.files?.[0])} />
            </div>
            <div className="flex flex-col gap-2 rounded-2xl border border-ligne bg-surface-2/30 p-4">
              <label htmlFor="scenario" className="flex items-center gap-2 text-lg font-semibold">
                <SquarePen className="size-5" aria-hidden /> Scénario / Description
              </label>
              <div className="relative flex flex-1">
                <textarea
                  id="scenario"
                  ref={zoneTexte}
                  value={texte}
                  onChange={(e) => setTexte(e.target.value)}
                  rows={3}
                  maxLength={HISTOIRE_MAX}
                  placeholder={TEXTE_VIDE[specialite ?? "libre"] ?? TEXTE_VIDE.libre}
                  className="champ min-h-24 flex-1 resize-y rounded-xl pb-7 text-base"
                />
                <span className="pointer-events-none absolute right-3 bottom-2 text-sm text-sourdine">
                  {texte.length} / {HISTOIRE_MAX}
                </span>
              </div>
            </div>
          </div>
          {specialite === "publicite" && (
            <div className="grid gap-3 rounded-2xl border border-ligne bg-surface-2/30 p-4 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Produit vendu
                <input className="champ font-normal" value={pub.produit} maxLength={120} placeholder="Ex. : plaque à induction 2000 W" onChange={(e) => setPub((x) => ({ ...x, produit: e.target.value }))} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Prix (facultatif)
                <input className="champ font-normal" value={pub.prix} maxLength={40} placeholder="Ex. : 150 000 Ar" onChange={(e) => setPub((x) => ({ ...x, prix: e.target.value }))} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Message de fin (facultatif)
                <input className="champ font-normal" value={pub.slogan} maxLength={120} placeholder="Ex. : Disponible dès maintenant !" onChange={(e) => setPub((x) => ({ ...x, slogan: e.target.value }))} />
              </label>
              <p className="text-xs text-sourdine sm:col-span-3">
                Ajoutez la photo du produit avec « + Produit / objet » (après la photo de la personne) : il sera montré tel quel.
              </p>
            </div>
          )}
          {paroles.length > 0 && (
            <div className="flex flex-col gap-2 rounded-xl bg-surface-2/50 p-3 text-sm">
              <p className="font-semibold">🗣 Paroles repérées (voix et bouches faites d&apos;office)</p>
              {paroles.map((x, i) => (
                <p key={i}>
                  <span className="font-semibold">{x.qui === "femme" ? "👩 Femme" : "👨 Homme"} :</span> {x.texte}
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
          <div ref={zoneReglages} className="flex flex-wrap items-center gap-2 rounded-2xl border border-ligne bg-surface-2/20 p-3">
            <button
              type="button"
              onClick={() => setOptions((o) => !o)}
              className="mr-1 flex items-center gap-2 text-sm text-sourdine hover:text-encre"
              aria-expanded={options}
            >
              <Settings className="size-5" aria-hidden /> {options ? "Masquer les options" : "Options (facultatif)"}
            </button>
            {options && (
              <>
            <Pilule Icone={Camera} titre="Caméra" valeur={camera} choisir={setCamera} options={CAMERAS} />
            <Pilule
              Icone={Gauge}
              titre="Moteur"
              valeur={vitesse}
              choisir={setVitesse}
              options={[
                { id: "auto", libelle: "✨ Auto" },
                { id: "rapide", libelle: "Wan rapide" },
                { id: "max", libelle: "Wan mouvement max (lent)" },
              ]}
            />
            <Pilule Icone={Monitor} titre="Format" valeur={format} choisir={setFormat} options={FORMATS} />
            <Pilule
              Icone={MonitorPlay}
              titre="Résolution"
              valeur={qualite}
              choisir={setQualite}
              options={[
                { id: "480", libelle: "480p" },
                { id: "720", libelle: "720p" },
                { id: "1080", libelle: "1080p" },
              ]}
            />
            <Pilule
              Icone={Clock}
              titre="Durée"
              valeur={duree}
              choisir={setDuree}
              options={[
                { id: "5", libelle: "5 s" },
                { id: "8", libelle: "8 s" },
                { id: "10", libelle: "10 s" },
              ]}
            />
            {!modele && (
              <Pilule
                Icone={Clapperboard}
                titre="Vidéos"
                valeur={longueur}
                choisir={setLongueur}
                options={[
                  { id: "auto", libelle: "Auto" },
                  { id: "1", libelle: "1" },
                  { id: "3", libelle: "3 enchaînées" },
                  { id: "6", libelle: "6 enchaînées" },
                  { id: "12", libelle: "12 enchaînées" },
                ]}
              />
            )}
            {!modele && episodes.length > 0 && (
              <Pilule
                Icone={CornerDownRight}
                titre="Départ"
                valeur={suiteDe}
                choisir={setSuiteDe}
                options={[{ id: "", libelle: "La photo (nouvel épisode)" }, ...episodes.map((e) => ({ id: e.id, libelle: `Suite de : ${e.title}` }))]}
              />
            )}
              </>
            )}
            <span className="text-xs text-sourdine">≈ {tempsEstime(qualite, secondesClip, vitesse, Boolean(modele))} par vidéo</span>
            <button
              type="button"
              onClick={creer}
              disabled={!pret}
              className="bouton degrade ml-auto rounded-full px-7 py-3 text-lg shadow-[0_8px_30px_-8px_var(--accent)] disabled:opacity-40"
            >
              <Sparkles className="size-5" aria-hidden /> {etape ?? "Créer ma vidéo"} {!etape && <Play className="size-5 fill-white" aria-hidden />}
            </button>
          </div>
          <label className="flex items-center gap-2 text-sm text-sourdine">
            <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
            J&apos;ai le droit d&apos;utiliser cette photo et l&apos;accord des personnes visibles.
          </label>
        </div>
      </div>
      <div className="flex flex-col gap-2 px-1">
        {erreur && <p className="text-sm text-alerte">{erreur}</p>}
        <p className="text-xs text-sourdine">
          Un seul texte suffit : l&apos;IA du PC choisit {longueur === "auto" ? "le nombre de vidéos" : `${longueur} vidéo${longueur === "1" ? "" : "s"}`} de{" "}
          {secondesClip} s, écrit les gestes de chacune et répartit les paroles. Chaque vidéo part de la dernière image de la
          précédente, sans coupure ; les voix (homme ou femme) et les bouches (lip-sync) sont faites d&apos;office. Les vidéos
          se font l&apos;une après l&apos;autre (≈ {tempsEstime(qualite, secondesClip, vitesse, false)} chacune
          {paroles.length ? ", plus quelques minutes pour les paroles" : ""}).
          {suiteDe ? " Épisode suivant : il part de la dernière image de l'épisode choisi." : ""}
        </p>
        {modele && (
          <p className="text-xs text-sourdine">
            Contrôle du mouvement : les personnes de la photo refont tous les gestes de la vidéo modèle
            {clipsDuModele > 1
              ? ` (${Math.round(dureeModele)} s → ${clipsDuModele} clips de ${secondesClip} s qui s'enchaînent${dureeModele > SUITE_MODELE_MAX * secondesClip ? `, les ${SUITE_MODELE_MAX * secondesClip} premières secondes` : ""})`
              : ` (les ${secondesClip} premières secondes)`}{" "}
            (moteur Visage fidèle, 480p). Filmez-la au téléphone, cadrée comme la photo, corps entiers visibles ; pour un
            combat, deux personnes qui miment l&apos;échange lentement et clairement suffisent.
          </p>
        )}
        {secondesClip > 5 && (
          <p className="text-xs text-sourdine">
            Vidéo de {secondesClip} s en une seule prise : calcul environ {secondesClip === 8 ? "2" : "3"} fois plus long qu&apos;une
            vidéo de 5 s. Décrivez les actions dans l&apos;ordre où elles se passent.
          </p>
        )}
        {vitesse === "max" && (
          <p className="text-xs text-sourdine">
            Mouvement max : 20 étapes au lieu de 4, environ 6 fois plus long. À garder pour la version finale d&apos;un plan
            dont le mouvement rapide ne suffit pas ; pour essayer des idées, restez en ⚡ Rapide.
          </p>
        )}
        {vitesse === "auto" && !modele && (
          <p className="text-xs text-sourdine">
            ✨ Auto : une photo et un texte suffisent, le studio fait le reste. Images et son par LTX-2.3 (1080p, 24 images/s,
            mouvements nets, sons décrits dans le texte), paroles et bouches par LongCat ; Wan prend le relais si besoin.
          </p>
        )}
        {qualite === "1080" && (
          <p className="text-xs text-sourdine">1080p : le clip est fait en 720p puis agrandi et affiné (Real-ESRGAN).</p>
        )}
        {(genreVu === "action" || genreVu === "clip") && (
          <p className="text-xs text-sourdine">
            Pour un combat, une photo où les deux corps sont entiers donne le meilleur résultat.
          </p>
        )}
        {prompt && (
          <details className="text-xs text-sourdine">
            <summary className="cursor-pointer">Texte envoyé au modèle</summary>
            <p className="mt-1">{prompt}</p>
          </details>
        )}
      </div>
      {!specialite && (
      <section ref={zoneStyles} className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <Sparkles className="size-6 text-accent" aria-hidden /> Choisissez un style de vidéo
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-9">
          {STYLES.map((g) => {
            return (
              <Link
                key={g}
                href={`/creer/${g}`}
                className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-ligne text-left transition hover:border-accent"
                title={`Ouvrir ${GENRES[g].libelle}`}
              >
                <span className={`absolute inset-0 bg-gradient-to-br ${FONDS[g]}`} aria-hidden />
                <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" aria-hidden />
                <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 p-2.5 text-sm leading-tight font-semibold text-white">
                  {(() => {
                    const IconeStyle = ICONES_GENRES[g];
                    return <IconeStyle aria-hidden className="size-5 shrink-0" />;
                  })()}
                  {GENRES[g].libelle}
                </span>
              </Link>
            );
          })}
        </div>
      </section>
      )}
    </div>
  );
}
