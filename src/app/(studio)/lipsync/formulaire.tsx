"use client";

import { ArrowUp, AudioLines, FileAudio, Loader2, Mic, Plus, Square, Type, Upload } from "lucide-react";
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

  const onglets: { id: Mode; libelle: string; Icone: typeof Mic }[] = [
    { id: "texte", libelle: "Texte", Icone: Type },
    { id: "audio", libelle: "Fichier audio", Icone: FileAudio },
    { id: "micro", libelle: "Micro", Icone: Mic },
  ];
  const video = Boolean(apercu && media?.type.startsWith("video/"));

  return (
    <div className="flex flex-col gap-3">
      <div
        className="carte flex flex-col gap-3 p-3 md:p-4"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          choisirMedia(e.dataTransfer.files[0]);
        }}
      >
        {/* Onglets : d'où vient la voix */}
        <div className="flex gap-1 overflow-x-auto border-b border-ligne pb-2">
          {onglets.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setMode(o.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                mode === o.id ? "bg-surface-2 text-encre" : "text-encre/70 hover:text-encre"
              }`}
            >
              <o.Icone className="size-4" aria-hidden /> {o.libelle}
            </button>
          ))}
        </div>
        <div className="flex gap-4">
          <div className="flex shrink-0 flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => entree.current?.click()}
              title="Photo ou vidéo de la personne"
              className={`relative flex size-20 items-center justify-center overflow-hidden rounded-xl border bg-surface-2/50 text-sourdine transition hover:border-accent hover:text-encre ${
                apercu ? "border-accent" : "border-dashed border-ligne"
              }`}
            >
              {video ? (
                <video src={apercu!} muted autoPlay loop playsInline className="size-full object-cover" />
              ) : apercu ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={apercu} alt="Personne qui va parler" className="size-full object-cover" />
              ) : (
                <Plus className="size-6" aria-hidden />
              )}
            </button>
            <span className="text-xs text-sourdine">Personne</span>
            <input ref={entree} type="file" accept="image/*,video/*" hidden onChange={(e) => choisirMedia(e.target.files?.[0])} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {mode === "texte" ? (
              <textarea
                className="min-h-24 flex-1 resize-y bg-transparent text-base outline-none placeholder:text-encre/45"
                placeholder="Ce que la personne dit…"
                aria-label="Texte dit par la personne"
                maxLength={600}
                value={texte}
                onChange={(e) => setTexte(e.target.value)}
              />
            ) : mode === "audio" ? (
              <>
                <button type="button" className="bouton-discret self-start" onClick={() => entreeAudio.current?.click()}>
                  <Upload className="size-4" aria-hidden /> {audio ? audio.name : "Choisir un audio (MP3, WAV, M4A, WebM)"}
                </button>
                <input ref={entreeAudio} type="file" accept="audio/*" hidden onChange={(e) => choisirAudio(e.target.files?.[0] ?? null)} />
              </>
            ) : (
              <button
                type="button"
                className={`self-start ${enregistre ? "bouton-danger" : "bouton-discret"}`}
                onClick={() => (enregistre ? micro.current?.stop() : demarrerMicro())}
              >
                {enregistre ? <Square className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
                {enregistre ? "Arrêter l'enregistrement" : audio ? "Recommencer l'enregistrement" : "Enregistrer au micro"}
              </button>
            )}
            {mode !== "texte" && ecoute ? <audio controls src={ecoute} className="w-full" /> : null}
            <input
              className="border-t border-ligne bg-transparent pt-2 text-sm outline-none placeholder:text-encre/45"
              placeholder="Gestes (facultatif) : ex. elle montre la casserole puis sourit. Vide : gestes naturels."
              aria-label="Gestes"
              maxLength={1000}
              value={gestes}
              onChange={(e) => setGestes(e.target.value)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-ligne pt-3 text-sm">
          <span className="degrade ml-1 flex size-5 items-center justify-center rounded-md" aria-hidden>
            <AudioLines className="size-3" />
          </span>
          <span className="font-medium text-encre/85">Studio Vidéo IA</span>
          <span className="text-ligne">|</span>
          {mode === "texte" ? (
            <select
              value={voixId}
              onChange={(e) => setVoixId(e.target.value)}
              aria-label="Voix"
              className="max-w-64 cursor-pointer appearance-none rounded-lg bg-transparent px-2 py-1 font-medium text-encre/85 outline-none hover:bg-surface-2"
            >
              {voix.map((v) => (
                <option key={v.id} value={v.id} className="bg-surface text-encre">
                  {v.nom} · {v.langue} · {v.genre}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-encre/85">
              {dureeVoix
                ? `${Math.floor(dureeVoix / 60) ? `${Math.floor(dureeVoix / 60)} min ` : ""}${Math.round(dureeVoix % 60)} s · ≈ ${Math.max(2, Math.round(dureeVoix * 0.9))} min de calcul`
                : "Durée de la voix"}
            </span>
          )}
          <span className="text-sourdine">·</span>
          <span className="text-encre/85">1080P</span>
          <span className="ml-auto flex items-center gap-3">
            {etape ? <span className="text-xs text-sourdine">{etape}</span> : null}
            <button
              type="button"
              disabled={!pret}
              onClick={creer}
              title="Créer la vidéo qui parle"
              aria-label="Créer la vidéo qui parle"
              className="degrade flex size-10 items-center justify-center rounded-full shadow-[0_6px_20px_-6px_var(--accent)] transition disabled:opacity-35 disabled:shadow-none"
            >
              {etape ? <Loader2 className="size-5 animate-spin" /> : <ArrowUp className="size-5" />}
            </button>
          </span>
        </div>
      </div>
      <label className="flex items-start gap-2 px-1 text-sm text-sourdine">
        <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
        La personne de la photo et la voix sont d&apos;accord pour cette vidéo.
      </label>
      {erreur ? <p className="message-erreur">{erreur}</p> : null}
      <p className="px-1 text-xs text-sourdine">La vidéo durera toute la voix ; sans gestes écrits, le moteur fait des gestes naturels.</p>
    </div>
  );
}
