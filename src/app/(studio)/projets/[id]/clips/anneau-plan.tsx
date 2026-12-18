"use client";

import { Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { type Avancement, type EssaiPlan, avancementVideo } from "@/lib/video-du-plan";

// Les nouvelles du calcul arrivent toutes les 10 s par SuiviEssais (actualiserEssais) ; chaque plan les écoute ici
const EVENEMENT = "avancements-essais";
let derniers: Record<string, Avancement> = {};

export function annoncerAvancements(a: Record<string, Avancement>) {
  derniers = { ...derniers, ...a };
  window.dispatchEvent(new CustomEvent(EVENEMENT));
}

// Barre d'avancement avec le pourcentage de toute la vidéo du plan (mouvement puis bouche)
export function AnneauPlan({ etapes }: { etapes: EssaiPlan[] }) {
  const [avancements, setAvancements] = useState(derniers);
  useEffect(() => {
    const maj = () => setAvancements(derniers);
    window.addEventListener(EVENEMENT, maj);
    return () => window.removeEventListener(EVENEMENT, maj);
  }, []);
  const a = avancementVideo(etapes, avancements);
  if (!a) return null;
  return (
    <div className="rounded-xl border border-ligne bg-surface-2/60 p-4" aria-live="polite">
      <p className="flex items-center gap-3">
        <Settings className="size-6 shrink-0 animate-spin text-encre [animation-duration:4s]" aria-hidden />
        <span className="text-lg font-bold">Génération en cours</span>
      </p>
      <p className="mt-0.5 pl-9 text-sm text-accent">{a.libelle}</p>
      <div className="mt-3 flex items-center gap-4">
        <div className="h-3 flex-1 overflow-hidden rounded-full bg-[var(--ligne)]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-accent to-[var(--logo-magenta)] shadow-[0_0_12px_var(--logo-magenta)] transition-[width] duration-700"
            style={{ width: `${Math.max(2, a.pct)}%` }}
          />
        </div>
        <span className="w-14 text-right text-xl font-bold">{a.pct} %</span>
      </div>
    </div>
  );
}
