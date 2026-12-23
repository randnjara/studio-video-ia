"use client";

import { Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

// Zone de dépôt d'un fichier (glisser-déposer ou clic), avec son aperçu : image, vidéo ou son
export function Depot({ genre, titre, aide, fichier, choisir, inactif }: { genre: "image" | "video" | "audio"; titre: string; aide: string; fichier: File | null; choisir: (f: File | null) => void; inactif?: boolean }) {
  const entree = useRef<HTMLInputElement>(null);
  const [dessus, setDessus] = useState(false);
  const [refus, setRefus] = useState(false);
  const url = useMemo(() => (fichier ? URL.createObjectURL(fichier) : null), [fichier]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const prendre = (f: File | undefined) => {
    if (!f) return;
    // Certains M4A arrivent sans type, ou annoncés comme vidéo
    const bon = f.type.startsWith(`${genre}/`) || (genre === "audio" && /\.(mp3|wav|m4a|aac|ogg|webm)$/i.test(f.name));
    setRefus(!bon);
    if (bon) choisir(f);
  };
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${inactif ? "pointer-events-none opacity-40" : ""}`} aria-disabled={inactif}>
      <span className="etiquette mb-0">{titre}</span>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDessus(true);
        }}
        onDragLeave={() => setDessus(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDessus(false);
          prendre(e.dataTransfer.files[0]);
        }}
        className={`relative flex flex-col items-center justify-center overflow-hidden rounded-xl border bg-surface-2/50 transition ${genre === "audio" ? "min-h-20" : "h-44"} ${dessus ? "border-accent ring-2 ring-accent/25" : url ? "border-accent/60" : "border-dashed border-ligne"}`}
      >
        {url && genre === "audio" ? (
          <div className="flex w-full flex-col gap-1 p-3 pr-10">
            <span className="truncate text-sm">{fichier!.name}</span>
            <audio controls src={url} className="w-full" />
          </div>
        ) : url && genre === "video" ? (
          <video src={url} controls muted playsInline className="size-full object-contain" />
        ) : (
          <button type="button" disabled={inactif} onClick={() => entree.current?.click()} className="flex size-full flex-col items-center justify-center gap-1 p-3 text-center text-sm text-sourdine transition hover:text-encre">
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={titre} className="absolute inset-0 size-full object-contain" />
            ) : (
              <>
                <Upload className="size-5" aria-hidden />
                <span>{aide}</span>
              </>
            )}
          </button>
        )}
        {url ? (
          <button type="button" onClick={() => choisir(null)} className="absolute top-2 right-2 rounded-full bg-surface p-1 shadow" title="Retirer" aria-label={`Retirer : ${titre}`}>
            <X className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>
      {refus ? <span className="text-xs text-alerte">Ce fichier n&apos;a pas le bon type.</span> : null}
      <input
        ref={entree}
        type="file"
        hidden
        accept={genre === "audio" ? "audio/*,.mp3,.wav,.m4a" : `${genre}/*`}
        onChange={(e) => {
          prendre(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
