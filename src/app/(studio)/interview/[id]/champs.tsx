"use client";

import type { Interview } from "@/lib/interview";
import { REGLAGES, TYPES, type CleReglage } from "@/lib/interview-types";

export type Changer = (f: (i: Interview) => Interview) => void;

export function Champ({ titre, aide, children }: { titre: string; aide?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="etiquette">{titre}</span>
      {children}
      {aide && <span className="mt-1 block text-xs text-sourdine">{aide}</span>}
    </label>
  );
}

// Un réglage : laissé à l'IA (« Auto »), ou écrit à la main ; ce que la personne écrit n'est jamais remplacé
export function Reglages({ i, changer, etape }: { i: Interview; changer: Changer; etape: "sujet" | "decor" | "realisation" }) {
  const d = TYPES[i.type];
  const cles = d.champs.filter((c) => REGLAGES[c].etape === etape && !(c === "questions" && i.source === "audio"));
  const poser = (c: CleReglage, v: string, auto: boolean) => changer((x) => ({ ...x, reglages: { ...x.reglages, [c]: { v, auto } } }));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {cles.map((c) => {
        const r = i.reglages[c];
        const titre = d.noms?.[c] ?? REGLAGES[c].titre;
        const defaut = d.defauts[c]?.[i.prompts] ?? REGLAGES[c].aide;
        const commun = {
          className: "champ", value: r.v, placeholder: defaut, "aria-label": titre,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => poser(c, e.target.value, !e.target.value.trim()),
        };
        return (
          <div key={c} className={REGLAGES[c].long ? "md:col-span-2" : ""}>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">{titre}</span>
              <button
                type="button"
                aria-pressed={r.auto}
                onClick={() => poser(c, r.v, !r.auto)}
                className={`pastille ${r.auto ? "bg-accent/20 text-accent" : "bg-surface-2 text-sourdine"}`}
                title={r.auto ? "L'IA choisit et peut changer ce texte" : "Votre texte est gardé tel quel"}
              >
                {r.auto ? "Auto (IA)" : "Manuel"}
              </button>
            </div>
            {REGLAGES[c].long ? <textarea rows={3} {...commun} /> : <input {...commun} />}
          </div>
        );
      })}
    </div>
  );
}
