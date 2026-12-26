"use client";

import { Camera, Expand, Images, Maximize, Pause, Play, Proportions, Settings, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { horloge } from "./onde";

export type VideoFaite = { id: string; titre: string; url: string; version: string };

const VITESSES = [0.5, 1, 1.5, 2];

// Lecteur : une vidéo finie, sinon la vidéo importée, sinon l'image de départ (avec la voix choisie, si elle est là)
export function Apercu({
  media, videos, vue, voir, image, source, voix, temps, changerTemps, format,
}: {
  media: RefObject<HTMLMediaElement | null>;
  videos: VideoFaite[];
  vue: string | null;
  voir: (id: string) => void;
  image: string | null;
  source: File | null;
  voix: File | null;
  temps: number;
  changerTemps: (t: number) => void;
  format: React.ReactNode;
}) {
  const cadre = useRef<HTMLDivElement>(null);
  const place = videos.findIndex((v) => v.id === vue);
  const faite = videos[place];
  // Le lien signé change à chaque actualisation : on garde le premier, sinon la lecture repartirait de zéro
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const urlFaite = useMemo(() => faite?.url ?? null, [faite?.version]);
  const urlSource = useMemo(() => (source ? URL.createObjectURL(source) : null), [source]);
  const urlVoix = useMemo(() => (voix ? URL.createObjectURL(voix) : null), [voix]);
  useEffect(() => () => void (urlSource && URL.revokeObjectURL(urlSource)), [urlSource]);
  useEffect(() => () => void (urlVoix && URL.revokeObjectURL(urlVoix)), [urlVoix]);
  const video = urlFaite ?? urlSource;
  const son = video ? null : urlVoix;
  const lecture = video ?? son;

  // Lecture simple si le navigateur refuse celle qui permet d'enregistrer une image. « apercu=1 » : adresse à part de
  // celle des vignettes, sinon le navigateur réutilise leur copie, sans l'autorisation nécessaire.
  const [direct, setDirect] = useState(false);
  const [joue, setJoue] = useState(false);
  const [duree, setDuree] = useState(0);
  const [muet, setMuet] = useState(false);
  const [volume, setVolume] = useState(1);
  const [remplir, setRemplir] = useState(false);
  const [reglages, setReglages] = useState(false);
  const [vitesse, setVitesse] = useState(1);
  const [boucle, setBoucle] = useState(false);

  useEffect(() => {
    setJoue(false);
    // La page peut arriver avec la vidéo déjà lue par le navigateur : sa durée est alors connue tout de suite
    const d = media.current?.duration;
    setDuree(d && Number.isFinite(d) ? d : 0);
    changerTemps(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lecture]);
  useEffect(() => {
    const m = media.current;
    if (!m) return;
    m.playbackRate = vitesse;
    m.volume = volume;
  }, [media, vitesse, volume, lecture]);

  const jouer = () => {
    const m = media.current;
    if (!m) return;
    if (m.paused) void m.play().catch(() => {});
    else m.pause();
  };
  const aller = (t: number) => {
    if (media.current) media.current.currentTime = t;
    changerTemps(t);
  };
  function capturer() {
    const v = media.current;
    if (!(v instanceof HTMLVideoElement) || !v.videoWidth) return;
    const c = document.createElement("canvas");
    [c.width, c.height] = [v.videoWidth, v.videoHeight];
    try {
      c.getContext("2d")!.drawImage(v, 0, 0);
      c.toBlob((b) => {
        if (!b) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(b);
        a.download = `image-${temps.toFixed(2)}s.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }, "image/png");
    } catch {
      alert("Cette image n'a pas pu être enregistrée.");
    }
  }
  const pleinEcran = () => (document.fullscreenElement ? document.exitFullscreen() : cadre.current?.requestFullscreen?.()) as unknown;
  const commun = {
    muted: muet,
    loop: boucle,
    onPlay: () => setJoue(true),
    onPause: () => setJoue(false),
    onTimeUpdate: (e: React.SyntheticEvent<HTMLMediaElement>) => changerTemps(e.currentTarget.currentTime),
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      e.currentTarget.playbackRate = vitesse;
      e.currentTarget.volume = volume;
      setDuree(e.currentTarget.duration);
    },
  };
  const B = "rounded-md p-1 text-encre transition hover:text-accent disabled:opacity-35";
  return (
    <section className="panneau @container flex min-w-0 flex-col p-1.5" aria-label="Aperçu">
      <div className="flex flex-wrap items-center gap-2 px-1.5 pt-0.5 pb-1.5">
        <span className="tuile" aria-hidden>
          <Images className="size-[18px]" />
        </span>
        <h2 className="mr-auto text-2xl">Aperçu</h2>
        {format}
        <button type="button" className="bouton-discret p-1.5!" aria-pressed={remplir} title={remplir ? "Voir l'image entière" : "Remplir le cadre"} aria-label={remplir ? "Voir l'image entière" : "Remplir le cadre"} onClick={() => setRemplir(!remplir)}>
          <Proportions className="size-[18px]" aria-hidden />
        </button>
        <button type="button" className="bouton-discret p-1.5!" title="Plein écran" aria-label="Plein écran" onClick={pleinEcran}>
          <Expand className="size-[18px]" aria-hidden />
        </button>
      </div>
      <div ref={cadre} className="flex min-h-0 flex-1 flex-col bg-[#06031f]">
        <div className="scene relative min-h-80 flex-1 overflow-hidden">
          {video ? (
            <video
              key={`${video}${direct}`}
              onError={() => setDirect(true)}
              ref={media as RefObject<HTMLVideoElement>}
              src={urlFaite && !direct ? `${urlFaite}${urlFaite.includes("?") ? "&" : "?"}apercu=1` : video}
              crossOrigin={urlFaite && !direct ? "anonymous" : undefined}
              playsInline
              preload="metadata"
              onClick={jouer}
              className={`absolute inset-0 size-full ${remplir ? "object-cover" : "object-contain"}`}
              {...commun}
            />
          ) : image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="Image de départ" className={`absolute inset-0 size-full ${remplir ? "object-cover" : "object-contain"}`} />
          ) : (
            <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/80">Votre image, puis votre vidéo, s&apos;affichent ici.</p>
          )}
          {son ? <audio key={son} ref={media as RefObject<HTMLAudioElement>} src={son} {...commun} /> : null}
        </div>
        <div data-theme="dark" className="relative flex flex-wrap items-center justify-between gap-1.5 border-t border-ligne px-2 py-1 text-encre @md:flex-nowrap @md:gap-2.5">
          <button type="button" className={B} disabled={place < 0 || place >= videos.length - 1} title="Vidéo précédente" aria-label="Vidéo précédente" onClick={() => voir(videos[place + 1].id)}>
            <SkipBack className="size-5 fill-current" aria-hidden />
          </button>
          <button type="button" className="degrade flex size-10 shrink-0 items-center justify-center rounded-full border border-[#e58bff] shadow-[0_0_16px_rgb(190_60_255/0.6)] disabled:opacity-40" disabled={!lecture} title={joue ? "Pause" : "Lire"} aria-label={joue ? "Pause" : "Lire"} onClick={jouer}>
            {joue ? <Pause className="size-5 fill-current" aria-hidden /> : <Play className="size-5 fill-current" aria-hidden />}
          </button>
          <button type="button" className={B} disabled={place <= 0} title="Vidéo suivante" aria-label="Vidéo suivante" onClick={() => voir(videos[place - 1].id)}>
            <SkipForward className="size-5 fill-current" aria-hidden />
          </button>
          <button type="button" className={B} title={muet ? "Remettre le son" : "Couper le son"} aria-label={muet ? "Remettre le son" : "Couper le son"} onClick={() => setMuet(!muet)}>
            {muet ? <VolumeX className="size-5" aria-hidden /> : <Volume2 className="size-5" aria-hidden />}
          </button>
          <span className="shrink-0 text-sm tabular-nums">
            {horloge(temps)} / {horloge(duree)}
          </span>
          <input type="range" min={0} max={duree || 1} step={0.01} value={Math.min(temps, duree || 1)} disabled={!lecture} aria-label="Position dans la lecture" className="order-first min-w-0 basis-full @md:order-none @md:flex-1 @md:basis-0" onChange={(e) => aller(Number(e.target.value))} />
          <button type="button" className={B} disabled={!video} title="Enregistrer l'image affichée" aria-label="Enregistrer l'image affichée" onClick={capturer}>
            <Camera className="size-5" aria-hidden />
          </button>
          <button type="button" className={B} aria-expanded={reglages} title="Réglages de lecture" aria-label="Réglages de lecture" onClick={() => setReglages(!reglages)}>
            <Settings className="size-5" aria-hidden />
          </button>
          <button type="button" className={B} title="Plein écran" aria-label="Plein écran" onClick={pleinEcran}>
            <Maximize className="size-5" aria-hidden />
          </button>
          {reglages ? (
            <div className="absolute right-2 bottom-full z-10 mb-2 flex flex-col gap-2 rounded-xl border border-ligne bg-surface p-3 text-sm shadow-xl">
              <div className="flex items-center gap-1">
                <span className="mr-2">Vitesse de lecture</span>
                {VITESSES.map((v) => (
                  <button key={v} type="button" aria-pressed={vitesse === v} className={`rounded-md px-2 py-0.5 ${vitesse === v ? "degrade" : "bg-surface-2"}`} onClick={() => setVitesse(v)}>
                    ×{v}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2">
                Volume <input type="range" min={0} max={1} step={0.05} value={volume} className="min-w-0 flex-1" onChange={(e) => setVolume(Number(e.target.value))} />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={boucle} onChange={(e) => setBoucle(e.target.checked)} /> Lire en boucle
              </label>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
