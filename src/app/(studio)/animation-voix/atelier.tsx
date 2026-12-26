"use client";

import { useRef, useState } from "react";
import { FormulaireAnimation } from "./formulaire";
import { type ResultatAnimation, ResultatsAnimation } from "./resultats";

// Le formulaire et la liste des vidéos : « Continuer » sur une vidéo prépare la suivante, qui repart de sa dernière image
export function Atelier({ resultats, serveur }: { resultats: ResultatAnimation[]; serveur: boolean }) {
  const [suite, setSuite] = useState<ResultatAnimation | null>(null);
  // Vidéo montrée dans l'aperçu : la dernière finie au départ, aucune (null) dès qu'on prépare une autre image
  const [choix, setChoix] = useState<string | null | undefined>(undefined);
  const haut = useRef<HTMLDivElement>(null);
  const videos = resultats.flatMap((r) => (r.url ? [{ id: r.id, titre: r.titre, url: r.url, version: r.version }] : []));
  const vue = choix === undefined ? (videos[0]?.id ?? null) : choix;
  // Reprise dans la liste à jour : son image arrive quand elle est finie ; supprimée, elle n'est plus proposée
  const choisie = suite && (resultats.find((r) => r.id === suite.id) ?? null);
  const monter = () => haut.current?.scrollIntoView({ behavior: "smooth" });
  return (
    <>
      <div ref={haut} className="scroll-mt-4">
        {serveur ? (
          <FormulaireAnimation suite={choisie} quitterSuite={() => setSuite(null)} videos={videos} vue={vue} voir={setChoix} />
        ) : (
          <p className="message-erreur">Ce menu a besoin du serveur du PC (page « Équipe »).</p>
        )}
      </div>
      <ResultatsAnimation
        resultats={resultats}
        vue={vue}
        voir={
          serveur
            ? (id) => {
                setChoix(id);
                monter();
              }
            : undefined
        }
        continuer={
          serveur
            ? (r) => {
                setSuite(r);
                if (r.url) setChoix(r.id);
                monter();
              }
            : undefined
        }
      />
    </>
  );
}
