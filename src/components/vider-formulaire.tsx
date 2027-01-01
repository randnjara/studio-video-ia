"use client";

import { Eraser } from "lucide-react";

// Le formulaire se garde tout seul : ce bouton est la façon de repartir de zéro
export function ViderFormulaire({ brouillon: { rempli, vider }, inactif }: { brouillon: { rempli: boolean; vider: () => void }; inactif?: boolean }) {
  return rempli ? (
    <button type="button" disabled={inactif} className="inline-flex items-center gap-1.5 self-center text-xs text-sourdine hover:text-encre disabled:opacity-40" onClick={() => confirm("Vider ce formulaire ? Les photos, les sons et les textes préparés ici seront retirés. Vos vidéos déjà faites restent.") && vider()}>
      <Eraser className="size-3.5" aria-hidden /> Vider le formulaire
    </button>
  ) : null;
}
