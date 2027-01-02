"use client";

import { ArrowDown, ArrowUp, ChevronDown, Dices, Loader2, Mic, Plus, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  CADENCES_COMBAT, CAMERAS, CATEGORIES, type Camera, type Categorie, type ChoixMoteur, EFFETS, type Effet, MOTEURS_COMBAT, NEGATIF_COMBAT, PREFIXE_COMBAT,
  INTENSITES, RESOLUTIONS_COMBAT, VITESSES, dureeFinale, lireReglagesCombat, planifierCombat,
} from "@/lib/combat-types";
import { ViderFormulaire } from "@/components/vider-formulaire";
import { useBrouillon } from "@/lib/brouillon";
import { envoyerVoix } from "@/lib/envoi-audio";
import { dureeVideo, envoyerParMorceaux } from "@/lib/envoi-gros-fichier";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { type Famille, MOUVEMENTS } from "@/lib/mouvements";
import { avecReprise } from "@/lib/renvoi-site";
import { Depot } from "../animation-voix/depot";
import { creerProjetRapide } from "../rapide/actions";
import { type Bibliotheque, ecouterDemande, lancerCombat, lireDemande, ouvrirBibliotheque } from "./actions";
import { Choix, Nombre } from "./champs";
import type { ResultatCombat } from "./resultats";
import { useTechnique } from "@/components/technique";

const MODES = [["texte", "Texte"], ["image", "Image ou personnages"], ["gestes", "Gestes d'une vidéo"], ["transformer", "Transformer une vidéo"]] as const;
type Mode = (typeof MODES)[number][0];
type Sequence = { cle: string; demande: string; duree: string; moteur: ChoixMoteur; vitesse: string; camera: Camera };
const FAMILLES: Record<Famille, string> = { pied: "Pieds", saute: "Sautés", poing: "Poings", coude: "Coudes", genou: "Genoux", main: "Mains", defense: "Défenses", lutte: "Lutte", acrobatie: "Acrobaties", reaction: "Réactions", style: "Styles" };
const VITESSE_NOM = (v: number) => (v < 1 ? `Ralenti ×${v}` : v === 1 ? "Normale" : `Accélérée ×${v}`);
const VITESSES_CHOIX = VITESSES.map((v) => [String(v), VITESSE_NOM(v)] as const);
const entrees = <T extends Record<string, { nom: string }>>(liste: T) => Object.entries(liste).map(([k, v]) => [k, v.nom] as const);
const neuve = (demande = ""): Sequence => ({ cle: crypto.randomUUID(), demande, duree: "5", moteur: "auto", vitesse: "1", camera: "auto" });
const extension = (f: File) => (f.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";

// Première image d'une vidéo, lue dans le navigateur : elle est redessinée quand on transforme une vidéo
function premiereImage(f: File): Promise<File> {
  return new Promise((ok, ko) => {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.onerror = () => ko(new Error("Cette vidéo est illisible dans le navigateur. Essayez un fichier MP4."));
    v.onloadeddata = () => (v.currentTime = Math.min(0.05, v.duration / 2));
    v.onseeked = () => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [v.videoWidth, v.videoHeight];
      c.getContext("2d")!.drawImage(v, 0, 0);
      URL.revokeObjectURL(v.src);
      c.toBlob((b) => (b ? ok(new File([b], "depart.jpg", { type: "image/jpeg" })) : ko(new Error("Image de la vidéo illisible."))), "image/jpeg", 0.95);
    };
    v.src = URL.createObjectURL(f);
  });
}

export function FormulaireCombat({ bibliotheque, suite, quitterSuite }: { bibliotheque: Bibliotheque; suite: ResultatCombat | null; quitterSuite: () => void }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("texte");
  const [demande, setDemande] = useState("");
  const [categorie, setCategorie] = useState<Categorie>("auto");
  const [effets, setEffets] = useState<Effet[]>([]);
  const [camera, setCamera] = useState<Camera>("auto");
  const [intensite, setIntensite] = useState("auto");
  const [photo, setPhoto] = useState<File | null>(null);
  const [personnages, setPersonnages] = useState<string[]>([]);
  const [video, setVideo] = useState<File | null>(null);
  const [geste, setGeste] = useState("");
  const [personne, setPersonne] = useState("seule");
  const [sequences, setSequences] = useState<Sequence[]>([]);
  const [duree, setDuree] = useState("5");
  const [vitesse, setVitesse] = useState("1");
  const technique = useTechnique();
  const [moteurVoulu, setMoteur] = useState<ChoixMoteur>("auto");
  // Réglages techniques cachés : le studio choisit, même si un ancien brouillon disait autre chose
  const moteur: ChoixMoteur = technique ? moteurVoulu : "auto";
  const [resolution, setResolution] = useState("1080p");
  const [format, setFormat] = useState("16:9");
  const [fps, setFps] = useState("30");
  const [qualite, setQualite] = useState("rapide");
  const [verifier, setVerifier] = useState("oui");
  const [seed, setSeed] = useState("");
  const [negatif, setNegatif] = useState("");
  const [bruitage, setBruitage] = useState(true);
  const [son, setSon] = useState<File | null>(null);
  const [avance, setAvance] = useState(false);
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const brouillon = useBrouillon("action-combat", {
    verifier: [verifier, setVerifier], mode: [mode, setMode], demande: [demande, setDemande], categorie: [categorie, setCategorie], effets: [effets, setEffets], camera: [camera, setCamera], intensite: [intensite, setIntensite], photo: [photo, setPhoto], personnages: [personnages, setPersonnages], video: [video, setVideo], geste: [geste, setGeste], personne: [personne, setPersonne], sequences: [sequences, setSequences], duree: [duree, setDuree], vitesse: [vitesse, setVitesse], moteur: [moteurVoulu, setMoteur], resolution: [resolution, setResolution], format: [format, setFormat], fps: [fps, setFps], qualite: [qualite, setQualite], seed: [seed, setSeed], negatif: [negatif, setNegatif], bruitage: [bruitage, setBruitage], son: [son, setSon],
  });
  // Où s'écrit un mouvement choisi dans la bibliothèque : la demande, ou la dernière séquence touchée
  const cible = useRef<string | null>(null);

  const [suivie, setSuivie] = useState<string | null>(null);
  if ((suite?.id ?? null) !== suivie) {
    setSuivie(suite?.id ?? null);
    if (suite) {
      setMode("image");
      setFormat(suite.format);
      setResolution(suite.resolution);
      setFps(String(suite.fps));
    }
  }

  const avecVideo = mode === "gestes" || mode === "transformer";
  const avecPhoto = mode === "image" || mode === "gestes";
  const persos = suite || (!avecPhoto && mode !== "transformer") || (avecPhoto && photo) ? [] : personnages.filter((id) => bibliotheque.personnages.some((p) => p.id === id));
  const gesteChoisi = mode === "gestes" && !video && bibliotheque.gestes.some((v) => v.chemin === geste) ? geste : "";
  const reglages = {
    demande, categorie, effets, camera, intensite, negatif, personne, moteur, qualite, controle: verifier === "oui", duree, resolution, format, fps, vitesse, seed: technique ? seed : "", bruitage, transformer: mode === "transformer",
    sequences: sequences.map((s) => ({ demande: s.demande, duree: s.duree, moteur: technique ? s.moteur : "auto", vitesse: s.vitesse, camera: s.camera })),
  };
  // Mêmes règles que le serveur, avec des chemins provisoires : ce qui ne va pas est dit avant l'envoi
  const essai = lireReglagesCombat(
    {
      ...reglages, seed: 1,
      photo: suite || (avecPhoto && photo) || (mode === "transformer" && video) ? "x/photos/0" : undefined,
      reference: avecVideo && (video || gesteChoisi) ? "x/mouvements/0" : undefined,
      personnages: persos.map((id) => ({ photo: `x/photos/${id}` })),
    },
    "x",
  );
  const manque = typeof essai === "string" ? essai : avecVideo && !(video || gesteChoisi) ? "Ajoutez la vidéo dont les gestes sont recopiés." : mode === "image" && !suite && !photo && !persos.length ? "Ajoutez une image de départ, ou choisissez des personnages." : null;
  const plans = typeof essai === "string" ? [] : planifierCombat(essai);

  const changerSequence = (cle: string, p: Partial<Sequence>) => setSequences((l) => l.map((s) => (s.cle === cle ? { ...s, ...p } : s)));
  const deplacer = (k: number, de: number) =>
    setSequences((l) => {
      const n = [...l];
      [n[k], n[k + de]] = [n[k + de], n[k]];
      return n;
    });
  const inserer = (texte: string) => {
    const ajout = (t: string) => (t && !/\s$/.test(t) ? `${t} ${texte}` : `${t}${texte}`);
    const s = sequences.find((x) => x.cle === cible.current);
    if (s) changerSequence(s.cle, { demande: ajout(s.demande) });
    else setDemande(ajout);
  };
  function choisirImage(f: File | null) {
    setPhoto(f);
    if (!f) return;
    const i = new Image();
    i.onload = () => {
      const [l, h] = [i.naturalWidth, i.naturalHeight];
      setFormat(Math.abs(l - h) < l * 0.1 ? "1:1" : h > l ? "9:16" : "16:9");
      URL.revokeObjectURL(i.src);
    };
    i.src = URL.createObjectURL(f);
  }
  function choisirVideo(f: File | null) {
    setVideo(f);
    if (f) dureeVideo(f).then((d) => d && setDuree(Math.min(600, d).toFixed(1)));
  }

  async function creer() {
    if (manque || etape) return;
    setErreur(null);
    try {
      setEtape("Création…");
      const nom = (demande || sequences[0]?.demande || "").trim().split(/\s+/).slice(0, 6).join(" ");
      const depart = mode === "transformer" ? await premiereImage(video!) : avecPhoto && !suite ? photo : null;
      const projet = await creerProjetRapide(`${PREFIXE_COMBAT}${nom}`, format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      let reference: string | undefined;
      if (avecVideo && video) {
        reference = `${projet.id}/mouvements/${crypto.randomUUID()}.${extension(video)}`;
        await envoyerParMorceaux(reference, video, (p) => setEtape(`Envoi de la vidéo : ${p} %`));
      }
      setEtape("Envoi des fichiers…");
      const fichiers = { photo: depart ? await envoyerPhoto(projet.id, depart) : undefined, reference, son: son ? await envoyerVoix(projet.id, son) : undefined };
      setEtape("Lancement…");
      const r = await avecReprise(() =>
        lancerCombat(projet.id, { ...reglages, ...fichiers, personnagesBiblio: persos, ...(gesteChoisi ? { gesteBiblio: gesteChoisi } : {}), ...(suite ? { suite: suite.id } : {}) }),
      );
      if ("erreur" in r) throw new Error(r.erreur);
      quitterSuite();
      router.refresh();
    } catch (x) {
      setErreur(x instanceof Error ? x.message : "Erreur inattendue.");
    }
    setEtape(null);
  }

  return (
    <div className="carte flex flex-col gap-4 p-3 md:p-4">
      {suite ? null : (
        <div className="flex gap-3 overflow-x-auto border-b border-ligne px-2 pb-3">
          {MODES.map(([id, nom]) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} className={`onglet px-4! ${mode === id ? "onglet-actif" : ""}`}>
              <span>{nom}</span>
            </button>
          ))}
        </div>
      )}

      {suite ? (
        <div className="flex items-center gap-3 rounded-xl border border-accent/60 bg-surface-2/50 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {suite.image ? <img src={suite.image} alt="Fin de la vidéo à continuer" className="h-20 rounded-lg" /> : null}
          <span className="min-w-0 flex-1 text-sm">Suite de « {suite.titre} » : la nouvelle vidéo part de cette image.</span>
          <button type="button" onClick={quitterSuite} className="bouton-discret px-2 py-1" aria-label="Ne plus continuer cette vidéo" title="Ne plus continuer cette vidéo">
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ) : mode === "texte" ? null : (
        <div className="grid gap-3 sm:grid-cols-2">
          {avecPhoto ? <Depot genre="image" titre={personnages.length ? "Image de départ (remplace les personnages)" : "Image de départ"} aide="Glissez l'image ici, ou cliquez" fichier={photo} choisir={choisirImage} /> : null}
          {avecVideo ? <Depot genre="video" titre={mode === "transformer" ? "Vidéo à transformer" : "Vidéo de gestes"} aide={mode === "transformer" ? "Ses mouvements restent, l'image change selon la demande" : "Personnes bien visibles, en entier"} fichier={video} choisir={choisirVideo} /> : null}
        </div>
      )}
      {!suite && mode !== "texte" && !(avecPhoto && photo) ? <Personnages bibliotheque={bibliotheque} choisis={personnages} changer={setPersonnages} /> : null}
      {avecVideo ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {mode === "gestes" ? <Choix titre="Ou une vidéo de la bibliothèque" inactif={Boolean(video)} valeur={video ? "" : geste} changer={setGeste} options={[["", bibliotheque.gestes.length ? "Choisir…" : "Bibliothèque vide"], ...bibliotheque.gestes.map((v) => [v.chemin, v.nom] as const)]} /> : null}
          <Choix titre="Qui suivre dans la vidéo" valeur={personne} changer={setPersonne} options={[["seule", "La personne principale"], ["gauche", "La personne de gauche"], ["droite", "La personne de droite"], ["plusieurs", "Toutes les personnes"]]} />
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor="demande-combat" className="etiquette mb-0">
            {sequences.length ? "Lieu, personnages, ambiance (facultatif)" : "Que se passe-t-il ?"}
          </label>
          <Dictee ecrire={(t) => setDemande((d) => (d ? `${d} ${t}` : t))} dire={setErreur} />
        </div>
        <textarea
          id="demande-combat"
          rows={4}
          className="champ max-h-96 min-h-28 resize-y [field-sizing:content]"
          placeholder="Publicité, tantara, ady… Ex. : Mitsiky ilay tovovavy ao an-dakozia, maka ny tavoahangy ranom-boankazo eo ambony latabatra, dia mampiseho azy amin'ny caméra."
          value={demande}
          onFocus={() => (cible.current = null)}
          onChange={(e) => setDemande(e.target.value)}
        />
      </div>
      <BibliothequeMouvements inserer={inserer} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Choix titre="Catégorie" valeur={categorie} changer={(v) => setCategorie(v as Categorie)} options={entrees(CATEGORIES)} />
        <Choix titre="Caméra" valeur={camera} changer={(v) => setCamera(v as Camera)} options={entrees(CAMERAS)} />
        <Choix titre="Intensité" valeur={intensite} changer={setIntensite} options={[["auto", "Automatique"] as const, ...Object.entries(INTENSITES).map(([id, x]) => [id, x.nom] as const)]} />
        <Choix titre="Vitesse" inactif={sequences.length > 0} valeur={vitesse} changer={setVitesse} options={VITESSES_CHOIX} />
      </div>
      <p className="-mt-1 text-xs text-sourdine">
        Intensité : {INTENSITES[Number(intensite) as keyof typeof INTENSITES]?.aide.toLowerCase() ?? "choisie d'après votre texte (« very fast », « explosive »… donnent des gestes rapides et puissants)"}, à durée égale. Vitesse : « Normale » joue les gestes à leur vitesse réelle, un ralenti allonge la vidéo, « Accélérée » met plus d&apos;action dans la même durée.
      </p>
      <fieldset>
        <legend className="etiquette">Effets</legend>
        <div className="flex flex-wrap gap-2">
          {entrees(EFFETS).map(([id, nom]) => {
            const mis = effets.includes(id as Effet);
            return (
              <button key={id} type="button" aria-pressed={mis} onClick={() => setEffets((l) => (mis ? l.filter((x) => x !== id) : [...l, id as Effet]))} className={`rounded-full border px-3 py-1 text-sm transition ${mis ? "border-accent bg-accent/15 text-encre" : "border-ligne text-encre/70 hover:text-encre"}`}>
                {nom}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2 border-t border-ligne pt-3">
        <span className="text-sm font-semibold">Séquences</span>
        {sequences.length ? null : <p className="text-sm text-sourdine">Le studio partage la demande tout seul. Ajoutez des séquences pour décider de chacune : elles s&apos;enchaînent.</p>}
        {sequences.map((s, k) => (
          <div key={s.cle} className="flex flex-col gap-2 rounded-xl border border-ligne p-2">
            <div className="flex items-center gap-1">
              <span className="flex-1 text-sm font-semibold">Séquence {k + 1}</span>
              <button type="button" className="bouton-discret px-2 py-1" disabled={k === 0} onClick={() => deplacer(k, -1)} aria-label={`Monter la séquence ${k + 1}`}>
                <ArrowUp className="size-4" aria-hidden />
              </button>
              <button type="button" className="bouton-discret px-2 py-1" disabled={k === sequences.length - 1} onClick={() => deplacer(k, 1)} aria-label={`Descendre la séquence ${k + 1}`}>
                <ArrowDown className="size-4" aria-hidden />
              </button>
              <button type="button" className="bouton-discret px-2 py-1" onClick={() => setSequences((l) => l.filter((x) => x.cle !== s.cle))} aria-label={`Retirer la séquence ${k + 1}`}>
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <textarea rows={2} className="champ resize-y text-sm" aria-label={`Action de la séquence ${k + 1}`} placeholder="Qui fait quoi, où, et comment" value={s.demande} onFocus={() => (cible.current = s.cle)} onChange={(e) => changerSequence(s.cle, { demande: e.target.value })} />
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Nombre titre="Durée (secondes)" valeur={s.duree} changer={(v) => changerSequence(s.cle, { duree: v })} />
              <Choix titre="Vitesse" valeur={s.vitesse} changer={(v) => changerSequence(s.cle, { vitesse: v })} options={VITESSES_CHOIX} />
              <Choix titre="Caméra" valeur={s.camera} changer={(v) => changerSequence(s.cle, { camera: v as Camera })} options={entrees(CAMERAS)} />
              {technique ? <Choix titre="Moteur" valeur={s.moteur} changer={(v) => changerSequence(s.cle, { moteur: v as ChoixMoteur })} options={entrees(MOTEURS_COMBAT)} /> : null}
            </div>
          </div>
        ))}
        <button type="button" className="bouton-discret self-start px-3 py-1.5 text-sm" onClick={() => setSequences((l) => [...l, neuve()])}>
          <Plus className="size-4" aria-hidden /> Ajouter une séquence
        </button>
        {plans.length ? (
          <div className="flex h-9 gap-0.5 overflow-hidden rounded-lg" aria-label="Timeline de la vidéo">
            {plans.map((p, k) => (
              <div key={k} className="flex min-w-0 items-center justify-center bg-surface-2 px-1 text-xs" style={{ flexGrow: p.duree / p.vitesse, flexBasis: 0 }} title={`${technique ? MOTEURS_COMBAT[p.moteur].nom : `Partie ${k + 1}`}, ${(p.duree / p.vitesse).toFixed(1)} s`}>
                <span className="truncate">{technique ? `${MOTEURS_COMBAT[p.moteur].nom.replace("Wan 2.2 ", "")} · ` : ""}{(p.duree / p.vitesse).toFixed(1)} s</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Nombre titre="Durée (secondes)" inactif={sequences.length > 0} valeur={duree} changer={setDuree} />
        <Choix titre="Format" inactif={Boolean(suite)} valeur={format} changer={setFormat} options={[["16:9", "16:9 paysage"], ["9:16", "9:16 vertical"], ["1:1", "1:1 carré"]]} />
        <Choix titre="Résolution" valeur={resolution} changer={setResolution} options={RESOLUTIONS_COMBAT.map((r) => [r, r])} />
        <Choix titre="FPS" valeur={fps} changer={setFps} options={CADENCES_COMBAT.map((c) => [String(c), `${c} FPS`])} />
        {technique ? <Choix titre="Moteur" valeur={moteur} changer={(v) => setMoteur(v as ChoixMoteur)} options={entrees(MOTEURS_COMBAT)} /> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Depot genre="audio" titre="Voix ou musique (facultatif)" aide="MP3, WAV ou M4A" fichier={son} choisir={setSon} />
        <label className="flex items-start gap-2 pt-6 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={bruitage} onChange={(e) => setBruitage(e.target.checked)} />
          <span>
            Bruits de coups
            <span className="block text-xs text-sourdine">Posés au moment où un coup touche à l&apos;image, quand deux personnes se battent.</span>
          </span>
        </label>
      </div>

      <div className="border-t border-ligne pt-3">
        <button type="button" onClick={() => setAvance(!avance)} aria-expanded={avance} className="flex items-center gap-2 text-sm font-semibold">
          <ChevronDown className={`size-4 transition ${avance ? "rotate-180" : ""}`} aria-hidden /> Plus de réglages
        </button>
        {avance ? (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Choix titre="Calcul" valeur={qualite} changer={setQualite} options={[["rapide", "Rapide"], ["haute", "Mouvement fort (bien plus long)"]]} />
            <Choix titre="Vérifier la vidéo" valeur={verifier} changer={setVerifier} options={[["oui", "Oui, refaire ce qui est raté"], ["non", "Non (un peu plus rapide)"]]} />
            <div className={`flex items-end gap-1 ${technique ? "" : "hidden"}`}>
              <div className="min-w-0 flex-1">
                <Nombre titre="Seed" vide="au hasard" valeur={seed} changer={(v) => setSeed(v.replace(".", ""))} />
              </div>
              <button type="button" className="bouton-discret px-3" title="Autre seed" aria-label="Autre seed" onClick={() => setSeed(String(Math.floor(Math.random() * 2_000_000_000)))}>
                <Dices className="size-5" aria-hidden />
              </button>
            </div>
            <label className="col-span-2">
              <span className="etiquette">À éviter</span>
              <textarea rows={2} className="champ resize-y text-sm" placeholder={NEGATIF_COMBAT} value={negatif} onChange={(e) => setNegatif(e.target.value)} />
              <span className="text-xs text-sourdine">Le studio en tient compte en écrivant l&apos;action.</span>
            </label>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-ligne pt-3">
        <span className="mr-auto text-xs text-sourdine">{manque ?? `${plans.length > 1 ? `${plans.length} calculs qui s'enchaînent, ` : ""}${dureeFinale(plans).toFixed(1)} s de vidéo.`}</span>
        <ViderFormulaire brouillon={brouillon} inactif={Boolean(etape)} />
        <button type="button" className="bouton-creer" disabled={Boolean(manque || etape)} onClick={creer}>
          {etape ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {etape ?? "Créer la vidéo"}
        </button>
      </div>
      {erreur ? <p className="message-erreur">{erreur}</p> : null}
    </div>
  );
}

function Personnages({ bibliotheque, choisis, changer }: { bibliotheque: Bibliotheque; choisis: string[]; changer: (l: string[]) => void }) {
  if (!bibliotheque.personnages.length) return <p className="text-sm text-sourdine">Ajoutez des personnages dans l&apos;onglet « Bibliothèque » pour les mettre dans la scène.</p>;
  return (
    <div>
      <span className="etiquette">Personnages (3 au plus)</span>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {bibliotheque.personnages.map((p) => {
          const rang = choisis.indexOf(p.id);
          return (
            <button key={p.id} type="button" aria-pressed={rang >= 0} disabled={rang < 0 && choisis.length >= 3} onClick={() => changer(rang >= 0 ? choisis.filter((x) => x !== p.id) : [...choisis, p.id])} className={`relative w-20 shrink-0 overflow-hidden rounded-xl border-2 text-left transition disabled:opacity-40 ${rang >= 0 ? "border-accent" : "border-transparent"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.url ? <img src={p.url} alt="" className="aspect-[3/4] w-full object-cover" /> : null}
              <span className="block truncate px-1 py-0.5 text-xs">{p.nom}</span>
              {rang >= 0 ? <span className="absolute top-1 right-1 rounded-full bg-accent px-1.5 text-xs font-bold text-surface">{rang + 1}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Les mouvements que le studio connaît : un clic l'écrit dans la demande, ou dans la dernière séquence touchée
function BibliothequeMouvements({ inserer }: { inserer: (t: string) => void }) {
  const [ouverte, setOuverte] = useState(false);
  const [famille, setFamille] = useState<Famille>("pied");
  const [cherche, setCherche] = useState("");
  const q = cherche.trim().toLowerCase();
  const liste = MOUVEMENTS.filter((m) => (q ? m.noms.some((n) => n.includes(q)) : m.famille === famille));
  return (
    <div>
      <button type="button" onClick={() => setOuverte(!ouverte)} aria-expanded={ouverte} className="flex items-center gap-2 text-sm font-semibold">
        <ChevronDown className={`size-4 transition ${ouverte ? "rotate-180" : ""}`} aria-hidden /> Bibliothèque de mouvements ({MOUVEMENTS.length})
      </button>
      {ouverte ? (
        <div className="mt-2 flex flex-col gap-2 rounded-xl border border-ligne p-2">
          <label className="relative">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-sourdine" aria-hidden />
            <input className="champ" style={{ paddingLeft: "2.25rem" }} placeholder="Chercher : daka, mawashi, uppercut…" aria-label="Chercher un mouvement" value={cherche} onChange={(e) => setCherche(e.target.value)} />
          </label>
          {q ? null : (
            <div className="flex gap-1 overflow-x-auto">
              {(Object.keys(FAMILLES) as Famille[]).map((f) => (
                <button key={f} type="button" aria-pressed={famille === f} onClick={() => setFamille(f)} className={`shrink-0 rounded-lg px-2 py-1 text-xs ${famille === f ? "bg-surface-2 font-semibold" : "text-encre/70"}`}>
                  {FAMILLES[f]}
                </button>
              ))}
            </div>
          )}
          <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
            {liste.map((m) => (
              <button key={m.nom} type="button" title={m.geste} onClick={() => inserer(m.nom)} className="rounded-full border border-ligne px-2.5 py-1 text-xs hover:border-accent">
                {m.nom}
              </button>
            ))}
            {liste.length ? null : <span className="text-sm text-sourdine">Aucun mouvement de ce nom.</span>}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Demande dite dans un fichier audio : écrite par le PC, à relire avant de lancer
function Dictee({ ecrire, dire }: { ecrire: (t: string) => void; dire: (e: string | null) => void }) {
  const entree = useRef<HTMLInputElement>(null);
  const [langue, setLangue] = useState("mg");
  const [occupe, setOccupe] = useState(false);
  const vivant = useRef(true);
  useEffect(() => {
    vivant.current = true;
    return () => void (vivant.current = false);
  }, []);
  async function prendre(f: File | undefined) {
    if (!f) return;
    dire(null);
    setOccupe(true);
    try {
      const b = await ouvrirBibliotheque();
      if ("erreur" in b) throw new Error(b.erreur);
      const chemin = await envoyerVoix(b.id, f);
      const l = await ecouterDemande(chemin, langue);
      if ("erreur" in l) throw new Error(l.erreur);
      while (vivant.current) {
        await new Promise((r) => setTimeout(r, 4000));
        const r = await lireDemande(l.job!, chemin).catch(() => ({ enCours: true as const }));
        if ("erreur" in r) throw new Error(r.erreur);
        if ("texte" in r) {
          ecrire(r.texte);
          break;
        }
      }
    } catch (x) {
      dire(x instanceof Error ? x.message : "Enregistrement illisible.");
    }
    setOccupe(false);
  }
  return (
    <div className="flex items-center gap-1">
      <select className="champ w-32! shrink-0 py-1! text-xs!" aria-label="Langue de l'enregistrement" value={langue} onChange={(e) => setLangue(e.target.value)}>
        <option value="mg">Malagasy</option>
        <option value="fr">Français</option>
        <option value="en">English</option>
      </select>
      <button type="button" className="bouton-discret shrink-0 px-2 py-1 text-xs whitespace-nowrap" disabled={occupe} title="Le PC écrit ce que dit l'enregistrement. Relisez le texte, surtout en malgache." onClick={() => entree.current?.click()}>
        {occupe ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Mic className="size-4" aria-hidden />} {occupe ? "Écoute…" : "Fichier audio"}
      </button>
      <input
        ref={entree}
        type="file"
        hidden
        accept="audio/*,.mp3,.wav,.m4a"
        onChange={(e) => {
          prendre(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
