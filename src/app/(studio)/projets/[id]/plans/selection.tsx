"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { Roue } from "@/components/bouton-envoi";

// Barre d'envoi à la génération : compte les plans cochés avant d'envoyer.
type ChoixMoteur = { id: string; libelle: string };

export function BarreSelection({
  moteurs,
  prets,
  supprimer,
  creerPhotos,
  voixDecoupee = false,
}: {
  moteurs: ChoixMoteur[];
  prets: number;
  supprimer: (formData: FormData) => void | Promise<void>;
  // Absent tant que le serveur photo n'existe pas
  creerPhotos?: (formData: FormData) => void | Promise<void>;
  // Des plans ont leur morceau de voix off : « Visage fidèle puis lip-sync » devient le choix par défaut (visage, tenue,
  // décor et gestes du clip VACE, bouche du lip-sync), sinon le lip-sync seul. Les autres moteurs n'entendent pas la voix.
  voixDecoupee?: boolean;
}) {
  const [coches, setCoches] = useState(0);
  const [pretsCoches, setPretsCoches] = useState(0);
  const [decrits, setDecrits] = useState(0);
  const surLaVoix = (id: string) => id === "lipsync" || id === "vace-lipsync";
  const [moteur, setMoteur] = useState(
    (voixDecoupee && (moteurs.find((m) => m.id === "vace-lipsync") ?? moteurs.find((m) => m.id === "lipsync"))) ||
      moteurs.find((m) => m.id !== "vace-lipsync") ||
      moteurs[0],
  );
  const lipsyncPossible = voixDecoupee && moteurs.some((m) => surLaVoix(m.id));
  // Voix découpée pendant que la page était ouverte : le choix passe à « Visage fidèle puis lip-sync » (avant, il restait
  // sur le moteur choisi au chargement et seuls les clips VACE partaient)
  useEffect(() => {
    if (!voixDecoupee) return;
    const voulu = moteurs.find((m) => m.id === "vace-lipsync") ?? moteurs.find((m) => m.id === "lipsync");
    if (voulu) setMoteur((m) => (surLaVoix(m.id) ? m : voulu));
  }, [voixDecoupee]); // eslint-disable-line react-hooks/exhaustive-deps
  const { pending } = useFormStatus();

  useEffect(() => {
    const cases = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[form="selection"][name="plans"]'));
    const compter = () => {
      const cochees = cases().filter((c) => c.checked);
      setCoches(cochees.length);
      setPretsCoches(cochees.filter((c) => c.dataset.pret === "1").length);
      setDecrits(cochees.filter((c) => c.dataset.description === "1").length);
    };
    document.addEventListener("change", compter);
    compter();
    return () => document.removeEventListener("change", compter);
  }, []);

  function toutCocher(valeur: boolean) {
    document
      .querySelectorAll<HTMLInputElement>('input[form="selection"][name="plans"]:not(:disabled)')
      .forEach((c) => (c.checked = valeur));
    document.dispatchEvent(new Event("change"));
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">Envoyer à la génération vidéo</p>
        <p className="text-sourdine">
          {moteur.id === "vace-lipsync"
            ? "Visage fidèle puis lip-sync : chaque plan coché est d'abord fait en « Visage fidèle » (visage, tenue, décor et gestes fidèles aux photos), puis le lip-sync fait bouger la bouche sur sa voix off. Seuls les plans qui ont leur morceau de voix off partent. Environ deux fois plus long."
            : moteur.id === "lipsync"
              ? "Lip-sync : seuls les plans cochés qui ont leur morceau de voix off partent (bouton « Découper la voix off » plus haut)."
              : "Cochez les plans à transformer en clips, ou envoyez d'un coup tous ceux qui n'ont pas encore de vidéo."}
        </p>
        {lipsyncPossible && !surLaVoix(moteur.id) && (
          <p className="mt-1 font-semibold text-amber-700">
            ⚠ Ce moteur n&apos;entend pas la voix off : la bouche ne suivra pas les paroles
            {moteur.id === "fidele-480" ? ", et la tenue est recopiée de la photo de référence du personnage" : ""}. Pour un
            personnage qui parle, choisissez « Visage fidèle puis lip-sync ».
          </p>
        )}
      </div>
      {moteurs.length > 1 ? (
        <select
          name="moteur"
          aria-label="Moteur de génération"
          className="champ w-auto text-sm"
          value={moteur.id}
          onChange={(e) => setMoteur(moteurs.find((m) => m.id === e.target.value) ?? moteurs[0])}
        >
          {moteurs.map((m) => (
            <option key={m.id} value={m.id}>
              {m.libelle}
            </option>
          ))}
        </select>
      ) : (
        <input type="hidden" name="moteur" value={moteur.id} />
      )}
      <button type="button" className="bouton-discret px-3 py-1.5 text-sm" onClick={() => toutCocher(coches === 0)}>
        {coches === 0 ? "Tout cocher" : "Tout décocher"}
      </button>
      <button
        type="submit"
        className="bouton"
        disabled={pending || pretsCoches === 0}
        title={coches > pretsCoches ? "Les plans sans photo, mouvement ou accord ne partent pas" : undefined}
        onClick={(e) => {
          if (
            !window.confirm(
              `Générer ${pretsCoches} clip${pretsCoches > 1 ? "s" : ""} ?`,
            )
          )
            e.preventDefault();
        }}
      >
        {pending && <Roue />}
        {pending ? "Envoi…" : `▶ Envoyer la sélection (${pretsCoches})`}
      </button>
      {creerPhotos && (
        <button
          type="submit"
          formAction={creerPhotos}
          className="bouton-discret"
          disabled={pending || decrits === 0}
          title="Crée les photos de départ des plans cochés qui ont une description, à partir des références du film"
          onClick={(e) => {
            const texte = `Créer ${decrits} photo${decrits > 1 ? "s" : ""} de départ ? Les photos actuelles de ces plans seront remplacées.`;
            if (!window.confirm(texte)) e.preventDefault();
          }}
        >
          🖼 Créer les photos ({decrits})
        </button>
      )}
      <button
        type="submit"
        formAction={supprimer}
        className="bouton-danger"
        disabled={pending || coches === 0}
        onClick={(e) => {
          if (
            !window.confirm(
              `Supprimer ${coches} plan${coches > 1 ? "s" : ""} et leurs clips ? Cette action est définitive.`,
            )
          )
            e.preventDefault();
        }}
      >
        Supprimer la sélection ({coches})
      </button>
      {prets > 0 && (
        <button
          type="submit"
          name="tous"
          value="1"
          className="bouton-discret"
          disabled={pending}
          onClick={(e) => {
            if (!window.confirm(`Générer ${prets} clip${prets > 1 ? "s" : ""} ?`))
              e.preventDefault();
          }}
        >
          Tous les nouveaux ({prets})
        </button>
      )}
    </div>
  );
}
