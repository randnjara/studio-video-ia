"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function Choix({ titre, valeur, changer, options, inactif }: { inactif?: boolean; titre: string; valeur: string; changer: (v: string) => void; options: (readonly [string, string])[] }) {
  return (
    <label className="block min-w-0">
      <span className="etiquette">{titre}</span>
      <select className="champ" disabled={inactif} value={valeur} onChange={(e) => changer(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Nombre({ titre, vide, valeur, changer, inactif }: { titre: string; vide?: string; valeur: string; changer: (v: string) => void; inactif?: boolean }) {
  return (
    <label className="block min-w-0">
      <span className="etiquette">{titre}</span>
      <input className="champ" inputMode="decimal" disabled={inactif} placeholder={vide} value={valeur} onChange={(e) => changer(e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""))} />
    </label>
  );
}

// Bouton qui lance une action du serveur, dit son erreur, puis met la page à jour
export function BoutonAction({ action, question, className, titre, children, inactif }: { action: () => Promise<{ ok: true } | { erreur: string }>; question?: string; className: string; titre: string; children: React.ReactNode; inactif?: boolean }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <button
      type="button"
      className={`${className} flex shrink-0 items-center gap-1`}
      title={titre}
      aria-label={titre}
      disabled={enCours || inactif}
      onClick={() => {
        if (question && !confirm(question)) return;
        demarrer(async () => {
          const r = await action().catch((x) => ({ erreur: x instanceof Error && x.message.length < 200 ? x.message : "Le site n'a pas répondu. Réessayez dans un instant." }));
          if ("erreur" in r) alert(r.erreur);
          router.refresh();
        });
      }}
    >
      {children}
    </button>
  );
}
