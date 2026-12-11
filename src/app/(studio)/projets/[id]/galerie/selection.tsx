"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { actionSelection } from "../clips/actions";

import { FORMULAIRE } from "./constantes";
const cases = () => Array.from(document.querySelectorAll<HTMLInputElement>(`input[form="${FORMULAIRE}"][name="essai"]`)).filter((c) => !c.disabled);

function Bouton({ action, libelle, danger, confirmer, n }: { action: string; libelle: string; danger?: boolean; confirmer: string; n: number }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name="action"
      value={action}
      disabled={pending || n === 0}
      className={danger ? "bouton-danger px-3 py-1 text-sm" : "bouton-discret px-3 py-1 text-sm"}
      onClick={(e) => {
        if (!window.confirm(confirmer)) e.preventDefault();
      }}
    >
      {pending ? "…" : libelle}
    </button>
  );
}

// Barre de sélection de la galerie des vidéos : les cases à cocher de chaque essai sont rattachées à ce formulaire
export function BarreSelection({ projectId, lipsync }: { projectId: string; lipsync: boolean }) {
  const [n, setN] = useState(0);
  const [total, setTotal] = useState(0);
  const [plans, setPlans] = useState(0);

  useEffect(() => {
    const compter = () => {
      const toutes = cases();
      const cochees = toutes.filter((c) => c.checked);
      setTotal(toutes.length);
      setN(cochees.length);
      setPlans(new Set(cochees.map((c) => c.value.split(":")[1])).size);
    };
    compter();
    document.addEventListener("change", compter);
    return () => document.removeEventListener("change", compter);
  }, []);

  const cocher = (valeur: boolean, filtre?: (c: HTMLInputElement) => boolean) => {
    for (const c of cases()) c.checked = filtre ? valeur && filtre(c) : valeur;
    document.dispatchEvent(new Event("change"));
  };

  return (
    <form
      id={FORMULAIRE}
      action={actionSelection.bind(null, projectId)}
      className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-ligne bg-surface p-2 shadow-sm"
    >
      <input type="hidden" name="page" value="galerie" />
      <span className="text-sm font-semibold">
        {n} sélectionné{n > 1 ? "s" : ""}
        {n > 0 ? ` (${plans} plan${plans > 1 ? "s" : ""})` : ""}
      </span>
      <button type="button" className="lien text-sm" onClick={() => cocher(true)} disabled={total === 0}>
        Tout sélectionner
      </button>
      <button type="button" className="lien text-sm" onClick={() => cocher(true, (c) => c.dataset.valide !== "1" && c.dataset.video === "1")}>
        Non validés
      </button>
      <button type="button" className="lien text-sm" onClick={() => cocher(true, (c) => c.dataset.video !== "1")}>
        Échecs
      </button>
      <button type="button" className="lien text-sm" onClick={() => cocher(false)} disabled={n === 0}>
        Tout désélectionner
      </button>
      <span className="ml-auto flex flex-wrap gap-2">
        <Bouton
          action="regenerer"
          libelle="↻ Tout regénérer"
          n={n}
          confirmer={`Générer un nouveau clip pour ${plans} plan${plans > 1 ? "s" : ""} (même moteur que le dernier essai) ?`}
        />
        {lipsync && (
          <Bouton action="lipsync" libelle="🗣 Tout en lip-sync" n={n} confirmer={`Refaire ${plans} plan${plans > 1 ? "s" : ""} en lip-sync ?`} />
        )}
        <Bouton
          action="supprimer"
          libelle="🗑 Tout supprimer"
          danger
          n={n}
          confirmer={`Supprimer ${n} vidéo${n > 1 ? "s" : ""} ? Elles seront effacées définitivement (les clips en génération ne sont pas touchés).`}
        />
      </span>
    </form>
  );
}
