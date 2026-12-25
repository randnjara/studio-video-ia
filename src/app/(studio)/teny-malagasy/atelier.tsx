"use client";

import { Check, FileUp, Languages, Trash2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type Moteur = { serveur: string; nom: string; genre: string; langues: string; traduit: boolean; actif: boolean; note: string; demandes: number; comprises: number };
type Mesure = { idees: number; total: number; entieres: number; demandes: number; rates: { mg: string; en: string; manque: string[] }[] };
type Etat = {
  moteurs: Moteur[];
  lexique: number;
  corrections: { id: number; mg: string; sens: string; utilisee: number }[];
  notes: { titre: string; n: number }[];
  demandes: { id: number; serveur: string; source: string; anglais: string | null; francais: string | null; manque: string | null; etat: string; secondes: number; cree: number }[];
  essais: { id: number; genre: string; resultat: Mesure; cree: number }[];
  mesure_en_cours: boolean;
};
type Essai = { en: string; fr: string; doutes: string[]; manque: string[]; mots: { mg: string; sens: string }[]; malgache: boolean };

async function appel<T>(corps?: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/malgache", corps ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) } : { cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erreur ?? `Erreur ${r.status}`);
  return d as T;
}
const pc = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);
const date = (s: number) => new Date(s * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

export function Atelier() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [texte, setTexte] = useState("");
  const [moteur, setMoteur] = useState("local-video");
  const [essai, setEssai] = useState<Essai | null>(null);
  const [mg, setMg] = useState("");
  const [sens, setSens] = useState("");

  const lire = useCallback(() => appel<Etat>().then(setEtat, (e: Error) => setErreur(e.message)), []);
  useEffect(() => {
    lire();
  }, [lire]);
  const mesure = etat?.mesure_en_cours;
  useEffect(() => {
    if (!mesure) return;
    const t = setInterval(lire, 8000);
    return () => clearInterval(t);
  }, [mesure, lire]);

  const faire = async <T,>(nom: string, corps: Record<string, unknown>, ensuite?: (r: T) => void) => {
    setOccupe(nom);
    setErreur(null);
    setFait(null);
    try {
      const r = await appel<T>({ action: nom, ...corps }); // à part : « ensuite?.(await …) » ne lance rien sans « ensuite »
      ensuite?.(r);
      await lire();
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setOccupe(null);
    }
  };

  const importer = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.(txt|md|csv|json)$/i.test(f.name)) return setErreur("TXT, CSV na JSON ihany no azo ampidirina.");
    if (f.size > 4_000_000) return setErreur("Lehibe loatra ilay fichier (4 Mo farafahabetsany).");
    const contenu = await f.text();
    await faire<{ corrections: number; notes: number }>("importer", { nom: f.name, contenu }, (r) => setFait(`Tafiditra: teny ${r.corrections}, naoty ${r.notes}.`));
  };

  const derniere = etat?.essais.find((e) => e.genre === "comprehension");
  return (
    <div className="space-y-6">
      {erreur && (
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3">
          <TriangleAlert className="size-5 shrink-0" aria-hidden /> {erreur}
        </p>
      )}
      {fait && <p role="status" className="flex items-center gap-2 rounded-xl border border-succes/40 bg-succes-doux/60 px-4 py-3"><Check className="size-5 shrink-0" aria-hidden /> {fait}</p>}

      <section className="carte space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Languages className="size-5" aria-hidden /> Andramo ny fehezanteny iray</h2>
        <textarea className="champ min-h-24 resize-y" aria-label="Fehezanteny malagasy" placeholder="Raiso amin'ny tanana ankavia ilay boaty manga, dia asehoy ny camera" value={texte} onChange={(e) => setTexte(e.target.value)} />
        <div className="flex flex-wrap items-center gap-3">
          <select className="champ w-auto" aria-label="Moteur" value={moteur} onChange={(e) => setMoteur(e.target.value)}>
            {(etat?.moteurs ?? []).filter((m) => m.traduit).map((m) => <option key={m.serveur} value={m.serveur}>{m.nom}</option>)}
          </select>
          <button type="button" className="bouton" disabled={!texte.trim() || occupe !== null} onClick={() => faire<Essai>("essayer", { texte, serveur: moteur }, setEssai)}>
            {occupe === "essayer" ? "Mieritreritra ny AI…" : "Jereo izay azon'ny AI"}
          </button>
        </div>
        {essai && (
          <div className="space-y-2 rounded-xl bg-surface-2/60 p-4">
            {!essai.malgache && <p className="text-sm text-sourdine">Tsy hita ho teny malagasy io: alefa amin&apos;ny AI tsy misy ovana.</p>}
            <p><span className="text-sourdine">Izay azony (frantsay):</span> {essai.fr}</p>
            <p><span className="text-sourdine">Alefa amin&apos;ny moteur:</span> {essai.en}</p>
            {essai.manque.length > 0 && <p className="text-amber-500">Mety diso na tsy ampy: {essai.manque.join(" ; ")}</p>}
            {essai.doutes.length > 0 && (
              <p className="flex flex-wrap items-center gap-2">Teny tsy azony antoka:
                {essai.doutes.map((d) => <button key={d} type="button" className="rounded-full border border-ligne px-3 py-1 text-sm hover:bg-surface-2" onClick={() => setMg(d)}>{d}</button>)}
              </p>
            )}
            <p className="text-sm text-sourdine">{essai.mots.map((m) => `${m.mg} = ${m.sens}`).join(" · ")}</p>
          </div>
        )}
      </section>

      <section className="carte space-y-3">
        <h2 className="text-lg font-semibold">Ampianaro teny</h2>
        <p className="text-sm text-sourdine">Raha misy diso, soraty eto ilay teny na fehezanteny sy ny tena dikany (malagasy, frantsay na anglisy). Ampiasaina avy hatrany izy.</p>
        <form
          className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            faire("corriger", { mg, sens }, () => {
              setMg("");
              setSens("");
              setFait("Voatadidy ilay teny.");
            });
          }}
        >
          <input className="champ" aria-label="Teny malagasy" placeholder="somaro" value={mg} onChange={(e) => setMg(e.target.value)} />
          <input className="champ" aria-label="Dikany" placeholder="lèvres" value={sens} onChange={(e) => setSens(e.target.value)} />
          <button className="bouton" disabled={!mg.trim() || !sens.trim() || occupe !== null}>Tehirizo</button>
        </form>
        <label className="bouton-discret inline-flex w-fit cursor-pointer items-center gap-2">
          <FileUp className="size-4" aria-hidden /> Hampiditra fichier (TXT, CSV, JSON)
          <input type="file" accept=".txt,.md,.csv,.json" className="sr-only" disabled={occupe !== null} onChange={(e) => { importer(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {etat && (
          <>
            <p className="text-sm text-sourdine">Rakibolana ao anatiny: teny {etat.lexique} · nampidirinao: {etat.corrections.length}</p>
            <ul className="divide-y divide-ligne">
              {etat.corrections.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 break-words"><b>{c.mg}</b> = {c.sens} <span className="text-sm text-sourdine">(nampiasaina in-{c.utilisee})</span></span>
                  <button type="button" aria-label={`Esory « ${c.mg} »`} className="rounded-lg p-2 hover:bg-surface-2" disabled={occupe !== null} onClick={() => faire("oublier", { id: c.id })}><Trash2 className="size-4" aria-hidden /></button>
                </li>
              ))}
              {etat.notes.map((n) => (
                <li key={n.titre} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 break-words">{n.titre} <span className="text-sm text-sourdine">(naoty {n.n})</span></span>
                  <button type="button" aria-label={`Esory « ${n.titre} »`} className="rounded-lg p-2 hover:bg-surface-2" disabled={occupe !== null} onClick={() => faire("oublier-note", { titre: n.titre })}><Trash2 className="size-4" aria-hidden /></button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="carte space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Fitsapana ny fahazoana</h2>
          <button type="button" className="bouton-discret" disabled={occupe !== null || !etat || mesure} onClick={() => faire("mesurer", {})}>{mesure ? "Mandrefy…" : "Refeso indray"}</button>
        </div>
        {derniere ? (
          <>
            <p>
              <b>{derniere.resultat.entieres}/{derniere.resultat.demandes}</b> ny fangatahana azo tanteraka, <b>{pc(derniere.resultat.idees, derniere.resultat.total)} %</b> ny hevitra hita <span className="text-sm text-sourdine">({date(derniere.cree)})</span>
            </p>
            {derniere.resultat.rates.map((r) => <p key={r.mg} className="text-sm"><b>{r.mg}</b><br /><span className="text-sourdine">→ {r.en || "tsy nisy valiny"}</span></p>)}
          </>
        ) : <p className="text-sourdine">Mbola tsy nisy fitsapana.</p>}
      </section>

      <section className="carte space-y-2">
        <h2 className="text-lg font-semibold">Ireo moteur</h2>
        <ul className="divide-y divide-ligne">
          {etat?.moteurs.map((m) => (
            <li key={m.serveur} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
              <span className="min-w-0 flex-1 basis-60"><b>{m.nom}</b><br />
                <span className="text-sm text-sourdine">
                  {m.traduit ? `Adika ho anglisy ny malagasy${m.demandes ? ` · azo ${m.comprises}/${m.demandes}` : " · mbola tsy nampiasaina tamin'ny malagasy"}` : m.genre === "voix" ? "Tononina amin'ny teny malagasy ny soratra, tsy adika" : "Tsy mampiasa soratra"}
                  {m.note ? ` · ${m.note}` : ""}
                </span>
              </span>
              {m.traduit && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={m.actif} disabled={occupe !== null} onChange={(e) => faire("moteur", { serveur: m.serveur, actif: e.target.checked })} /> Fandikana
                </label>
              )}
            </li>
          ))}
        </ul>
      </section>

      {etat && etat.demandes.length > 0 && (
        <section className="carte space-y-2">
          <h2 className="text-lg font-semibold">Izay azon&apos;ny AI farany teo</h2>
          <ul className="divide-y divide-ligne">
            {etat.demandes.map((d) => (
              <li key={d.id} className="space-y-1 py-3 text-sm">
                <p className="break-words"><b>{d.source}</b></p>
                {d.etat === "compris" ? <p className="break-words">{d.francais}<br /><span className="text-sourdine">{d.anglais}</span></p> : <p className="text-amber-500">Tsy azo: nalefa araka izay nosoratanao.</p>}
                {d.manque && <p className="text-amber-500">Hamarino: {d.manque}</p>}
                <p className="text-sourdine">{etat.moteurs.find((m) => m.serveur === d.serveur)?.nom ?? d.serveur} · {date(d.cree)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
