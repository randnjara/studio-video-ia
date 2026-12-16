"use client";

import { Mic, Square, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { createClient } from "@/lib/supabase/client";
import { creerProjetRapide } from "../rapide/actions";
import { lancerLipsync } from "./actions";

export type VoixLipsync = { id: string; nom: string; langue: string; genre: string };

const AUDIO_MAX_MO = 200;
type Mode = "texte" | "audio" | "micro";

// Image de départ d'une vidéo : son image à 0,1 s (le moteur part d'une image ; la bouche et les gestes sont refaits)
async function imageDeLaVideo(f: File): Promise<File> {
  const url = URL.createObjectURL(f);
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.src = url;
    await new Promise<void>((ok, ko) => {
      v.onloadeddata = () => ok();
      v.onerror = () => ko(new Error("Vidéo illisible par le navigateur."));
    });
    v.currentTime = Math.min(0.1, (v.duration || 1) / 2);
    await new Promise<void>((ok) => (v.onseeked = () => ok()));
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.95));
    if (!blob) throw new Error("Image de la vidéo impossible à extraire.");
    return new File([blob], "image-video.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Durée exacte d'un audio (les enregistrements du micro n'annoncent pas leur durée au lecteur)
async function dureeAudio(f: Blob): Promise<number> {
  const ctx = new AudioContext();
  try {
    return (await ctx.decodeAudioData(await f.arrayBuffer())).duration;
  } finally {
    void ctx.close();
  }
}

export function FormulaireLipsync({ voix }: { voix: VoixLipsync[] }) {
  const router = useRouter();
  const [media, setMedia] = useState<File | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("texte");
  const [texte, setTexte] = useState("");
  const [voixId, setVoixId] = useState(voix[0]?.id ?? "");
  const [audio, setAudio] = useState<File | null>(null);
  const [ecoute, setEcoute] = useState<string | null>(null);
  const [enregistre, setEnregistre] = useState(false);
  const [gestes, setGestes] = useState("");
  const [format, setFormat] = useState("9:16");
  const [accord, setAccord] = useState(false);
  const [dureeVoix, setDureeVoix] = useState<number | null>(null);
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const entree = useRef<HTMLInputElement>(null);
  const entreeAudio = useRef<HTMLInputElement>(null);
  const micro = useRef<MediaRecorder | null>(null);

  function choisirMedia(f: File | null | undefined) {
    if (!f || !(f.type.startsWith("image/") || f.type.startsWith("video/"))) return;
    if (f.size > 500 * 1024 * 1024) return setErreur("Fichier trop lourd (500 Mo au plus).");
    if (apercu) URL.revokeObjectURL(apercu);
    setMedia(f);
    setApercu(URL.createObjectURL(f));
    setErreur(null);
    // Format de la vidéo d'après l'image : portrait, paysage ou carré
    const lire = (l: number, h: number) => setFormat(Math.abs(l - h) < l * 0.1 ? "1:1" : h > l ? "9:16" : "16:9");
    if (f.type.startsWith("image/")) {
      const i = new Image();
      i.onload = () => lire(i.naturalWidth, i.naturalHeight);
      i.src = URL.createObjectURL(f);
    } else {
      const v = document.createElement("video");
      v.onloadedmetadata = () => lire(v.videoWidth, v.videoHeight);
      v.src = URL.createObjectURL(f);
    }
  }

  function choisirAudio(f: File | null) {
    if (ecoute) URL.revokeObjectURL(ecoute);
    setAudio(f);
    setEcoute(f ? URL.createObjectURL(f) : null);
    setDureeVoix(null);
    if (f) dureeAudio(f).then(setDureeVoix, () => setDureeVoix(null));
  }

  async function demarrerMicro() {
    setErreur(null);
    try {
      const flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const morceaux: Blob[] = [];
      const rec = new MediaRecorder(flux);
      rec.ondataavailable = (e) => morceaux.push(e.data);
      rec.onstop = () => {
        flux.getTracks().forEach((t) => t.stop());
        const type = rec.mimeType.split(";")[0] || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        choisirAudio(new File(morceaux, `micro.${ext}`, { type }));
        setEnregistre(false);
      };
      rec.start();
      micro.current = rec;
      setEnregistre(true);
    } catch {
      setErreur("Le micro n'est pas accessible : autorisez-le dans le navigateur, ou importez un fichier.");
    }
  }

  const voixPrete = mode === "texte" ? Boolean(texte.trim() && voixId) : Boolean(audio);
  const pret = Boolean(media && voixPrete && accord && !etape && !enregistre);

  async function creer() {
    if (!pret || !media) return;
    setErreur(null);
    try {
      let duree = 0;
      if (mode !== "texte" && audio) {
        if (audio.size > AUDIO_MAX_MO * 1024 * 1024) throw new Error(`Audio trop lourd (${AUDIO_MAX_MO} Mo au plus).`);
        duree = await dureeAudio(audio).catch(() => {
          throw new Error("Audio illisible : essayez un fichier MP3 ou WAV.");
        });
        setDureeVoix(duree);
      }
      setEtape("Création…");
      const titre = `Lip-sync · ${(mode === "texte" ? texte : audio?.name ?? "voix").trim().split(/\s+/).slice(0, 6).join(" ")}`;
      const projet = await creerProjetRapide(titre, format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      setEtape("Envoi de l'image…");
      const photo = await envoyerPhoto(projet.id, media.type.startsWith("video/") ? await imageDeLaVideo(media) : media);
      let voixChoisie: Parameters<typeof lancerLipsync>[1]["voix"];
      if (mode === "texte") voixChoisie = { mode: "texte", texte, voixId };
      else {
        setEtape("Envoi de la voix…");
        const ext = (audio!.name.split(".").pop() || "mp3").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp3";
        const chemin = `${projet.id}/voix/${crypto.randomUUID()}.${ext}`;
        const { error } = await createClient().storage.from("medias").upload(chemin, audio!, { contentType: audio!.type || "audio/mpeg" });
        if (error) throw new Error(`Envoi de la voix impossible : ${error.message}`);
        voixChoisie = { mode: "audio", chemin, duree, nom: audio!.name };
      }
      setEtape("Lancement de la vidéo…");
      const r = await lancerLipsync(projet.id, { photo, gestes, voix: voixChoisie });
      if ("erreur" in r) throw new Error(r.erreur);
      // Pas d'étapes de projet : on reste ici, la vidéo apparaît dans « Vos vidéos lip-sync » quand elle est finie
      setEtape(null);
      setTexte("");
      setGestes("");
      choisirAudio(null);
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
      setEtape(null);
    }
  }

  const onglet = (m: Mode, libelle: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      className={`flex-1 rounded-xl px-3 py-2 font-medium transition ${mode === m ? "degrade" : "text-encre/80 hover:bg-surface-2"}`}
    >
      {libelle}
    </button>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="carte flex flex-col gap-4 p-4">
        <button
          type="button"
          onClick={() => entree.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            choisirMedia(e.dataTransfer.files[0]);
          }}
          className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-ligne bg-surface-2/30 p-4 text-center transition hover:border-accent"
        >
          <Upload className="size-7" aria-hidden />
          <span className="font-semibold">{media ? media.name : "1. Photo ou vidéo de la personne"}</span>
          <span className="text-sm text-sourdine">JPG, PNG, WebP, MP4, MOV, WebM</span>
        </button>
        <input ref={entree} type="file" accept="image/*,video/*" hidden onChange={(e) => choisirMedia(e.target.files?.[0])} />

        <div className="flex flex-col gap-2">
          <span className="font-semibold">2. La voix</span>
          <div className="flex gap-1 rounded-2xl bg-surface-2/50 p-1">
            {onglet("texte", "Texte")}
            {onglet("audio", "Fichier audio")}
            {onglet("micro", "Micro")}
          </div>
          {mode === "texte" ? (
            <>
              <textarea
                className="champ min-h-24 resize-y rounded-xl"
                placeholder="Ce que la personne dit…"
                maxLength={600}
                value={texte}
                onChange={(e) => setTexte(e.target.value)}
              />
              <select className="champ rounded-xl" value={voixId} onChange={(e) => setVoixId(e.target.value)}>
                {voix.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nom} · {v.langue} · {v.genre}
                  </option>
                ))}
              </select>
            </>
          ) : mode === "audio" ? (
            <>
              <button type="button" className="bouton-discret" onClick={() => entreeAudio.current?.click()}>
                <Upload className="size-4" aria-hidden /> {audio ? audio.name : "Choisir un audio (MP3, WAV, M4A, WebM)"}
              </button>
              <input ref={entreeAudio} type="file" accept="audio/*" hidden onChange={(e) => choisirAudio(e.target.files?.[0] ?? null)} />
            </>
          ) : (
            <button
              type="button"
              className={enregistre ? "bouton-danger" : "bouton-discret"}
              onClick={() => (enregistre ? micro.current?.stop() : demarrerMicro())}
            >
              {enregistre ? <Square className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
              {enregistre ? "Arrêter l'enregistrement" : audio ? "Recommencer l'enregistrement" : "Enregistrer au micro"}
            </button>
          )}
          {mode !== "texte" && ecoute ? <audio controls src={ecoute} className="w-full" /> : null}
          {mode !== "texte" && dureeVoix ? (
            <p className="text-sm text-sourdine">
              La vidéo durera toute la voix : {Math.floor(dureeVoix / 60) ? `${Math.floor(dureeVoix / 60)} min ` : ""}
              {Math.round(dureeVoix % 60)} s. Calcul sur le PC : environ {Math.max(2, Math.round(dureeVoix * 0.9))} min.
            </p>
          ) : mode === "texte" ? (
            <p className="text-sm text-sourdine">La vidéo durera exactement le temps de la voix.</p>
          ) : null}
        </div>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">3. Gestes (facultatif)</span>
          <textarea
            className="champ min-h-20 resize-y rounded-xl"
            placeholder="Ex. : elle montre la casserole de la main droite, puis sourit. Laissez vide : gestes naturels choisis par le moteur."
            maxLength={1000}
            value={gestes}
            onChange={(e) => setGestes(e.target.value)}
          />
        </label>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
          La personne de la photo et la voix sont d&apos;accord pour cette vidéo.
        </label>
        {erreur ? <p className="message-erreur">{erreur}</p> : null}
        <button type="button" disabled={!pret} onClick={creer} className="bouton degrade rounded-full py-3 text-lg disabled:opacity-40">
          {etape ?? "Créer la vidéo qui parle →"}
        </button>
      </div>

      <div className="carte flex min-h-80 items-center justify-center overflow-hidden p-2">
        {apercu && media?.type.startsWith("video/") ? (
          <video src={apercu} controls muted className="max-h-[70vh] rounded-2xl" />
        ) : apercu ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={apercu} alt="Personne qui va parler" className="max-h-[70vh] rounded-2xl object-contain" />
        ) : (
          <p className="text-sourdine">Aperçu de la personne</p>
        )}
      </div>
    </div>
  );
}
