"use client";

import { useEffect, useRef, useState } from "react";

// Forme d'onde d'une voix : son vrai volume, lu dans le navigateur
export function useOnde(fichier: File | null, points = 400) {
  const [onde, setOnde] = useState<number[] | null>(null);
  useEffect(() => {
    setOnde(null);
    if (!fichier) return;
    let actif = true;
    (async () => {
      const son = await new OfflineAudioContext(1, 1, 16_000).decodeAudioData(await fichier.arrayBuffer());
      const d = son.getChannelData(0);
      const pas = Math.max(1, Math.floor(d.length / points));
      const v = Array.from({ length: Math.min(points, d.length) }, (_, i) => {
        let m = 0;
        for (let k = i * pas; k < (i + 1) * pas; k += 4) m = Math.max(m, Math.abs(d[k] ?? 0));
        return m;
      });
      const max = Math.max(0.01, ...v);
      if (actif) setOnde(v.map((x) => x / max));
    })().catch(() => {});
    return () => {
      actif = false;
    };
  }, [fichier, points]);
  return onde;
}

export function Onde({ valeurs, couleur, className }: { valeurs: number[] | null; couleur: string; className?: string }) {
  if (!valeurs?.length) return <span className={`block border-t border-dashed border-current opacity-40 ${className ?? ""}`} />;
  return (
    <svg viewBox={`0 0 ${valeurs.length} 100`} preserveAspectRatio="none" className={className} aria-hidden>
      <path d={valeurs.map((v, i) => `M${i + 0.5} ${50 - Math.max(2, v * 46)}V${50 + Math.max(2, v * 46)}`).join("")} stroke={couleur} strokeWidth={0.62} />
    </svg>
  );
}

export const horloge = (t: number) => `${Math.floor((t || 0) / 60)}:${String(Math.floor((t || 0) % 60)).padStart(2, "0")}`;

// Petit lecteur d'une voix : écouter, onde, temps
export function LecteurVoix({ url, nom, onde }: { url: string; nom: string; onde: number[] | null }) {
  const son = useRef<HTMLAudioElement>(null);
  const [joue, setJoue] = useState(false);
  const [t, setT] = useState(0);
  const [d, setD] = useState(0);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-ligne bg-surface-2/70 px-1.5 py-1" title={nom}>
      <button type="button" className="degrade flex size-7 shrink-0 items-center justify-center rounded-full text-xs" aria-label={joue ? "Pause" : "Écouter la voix"} onClick={() => (joue ? son.current?.pause() : void son.current?.play())}>
        {joue ? "❚❚" : "▶"}
      </button>
      <Onde valeurs={onde} couleur="#a36bff" className="h-6 min-w-0 flex-1" />
      <span className="shrink-0 text-xs tabular-nums">
        {horloge(t)} / {horloge(d)}
      </span>
      <audio ref={son} src={url} onPlay={() => setJoue(true)} onPause={() => setJoue(false)} onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setD(e.currentTarget.duration)} />
    </div>
  );
}
