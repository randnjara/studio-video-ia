"use client";

import { Copy, Eye, EyeOff, Lock, LockOpen, Mic, PersonStanding, Plus, Redo2, Scissors, SlidersHorizontal, Trash2, Undo2, X } from "lucide-react";
import { useRef, useState } from "react";
import { Depot } from "./depot";
import { Onde, useOnde } from "./onde";

export type Cle = { id: string; image: File | null; t: string; d?: string }; // d : durée choisie, quand chaque image est une scène
export type Action = { id: string; debut: string; fin: string; texte: string };

export const nombre = (t: string) => (t.trim() ? Number(t.replace(",", ".")) : Number.NaN);
const ecrit = (t: number) => String(Math.round(t * 10) / 10);

// Images clés : chacune commence une autre scène (coupe nette), ou la vidéo passe par chacune au moment choisi (mouvement continu)
export function ImagesCles({ cles, changer, duree, scenes, changerScenes, depart, changerDepart, finale, changerFinale }: { cles: Cle[]; changer: (c: Cle[]) => void; duree: number; scenes: boolean; changerScenes: (v: boolean) => void; depart: string; changerDepart: (v: string) => void; finale: string | null; changerFinale: (v: string) => void }) {
  const [toutes, setToutes] = useState("");
  const modifier = (id: string, m: Partial<Cle>) => changer(cles.map((c) => (c.id === id ? { ...c, ...m } : c)));
  const ajouter = () => {
    const derniere = Math.max(0, ...cles.map((c) => nombre(c.t) || 0));
    changer([...cles, { id: crypto.randomUUID(), image: null, t: ecrit(derniere + Math.max(1, (duree - derniere) / 2)), d: cles.at(-1)?.d || "1" }]);
  };
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[15px] leading-tight font-semibold">Images clés (Keyframes)</span>
      {cles.length ? (
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <select className="champ w-auto! min-w-0 flex-1 px-2! py-1! text-sm!" aria-label="Ce que sont les images clés" value={scenes ? "scenes" : "passage"} onChange={(e) => changerScenes(e.target.value === "scenes")}>
            <option value="scenes">Scènes différentes (autre personne, autre lieu)</option>
            <option value="passage">Même personne (le mouvement passe par l&apos;image)</option>
          </select>
          {scenes ? (
            <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <Secondes titre="Image de départ" nom="Durée de la scène 1, en secondes" valeur={depart} changer={changerDepart} />
              {finale === null ? null : <Secondes titre="Image finale" nom="Durée de la dernière scène, en secondes" valeur={finale} changer={changerFinale} />}
              <Secondes titre="Toutes" nom="Même durée pour toutes les scènes, en secondes" valeur={toutes} changer={(v) => {
                setToutes(v);
                if (!(nombre(v) > 0)) return;
                changerDepart(v);
                changerFinale(v);
                changer(cles.map((c) => ({ ...c, d: v })));
              }} />
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
        {cles.map((c, i) => (
          <div key={c.id} className="flex min-w-0 flex-col gap-1">
            <Depot mini genre="image" titre={scenes ? `Scène ${i + 2}` : `Image clé ${i + 1}`} aide={scenes ? "Une nouvelle scène commence sur cette image" : "La vidéo passe par cette image"} fichier={c.image} choisir={(image) => modifier(c.id, { image })} />
            <div className="flex items-center gap-1 text-xs">
              {scenes ? "dure" : "à"}
              <input className="min-w-0 flex-1 rounded border border-ligne bg-surface px-1 py-0.5 text-encre" inputMode="decimal" value={scenes ? (c.d ?? "") : c.t} onChange={(e) => modifier(c.id, scenes ? { d: e.target.value } : { t: e.target.value })} aria-label={scenes ? `Durée de la scène ${i + 2}, en secondes` : `Moment de l'image clé ${i + 1}, en secondes`} />
              s
              <button type="button" className="text-alerte" title="Supprimer cette image clé" aria-label={`Supprimer l'image clé ${i + 1}`} onClick={() => changer(cles.filter((x) => x.id !== c.id))}>
                <X className="size-4" aria-hidden />
              </button>
            </div>
          </div>
        ))}
        <button type="button" className="bouton h-8 min-w-0 p-0!" title="Ajouter une image clé" aria-label="Ajouter une image clé" onClick={ajouter}>
          <Plus className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function Secondes({ titre, nom, valeur, changer }: { titre: string; nom: string; valeur: string; changer: (v: string) => void }) {
  return (
    <label className="flex items-center gap-1">
      {titre}
      <input className="w-12 rounded border border-ligne bg-surface px-1 py-0.5 text-encre" inputMode="decimal" value={valeur} onChange={(e) => changer(e.target.value)} aria-label={nom} /> s
    </label>
  );
}

// Mouvements de la timeline, avec annuler / rétablir (la frappe d'un même texte ne compte qu'une fois)
export function useMouvements() {
  const [h, setH] = useState<{ avant: Action[][]; ici: Action[]; apres: Action[][]; quand: number }>({ avant: [], ici: [], apres: [], quand: 0 });
  const changer = (ici: Action[]) => {
    const quand = Date.now();
    setH((x) => {
      const frappe = ici.length === x.ici.length && quand - x.quand < 1200 && x.avant.length > 0;
      return { avant: frappe ? x.avant : [...x.avant.slice(-49), x.ici], ici, apres: [], quand };
    });
  };
  const annuler = () => setH((x) => (x.avant.length ? { avant: x.avant.slice(0, -1), ici: x.avant.at(-1)!, apres: [x.ici, ...x.apres], quand: 0 } : x));
  const retablir = () => setH((x) => (x.apres.length ? { avant: [...x.avant, x.ici], ici: x.apres[0], apres: x.apres.slice(1), quand: 0 } : x));
  return { actions: h.ici, changer, annuler: h.avant.length ? annuler : undefined, retablir: h.apres.length ? retablir : undefined };
}

const PAS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];

// Timeline : ce que la personne fait, de quand à quand, au-dessus de la voix.
// Traits verts : images clés ; pointillés : début des séquences ; curseur doré : moment affiché dans l'aperçu.
export function Timeline({
  mouvements: { actions, changer, annuler, retablir }, cles, duree, coupes, temps, aller, voix, vignette, verrouVoix, changerVerrouVoix,
}: {
  mouvements: ReturnType<typeof useMouvements>;
  cles: Cle[];
  duree: number;
  coupes: number[];
  temps: number;
  aller: (t: number) => void;
  voix: File | null;
  vignette: string | null;
  verrouVoix: boolean;
  changerVerrouVoix: (v: boolean) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [voir, setVoir] = useState({ mouvements: true, voix: true });
  const [verrou, setVerrou] = useState(false);
  const regle = useRef<HTMLDivElement>(null);
  const onde = useOnde(voix, 900);
  const select = actions.find((a) => a.id === choisi);
  const modifier = (id: string, m: Partial<Action>) => changer(actions.map((a) => (a.id === id ? { ...a, ...m } : a)));
  const ajouter = () => {
    const debut = Math.min(Math.max(0, ...actions.map((a) => nombre(a.fin) || 0)), Math.max(0, duree - 1));
    const id = crypto.randomUUID();
    changer([...actions, { id, debut: ecrit(debut), fin: ecrit(Math.min(duree, debut + 2)), texte: "" }]);
    setChoisi(id);
  };
  const coupable = select && temps > nombre(select.debut) + 0.1 && temps < nombre(select.fin) - 0.1;
  const couper = () => {
    if (!select || !coupable) return;
    changer(actions.flatMap((a) => (a.id === select.id ? [{ ...a, fin: ecrit(temps) }, { ...a, id: crypto.randomUUID(), debut: ecrit(temps) }] : [a])));
  };
  const dupliquer = () => {
    if (!select) return;
    const long = nombre(select.fin) - nombre(select.debut) || 1;
    const debut = Math.min(nombre(select.fin) || 0, Math.max(0, duree - long));
    const id = crypto.randomUUID();
    changer([...actions, { ...select, id, debut: ecrit(debut), fin: ecrit(Math.min(duree, debut + long)) }]);
    setChoisi(id);
  };
  const supprimer = (id: string) => changer(actions.filter((a) => a.id !== id));

  // Deux mouvements en même temps : une ligne chacun
  const lignes: number[] = [];
  const places = actions.map((a) => {
    const [d, f] = [nombre(a.debut), nombre(a.fin)];
    if (!(f > d)) return null;
    let l = lignes.findIndex((fin) => fin <= d + 0.001);
    if (l < 0) l = lignes.push(0) - 1;
    lignes[l] = f;
    return { a, d, f, l };
  });
  const hauteur = Math.max(1, lignes.length) * 34;
  const pct = (t: number) => `${Math.min(100, Math.max(0, (100 * t) / duree))}%`;
  const pas = PAS.find((p) => duree / p <= 11 * zoom) ?? Math.ceil(duree / 10);
  const reperes = Array.from({ length: Math.floor(duree / pas + 0.001) + 1 }, (_, i) => Math.round(i * pas * 100) / 100);
  const viser = (e: React.PointerEvent) => {
    if (e.type === "pointermove" && !(e.buttons & 1)) return;
    const r = regle.current!.getBoundingClientRect();
    aller(Math.min(duree, Math.max(0, ((e.clientX - r.left) / r.width) * duree)));
  };
  const O = "flex items-center justify-center px-2.5 py-1.5 transition hover:text-accent disabled:opacity-35";
  const G = "flex overflow-hidden rounded-lg border border-ligne bg-surface-2/60";
  const piste = (Icone: typeof Mic, nom: string, visible: boolean, voirPiste: () => void, ferme: boolean, fermer: () => void, h: number) => (
    <div className="flex items-center gap-1.5 rounded-lg border border-ligne bg-surface-2/60 px-2 sm:gap-2.5 sm:px-3" style={{ height: h }}>
      <Icone className="size-5 shrink-0" aria-hidden />
      <span className="hidden min-w-0 flex-1 truncate font-semibold sm:block">{nom}</span>
      <button type="button" onClick={voirPiste} title={visible ? `Masquer la piste ${nom}` : `Afficher la piste ${nom}`} aria-label={visible ? `Masquer la piste ${nom}` : `Afficher la piste ${nom}`}>
        {visible ? <Eye className="size-5" aria-hidden /> : <EyeOff className="size-5 text-sourdine" aria-hidden />}
      </button>
      <button type="button" onClick={fermer} aria-pressed={ferme} title={ferme ? `Déverrouiller la piste ${nom}` : `Verrouiller la piste ${nom}`} aria-label={ferme ? `Déverrouiller la piste ${nom}` : `Verrouiller la piste ${nom}`}>
        {ferme ? <Lock className="size-4 text-or" aria-hidden /> : <LockOpen className="size-4" aria-hidden />}
      </button>
    </div>
  );
  return (
    <section className="panneau flex flex-col gap-1.5 px-3 pt-1.5 pb-2.5 md:px-6" aria-label="Timeline des mouvements">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="tuile tuile-chaude" aria-hidden>
          <SlidersHorizontal className="size-[18px]" />
        </span>
        <h2 className="mr-auto text-xl">Timeline des mouvements</h2>
        <label className="flex items-center gap-1.5 text-lg" title="Zoom de la timeline">
          −<input type="range" min={1} max={6} step={0.25} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom de la timeline" className="w-24" />+
        </label>
        <button type="button" className="bouton px-3! py-1! text-[15px] md:ml-10" onClick={ajouter} disabled={verrou}>
          <Plus className="size-5" aria-hidden /> Ajouter un mouvement
        </button>
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 sm:grid-cols-[256px_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <div className="flex h-[34px] items-start gap-3">
            <div className={G}>
              <button type="button" className={O} disabled={!annuler || verrou} onClick={annuler} title="Annuler" aria-label="Annuler"><Undo2 className="size-[18px]" aria-hidden /></button>
              <button type="button" className={O} disabled={!retablir || verrou} onClick={retablir} title="Rétablir" aria-label="Rétablir"><Redo2 className="size-[18px]" aria-hidden /></button>
            </div>
            <div className="hidden gap-2 sm:flex">
              <button type="button" className={`${G} ${O}`} disabled={!coupable || verrou} onClick={couper} title="Couper le mouvement choisi au curseur" aria-label="Couper le mouvement choisi au curseur"><Scissors className="size-[18px]" aria-hidden /></button>
              <button type="button" className={`${G} ${O}`} disabled={!select || verrou} onClick={dupliquer} title="Dupliquer le mouvement choisi" aria-label="Dupliquer le mouvement choisi"><Copy className="size-[18px]" aria-hidden /></button>
              <button type="button" className={`${G} ${O}`} disabled={!select || verrou} onClick={() => select && supprimer(select.id)} title="Supprimer le mouvement choisi" aria-label="Supprimer le mouvement choisi"><Trash2 className="size-[18px]" aria-hidden /></button>
            </div>
          </div>
          {piste(PersonStanding, "Mouvements", voir.mouvements, () => setVoir({ ...voir, mouvements: !voir.mouvements }), verrou, () => setVerrou(!verrou), hauteur)}
          {piste(Mic, "Voix", voir.voix, () => setVoir({ ...voir, voix: !voir.voix }), verrouVoix, () => changerVerrouVoix(!verrouVoix), 36)}
        </div>
        <div className="overflow-x-auto overflow-y-hidden">
          <div ref={regle} className="relative flex flex-col gap-1" style={{ width: `${zoom * 100}%` }}>
            <div className="relative h-[34px] cursor-pointer touch-none border-b border-accent/60 select-none" onPointerDown={viser} onPointerMove={viser}>
              {reperes.map((t) => (
                <span key={t} className={`absolute top-0 text-[13px] ${t === 0 ? "" : t >= duree - 0.001 ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: pct(t) }}>
                  {t}s
                </span>
              ))}
              <span className="absolute inset-x-0 bottom-0 h-1.5" style={{ backgroundImage: "linear-gradient(90deg, var(--accent-lisible) 1px, transparent 1px)", backgroundSize: `${((pas / 5) * 100) / duree}% 100%` }} />
            </div>
            <div className="relative rounded-md bg-surface-2/40" style={{ height: hauteur }}>
              {voir.mouvements
                ? places.map((p, i) =>
                    p ? (
                      <button
                        key={p.a.id}
                        type="button"
                        onClick={() => setChoisi(p.a.id)}
                        title={p.a.texte || `Mouvement ${i + 1}`}
                        className={`absolute flex h-[31px] items-center gap-2 overflow-hidden rounded-md border px-2 text-left text-xs text-white ${choisi === p.a.id ? "border-or" : "border-[#b06bff]"}`}
                        style={{ left: pct(p.d), width: `calc(${pct(p.f)} - ${pct(p.d)})`, top: p.l * 34 + 1, backgroundImage: "linear-gradient(180deg, #8f35ef, #5a1bbd)" }}
                      >
                        {vignette ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={vignette} alt="" className="h-full w-10 shrink-0 object-cover object-top" />
                        ) : null}
                        <span className="truncate">{p.a.texte || `Mouvement ${i + 1}`}</span>
                      </button>
                    ) : null,
                  )
                : null}
              {!actions.length && voir.mouvements ? <span className="absolute inset-0 flex items-center px-3 text-xs text-sourdine">Facultatif : ajoutez un mouvement pour choisir son moment.</span> : null}
            </div>
            <div className="relative h-9 overflow-hidden rounded-md border border-[#1fb7c9]/70 bg-[#04233f]">
              {voir.voix && voix ? <Onde valeurs={onde} couleur="#25e4ee" className="h-full w-full text-[#25e4ee]" /> : null}
              {!voix ? <span className="absolute inset-0 flex items-center px-3 text-xs text-[#a9dbe8]">Aucune voix</span> : null}
            </div>
            <div className="pointer-events-none absolute inset-x-0 top-[34px] bottom-0" aria-hidden>
              {coupes.filter((t) => t > 0).map((t) => <span key={`c${t}`} className="absolute inset-y-0 border-l border-dashed border-white/60" style={{ left: pct(t) }} />)}
              {cles.map((c, i) => (nombre(c.t) >= 0 ? <span key={c.id} className="absolute inset-y-0 border-l-2 border-succes" style={{ left: pct(nombre(c.t)) }} title={`Image clé ${i + 1}`} /> : null))}
            </div>
            <div className="pointer-events-none absolute inset-y-0 z-10" style={{ left: pct(temps) }} aria-hidden>
              <span className="absolute top-3.5 -left-2.5 h-4 w-5 bg-or [clip-path:polygon(0_0,100%_0,100%_45%,50%_100%,0_45%)]" />
              <span className="absolute top-5 bottom-0 -left-px w-0.5 bg-or" />
            </div>
          </div>
        </div>
      </div>
      {actions.map((a, i) => (
        <div key={a.id} className={`grid grid-cols-[4.5rem_4.5rem_1fr_auto] items-start gap-2 rounded-lg ${choisi === a.id ? "ring-1 ring-or/70" : ""}`} onFocus={() => setChoisi(a.id)}>
          <input className="champ px-2! py-1.5!" disabled={verrou} inputMode="decimal" value={a.debut} onChange={(e) => modifier(a.id, { debut: e.target.value })} aria-label={`Début du mouvement ${i + 1}, en secondes`} title="Début (s)" />
          <input className="champ px-2! py-1.5!" disabled={verrou} inputMode="decimal" value={a.fin} onChange={(e) => modifier(a.id, { fin: e.target.value })} aria-label={`Fin du mouvement ${i + 1}, en secondes`} title="Fin (s)" />
          <textarea rows={1} className="champ min-w-0 resize-y py-1.5! [field-sizing:content]" disabled={verrou} value={a.texte} onChange={(e) => modifier(a.id, { texte: e.target.value })} placeholder="Ce que la personne fait" aria-label={`Mouvement ${i + 1}`} />
          <button type="button" className="bouton-discret px-2! py-2! text-alerte" disabled={verrou} title="Supprimer ce mouvement" aria-label={`Supprimer le mouvement ${i + 1}`} onClick={() => supprimer(a.id)}>
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      ))}
    </section>
  );
}
