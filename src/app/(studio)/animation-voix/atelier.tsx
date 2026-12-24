"use client";

import { useRef, useState } from "react";
import { FormulaireAnimation } from "./formulaire";
import { type ResultatAnimation, ResultatsAnimation } from "./resultats";

// Le formulaire et la liste des vidéos : « Continuer » sur une vidéo prépare la suivante, qui repart de sa dernière image
export function Atelier({ resultats, serveur }: { resultats: ResultatAnimation[]; serveur: boolean }) {
  const [suite, setSuite] = useState<ResultatAnimation | null>(null);
  const haut = useRef<HTMLDivElement>(null);
  // Reprise dans la liste à jour : son image arrive quand elle est finie ; supprimée, elle n'est plus proposée
  const choisie = suite && (resultats.find((r) => r.id === suite.id) ?? null);
  return (
    <>
      <div ref={haut} className="scroll-mt-4">
        {serveur ? <FormulaireAnimation suite={choisie} quitterSuite={() => setSuite(null)} /> : <p className="message-erreur">Ce menu a besoin du serveur du PC (page « Équipe »).</p>}
      </div>
      <ResultatsAnimation
        resultats={resultats}
        continuer={
          serveur
            ? (r) => {
                setSuite(r);
                haut.current?.scrollIntoView({ behavior: "smooth" });
              }
            : undefined
        }
      />
    </>
  );
}
