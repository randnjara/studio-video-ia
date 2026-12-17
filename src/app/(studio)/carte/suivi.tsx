"use client";

import { Cpu, GraduationCap, MessageSquareText, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";

type Moteur = { groupe: string; nom: string; etat: "calcule" | "attend" | "charge" | "arrete"; en_cours: number; en_attente: number; depuis_ms: number | null; pic_go: number | null };
type Etat = {
  gpu: { nom: string; utilise_go: number; total_go: number; activite: number | null; temperature: number | null; watts: number | null; watts_max: number | null } | null;
  moteurs: Moteur[];
  texte: { modeles: string[]; en_pause: boolean };
  apprentissage: { conteneurs: { nom: string; statut: string }[]; progression: string | null; derniere_nouvelle: string | null };
  alertes: string[];
  heure_ms: number;
};

const PASTILLE = {
  calcule: { texte: "Calcule", classe: "bg-succes text-surface" },
  attend: { texte: "En attente", classe: "bg-amber-500 text-black" },
  charge: { texte: "Prêt (chargé)", classe: "bg-sky-500 text-black" },
  arrete: { texte: "Arrêté", classe: "bg-surface-2 text-sourdine" },
} as const;

function duree(depuis: number | null, maintenant: number) {
  if (!depuis) return "";
  const min = Math.max(0, Math.round((maintenant - depuis) / 60000));
  return min < 60 ? `depuis ${min} min` : `depuis ${Math.floor(min / 60)} h ${min % 60} min`;
}

function Jauge({ valeur, max, libelle }: { valeur: number; max: number; libelle: string }) {
  const pc = max > 0 ? Math.min(100, Math.round((valeur / max) * 100)) : 0;
  const couleur = pc > 95 ? "bg-red-500" : pc > 80 ? "bg-amber-500" : "bg-succes";
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{libelle}</span>
        <span className="font-semibold">{pc} %</span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface-2">
        <div className={`h-full ${couleur} transition-all`} style={{ width: `${pc}%` }} />
      </div>
    </div>
  );
}

export function SuiviCarte() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    const lire = async () => {
      try {
        const r = await fetch("/api/carte", { cache: "no-store" });
        const d = await r.json();
        if (!actif) return;
        if (!r.ok) setErreur(d.erreur ?? `Erreur ${r.status}`);
        else {
          setEtat(d);
          setErreur(null);
        }
      } catch {
        if (actif) setErreur("Le site ne répond pas.");
      }
    };
    lire();
    const id = setInterval(lire, 5000);
    return () => {
      actif = false;
      clearInterval(id);
    };
  }, []);

  if (!etat) return <p className="text-sourdine">{erreur ?? "Lecture de la carte…"}</p>;
  const { gpu, moteurs, texte, apprentissage, alertes, heure_ms } = etat;
  const actifs = moteurs.filter((m) => m.etat !== "arrete");
  const arretes = moteurs.filter((m) => m.etat === "arrete");
  const enApprentissage = apprentissage.conteneurs.length > 0;

  return (
    <div className="space-y-5">
      {erreur && <p className="rounded-xl bg-red-500/15 px-4 py-2 text-sm">Dernière lecture ratée : {erreur}</p>}

      {alertes.length > 0 ? (
        alertes.map((a) => (
          <p key={a} className="flex items-center gap-2 rounded-2xl border border-red-500/40 bg-red-500/15 px-4 py-3 font-semibold">
            <TriangleAlert className="size-5 shrink-0 text-red-500" aria-hidden /> {a}
          </p>
        ))
      ) : (
        <p className="rounded-2xl border border-succes/30 bg-succes-doux/60 px-4 py-3 font-semibold">Rien ne se chevauche sur la carte.</p>
      )}

      {gpu && (
        <section className="rounded-2xl border border-ligne bg-surface p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Cpu className="size-5" aria-hidden /> {gpu.nom}
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Jauge valeur={gpu.utilise_go} max={gpu.total_go} libelle={`Mémoire : ${gpu.utilise_go} / ${gpu.total_go} Go`} />
            <Jauge valeur={gpu.activite ?? 0} max={100} libelle="Activité" />
          </div>
          <p className="mt-3 text-sm text-sourdine">
            {gpu.temperature != null && `${gpu.temperature} °C`}
            {gpu.watts != null && ` · ${Math.round(gpu.watts)} W sur ${Math.round(gpu.watts_max ?? 0)} W`}
          </p>
        </section>
      )}

      <section className="rounded-2xl border border-ligne bg-surface p-5">
        <h2 className="text-lg font-semibold">Moteurs du studio</h2>
        <ul className="mt-3 divide-y divide-ligne">
          {[...actifs, ...arretes].map((m) => (
            <li key={m.groupe} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${PASTILLE[m.etat].classe}`}>{PASTILLE[m.etat].texte}</span>
              <span className="flex-1 font-medium">{m.nom}</span>
              <span className="text-sm text-sourdine">
                {m.en_cours > 0 && `${m.en_cours} en calcul ${duree(m.depuis_ms, heure_ms)}`}
                {m.en_attente > 0 && ` · ${m.en_attente} en attente`}
                {m.pic_go != null && ` · jusqu'à ${m.pic_go} Go`}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-ligne bg-surface p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <MessageSquareText className="size-5" aria-hidden /> IA texte (Qwen)
          </h2>
          <p className="mt-2">
            {texte.modeles.length > 0 ? (
              <>
                <span className={`mr-2 rounded-full px-2.5 py-0.5 text-xs font-bold ${PASTILLE.charge.classe}`}>Chargée</span>
                {texte.modeles.join(", ")}
              </>
            ) : (
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${PASTILLE.arrete.classe}`}>
                {texte.en_pause ? "En pause (carte laissée aux vidéos)" : "Non chargée"}
              </span>
            )}
          </p>
        </div>
        <div className="rounded-2xl border border-ligne bg-surface p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <GraduationCap className="size-5" aria-hidden /> Apprentissage de nuit
          </h2>
          <p className="mt-2">
            <span className={`mr-2 rounded-full px-2.5 py-0.5 text-xs font-bold ${enApprentissage ? PASTILLE.calcule.classe : PASTILLE.arrete.classe}`}>
              {enApprentissage ? "Apprend" : "Arrêté"}
            </span>
            {apprentissage.conteneurs.map((c) => c.nom.replace(/^appr-/, "")).join(", ")}
          </p>
          {apprentissage.progression && <p className="mt-2 truncate font-mono text-xs text-sourdine">{apprentissage.progression}</p>}
          {apprentissage.derniere_nouvelle && <p className="mt-2 text-sm text-sourdine">{apprentissage.derniere_nouvelle}</p>}
        </div>
      </section>
    </div>
  );
}
