"use client";

import { useState, useTransition } from "react";
import { TYPES, type TypeInterview } from "@/lib/interview-types";
import { ICONES, Illustration } from "./illustration";

export function CartesTypes({ types, creer, choisi }: { types: TypeInterview[]; creer: (t: TypeInterview) => Promise<void> | void; choisi?: TypeInterview }) {
  const [enCours, partir] = useTransition();
  const [clique, setClique] = useState<TypeInterview | null>(null);
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {types.map((t) => {
        const Icone = ICONES[t];
        return (
          <li key={t}>
            <button
              type="button"
              disabled={enCours}
              aria-pressed={choisi === t}
              onClick={() => {
                setClique(t);
                partir(async () => {
                  await creer(t);
                });
              }}
              className={`group h-full w-full overflow-hidden rounded-2xl border bg-surface text-left transition hover:-translate-y-0.5 hover:border-accent disabled:cursor-wait ${choisi === t ? "border-accent ring-2 ring-accent/40" : "border-ligne"} ${enCours && clique !== t ? "opacity-50" : ""}`}
            >
              <Illustration type={t} />
              <span className="flex items-start gap-3 p-4">
                <Icone aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
                <span>
                  <span className="block font-semibold">{TYPES[t].libelle}</span>
                  <span className="mt-0.5 block text-sm text-sourdine">{enCours && clique === t ? "Ouverture…" : TYPES[t].description}</span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
