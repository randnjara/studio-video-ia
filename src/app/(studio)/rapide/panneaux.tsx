"use client";

import { CalendarDays, ChevronRight, Download, EllipsisVertical, Film, FolderOpen, Play, Scissors, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { lienTelechargement } from "@/lib/telechargement";

// Panneaux de la page « Créer une vidéo » autour du formulaire : étapes du dernier projet et vidéos récentes (lecture,
// téléchargement, partage, montage). Rien ne change dans la fabrication des vidéos.

export type VideoRecente = { id: string; url: string; titre: string; date: string; duree: number; projetId: string };

const date = (iso: string) => {
  const d = new Date(iso);
  const auj = new Date();
  const hier = new Date(auj.getTime() - 86_400_000);
  const heure = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === auj.toDateString()) return `Aujourd'hui, ${heure}`;
  if (d.toDateString() === hier.toDateString()) return `Hier, ${heure}`;
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" });
};
const temps = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;

// Les 5 étapes d'un projet, en raccourcis vers le dernier projet (tout est là, sans chercher)
export function EtapesProjet({
  projet,
  projets = [],
}: {
  projet: { id: string; titre: string; plans: number; valides: number } | null;
  projets?: { id: string; titre: string }[];
}) {
  const router = useRouter();
  const base = projet ? `/projets/${projet.id}` : null;
  const etapes = [
    { n: 1, titre: "Infos", sous: "Photo / Scénario", href: null, actif: true },
    { n: 2, titre: "ChatGPT / Claude", sous: "Tableau des plans", href: base && `${base}/chatgpt` },
    { n: 3, titre: "Plans", sous: projet ? `${projet.plans} plan${projet.plans > 1 ? "s" : ""}` : "À créer", href: base && `${base}/plans` },
    { n: 4, titre: "Clips", sous: projet ? `${projet.valides} validé${projet.valides > 1 ? "s" : ""}` : "0 validé", href: base && `${base}/clips` },
    { n: 5, titre: "Montage", sous: "À assembler", href: base && `${base}/montage` },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {etapes.map((e, i) => {
          const contenu = (
            <>
              <span
                className={`flex size-10 shrink-0 items-center justify-center rounded-full text-lg font-bold ${
                  e.actif ? "border-2 border-white/90 text-white" : "bg-surface-2 text-encre"
                }`}
              >
                {e.n}
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block font-semibold whitespace-nowrap">{e.titre}</span>
                <span className={`block text-sm whitespace-nowrap ${e.actif ? "text-white/85" : "text-sourdine"}`}>{e.sous}</span>
              </span>
            </>
          );
          const classe = `flex shrink-0 items-center gap-3 rounded-full py-2 pr-6 pl-2 transition ${
            e.actif ? "degrade shadow-[0_6px_24px_-8px_var(--accent)] lg:pr-16" : "hover:bg-surface-2"
          }`;
          return (
            <div key={e.n} className="flex shrink-0 items-center gap-1">
              {i > 0 && <ChevronRight className="mx-1 size-5 shrink-0 text-sourdine" aria-hidden />}
              {e.href ? (
                <Link href={e.href} className={classe} title={projet ? `Projet « ${projet.titre} »` : undefined}>
                  {contenu}
                </Link>
              ) : (
                <div className={classe}>{contenu}</div>
              )}
            </div>
          );
        })}
      </div>
      {projets.length > 0 && (
        <label className="flex flex-wrap items-center gap-2 pl-2 text-sm text-sourdine">
          Projet suivi :
          <span className="pilule py-1">
            <select
              value={projet?.id ?? ""}
              onChange={(e) => router.push(`/rapide?projet=${e.target.value}${location.search.includes("mode=projet") ? "&mode=projet" : ""}`)}
              className="max-w-64"
            >
              {projets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.titre}
                </option>
              ))}
            </select>
          </span>
          {projet && (
            <Link href={`/projets/${projet.id}`} className="lien">
              Ouvrir →
            </Link>
          )}
        </label>
      )}
    </div>
  );
}

// Menu « ⋮ » d'une vidéo récente : ouvrir le projet, télécharger, partager, monter
function MenuVideo({ video }: { video: VideoRecente }) {
  const [ouvert, setOuvert] = useState(false);
  const [copie, setCopie] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const fermer = (e: MouseEvent) => zone.current && !zone.current.contains(e.target as Node) && setOuvert(false);
    document.addEventListener("mousedown", fermer);
    return () => document.removeEventListener("mousedown", fermer);
  }, [ouvert]);
  async function partager() {
    try {
      if (navigator.share) await navigator.share({ title: video.titre, url: video.url });
      else {
        await navigator.clipboard.writeText(video.url);
        setCopie(true);
        setTimeout(() => setCopie(false), 2000);
      }
    } catch {}
  }
  const ligne = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2";
  return (
    <div ref={zone} className="relative shrink-0">
      <button type="button" onClick={() => setOuvert(!ouvert)} className="rounded-lg p-1 text-sourdine hover:bg-surface-2 hover:text-encre" aria-label="Actions">
        <EllipsisVertical className="size-5" />
      </button>
      {ouvert && (
        <div className="absolute right-0 bottom-9 z-20 w-48 rounded-xl border border-ligne bg-surface p-1.5 shadow-xl">
          <Link href={`/projets/${video.projetId}/clips`} className={ligne}>
            <FolderOpen className="size-4" /> Ouvrir le projet
          </Link>
          <a href={lienTelechargement(video.url, video.titre)} download className={ligne}>
            <Download className="size-4" /> Télécharger
          </a>
          <button type="button" onClick={partager} className={ligne}>
            <Share2 className="size-4" /> {copie ? "Lien copié ✓" : "Partager"}
          </button>
          <Link href={`/projets/${video.projetId}/montage`} className={ligne}>
            <Scissors className="size-4" /> Monter
          </Link>
        </div>
      )}
    </div>
  );
}

// Une vidéo récente : image de la vidéo, lecture sur place au clic
function CarteVideo({ video }: { video: VideoRecente }) {
  const [lecture, setLecture] = useState(false);
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-ligne bg-surface-2/40">
      <div className="relative">
        <video
          src={lecture ? video.url : `${video.url}#t=0.5`}
          muted={!lecture}
          autoPlay={lecture}
          controls={lecture}
          playsInline
          preload="metadata"
          className="aspect-video w-full bg-black object-cover"
        />
        {!lecture && (
          <button type="button" onClick={() => setLecture(true)} className="group absolute inset-0 flex items-center justify-center" aria-label={`Lire ${video.titre}`}>
            <span className="flex size-12 items-center justify-center rounded-full bg-black/45 backdrop-blur transition group-hover:scale-110 group-hover:bg-accent">
              <Play className="ml-0.5 size-6 fill-white text-white" />
            </span>
            <span className="absolute bottom-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-sm font-semibold text-white">
              {video.duree ? temps(video.duree) : "Film"}
            </span>
            <span className="degrade absolute right-2 bottom-2 rounded-md px-1.5 py-0.5 text-xs font-bold">HD</span>
          </button>
        )}
      </div>
      <div className="flex items-start justify-between gap-2 p-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{video.titre}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-sourdine">
            <CalendarDays className="size-3.5" aria-hidden /> {date(video.date)}
          </p>
        </div>
        <MenuVideo video={video} />
      </div>
    </div>
  );
}

export function VideosRecentes({ videos }: { videos: VideoRecente[] }) {
  return (
    <section className="carte flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <Film className="size-6 text-accent" aria-hidden /> Mes vidéos récentes
        </h2>
        <Link href="/" className="flex items-center gap-1 font-medium text-encre/85 hover:text-accent">
          Tout voir <ChevronRight className="size-4" />
        </Link>
      </div>
      {videos.length === 0 ? (
        <p className="py-6 text-center text-sourdine">Vos vidéos apparaîtront ici.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {videos.map((v) => (
            <CarteVideo key={v.id} video={v} />
          ))}
        </div>
      )}
    </section>
  );
}
