"use client";

import { Check, Download, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";

type Modele = { id: string; nom: string; role: string; installe: boolean; geres: boolean; total_go?: number; recu_go?: number; source?: string; telecharge?: boolean };
type Etat = {
  gpu: { nom: string; utilise_go: number; total_go: number; activite: number | null; temperature: number | null; watts: number | null } | null;
  ram: { utilise_go: number; total_go: number } | null;
  disque: { libre_go: number; total_go: number };
  modeles: Modele[] | null;
  moteurs: { nom: string; etat: string }[];
};
const ETAT_MOTEUR: Record<string, string> = { calcule: "calcule", attend: "en attente", charge: "chargé" };

function Jauge({ titre, valeur, max, texte }: { titre: string; valeur: number; max: number; texte: string }) {
  const pc = max > 0 ? Math.min(100, Math.round((100 * valeur) / max)) : 0;
  return (
    <div className="min-w-0">
      <div className="flex justify-between gap-2 text-sm">
        <span>{titre}</span>
        <span className="font-semibold tabular-nums">{texte}</span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface-2">
        <div className={`h-full transition-all ${pc > 95 ? "bg-red-500" : pc > 80 ? "bg-amber-500" : "bg-succes"}`} style={{ width: `${pc}%` }} />
      </div>
    </div>
  );
}

// Mesures prises sur le PC toutes les 5 secondes, et modèles installés
export function Materiel({ responsable }: { responsable: boolean }) {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    let actif = true;
    const lire = async () => {
      const r = await fetch("/api/action", { cache: "no-store" }).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!actif) return;
      if (r?.ok && d) {
        setEtat(d);
        setErreur(null);
      } else setErreur(d?.erreur ?? "Le site ne répond pas.");
    };
    lire();
    const boucle = setInterval(lire, 5000);
    return () => {
      actif = false;
      clearInterval(boucle);
    };
  }, []);

  async function ordre(ordre: "installer" | "arreter", modele?: string) {
    setOccupe(true);
    const r = await fetch("/api/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ordre, modele }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (r?.ok) setEtat((e) => (e ? { ...e, ...d } : e));
    else alert(d?.erreur ?? "Le site ne répond pas.");
    setOccupe(false);
  }

  if (!etat) return <p className="text-sourdine">{erreur ?? "Lecture du PC…"}</p>;
  const { gpu, ram, disque, modeles, moteurs } = etat;
  return (
    <div className="flex flex-col gap-5">
      {erreur ? <p className="message-erreur">Dernière lecture ratée : {erreur}</p> : null}
      <div className="carte flex flex-col gap-4 p-4">
        <h2 className="font-semibold">{gpu?.nom ?? "Carte graphique illisible"}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {gpu ? <Jauge titre="Carte graphique" valeur={gpu.activite ?? 0} max={100} texte={`${gpu.activite ?? "?"} % · ${gpu.temperature ?? "?"} °C`} /> : null}
          {gpu ? <Jauge titre="Mémoire de la carte (VRAM)" valeur={gpu.utilise_go} max={gpu.total_go} texte={`${gpu.utilise_go} / ${gpu.total_go} Go`} /> : null}
          {ram ? <Jauge titre="Mémoire du PC (RAM)" valeur={ram.utilise_go} max={ram.total_go} texte={`${ram.utilise_go} / ${ram.total_go} Go`} /> : null}
          <Jauge titre="Disque du PC" valeur={disque.total_go - disque.libre_go} max={disque.total_go} texte={`${disque.libre_go} Go libres`} />
        </div>
        <p className="text-sm text-sourdine">{moteurs.length ? `Moteurs : ${moteurs.map((m) => `${m.nom} (${ETAT_MOTEUR[m.etat] ?? m.etat})`).join(", ")}` : "Aucun moteur chargé. Ils se chargent et se déchargent tout seuls."}</p>
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold">Modèles</h2>
        <p className="text-sm text-sourdine">Une fois installés, ils n&apos;ont plus besoin d&apos;Internet.</p>
        {!modeles ? <p className="message-erreur">La liste des modèles est illisible en ce moment (Docker arrêté ?).</p> : null}
        {modeles?.map((m) => (
          <div key={m.id} className="carte flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-48 flex-1">
              <p className="font-medium">{m.nom}</p>
              <p className="text-xs text-sourdine">
                {m.role}
                {m.geres ? ` · ${m.total_go} Go · ${m.source}` : ""}
              </p>
              {m.geres && !m.installe && m.recu_go ? (
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                  <div className="degrade h-full" style={{ width: `${(100 * m.recu_go) / m.total_go!}%` }} />
                </div>
              ) : null}
            </div>
            {m.installe ? (
              <span className="flex items-center gap-1 text-sm text-succes">
                <Check className="size-4" aria-hidden /> Installé
              </span>
            ) : !m.geres ? (
              <span className="text-sm text-alerte">Absent</span>
            ) : (
              <>
                <span className="text-sm tabular-nums text-sourdine">
                  {m.recu_go} / {m.total_go} Go
                </span>
                {!responsable ? null : m.telecharge ? (
                  <button type="button" className="bouton-discret px-2 py-1 text-xs" disabled={occupe} onClick={() => ordre("arreter")}>
                    <X className="size-4" aria-hidden /> Arrêter
                  </button>
                ) : (
                  <button
                    type="button"
                    className="bouton px-3 py-1.5"
                    disabled={occupe}
                    onClick={() => confirm(`Télécharger ${m.nom} (${m.total_go} Go) sur le PC du studio ?`) && ordre("installer", m.id)}
                  >
                    {occupe ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />} {m.recu_go ? "Reprendre" : "Installer"}
                  </button>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
