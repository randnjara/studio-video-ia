"use client";

import { useState } from "react";

type Avancement = { pct: number | null; etape: string | null; enFile: boolean };

// Barre et pourcentage d'une vidéo en cours, les mêmes dans tous les menus. Une nouvelle arrivée en retard ne fait pas reculer la barre.
export function EnCours({ a, etapes, note }: { a?: Avancement; etapes: Record<string, string>; note?: string }) {
  const [haut, setHaut] = useState(0);
  const recu = a?.pct ?? 0;
  if (recu > haut) setHaut(recu);
  const pct = Math.round(Math.max(recu, haut));
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <span className="text-3xl font-bold tabular-nums">{pct} %</span>
      <div role="progressbar" aria-label="Avancement de la vidéo" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div className="degrade h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(3, Math.min(100, pct))}%` }} />
      </div>
      <span className="text-sourdine">{!a ? "Envoi au PC…" : a.enFile ? "En attente de son tour…" : `${etapes[a.etape ?? ""] ?? "Création de la vidéo"}…`}</span>
      {note ? <span className="text-xs text-sourdine">{note}</span> : null}
    </div>
  );
}
