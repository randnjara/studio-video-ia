"use client";

import { Play, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { LecteurVoix, useOnde } from "./onde";

// Zone de dépôt d'un fichier (glisser-déposer ou clic), avec son aperçu à côté : image, vidéo ou son.
// « mini » : seulement la vignette (images clés).
export function Depot({ genre, titre, aide, fichier, choisir, inactif, mini }: { genre: "image" | "video" | "audio"; titre: string; aide: string; fichier: File | null; choisir: (f: File | null) => void; inactif?: boolean; mini?: boolean }) {
  const entree = useRef<HTMLInputElement>(null);
  const [dessus, setDessus] = useState(false);
  const [refus, setRefus] = useState(false);
  const [grand, setGrand] = useState(false);
  const url = useMemo(() => (fichier ? URL.createObjectURL(fichier) : null), [fichier]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const onde = useOnde(genre === "audio" ? fichier : null, 120);
  const prendre = (f: File | undefined) => {
    if (!f) return;
    // Certains M4A arrivent sans type, ou annoncés comme vidéo
    const bon = f.type.startsWith(`${genre}/`) || (genre === "audio" && /\.(mp3|wav|m4a|aac|ogg|webm)$/i.test(f.name));
    setRefus(!bon);
    if (bon) choisir(f);
  };
  const cible = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDessus(true);
    },
    onDragLeave: () => setDessus(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDessus(false);
      prendre(e.dataTransfer.files[0]);
    },
  };
  const bord = dessus ? "border-accent ring-2 ring-accent/40" : "border-[#7a58e6]";
  const retirer = (
    <button type="button" onClick={() => choisir(null)} className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white hover:bg-alerte" title="Retirer" aria-label={`Retirer : ${titre}`}>
      <X className="size-3.5" aria-hidden />
    </button>
  );
  const vignette =
    url && genre !== "audio" ? (
      <div className={`relative h-[54px] shrink-0 overflow-hidden rounded-lg border border-accent/70 bg-black/40 ${mini ? "w-full" : "w-[102px]"}`}>
        <button type="button" className="size-full" title="Agrandir" aria-label={`Agrandir : ${titre}`} onClick={() => setGrand(true)}>
          {genre === "video" ? (
            <>
              <video src={url} muted playsInline preload="metadata" className="size-full object-cover" />
              <span className="degrade absolute inset-0 m-auto flex size-8 items-center justify-center rounded-full border border-white/60">
                <Play className="size-4 fill-current" aria-hidden />
              </span>
            </>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={titre} className="size-full object-cover object-top" />
          )}
        </button>
        {retirer}
      </div>
    ) : null;
  return (
    <div className={`flex min-w-0 flex-col gap-0.5 ${inactif ? "pointer-events-none opacity-40" : ""}`} aria-disabled={inactif}>
      {mini ? null : <span className="text-[15px] leading-tight font-semibold">{titre}</span>}
      {genre === "audio" ? (
        <div {...cible} className={`flex flex-wrap items-center gap-2 rounded-lg sm:flex-nowrap ${dessus ? "ring-2 ring-accent/40" : ""}`}>
          <button type="button" disabled={inactif} onClick={() => entree.current?.click()} className="bouton-discret shrink-0 px-3! py-1.5! text-sm">
            <Upload className="size-4" aria-hidden /> {aide}
          </button>
          {url ? (
            <>
              <LecteurVoix key={url} url={url} nom={fichier!.name} onde={onde} />
              <button type="button" onClick={() => choisir(null)} className="bouton-discret shrink-0 p-1.5!" title="Retirer" aria-label={`Retirer : ${titre}`}>
                <X className="size-4" aria-hidden />
              </button>
            </>
          ) : null}
        </div>
      ) : (
        <div className="flex min-w-0 items-stretch gap-3">
          {mini && url ? null : (
            <button type="button" {...cible} disabled={inactif} onClick={() => entree.current?.click()} title={mini ? aide : undefined} aria-label={mini ? `${titre} : ${aide}` : undefined} className={`flex h-[54px] min-w-0 flex-1 flex-col items-center justify-center rounded-lg border-[1.5px] border-dashed bg-surface-2/30 px-2 text-center text-[13px] leading-tight text-encre/90 transition hover:border-accent hover:bg-surface-2/70 ${bord}`}>
              <Upload className="size-[18px]" aria-hidden />
              {mini ? null : <span>{url ? "Remplacer le fichier" : aide}</span>}
            </button>
          )}
          {vignette}
        </div>
      )}
      {refus ? <span className="text-xs text-alerte">Ce fichier n&apos;a pas le bon type.</span> : null}
      {grand && url ? (
        <div role="dialog" aria-label={titre} className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={() => setGrand(false)} onKeyDown={(e) => e.key === "Escape" && setGrand(false)}>
          {genre === "video" ? (
            <video src={url} controls autoPlay playsInline className="max-h-full max-w-full rounded-xl" onClick={(e) => e.stopPropagation()} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={titre} className="max-h-full max-w-full rounded-xl" />
          )}
          <button type="button" autoFocus className="bouton-discret absolute top-4 right-4 p-2!" aria-label="Fermer" onClick={() => setGrand(false)}>
            <X className="size-5" aria-hidden />
          </button>
        </div>
      ) : null}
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
