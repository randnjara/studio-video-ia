"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { langueDuTexte } from "@/lib/langue-texte";
import { promptRapide } from "@/lib/risques";
import { HISTOIRE_MAX, SUITE_MODELE_MAX, parolesDuTexte } from "@/lib/serie";
import { dureeVideo, envoyerParMorceaux } from "@/lib/envoi-gros-fichier";

// Vidéo de gestes : jusqu'à 500 Mo (envoyée par morceaux), soit plusieurs minutes filmées au téléphone
const MODELE_MAX_MO = 500;
import { type ChoixGenre, GENRES, LISTE_GENRES, detecterGenre } from "@/lib/genres";
import { type RepliqueRapide, creerProjetRapide, lancerClipRapide, lancerSerieRapide } from "./actions";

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

// Temps de calcul mesurés sur la RTX 4090 (11/12/2026, avec SageAttention), modèle déjà chargé : 480p 5 s ≈ 75 s,
// 480p 10 s ≈ 135 s, 720p 5 s ≈ 160 s ; + finitions (fluidité, netteté). Mouvement max ≈ 6 fois plus.
function tempsEstime(qualite: "480" | "720" | "1080", secondes: number, vitesse: "rapide" | "max", modele: boolean) {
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

export function CreationRapide({
  voix,
  lipsync,
  episodes = [],
  entete,
}: {
  voix: VoixRapide[];
  lipsync: boolean;
  episodes?: { id: string; title: string }[];
  // Étapes du dernier projet, affichées en haut du panneau
  entete?: React.ReactNode;
}) {
  const router = useRouter();
  const entree = useRef<HTMLInputElement>(null);
  const entreeModele = useRef<HTMLInputElement>(null);
  const [modele, setModele] = useState<File | null>(null);
  const [apercuModele, setApercuModele] = useState<string | null>(null);
  const [dureeModele, setDureeModele] = useState(0);
  const [fichier, setFichier] = useState<File | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [texte, setTexte] = useState("");
  const [genre, setGenre] = useState<ChoixGenre>("auto");
  const [camera, setCamera] = useState<(typeof CAMERAS)[number]["id"]>("auto");
  const [format, setFormat] = useState<(typeof FORMATS)[number]["id"]>("16:9");
  const [qualite, setQualite] = useState<"480" | "720" | "1080">("720");
  // Vitesse : « rapide » (4 étapes) ou « max » (mouvement fort, 20 étapes, bien plus lent)
  const [vitesse, setVitesse] = useState<"rapide" | "max">("rapide");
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
  const genreVu = genre === "auto" ? detecterGenre(texte) : genre;
  const optionsGenre = [
    { id: "auto" as const, libelle: texte.trim() ? `✨ Auto · ${GENRES[genreVu].icone} ${GENRES[genreVu].libelle}` : "✨ Auto" },
    ...LISTE_GENRES.map((g) => ({ id: g, libelle: `${GENRES[g].icone} ${GENRES[g].libelle}` })),
  ];
  const cameraTexte = CAMERAS.find((c) => c.id === camera)?.texte ?? "";
  const prompt = [promptRapide(texte), GENRES[genreVu].mouvement, cameraTexte].filter(Boolean).join(", ");
  // Vidéo modèle (une seule vidéo, sans le réalisateur) : la qualité de mouvement du genre est ajoutée au texte
  const suffixeModele = [GENRES[genreVu].mouvement, cameraTexte].filter(Boolean).join(", ");
  // Paroles repérées dans le prompt (entre guillemets) : aperçu de qui parle ; l'IA du PC fait le vrai découpage
  const { paroles } = parolesDuTexte(texte);
  const pret = Boolean((fichier || suiteDe) && texte.trim() && accord && !etape);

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
      const titre = ancien ? `${ancien.title.replace(/^Suite · /, "")} · suite` : texte.trim().split(/\s+/).slice(0, 6).join(" ");
      const projet = await creerProjetRapide(titre, format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      let photo: string | undefined;
      if (!suiteDe && fichier) {
        setEtape("Envoi de la photo…");
        photo = await envoyerPhoto(projet.id, fichier);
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
        suiteDe: suiteDe || undefined,
        histoire: texte,
        suffixe: cameraTexte,
        genre,
        clips: longueur === "auto" ? "auto" : Number(longueur),
        qualite,
        vitesse,
        duree: secondesClip,
        hommeA,
      });
      if ("erreur" in r) throw new Error(r.erreur);
      router.push(`/projets/${projet.id}/clips?lances=${r.clips}`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
      setEtape(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="carte flex flex-col gap-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <span aria-hidden className="text-accent">✦</span> Paramètres de votre vidéo
        </h2>
        {entete}
        <div
          className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-ligne bg-surface-2/40 p-3 transition focus-within:border-accent hover:border-accent"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            choisirPhoto(e.dataTransfer.files?.[0]);
          }}
        >
          <button
            type="button"
            onClick={() => entree.current?.click()}
            className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-ligne text-3xl text-sourdine hover:border-accent"
            title="Ajouter la photo de départ"
          >
            {apercu ? <img src={apercu} alt="Photo de départ" className="size-full object-cover" /> : "+"}
          </button>
          <button
            type="button"
            onClick={() => (modele ? (setModele(null), setApercuModele(null), setDureeModele(0)) : entreeModele.current?.click())}
            className={`flex size-24 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border-2 border-dashed text-center text-xs ${
              modele ? "border-accent" : "border-ligne text-sourdine hover:border-accent"
            }`}
            title={modele ? "Retirer la vidéo modèle" : "Facultatif : une vidéo dont les gestes seront recopiés"}
          >
            {apercuModele ? (
              <video src={apercuModele} muted autoPlay loop playsInline className="size-full object-cover" />
            ) : (
              <>
                <span className="text-2xl">🎬</span>
                Gestes d&apos;une vidéo
              </>
            )}
          </button>
          <input
            ref={entreeModele}
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f || !f.type.startsWith("video/")) return;
              if (f.size > MODELE_MAX_MO * 1024 * 1024) return setErreur(`Vidéo modèle trop lourde (${MODELE_MAX_MO} Mo au plus).`);
              setModele(f);
              setApercuModele(URL.createObjectURL(f));
              dureeVideo(f).then(setDureeModele);
            }}
          />
          <input
            ref={entree}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => choisirPhoto(e.target.files?.[0])}
          />
          <div className="min-w-40 flex-1">
            <p className="font-semibold">Glissez-déposez une image</p>
            <p className="text-sm text-sourdine">ou cliquez pour parcourir</p>
            <p className="text-xs text-sourdine">Formats : JPG, PNG · vidéo de gestes : MP4 · {MODELE_MAX_MO} Mo au plus</p>
          </div>
          <button type="button" onClick={() => entree.current?.click()} className="bouton degrade px-5">
            {apercu ? "Changer la photo" : "Ajouter une photo"} →
          </button>
        </div>
        <div className="flex">
          <textarea
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            rows={4}
            maxLength={HISTOIRE_MAX}
            placeholder={`Décrivez toute la vidéo en un seul texte (malagasy, français ou anglais) : ce qui se passe, dans l'ordre, et ce que disent les personnes entre guillemets. Ex. : Un homme et une femme se disputent près d'une cascade. La femme dit : « Tsy ho resinao aho ! » L'homme répond : « Andao hojerentsika ! » Puis ils se battent et finissent par se sourire.`}
            className="champ min-h-28 flex-1 resize-y text-base"
          />
        </div>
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
        <div className="flex flex-col gap-3 border-t border-ligne pt-4">
          <Puces titre="🎬 Genre" options={optionsGenre} valeur={genre} choisir={setGenre} />
          <Puces titre="🎥 Caméra" options={CAMERAS} valeur={camera} choisir={setCamera} />
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-x-6">
            <div className="flex flex-col gap-3">
              <Puces
                titre="Vitesse"
                options={[
                  { id: "rapide", libelle: "⚡ Rapide" },
                  { id: "max", libelle: "🎯 Mouvement max (lent)" },
                ]}
                valeur={vitesse}
                choisir={setVitesse}
              />
              <Puces titre="Format" options={FORMATS} valeur={format} choisir={setFormat} />
            </div>
            <div className="flex flex-col gap-3 lg:border-l lg:border-ligne lg:pl-6">
              <label className="flex items-center gap-2">
                <span className="w-28 shrink-0 text-sm font-semibold">Durée</span>
                <select value={duree} onChange={(e) => setDuree(e.target.value as "5" | "8" | "10")} className="champ max-w-52 rounded-full py-1.5 text-sm">
                  <option value="5">🕒 5 s</option>
                  <option value="8">🕒 8 s</option>
                  <option value="10">🕒 10 s</option>
                </select>
              </label>
              <Puces
                titre="Résolution"
                options={[
                  { id: "480", libelle: "480p" },
                  { id: "720", libelle: "720p" },
                  { id: "1080", libelle: "1080p" },
                ]}
                valeur={qualite}
                choisir={setQualite}
              />
              <p className="text-xs text-sourdine">
                ≈ {tempsEstime(qualite, secondesClip, vitesse, Boolean(modele))} par vidéo
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Puces
              titre="Vidéos"
              options={[
                { id: "auto", libelle: "✨ Auto" },
                { id: "1", libelle: "1" },
                { id: "3", libelle: "3 enchaînées" },
                { id: "6", libelle: "6 enchaînées" },
                { id: "12", libelle: "12 enchaînées" },
              ]}
              valeur={modele ? "1" : longueur}
              choisir={setLongueur}
            />
            {!modele && episodes.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <span className="text-xs font-semibold text-sourdine">Départ</span>
                <select value={suiteDe} onChange={(e) => setSuiteDe(e.target.value)} className="champ max-w-64 py-1 text-sm">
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
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ligne pt-3">
          <label className="flex items-center gap-2 text-sm text-sourdine">
            <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
            J&apos;ai le droit d&apos;utiliser cette photo et l&apos;accord des personnes visibles.
          </label>
          <button type="button" onClick={creer} disabled={!pret} className="bouton degrade px-8 py-3 text-lg disabled:opacity-40">
            {etape ?? "Créer ma vidéo ▶"}
          </button>
        </div>
      </div>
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
  );
}
