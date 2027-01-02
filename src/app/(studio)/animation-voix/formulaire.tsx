"use client";

import { AudioLines, ChevronDown, Dices, FileVideo, Film, Images, Layers, Loader2, Lock, type LucideIcon, Mic, Monitor, Music, PencilLine, Proportions, Settings, Sparkles, Timer, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Reglage } from "@/components/reglage";
import { ViderFormulaire } from "@/components/vider-formulaire";
import { useBrouillon } from "@/lib/brouillon";
import { CADENCES, NEGATIF_ANIMATION, PREFIXE_ANIMATION, RESOLUTIONS, decouper, dureeSansVoix, lireReglages } from "@/lib/animation-types";
import { envoyerVoix, lireDureeVoix } from "@/lib/envoi-audio";
import { dureeVideo, envoyerParMorceaux } from "@/lib/envoi-gros-fichier";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { photoEntiere } from "@/lib/photo-entiere";
import { avecReprise } from "@/lib/renvoi-site";
import { creerProjetRapide } from "../rapide/actions";
import { lancerAnimation } from "./actions";
import { Apercu, type VideoFaite } from "./apercu";
import { DecoupeVoix, type Morceau } from "./decoupe-voix";
import { Depot } from "./depot";
import type { ResultatAnimation } from "./resultats";
import { type Cle, ImagesCles, Timeline, nombre, useMouvements } from "./timeline";
import { useTechnique } from "@/components/technique";

const extension = (f: File) => (f.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
const graine = () => String(Math.floor(Math.random() * 2_000_000_000));

// « suite » : la vidéo à continuer ; elle remplace l'image de départ
// « vue » : la vidéo finie montrée dans l'aperçu (null : l'image ou la vidéo qu'on prépare)
export function FormulaireAnimation({ suite, quitterSuite, videos, vue, voir }: { suite: ResultatAnimation | null; quitterSuite: () => void; videos: VideoFaite[]; vue: string | null; voir: (id: string | null) => void }) {
  const router = useRouter();
  const [mode, setMode] = useState<"animer" | "bouche">("animer");
  const [photo, setPhoto] = useState<File | null>(null);
  const [fin, setFin] = useState<File | null>(null);
  const [gestes, setGestes] = useState<File | null>(null);
  const [capture, setCapture] = useState<File | null>(null);
  const [source, setSource] = useState<File | null>(null);
  const [voix, setVoix] = useState<File | null>(null);
  const [musique, setMusique] = useState<File | null>(null);
  const [volumeMusique, setVolumeMusique] = useState("normal");
  const [dureeVoix, setDureeVoix] = useState<number | null>(null);
  // Longue voix découpée : « voix » est alors le morceau choisi dans « voixEntiere »
  const [voixEntiere, setVoixEntiere] = useState<File | null>(null);
  const [morceau, setMorceau] = useState<Morceau | null>(null);
  const [morceauxFaits, setMorceauxFaits] = useState<Morceau[]>([]);
  const [prompt, setPrompt] = useState("");
  const [clesPosees, setCles] = useState<Cle[]>([]);
  // Images clés = scènes différentes : chacune a sa durée, et l'image finale est la dernière scène
  const [scenesVoulues, setScenes] = useState(true);
  const [dDepart, setDDepart] = useState("2.5");
  const [dFinale, setDFinale] = useState("1");
  const mouvements = useMouvements();
  const { actions } = mouvements;
  const [temps, setTemps] = useState(0);
  const [verrouVoix, setVerrouVoix] = useState(false);
  const media = useRef<HTMLMediaElement>(null);
  const urlPhoto = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => void (urlPhoto && URL.revokeObjectURL(urlPhoto)), [urlPhoto]);
  const [negatif, setNegatif] = useState("");
  const [moteur, setMoteur] = useState<"latentsync" | "aucun">("latentsync");
  const [commeVoix, setCommeVoix] = useState(true);
  const [duree, setDuree] = useState("5");
  const [resolution, setResolution] = useState<string>("1080p");
  const [format, setFormat] = useState("9:16");
  // « Photo entière » : rien n'est coupé, les bords manquants sont remplis par un décor flou
  const [cadrage, setCadrage] = useState("entiere");
  const [urlCadree, setUrlCadree] = useState<string | null>(null);
  const [formatSource, setFormatSource] = useState("origine");
  const [fps, setFps] = useState("30");
  const technique = useTechnique();
  const [avance, setAvance] = useState(false);
  const [mouvement, setMouvement] = useState("rapide");
  const [verifier, setVerifier] = useState("oui");
  const [fond, setFond] = useState("libre");
  const [captureMode, setCaptureMode] = useState("auto");
  const [seed, setSeed] = useState("");
  const [etapes, setEtapes] = useState("");
  const [guidage, setGuidage] = useState("");
  const [etapesBouche, setEtapesBouche] = useState("");
  const [guidageBouche, setGuidageBouche] = useState("");
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const brouillon = useBrouillon("animation-voix", {
    mode: [mode, setMode], photo: [photo, setPhoto], fin: [fin, setFin], gestes: [gestes, setGestes], capture: [capture, setCapture], captureMode: [captureMode, setCaptureMode], source: [source, setSource], voix: [voix, setVoix], musique: [musique, setMusique], volumeMusique: [volumeMusique, setVolumeMusique], dureeVoix: [dureeVoix, setDureeVoix], voixEntiere: [voixEntiere, setVoixEntiere], morceau: [morceau, setMorceau], morceauxFaits: [morceauxFaits, setMorceauxFaits], prompt: [prompt, setPrompt],
    clesPosees: [clesPosees, setCles], scenesVoulues: [scenesVoulues, setScenes], actions: [actions, mouvements.changer],
    dDepart: [dDepart, setDDepart], dFinale: [dFinale, setDFinale], negatif: [negatif, setNegatif], moteur: [moteur, setMoteur], commeVoix: [commeVoix, setCommeVoix], duree: [duree, setDuree], resolution: [resolution, setResolution], format: [format, setFormat], cadrage: [cadrage, setCadrage], formatSource: [formatSource, setFormatSource], fps: [fps, setFps], mouvement: [mouvement, setMouvement], verifier: [verifier, setVerifier], fond: [fond, setFond], seed: [seed, setSeed], etapes: [etapes, setEtapes], guidage: [guidage, setGuidage], etapesBouche: [etapesBouche, setEtapesBouche], guidageBouche: [guidageBouche, setGuidageBouche],
  });

  // L'aperçu montre la photo comme elle sera filmée
  useEffect(() => {
    if (!photo || cadrage !== "entiere") return;
    let [vif, url] = [true, ""];
    photoEntiere(photo, format).then((f) => {
      if (vif) setUrlCadree((url = URL.createObjectURL(f)));
    }, () => {});
    return () => {
      vif = false;
      if (url) URL.revokeObjectURL(url);
      setUrlCadree(null);
    };
  }, [photo, format, cadrage]);

  // Une suite garde le format et la qualité de la vidéo continuée
  const [suivie, setSuivie] = useState<string | null>(null);
  if ((suite?.id ?? null) !== suivie) {
    setSuivie(suite?.id ?? null);
    if (suite?.suite) {
      setMode("animer");
      setFormat(suite.suite.format);
      setResolution(suite.suite.resolution);
      setFps(suite.suite.fps);
    }
  }

  const animer = mode === "animer";
  const surVoix = commeVoix && Boolean(voix);
  const scenes = animer && scenesVoulues && clesPosees.length > 0;
  // La personne choisit la durée de chaque scène ; leurs moments en découlent
  const plans: Cle[] = scenes && fin ? [...clesPosees, { id: "fin", image: fin, t: "", d: dFinale }] : clesPosees;
  const durees = [dDepart, ...plans.map((c) => c.d ?? "")].map(nombre);
  const debutScene = (n: number) => Math.round(durees.slice(0, n).reduce((a, d) => a + d, 0) * 100) / 100;
  const cles: Cle[] = scenes ? plans.map((c, i) => ({ ...c, t: String(debutScene(i + 1)) })) : plans;
  const scenesMalDites = scenes && durees.some((d) => !(d >= 1));
  const finale = scenes ? null : fin;
  const ecrites = actions.filter((a) => a.texte.trim()).map((a) => ({ debut: nombre(a.debut), fin: nombre(a.fin), texte: a.texte }));
  const voulue = Number(duree.replace(",", "."));
  const secondes = surVoix ? dureeVoix : scenes ? debutScene(durees.length) || 0 : animer && voulue ? dureeSansVoix(voulue, cles.map((c) => nombre(c.t)), ecrites, Boolean(fin)) : voulue;
  // Mêmes règles que le serveur, avec des chemins provisoires : ce qui ne va pas est dit avant l'envoi
  const essai = animer
    ? lireReglages({ photo: "x/photos/0", scenes, fin: finale ? "x/photos/fin" : undefined, cles: cles.map((c, i) => ({ photo: c.image ? `x/photos/${i}` : undefined, t: nombre(c.t) })), actions: ecrites, prompt, duree: secondes }, "x")
    : null;
  const manque = scenesMalDites ? "Écrivez la durée de chaque scène : 1 seconde au moins." : typeof essai === "string" ? essai : null;
  const sequences = essai && typeof essai !== "string" ? decouper(essai) : [];
  const pret = !etape && !manque && (animer ? Boolean(photo || suite) : Boolean(source)) && Boolean(secondes && secondes >= 1);

  // Le bouton ne reste jamais bloqué sans dire pourquoi
  const raison =
    animer && !photo && !suite ? "Ajoutez l'image de départ."
    : !animer && !source ? "Ajoutez la vidéo."
    : surVoix && !dureeVoix ? "Lecture de la voix…"
    : (manque ?? (secondes && secondes >= 1 ? null : "Écrivez la durée de la vidéo : 1 seconde au moins."));

  function choisirPhoto(f: File | null) {
    setPhoto(f);
    if (!f) return;
    voir(null);
    const i = new Image();
    i.onload = () => {
      const [l, h] = [i.naturalWidth, i.naturalHeight];
      setFormat(Math.abs(l - h) < l * 0.1 ? "1:1" : h > l ? "9:16" : "16:9");
      URL.revokeObjectURL(i.src);
    };
    i.src = URL.createObjectURL(f);
  }

  function choisirVoix(f: File | null) {
    setVoix(f);
    setVoixEntiere(f);
    setMorceau(null);
    setMorceauxFaits([]);
    setDureeVoix(null);
    setErreur(null);
    if (f) lireDureeVoix(f).then(setDureeVoix, (e: Error) => setErreur(e.message));
  }

  function choisirMorceau(m: Morceau | null, f: File) {
    setMorceau(m);
    setVoix(f);
    setTemps(0);
    if (m) setDureeVoix(Math.round((m.fin - m.debut) * 1000) / 1000);
    else lireDureeVoix(f).then(setDureeVoix, (e: Error) => setErreur(e.message));
  }

  async function creer() {
    if (!pret) return;
    setErreur(null);
    try {
      setEtape("Création…");
      const nom = (animer ? prompt || ecrites[0]?.texte || "Images clés" : (source?.name ?? "")).trim().split(/\s+/).slice(0, 6).join(" ");
      const projet = await creerProjetRapide(`${PREFIXE_ANIMATION}${nom}`, format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      const video = async (f: File, libelle: string) => {
        const chemin = `${projet.id}/mouvements/${crypto.randomUUID()}.${extension(f)}`;
        await envoyerParMorceaux(chemin, f, (p) => setEtape(`${libelle} : ${p} %`));
        return chemin;
      };
      setEtape("Envoi des fichiers…");
      const poser = async (f: File) => envoyerPhoto(projet.id, cadrage === "entiere" ? await photoEntiere(f, format) : f);
      const fichiers = animer
        ? {
            ...(suite ? { suite: suite.id } : { photo: await poser(photo!) }),
            fin: finale ? await poser(finale) : undefined,
            scenes,
            gestes: gestes ? await video(gestes, "Envoi de la vidéo de gestes") : undefined,
            capture: capture ? await video(capture, "Envoi de la vidéo de l'écran") : undefined,
            captureMode,
          }
        : { source: await video(source!, "Envoi de la vidéo") };
      const imagesCles: { photo: string; t: number }[] = [];
      if (animer) for (const c of cles) imagesCles.push({ photo: await poser(c.image!), t: nombre(c.t) });
      const cheminVoix = voix ? await envoyerVoix(projet.id, voix) : undefined;
      const cheminMusique = musique ? await envoyerVoix(projet.id, musique) : undefined;
      setEtape("Lancement…");
      const r = await avecReprise(() =>
        lancerAnimation(projet.id, {
          ...fichiers, cles: imagesCles, actions: animer ? ecrites : [], voix: cheminVoix, musique: cheminMusique, volumeMusique, synchro: moteur === "latentsync", prompt, negatif, duree: secondes, resolution, format: animer ? format : formatSource, fps,
          mouvement, fond, controle: verifier === "oui", ...(technique ? { seed, etapes, guidage, etapesBouche, guidageBouche } : {}),
        }),
      );
      if ("erreur" in r) throw new Error(r.erreur);
      if (morceau) setMorceauxFaits((l) => [...l, morceau]);
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
    }
    setEtape(null);
  }

  const longueur = secondes || 5;
  const formats: [string, string][] = [...(animer ? [] : ([["origine", "Comme la vidéo"]] as [string, string][])), ["9:16", "9:16 vertical"], ["16:9", "16:9 paysage"], ["1:1", "1:1 carré"]];
  const choixFormat = { valeur: animer ? format : formatSource, changer: animer ? setFormat : setFormatSource, inactif: animer && Boolean(suite) };
  const aller = (t: number) => {
    const m = media.current;
    if (m && Number.isFinite(m.duration)) m.currentTime = Math.min(t, m.duration);
    setTemps(t);
  };
  const voixDepot = <Depot genre="audio" titre="Voix de la personne (facultatif)" aide="MP3, WAV ou M4A" fichier={voix} choisir={choisirVoix} inactif={verrouVoix} />;

  const musiqueDepot = (
    <Reglage Icone={Music}>
      <Depot genre="audio" titre="Musique de fond (facultatif)" aide="MP3, WAV ou M4A" fichier={musique} choisir={setMusique} />
      {musique ? (
        <div className="mt-1.5">
          <Choix titre="Volume de la musique" valeur={volumeMusique} changer={setVolumeMusique} options={[["doux", "Douce"], ["normal", "Normale"], ["fort", "Forte"]]} />
        </div>
      ) : (
        <p className="text-xs text-sourdine">Personne ne la chante : elle passe derrière, et plus bas pendant la voix.</p>
      )}
    </Reglage>
  );

  return (
    <div className="flex flex-col gap-3">
      <div data-theme="dark" className="flex gap-3 overflow-x-auto px-2 py-1 xl:-mt-[62px]">
        {([["animer", "Animer une image", Images], ["bouche", "Lip Sync sur une vidéo", FileVideo]] as const).map(([id, libelle, Icone]) => (
          <button key={id} type="button" onClick={() => setMode(id)} aria-pressed={mode === id} className={`onglet ${mode === id ? "onglet-actif" : ""}`}>
            <Icone className="size-5" aria-hidden /> <span>{libelle}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2 min-[90rem]:grid-cols-[minmax(0,30fr)_minmax(0,31fr)_minmax(0,21fr)]">
        <section className="panneau flex min-w-0 flex-col gap-2 p-3" aria-label="Fichiers et mouvements">
          {animer ? (
            <>
              <Reglage Icone={Images}>
                {suite ? (
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-[15px] leading-tight font-semibold">Suite de la vidéo</span>
                    <div className="flex items-stretch gap-3">
                      <span className="flex min-w-0 flex-1 items-center rounded-lg border border-accent/60 bg-surface-2/50 px-3 text-sm">
                        <span className="truncate">
                          {suite.suite?.image ? "" : "Partira toute seule dès que la vidéo d'avant sera finie · "}
                          {suite.titre} · {new Date(suite.date).toLocaleTimeString("fr-FR", { timeStyle: "short" })}
                        </span>
                      </span>
                      <div className="relative h-[54px] w-[102px] shrink-0 overflow-hidden rounded-lg border border-accent/60 bg-black/40">
                        {suite.suite?.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={suite.suite.image} alt="Fin de la vidéo à continuer" className="size-full object-cover object-top" />
                        ) : null}
                        <button type="button" onClick={quitterSuite} className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white" title="Ne plus continuer cette vidéo" aria-label="Ne plus continuer cette vidéo">
                          <X className="size-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <Depot genre="image" titre="Image de départ" aide="Glissez l'image ici, ou cliquez" fichier={photo} choisir={choisirPhoto} />
                )}
              </Reglage>
              <Reglage Icone={Images}>
                <Depot genre="image" titre="Image finale (facultatif)" aide={scenes ? "Dernière scène" : "La vidéo se termine sur cette image"} fichier={fin} choisir={setFin} />
              </Reglage>
              <Reglage Icone={FileVideo}>
                <Depot genre="video" titre="Vidéo de gestes (facultatif)" aide="Ses mouvements sont recopiés" fichier={gestes} choisir={setGestes} />
                <Depot genre="video" titre="Vidéo de l'écran (facultatif)" aide="Montrée sur le téléphone, l'ordinateur ou la télé" fichier={capture} choisir={setCapture} />
                {capture ? <Choix Icone={FileVideo} titre="L'écran avance" valeur={captureMode} changer={setCaptureMode} options={[["auto", "Automatique"], ["doigt", "Avec le doigt"], ["seul", "Tout seul"]]} /> : null}
              </Reglage>
              <Reglage Icone={Layers}>
                <ImagesCles cles={clesPosees} changer={setCles} duree={longueur} scenes={scenesVoulues} changerScenes={setScenes} depart={dDepart} changerDepart={setDDepart} finale={fin ? dFinale : null} changerFinale={setDFinale} />
              </Reglage>
              <Reglage Icone={Mic}>{voixDepot}</Reglage>
              {musiqueDepot}
              <Reglage Icone={PencilLine}>
                <label className="block">
                  <span className="text-[15px] leading-tight font-semibold">Mouvements (Prompt)</span>
                  <textarea
                    rows={2}
                    className="champ max-h-96 min-h-14 resize-y py-1.5! text-sm! leading-snug [field-sizing:content]"
                    placeholder="Ex. : elle prend la boîte bleue à droite, la montre à la caméra, puis la repose à sa place."
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                  />
                </label>
              </Reglage>
              <Reglage Icone={Layers}>
                <label className="block">
                  <span className="text-[15px] leading-tight font-semibold">À éviter</span>
                  <textarea rows={1} className={`champ resize-y py-1.5! text-sm! ${negatif ? "min-h-9 [field-sizing:content]" : "h-9 overflow-hidden"}`} placeholder={NEGATIF_ANIMATION} value={negatif} onChange={(e) => setNegatif(e.target.value)} />
                </label>
              </Reglage>
            </>
          ) : (
            <>
              <Reglage Icone={FileVideo}>
                <Depot
                  genre="video"
                  titre="Vidéo à synchroniser"
                  aide="Glissez la vidéo ici, ou cliquez : seule la bouche change"
                  fichier={source}
                  choisir={(f) => {
                    setSource(f);
                    if (!f) return;
                    voir(null);
                    dureeVideo(f).then((d) => d && setDuree(d.toFixed(1)));
                  }}
                />
              </Reglage>
              <Reglage Icone={Mic}>{voixDepot}</Reglage>
              {musiqueDepot}
            </>
          )}
        </section>

        <Apercu
          media={media}
          videos={videos}
          vue={vue}
          voir={voir}
          image={animer ? (suite ? (suite.suite?.image ?? null) : (urlCadree ?? urlPhoto)) : null}
          source={animer ? null : source}
          voix={voix}
          temps={temps}
          changerTemps={setTemps}
          format={
            <select aria-label="Format de la vidéo" className="champ w-auto! px-2! py-1! text-[15px]!" disabled={choixFormat.inactif} value={choixFormat.valeur} onChange={(e) => choixFormat.changer(e.target.value)}>
              {formats.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          }
        />

        <section className="panneau flex min-w-0 flex-col gap-2.5 p-4 lg:col-span-2 min-[90rem]:col-span-1" aria-label="Réglages de la vidéo">
          <div className="flex items-center gap-3">
            <span className="tuile" aria-hidden>
              <Settings className="size-[18px]" />
            </span>
            <h2 className="text-2xl">Lip Sync</h2>
          </div>
          <Choix Icone={AudioLines} titre="Lip Sync" sansTitre valeur={moteur} changer={(v) => setMoteur(v as typeof moteur)} options={[["latentsync", technique ? "LatentSync 1.6" : "La bouche suit la voix"], ...(animer ? ([["aucun", "La bouche ne bouge pas"]] as [string, string][]) : [])]} />
          <Reglage Icone={Timer}>
            <span className="text-[15px] leading-tight font-semibold">Durée (secondes)</span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <input className="champ w-24! py-1!" inputMode="decimal" aria-label="Durée en secondes" disabled={surVoix || scenes} value={surVoix ? (dureeVoix?.toFixed(1) ?? "…") : scenes ? (secondes ?? 0).toFixed(1) : duree} onChange={(e) => setDuree(e.target.value)} />
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" className="size-4" checked={commeVoix} onChange={(e) => setCommeVoix(e.target.checked)} /> Même durée que la voix
              </label>
            </div>
          </Reglage>
          <Choix Icone={Proportions} titre="Format" {...choixFormat} options={formats} />
          {animer ? <Choix Icone={Images} titre="Cadrage" valeur={cadrage} changer={setCadrage} options={[["entiere", "Photo entière (rien de coupé)"], ["remplir", "Remplir (bords coupés)"]]} /> : null}
          {animer ? <Choix Icone={Lock} titre="Arrière-plan" valeur={fond} changer={setFond} options={[["libre", "Vivant (il peut bouger)"], ["fixe", "Fixe, identique à la photo"]]} /> : null}
          <Choix Icone={Monitor} titre="Résolution" valeur={resolution} changer={setResolution} options={RESOLUTIONS.map((r) => [r, r])} />
          <Choix Icone={Film} titre="FPS" valeur={fps} changer={setFps} options={CADENCES.map((c) => [String(c), c === "auto" ? "Auto FPS" : `${c} FPS`])} />

          <button type="button" onClick={() => setAvance(!avance)} aria-expanded={avance} className="bouton-discret mt-1 justify-start! py-1.5!">
            <ChevronDown className={`size-5 transition ${avance ? "rotate-180" : ""}`} aria-hidden /> Plus de réglages
          </button>
          {avance ? (
            <div className="grid grid-cols-2 gap-2">
              {animer ? (
                <>
                  <Choix titre="Mouvement" valeur={mouvement} changer={setMouvement} options={[["rapide", "Normal (rapide)"], ["fort", "Fort (plus long)"]]} />
                  <Choix titre="Vérifier la vidéo" valeur={verifier} changer={setVerifier} options={[["oui", "Oui, refaire ce qui est raté"], ["non", "Non (un peu plus rapide)"]]} />
                  {technique ? <Nombre titre="Steps" vide={mouvement === "fort" ? "20" : "4"} valeur={etapes} changer={setEtapes} /> : null}
                  {technique ? <Nombre titre="Guidance Scale" vide={mouvement === "fort" ? "3.5" : "1"} valeur={guidage} changer={setGuidage} /> : null}
                </>
              ) : null}
              {technique ? (
                <>
              <div className="flex items-end gap-1">
                <div className="min-w-0 flex-1">
                  <Nombre titre="Seed" vide="au hasard" valeur={seed} changer={setSeed} />
                </div>
                <button type="button" className="bouton-discret px-2! py-1!" title="Autre seed" aria-label="Autre seed" onClick={() => setSeed(graine())}>
                  <Dices className="size-5" aria-hidden />
                </button>
              </div>
              <Nombre titre="Steps de la bouche" vide="20" valeur={etapesBouche} changer={setEtapesBouche} />
              <Nombre titre="Guidance de la bouche" vide="1.5" valeur={guidageBouche} changer={setGuidageBouche} />
                </>
              ) : null}
            </div>
          ) : null}

          <div className="mt-auto flex flex-col gap-2 pt-2">
            {raison ? <p role="status" className="rounded-lg border border-accent/60 bg-surface-2/60 px-3 py-2 text-sm font-semibold">{raison}</p> : sequences.length > 1 ? <p className="text-xs text-sourdine">{scenes ? `${cles.length + 1} scènes, ${(secondes ?? 0).toFixed(1)} s de vidéo.` : `${sequences.length} séquences qui s'enchaînent.`}</p> : null}
            {!raison && !surVoix && !scenes && secondes && secondes > voulue ? <p className="text-xs text-sourdine">La vidéo durera {secondes.toFixed(1)} s, pour aller jusqu&apos;à la dernière image clé ou au dernier mouvement.</p> : null}
            {!raison && !voix ? <p className="text-xs text-sourdine">{animer ? "Sans voix : personne ne parle." : "Sans voix : la vidéo garde son propre son."}</p> : null}
            {erreur ? <p className="message-erreur">{erreur}</p> : null}
            <button type="button" className="bouton-creer w-full" disabled={!pret} onClick={creer}>
              {etape ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Sparkles className="size-6" aria-hidden />}
              {etape ?? "Créer la vidéo"}
            </button>
            <ViderFormulaire brouillon={brouillon} inactif={Boolean(etape)} />
          </div>
        </section>
      </div>

      {animer ? (
        <Timeline mouvements={mouvements} cles={cles} duree={longueur} coupes={sequences.map((q) => q.debut)} temps={temps} aller={aller} voix={voix} vignette={suite ? (suite.suite?.image ?? null) : urlPhoto} verrouVoix={verrouVoix} changerVerrouVoix={setVerrouVoix} />
      ) : null}
      {voixEntiere ? <DecoupeVoix key={`${voixEntiere.name}-${voixEntiere.size}-${voixEntiere.lastModified}`} fichier={voixEntiere} choisi={morceau} choisir={choisirMorceau} faits={morceauxFaits} inactif={verrouVoix || Boolean(etape)} /> : null}
    </div>
  );
}

function Choix({ Icone, titre, sansTitre, valeur, changer, options, inactif }: { Icone?: LucideIcon; inactif?: boolean; titre: string; sansTitre?: boolean; valeur: string; changer: (v: string) => void; options: (readonly [string, string])[] }) {
  const choix = (
    <label className="block min-w-0">
      {sansTitre ? null : <span className="block text-[15px] leading-tight font-semibold">{titre}</span>}
      <select className="champ py-1! text-[15px]!" aria-label={titre} disabled={inactif} value={valeur} onChange={(e) => changer(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
  return Icone ? <Reglage Icone={Icone}>{choix}</Reglage> : choix;
}

function Nombre({ titre, vide, valeur, changer }: { titre: string; vide: string; valeur: string; changer: (v: string) => void }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-semibold">{titre}</span>
      <input className="champ py-1! text-[15px]!" inputMode="decimal" placeholder={vide} value={valeur} onChange={(e) => changer(e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""))} />
    </label>
  );
}
