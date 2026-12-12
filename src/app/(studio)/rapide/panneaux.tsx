"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { lienTelechargement } from "@/lib/telechargement";

// Panneaux de la page « Créer une vidéo » autour du formulaire : étapes du dernier projet, aperçu de la dernière
// vidéo, conseils et vidéos récentes. Rien ne change dans la fabrication des vidéos.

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
const temps = (s: number) => `0:${String(Math.round(s)).padStart(2, "0")}`;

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
    { n: 1, titre: "Infos", sous: "Étape actuelle · Photo du personnage", href: null, actif: true },
    { n: 2, titre: "ChatGPT / Claude", sous: "Tableau des plans", href: base && `${base}/chatgpt` },
    { n: 3, titre: "Plans", sous: projet ? `${projet.plans} plan${projet.plans > 1 ? "s" : ""}` : "À créer", href: base && `${base}/plans` },
    { n: 4, titre: "Clips", sous: projet ? `${projet.valides} validé${projet.valides > 1 ? "s" : ""}` : "0 validé", href: base && `${base}/clips` },
    { n: 5, titre: "Montage", sous: "À assembler", href: base && `${base}/montage` },
  ];
  return (
    <div className="flex flex-col gap-2">
    {projets.length > 0 && (
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Projet</span>
        <select
          value={projet?.id ?? ""}
          onChange={(e) => router.push(`/rapide?projet=${e.target.value}${location.search.includes("mode=projet") ? "&mode=projet" : ""}`)}
          className="champ max-w-80 rounded-full py-1 text-sm"
        >
          {projets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.titre}
            </option>
          ))}
        </select>
        {projet && (
          <Link href={`/projets/${projet.id}`} className="lien">
            Ouvrir →
          </Link>
        )}
      </label>
    )}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {etapes.map((e) => {
        const contenu = (
          <>
            <span className="flex items-center gap-2 text-sm font-semibold text-encre">
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs ${
                  e.actif ? "bg-encre text-fond" : "bg-surface-2 text-sourdine"
                }`}
              >
                {e.n}
              </span>
              {e.titre}
            </span>
            <span className="mt-0.5 block truncate text-xs text-sourdine">{e.sous}</span>
          </>
        );
        const classe = `rounded-xl border px-3 py-2 transition ${
          e.actif ? "border-accent bg-accent-doux shadow-[0_0_0_1px_var(--accent)]" : "border-ligne bg-surface-2/50 hover:border-accent"
        }`;
        return e.href ? (
          <Link key={e.n} href={e.href} className={classe} title={projet ? `Projet « ${projet.titre} »` : undefined}>
            {contenu}
          </Link>
        ) : (
          <div key={e.n} className={classe}>
            {contenu}
          </div>
        );
      })}
    </div>
    </div>
  );
}

export function Apercu({ video }: { video: VideoRecente | null }) {
  const [copie, setCopie] = useState(false);
  async function partager() {
    if (!video) return;
    try {
      if (navigator.share) await navigator.share({ title: video.titre, url: video.url });
      else {
        await navigator.clipboard.writeText(video.url);
        setCopie(true);
        setTimeout(() => setCopie(false), 2000);
      }
    } catch {}
  }
  return (
    <div className="carte flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-semibold">
          <span className="flex size-6 items-center justify-center rounded-md bg-accent text-xs text-accent-texte">▶</span>
          Aperçu
        </h2>
        <span className="pastille bg-surface-2 text-encre">HD</span>
      </div>
      {video ? (
        <video key={video.id} src={video.url} controls playsInline preload="metadata" className="aspect-video w-full rounded-xl bg-black object-contain" />
      ) : (
        <div className="flex aspect-video w-full items-center justify-center rounded-xl bg-surface-2 text-sm text-sourdine">
          Votre prochaine vidéo apparaîtra ici.
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        <a href={lienTelechargement(video?.url, video?.titre)} download className={`bouton-discret px-2 text-sm whitespace-nowrap ${video ? "" : "pointer-events-none opacity-40"}`}>
          ⬇ Télécharger
        </a>
        <button type="button" onClick={partager} disabled={!video} className="bouton-discret px-2 text-sm whitespace-nowrap disabled:cursor-default disabled:opacity-40">
          {copie ? "✓ Lien copié" : "↗ Partager"}
        </button>
        <Link href={video ? `/projets/${video.projetId}/montage` : "#"} className={`bouton-discret px-2 text-sm whitespace-nowrap ${video ? "" : "pointer-events-none opacity-40"}`}>
          ✂ Monter
        </Link>
      </div>
    </div>
  );
}

export function Conseils() {
  const conseils = [
    "Utilisez une image de bonne qualité",
    "Choisissez un style adapté à votre projet",
    "Expérimentez avec les mouvements et la durée",
  ];
  return (
    <div className="carte flex flex-col gap-2">
      <h2 className="flex items-center gap-2 font-semibold">
        <span aria-hidden>💡</span> Nos conseils
      </h2>
      {conseils.map((c) => (
        <p key={c} className="flex items-center gap-2 text-sm">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-succes text-xs text-white">✓</span>
          {c}
        </p>
      ))}
      <p className="text-sm text-sourdine">
        Pour une série : une photo où les personnes sont entières, puis 3 ou 6 vidéos enchaînées.
      </p>
    </div>
  );
}

export function VideosRecentes({ videos }: { videos: VideoRecente[] }) {
  if (videos.length === 0) return null;
  return (
    <div className="carte flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-semibold">
          <span aria-hidden>🎞</span> Mes vidéos récentes
        </h2>
        <Link href="/" className="lien text-sm">
          Tout voir →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {videos.map((v) => (
          <div key={v.id} className="overflow-hidden rounded-xl border border-ligne bg-surface-2/40">
            <Link href={`/projets/${v.projetId}/clips`} className="relative block">
              <video src={`${v.url}#t=0.5`} muted playsInline preload="metadata" className="aspect-video w-full bg-black object-cover" />
              <span className="absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white">
                {v.duree ? temps(v.duree) : "Film"}
              </span>
            </Link>
            <div className="flex items-start justify-between gap-2 p-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{v.titre}</p>
                <p className="text-xs text-sourdine">{date(v.date)}</p>
              </div>
              <a href={lienTelechargement(v.url, v.titre)} download className="shrink-0 text-sourdine hover:text-accent" title="Télécharger">
                ⬇
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
