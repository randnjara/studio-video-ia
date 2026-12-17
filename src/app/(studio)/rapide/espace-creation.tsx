"use client";

import { type ReactNode, useState } from "react";
import { CreationRapide, type Outil, RailOutils, type VoixRapide } from "./creation-rapide";

const TITRES: Record<Outil, string> = {
  video: "Création libre",
  voix: "Studio d'enregistrement",
  lipsync: "Doublage & Synchronisation",
};

// Accueil : la barre à gauche du formulaire (Vidéo, Voix, Lip-sync) change l'outil sur place, sans quitter la page ;
// l'adresse garde l'outil ouvert (?outil=…) pour le retrouver après un rafraîchissement
export function EspaceCreation({
  depart,
  voix,
  lipsync,
  episodes,
  panneauVoix,
  panneauLipsync,
}: {
  depart: Outil;
  voix: VoixRapide[];
  lipsync: boolean;
  episodes: { id: string; title: string }[];
  panneauVoix: ReactNode;
  panneauLipsync: ReactNode;
}) {
  const [outil, setOutil] = useState<Outil>(depart);
  const choisir = (o: Outil) => {
    setOutil(o);
    const u = new URL(window.location.href);
    if (o === "video") u.searchParams.delete("outil");
    else u.searchParams.set("outil", o);
    u.hash = "creation";
    window.history.replaceState(window.history.state, "", u.toString());
  };
  return (
    <>
      <h2 id="creation" className="scroll-mt-6 text-2xl font-bold">
        {TITRES[outil]}
      </h2>
      {outil === "video" ? (
        <CreationRapide voix={voix} lipsync={lipsync} episodes={episodes} choisirOutil={choisir} />
      ) : (
        <div className="flex gap-3">
          <RailOutils actif={outil} choisir={choisir} />
          <div className="flex min-w-0 flex-1 flex-col gap-6">{outil === "voix" ? panneauVoix : panneauLipsync}</div>
        </div>
      )}
    </>
  );
}
