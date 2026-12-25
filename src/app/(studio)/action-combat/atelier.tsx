"use client";

import { useRef, useState } from "react";
import type { Bibliotheque } from "./actions";
import { GestionBibliotheque } from "./bibliotheque";
import { FormulaireCombat } from "./formulaire";
import { Materiel } from "./materiel";
import { type ResultatCombat, ResultatsCombat } from "./resultats";

const ONGLETS = [["creer", "Créer"], ["bibliotheque", "Bibliothèque"], ["materiel", "Modèles et PC"]] as const;

export function AtelierCombat({ resultats, bibliotheque, serveur, responsable }: { resultats: ResultatCombat[]; bibliotheque: Bibliotheque; serveur: boolean; responsable: boolean }) {
  const [onglet, setOnglet] = useState<(typeof ONGLETS)[number][0]>("creer");
  const [suite, setSuite] = useState<ResultatCombat | null>(null);
  const haut = useRef<HTMLDivElement>(null);
  if (!serveur) return <p className="message-erreur">Ce menu a besoin du serveur du PC (page « Équipe »).</p>;
  return (
    <>
      <div ref={haut} className="flex scroll-mt-4 gap-1 overflow-x-auto border-b border-ligne pb-2" role="tablist">
        {ONGLETS.map(([id, nom]) => (
          <button key={id} type="button" role="tab" aria-selected={onglet === id} onClick={() => setOnglet(id)} className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition ${onglet === id ? "bg-surface-2 text-encre" : "text-encre/70 hover:text-encre"}`}>
            {nom}
          </button>
        ))}
      </div>
      {/* Le formulaire reste en place derrière les autres onglets : rien de ce qui est écrit n'est perdu */}
      <div className={onglet === "creer" ? "flex flex-col gap-6" : "hidden"}>
        <FormulaireCombat bibliotheque={bibliotheque} suite={suite && (resultats.find((r) => r.id === suite.id) ?? null)} quitterSuite={() => setSuite(null)} />
        <ResultatsCombat
          resultats={resultats}
          continuer={(r) => {
            setSuite(r);
            haut.current?.scrollIntoView({ behavior: "smooth" });
          }}
        />
      </div>
      {onglet === "bibliotheque" ? <GestionBibliotheque bibliotheque={bibliotheque} /> : null}
      {onglet === "materiel" ? <Materiel responsable={responsable} /> : null}
    </>
  );
}
