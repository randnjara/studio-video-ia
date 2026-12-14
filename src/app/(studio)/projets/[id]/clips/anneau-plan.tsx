"use client";

import { useEffect, useState } from "react";
import { type Avancement, type EssaiPlan, avancementVideo } from "@/lib/video-du-plan";

// Les nouvelles du calcul arrivent toutes les 10 s par SuiviEssais (actualiserEssais) ; chaque plan les écoute ici
const EVENEMENT = "avancements-essais";
let derniers: Record<string, Avancement> = {};

export function annoncerAvancements(a: Record<string, Avancement>) {
  derniers = { ...derniers, ...a };
  window.dispatchEvent(new CustomEvent(EVENEMENT));
}

// Anneau qui tourne avec le pourcentage de toute la vidéo du plan (mouvement puis bouche)
export function AnneauPlan({ etapes }: { etapes: EssaiPlan[] }) {
  const [avancements, setAvancements] = useState(derniers);
  useEffect(() => {
    const maj = () => setAvancements(derniers);
    window.addEventListener(EVENEMENT, maj);
    return () => window.removeEventListener(EVENEMENT, maj);
  }, []);
  const a = avancementVideo(etapes, avancements);
  if (!a) return null;
  const r = 26;
  const tour = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-4 rounded-md bg-surface-2 p-4" aria-live="polite">
      <div className="relative size-16 shrink-0">
        <svg viewBox="0 0 64 64" className="size-16 -rotate-90">
          <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-[var(--ligne)]" />
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            className="stroke-[var(--accent)] transition-[stroke-dashoffset] duration-700"
            strokeDasharray={tour}
            strokeDashoffset={tour * (1 - a.pct / 100)}
          />
        </svg>
        {/* Petit arc qui tourne : on voit que ça vit, même entre deux nouvelles */}
        <svg viewBox="0 0 64 64" className="absolute inset-0 size-16 animate-spin [animation-duration:2.5s]">
          <circle cx="32" cy="32" r="31" fill="none" strokeWidth="2" strokeLinecap="round" className="stroke-[var(--accent)] opacity-60" strokeDasharray="20 175" />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-bold">{a.pct} %</span>
      </div>
      <p className="text-sm">
        <span className="font-semibold">Génération en cours</span>
        <br />
        <span className="text-sourdine">{a.libelle}</span>
      </p>
    </div>
  );
}
