"use client";

import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Timeline, nouvelElement, nouvellePiste } from "@/lib/montage";
import { exporter } from "../projets/[id]/montage/rendu";

export type Choisie = { id: string; titre: string; url: string };

// Durée et forme d'une vidéo (lues dans le navigateur, sans la télécharger en entier)
function lireVideo(url: string) {
  return new Promise<{ duree: number; largeur: number; hauteur: number }>((ok, ko) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => ok({ duree: v.duration, largeur: v.videoWidth, hauteur: v.videoHeight });
    v.onerror = () => ko(new Error("lecture"));
    v.src = url;
  });
}

const formeDe = (l: number, h: number) => (h > l * 1.1 ? "9:16" : l > h * 1.1 ? "16:9" : "1:1");

// Les vidéos cochées, mises bout à bout dans l'ordre où elles ont été cochées, avec leur voix : le montage se fait tout seul
// dans le navigateur (même moteur que la page « Montage », 1080p, 30 images/s) dès que deux vidéos sont cochées.
export function Assemblage({ choisies, nom = "lip-sync-assemble" }: { choisies: Choisie[]; nom?: string }) {
  const [pct, setPct] = useState<number | null>(null);
  const [resultat, setResultat] = useState<{ url: string; extension: string } | null>(null);
  const [erreur, setErreur] = useState("");
  const ancien = useRef<string | null>(null);
  const cle = choisies.map((c) => c.id).join(",");

  useEffect(() => {
    setErreur("");
    setResultat(null);
    if (choisies.length < 2) {
      setPct(null);
      return;
    }
    const arret = new AbortController();
    // Petit délai : on peut cocher plusieurs vidéos d'affilée sans relancer le calcul à chaque clic
    const depart = setTimeout(async () => {
      try {
        setPct(0);
        const infos = await Promise.all(choisies.map((c) => lireVideo(c.url)));
        const piste = nouvellePiste("video", "Vidéos");
        let debut = 0;
        choisies.forEach((c, i) => {
          const e = nouvelElement({ chemin: c.id, nature: "video", nom: c.titre, duree: infos[i].duree }, debut);
          piste.elements.push(e);
          debut += e.longueur;
        });
        const timeline: Timeline = { version: 1, pistes: [piste], bibliotheque: [] };
        const liens = new Map(choisies.map((c) => [c.id, c.url]));
        const forme = formeDe(infos[0].largeur, infos[0].hauteur);
        const { blob, extension } = await exporter(timeline, liens, forme, "1080p", (p) => setPct(p), arret.signal);
        if (arret.signal.aborted) return;
        if (ancien.current) URL.revokeObjectURL(ancien.current);
        const url = URL.createObjectURL(blob);
        ancien.current = url;
        setResultat({ url, extension });
        setPct(null);
      } catch (e) {
        if (arret.signal.aborted) return;
        setPct(null);
        setErreur(e instanceof Error && e.message !== "lecture" ? e.message : "Les vidéos n'ont pas pu être assemblées.");
      }
    }, 1200);
    return () => {
      clearTimeout(depart);
      arret.abort();
    };
    // La liste ne change qu'avec les vidéos cochées (cle)
  }, [cle]);

  useEffect(() => () => {
    if (ancien.current) URL.revokeObjectURL(ancien.current);
  }, []);

  if (choisies.length === 0) return null;
  return (
    <div className="carte flex flex-col gap-3 p-4">
      <h3 className="font-semibold">Vidéos assemblées</h3>
      <p className="text-sm text-sourdine">
        {choisies.length < 2
          ? "Cochez au moins une autre vidéo : elles s'assemblent toutes seules, dans l'ordre où vous les cochez."
          : `Ordre : ${choisies.map((c, i) => `${i + 1}. ${c.titre}`).join(" · ")}`}
      </p>
      {pct !== null ? (
        <div className="flex flex-col gap-2">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div className="degrade h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(3, Math.round(pct * 100))}%` }} />
          </div>
          <span className="text-sm text-sourdine">Assemblage : {Math.round(pct * 100)} %</span>
        </div>
      ) : null}
      {erreur ? <span className="text-sm text-alerte">{erreur}</span> : null}
      {resultat ? (
        <div className="flex flex-col gap-2">
          <video src={resultat.url} controls playsInline className="max-h-[70vh] w-full rounded-xl bg-black" />
          <a href={resultat.url} download={`${nom}.${resultat.extension}`} className="bouton flex items-center gap-2 self-start px-3 py-1.5">
            <Download className="size-4" aria-hidden />
            Télécharger la vidéo assemblée
          </a>
        </div>
      ) : null}
    </div>
  );
}
