"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { createClient } from "@/lib/supabase/client";
import { langueDuTexte } from "@/lib/langue-texte";
import { promptRapide } from "@/lib/risques";
import { type RepliqueRapide, creerProjetRapide, lancerClipRapide, lancerSerieRapide } from "./actions";

// Boutons qui complètent la phrase en anglais (le modèle vidéo comprend surtout l'anglais). « Action / combat » et
// « Danse » font partir le clip en mouvement fort (voir risques.ts : mouvementFort).
const MOUVEMENTS = [
  { id: "naturel", libelle: "Naturel", texte: "" },
  {
    id: "action",
    libelle: "Action / combat",
    texte:
      "dynamic martial arts fight choreography, fast powerful punches and kicks, quick dodges and blocks, full bodies visible, realistic weight and momentum",
  },
  { id: "danse", libelle: "Danse", texte: "energetic dance, full body moving to the rhythm, fluid spins and steps, full body visible" },
  { id: "course", libelle: "Course", texte: "running fast, dynamic sprint, arms and legs pumping, hair and clothes moving with speed" },
  { id: "doux", libelle: "Doux", texte: "slow gentle natural movement, calm breathing, subtle expressions" },
] as const;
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
  const [fichier, setFichier] = useState<File | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [texte, setTexte] = useState("");
  const [mouvement, setMouvement] = useState<(typeof MOUVEMENTS)[number]["id"]>("naturel");
  const [camera, setCamera] = useState<(typeof CAMERAS)[number]["id"]>("auto");
  const [format, setFormat] = useState<(typeof FORMATS)[number]["id"]>("16:9");
  const [qualite, setQualite] = useState<"480" | "720" | "1080">("720");
  // Vitesse : « rapide » (4 étapes) ou « max » (mouvement fort, 20 étapes, bien plus lent)
  const [vitesse, setVitesse] = useState<"rapide" | "max">("rapide");
  const [nombre, setNombre] = useState<"1" | "2" | "4">("1");
  // Durée du clip, en une seule prise : le serveur vidéo va jusqu'à 10 s (161 images à 16 images/s)
  const [duree, setDuree] = useState<"5" | "8" | "10">("5");
  const secondesClip = Number(duree);
  const [accord, setAccord] = useState(false);
  // Paroles : la personne dit ce texte pendant l'action (lip-sync posé sur le clip, vidéo avec sa voix)
  const [parler, setParler] = useState(false);
  const [parole, setParole] = useState("");
  const [genre, setGenre] = useState<"homme" | "femme">("homme");
  const [voixChoisie, setVoixChoisie] = useState("");
  // Dialogue à deux dans le même plan : répliques d'un homme et d'une femme, chacun à son côté de l'image
  const [adeux, setADeux] = useState(false);
  const [lignes, setLignes] = useState<{ qui: "homme" | "femme"; texte: string }[]>([
    { qui: "homme", texte: "" },
    { qui: "femme", texte: "" },
  ]);
  const [hommeA, setHommeA] = useState<"gauche" | "droite">("gauche");
  const [voixHomme, setVoixHomme] = useState("");
  const [voixFemme, setVoixFemme] = useState("");
  // Série : une histoire, plusieurs vidéos qui s'enchaînent (chacune part de la dernière image de la précédente)
  const [serie, setSerie] = useState<"1" | "3" | "6" | "12">("1");
  const [suiteDe, setSuiteDe] = useState("");
  const enSerie = serie !== "1";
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

  const prompt = [promptRapide(texte), MOUVEMENTS.find((m) => m.id === mouvement)?.texte, CAMERAS.find((c) => c.id === camera)?.texte]
    .filter(Boolean)
    .join(", ");
  // Voix proposée : même langue que les paroles, même genre que la personne (modifiable dans la liste)
  const langue = langueDuTexte(parole);
  const memeLangue = voix.filter((v) => v.langue === langue || v.langue.startsWith(`${langue}-`));
  const voixAuto = memeLangue.find((v) => v.genre === genre) ?? memeLangue[0] ?? voix[0];
  const voixId = voixChoisie || voixAuto?.id || "";
  const secondes = parole.trim() ? parole.trim().split(/\s+/).length / MOTS_PAR_SECONDE : 0;
  // Dialogue : voix proposée pour chacun, même langue que l'ensemble des répliques
  const texteDialogue = lignes.map((l) => l.texte.trim()).filter(Boolean).join("\n");
  const langueDialogue = langueDuTexte(texteDialogue);
  const voixDe = (g: "homme" | "femme") => {
    const meme = voix.filter((v) => v.langue === langueDialogue || v.langue.startsWith(`${langueDialogue}-`));
    return (meme.find((v) => v.genre === g) ?? meme[0] ?? voix[0])?.id ?? "";
  };
  const idHomme = voixHomme || voixDe("homme");
  const idFemme = voixFemme || voixDe("femme");
  const repliques: RepliqueRapide[] = lignes
    .filter((l) => l.texte.trim())
    .map((l) => ({
      texte: l.texte.trim(),
      voixId: l.qui === "homme" ? idHomme : idFemme,
      personne: (l.qui === "homme") === (hommeA === "gauche") ? "gauche" : "droite",
    }));
  const secondesDialogue = texteDialogue ? texteDialogue.split(/\s+/).length / MOTS_PAR_SECONDE + 0.6 * (repliques.length - 1) : 0;
  const avecDialogue = parler && adeux && repliques.length > 0;
  const avecParole = (parler && !adeux && Boolean(parole.trim())) || avecDialogue;
  const pret = enSerie
    ? Boolean((fichier || suiteDe) && texte.trim() && accord && !etape)
    : Boolean(
        fichier && texte.trim() && accord && !etape && (!parler || (adeux ? repliques.length > 0 && idHomme && idFemme : parole.trim() && voixId)),
      );
  const suffixe = [MOUVEMENTS.find((m) => m.id === mouvement)?.texte, CAMERAS.find((c) => c.id === camera)?.texte].filter(Boolean).join(", ");

  async function creerSerie() {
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
      setEtape("L'IA écrit les vidéos…");
      const r = await lancerSerieRapide(projet.id, {
        photo,
        suiteDe: suiteDe || undefined,
        histoire: texte,
        suffixe,
        clips: Number(serie),
        qualite,
        vitesse,
        duree: secondesClip,
      });
      if ("erreur" in r) throw new Error(r.erreur);
      router.push(`/projets/${projet.id}/clips?lances=${serie}`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
      setEtape(null);
    }
  }

  async function creer() {
    if (enSerie) return creerSerie();
    if (!fichier || !pret) return;
    setErreur(null);
    try {
      setEtape("Création du projet…");
      const projet = await creerProjetRapide(texte.trim().split(/\s+/).slice(0, 6).join(" "), format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      setEtape("Envoi de la photo…");
      const photo = await envoyerPhoto(projet.id, fichier);
      if (modele) {
        setEtape("Envoi de la vidéo modèle…");
        const { error } = await createClient()
          .storage.from("medias")
          .upload(`${projet.id}/mouvements/projet.mp4`, modele, { contentType: modele.type || "video/mp4", upsert: true });
        if (error) throw new Error(`Envoi de la vidéo modèle impossible : ${error.message}`);
      }
      setEtape("Lancement de la vidéo…");
      const r = await lancerClipRapide(projet.id, {
        photo,
        prompt,
        qualite,
        vitesse,
        nombre: Number(nombre),
        duree: secondesClip,
        modele: Boolean(modele),
        parole: avecDialogue
          ? { texte: texteDialogue, voixId: repliques[0].voixId, repliques }
          : avecParole
            ? { texte: parole.trim(), voixId }
            : undefined,
      });
      if ("erreur" in r) throw new Error(r.erreur);
      router.push(`/projets/${projet.id}/clips?lances=${nombre}`);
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
            onClick={() => (modele ? (setModele(null), setApercuModele(null)) : entreeModele.current?.click())}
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
              if (f.size > 50 * 1024 * 1024) return setErreur("Vidéo modèle trop lourde (50 Mo au plus) : coupez-la à quelques secondes.");
              setModele(f);
              setApercuModele(URL.createObjectURL(f));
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
            <p className="text-xs text-sourdine">Formats : JPG, PNG · vidéo de gestes : MP4 · 50 Mo au plus</p>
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
            maxLength={enSerie ? 3000 : 1500}
            placeholder={enSerie ? `Racontez toute l'histoire de l'épisode, dans l'ordre (en malagasy, français ou anglais). L'IA la découpe en ${serie} vidéos de ${duree} s qui s'enchaînent : chacune reprend exactement là où la précédente s'arrête.` : `Une vidéo = ${duree} secondes, une seule prise : décrivez ${secondesClip >= 8 ? "2 ou 3 actions, dans l'ordre" : "1 ou 2 actions"}, de préférence en anglais ou en français. Ex. : She throws a high kick, he blocks it with his forearms and steps back, then punches and she dodges.`}
            className="champ min-h-28 flex-1 resize-y text-base"
          />
        </div>
        {parler && !enSerie && (
          <div className="flex border-t border-ligne pt-3">
            <Puces
              titre="Paroles"
              options={[
                { id: "un", libelle: "Une personne" },
                { id: "deux", libelle: "Deux personnes (dialogue)" },
              ]}
              valeur={adeux ? "deux" : "un"}
              choisir={(v) => setADeux(v === "deux")}
            />
          </div>
        )}
        {parler && adeux && !enSerie && (
          <div className="flex flex-col gap-2">
            {lignes.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLignes(lignes.map((x, j) => (j === i ? { ...x, qui: x.qui === "homme" ? "femme" : "homme" } : x)))}
                  className="w-24 shrink-0 rounded-full border border-accent px-2 py-1 text-sm"
                  title="Changer la personne qui dit cette réplique"
                >
                  {l.qui === "homme" ? "👨 Homme" : "👩 Femme"}
                </button>
                <input
                  value={l.texte}
                  onChange={(e) => setLignes(lignes.map((x, j) => (j === i ? { ...x, texte: e.target.value } : x)))}
                  maxLength={200}
                  placeholder={l.qui === "homme" ? "Ce que dit l'homme…" : "Ce que dit la femme…"}
                  className="champ flex-1 py-1 text-sm"
                />
                {lignes.length > 1 && (
                  <button type="button" onClick={() => setLignes(lignes.filter((_, j) => j !== i))} className="text-sourdine" title="Retirer">
                    ×
                  </button>
                )}
              </div>
            ))}
            {lignes.length < 8 && (
              <button
                type="button"
                onClick={() => setLignes([...lignes, { qui: lignes[lignes.length - 1]?.qui === "homme" ? "femme" : "homme", texte: "" }])}
                className="self-start text-sm text-accent"
              >
                + Ajouter une réplique
              </button>
            )}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Puces
                titre="Sur la photo, l'homme est à"
                options={[
                  { id: "gauche", libelle: "gauche" },
                  { id: "droite", libelle: "droite" },
                ]}
                valeur={hommeA}
                choisir={setHommeA}
              />
              {(["homme", "femme"] as const).map((g) => (
                <label key={g} className="flex items-center gap-2 text-sm">
                  <span className="text-xs font-semibold text-sourdine">{g === "homme" ? "Voix de l'homme" : "Voix de la femme"}</span>
                  <select
                    value={g === "homme" ? idHomme : idFemme}
                    onChange={(e) => (g === "homme" ? setVoixHomme : setVoixFemme)(e.target.value)}
                    className="champ max-w-56 py-1 text-sm"
                  >
                    {voix.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.nom}
                        {v.genre === "femme" ? " · femme" : v.genre === "homme" ? " · homme" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {secondesDialogue > secondesClip + 0.5 && (
              <p className="text-xs text-alerte">
                Environ {Math.round(secondesDialogue)} secondes de dialogue pour une vidéo de {secondesClip} secondes : raccourcissez, sinon les
                gestes seront ralentis pour suivre les voix.
              </p>
            )}
          </div>
        )}
        {parler && !adeux && !enSerie && (
          <div className="flex flex-col gap-2">
            <textarea
              value={parole}
              onChange={(e) => setParole(e.target.value)}
              rows={2}
              maxLength={300}
              placeholder={`Ce que la personne dit pendant l'action (${secondesClip} secondes ≈ ${Math.round(secondesClip * MOTS_PAR_SECONDE)} mots). Ex. : Tsy hiala aho raha tsy resy ianao !`}
              className="resize-y bg-transparent text-base outline-none placeholder:text-sourdine"
            />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Puces
                titre="Qui parle"
                options={[
                  { id: "homme", libelle: "Un homme" },
                  { id: "femme", libelle: "Une femme" },
                ]}
                valeur={genre}
                choisir={(g) => (setGenre(g), setVoixChoisie(""))}
              />
              <label className="flex items-center gap-2 text-sm">
                <span className="text-xs font-semibold text-sourdine">Voix</span>
                <select value={voixId} onChange={(e) => setVoixChoisie(e.target.value)} className="champ max-w-64 py-1 text-sm">
                  {voix.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nom}
                      {v.genre === "femme" ? " · femme" : v.genre === "homme" ? " · homme" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {secondes > secondesClip + 0.5 && (
              <p className="text-xs text-alerte">
                Environ {Math.round(secondes)} secondes de paroles pour une vidéo de {secondesClip} secondes : raccourcissez, sinon les gestes
                seront ralentis pour suivre la voix.
              </p>
            )}
          </div>
        )}
        <div className="flex flex-col gap-3 border-t border-ligne pt-4">
          <Puces titre="🕺 Mouvement" options={MOUVEMENTS} valeur={mouvement} choisir={setMouvement} />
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
              {!enSerie && (
                <Puces
                  titre="Vidéos"
                  options={[
                    { id: "1", libelle: "×1" },
                    { id: "2", libelle: "×2" },
                    { id: "4", libelle: "×4" },
                  ]}
                  valeur={nombre}
                  choisir={setNombre}
                />
              )}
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
              titre="Série"
              options={[
                { id: "1", libelle: "Une vidéo" },
                { id: "3", libelle: "3 enchaînées" },
                { id: "6", libelle: "6 enchaînées" },
                { id: "12", libelle: "12 enchaînées" },
              ]}
              valeur={serie}
              choisir={setSerie}
            />
            {enSerie && episodes.length > 0 && (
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
          {lipsync && !enSerie && (
            <button
              type="button"
              onClick={() => setParler(!parler)}
              className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                parler ? "degrade border-transparent text-white" : "border-ligne bg-surface-2/60 hover:border-accent"
              }`}
              title="La personne parle pendant l'action : sa bouche suit la voix (lip-sync)"
            >
              🗣 Paroles
            </button>
          )}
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
      {enSerie && (
        <p className="text-xs text-sourdine">
          Série : {serie} vidéos de {secondesClip} s, soit environ {Number(serie) * secondesClip} s d&apos;épisode. L&apos;IA du PC écrit
          ce qui se passe dans chacune ; chaque vidéo part de la dernière image de la précédente, le mouvement continue
          sans coupure. Elles se font l&apos;une après l&apos;autre (≈ {tempsEstime(qualite, secondesClip, vitesse, false)} chacune), puis
          se montent ensemble dans Montage.{" "}
          {suiteDe ? "Épisode suivant : il part de la dernière image du dernier clip de l'épisode choisi." : ""}
        </p>
      )}
      {modele && (
        <p className="text-xs text-sourdine">
          Contrôle du mouvement : les personnes de la photo refont les gestes des {secondesClip} premières secondes de la vidéo modèle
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
      {avecDialogue && (
        <p className="text-xs text-sourdine">
          Dialogue : chaque réplique est dite avec la voix de sa personne, puis la bouche de l&apos;homme bouge quand il parle
          et celle de la femme quand elle parle (deux passages de lip-sync, les gestes ne changent pas). Les deux visages
          doivent être bien visibles sur la photo.
        </p>
      )}
      {avecParole && !avecDialogue && (
        <p className="text-xs text-sourdine">
          Paroles : la vidéo d&apos;action est faite d&apos;abord, puis la voix, puis seule la bouche est redessinée pour
          suivre la voix (les gestes ne changent pas). La vidéo finale sort avec le son. Comptez quelques minutes de plus.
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
      {(mouvement === "action" || mouvement === "danse" || mouvement === "course") && (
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
