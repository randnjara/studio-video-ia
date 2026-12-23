"use client";

import { Plus, Trash2 } from "lucide-react";
import { Depot } from "./depot";

export type Cle = { id: string; image: File | null; t: string };
export type Action = { id: string; debut: string; fin: string; texte: string };

export const nombre = (t: string) => (t.trim() ? Number(t.replace(",", ".")) : Number.NaN);
const ecrit = (t: number) => String(Math.round(t * 10) / 10);

// Images clés : la vidéo passe par chacune au moment choisi, la transition entre deux images est créée
export function ImagesCles({ cles, changer, duree }: { cles: Cle[]; changer: (c: Cle[]) => void; duree: number }) {
  const modifier = (id: string, m: Partial<Cle>) => changer(cles.map((c) => (c.id === id ? { ...c, ...m } : c)));
  const ajouter = () => {
    const derniere = Math.max(0, ...cles.map((c) => nombre(c.t) || 0));
    changer([...cles, { id: crypto.randomUUID(), image: null, t: ecrit(derniere + Math.max(1, (duree - derniere) / 2)) }]);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="etiquette mb-0">Images clés (Keyframes)</span>
        <button type="button" className="bouton-discret px-3 py-1.5 text-sm" onClick={ajouter}>
          <Plus className="size-4" aria-hidden /> Ajouter une image clé
        </button>
      </div>
      {cles.length ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {cles.map((c, i) => (
            <div key={c.id} className="flex min-w-0 flex-col gap-2">
              <Depot genre="image" titre={`Image clé ${i + 1}`} aide="La vidéo passe par cette image" fichier={c.image} choisir={(image) => modifier(c.id, { image })} />
              <div className="flex items-center gap-2 text-sm">
                <label className="flex min-w-0 flex-1 items-center gap-2">
                  à <input className="champ min-w-0" inputMode="decimal" value={c.t} onChange={(e) => modifier(c.id, { t: e.target.value })} aria-label={`Moment de l'image clé ${i + 1}, en secondes`} /> s
                </label>
                <button type="button" className="bouton-discret px-2 py-2 text-alerte" title="Supprimer cette image clé" aria-label={`Supprimer l'image clé ${i + 1}`} onClick={() => changer(cles.filter((x) => x.id !== c.id))}>
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// Timeline : ce que la personne fait, de quand à quand. Traits verticaux : images clés ; pointillés : début des séquences
export function Timeline({ actions, changer, cles, duree, coupes }: { actions: Action[]; changer: (a: Action[]) => void; cles: Cle[]; duree: number; coupes: number[] }) {
  const modifier = (id: string, m: Partial<Action>) => changer(actions.map((a) => (a.id === id ? { ...a, ...m } : a)));
  const ajouter = () => {
    const debut = Math.min(Math.max(0, ...actions.map((a) => nombre(a.fin) || 0)), Math.max(0, duree - 1));
    changer([...actions, { id: crypto.randomUUID(), debut: ecrit(debut), fin: ecrit(Math.min(duree, debut + 2)), texte: "" }]);
  };
  const pct = (t: number) => `${Math.min(100, Math.max(0, (100 * t) / duree))}%`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="etiquette mb-0">Timeline des mouvements</span>
        <button type="button" className="bouton-discret px-3 py-1.5 text-sm" onClick={ajouter}>
          <Plus className="size-4" aria-hidden /> Ajouter un mouvement
        </button>
      </div>
      {actions.length || cles.length ? (
        <div className="relative rounded-lg border border-ligne bg-surface-2/50 py-1" style={{ height: `${Math.max(1, actions.length) * 24 + 10}px` }} aria-hidden>
          {coupes.filter((t) => t > 0).map((t) => <span key={`c${t}`} className="absolute inset-y-0 border-l border-dashed border-sourdine/50" style={{ left: pct(t) }} />)}
          {actions.map((a, i) => {
            const [d, f] = [nombre(a.debut), nombre(a.fin)];
            return f > d ? (
              <span key={a.id} className="absolute h-5 truncate rounded bg-accent px-1.5 text-xs leading-5 text-accent-texte" style={{ left: pct(d), width: `calc(${pct(f)} - ${pct(d)})`, top: `${i * 24 + 5}px` }}>
                {a.texte || `Mouvement ${i + 1}`}
              </span>
            ) : null;
          })}
          {cles.map((c, i) => (nombre(c.t) >= 0 ? <span key={c.id} className="absolute inset-y-0 border-l-2 border-succes" style={{ left: pct(nombre(c.t)) }} title={`Image clé ${i + 1}`} /> : null))}
        </div>
      ) : null}
      {actions.map((a, i) => (
        <div key={a.id} className="grid grid-cols-[4.5rem_4.5rem_1fr_auto] items-start gap-2">
          <input className="champ px-2" inputMode="decimal" value={a.debut} onChange={(e) => modifier(a.id, { debut: e.target.value })} aria-label={`Début du mouvement ${i + 1}, en secondes`} title="Début (s)" />
          <input className="champ px-2" inputMode="decimal" value={a.fin} onChange={(e) => modifier(a.id, { fin: e.target.value })} aria-label={`Fin du mouvement ${i + 1}, en secondes`} title="Fin (s)" />
          <textarea rows={1} className="champ min-w-0 resize-y [field-sizing:content]" value={a.texte} onChange={(e) => modifier(a.id, { texte: e.target.value })} placeholder="Ce que la personne fait" aria-label={`Mouvement ${i + 1}`} />
          <button type="button" className="bouton-discret px-2 py-2.5 text-alerte" title="Supprimer ce mouvement" aria-label={`Supprimer le mouvement ${i + 1}`} onClick={() => changer(actions.filter((x) => x.id !== a.id))}>
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}
