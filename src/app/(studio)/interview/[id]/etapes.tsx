"use client";

import { ArrowDown, ArrowUp, Copy, Download, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import * as I from "@/lib/interview";
import type { Interview, Sequence } from "@/lib/interview";
import { CADRAGES, ORDRE_TYPES, ROLES, TYPES, type Cadrage, type Langue2, type Role } from "@/lib/interview-types";
import { type Avancement, produire, realiser, refaireImage, suivre, traduirePrompts } from "../actions";
import { CartesTypes } from "../cartes";
import { type VoixStudio, duree } from "./atelier";
import { type Changer, Champ, Reglages } from "./champs";

export type Outils = {
  id: string;
  i: Interview;
  changer: Changer;
  poser: (e: Interview) => void;
  liens: Record<string, string>;
  av: Avancement;
  setAv: (a: Avancement) => void;
  setErreur: (e: string) => void;
  voix: VoixStudio[];
  travail: boolean;
  faire: (quoi: string, f: () => Promise<void>) => Promise<void>;
  photoPersonne: (qui: string, f?: File) => unknown;
  deposerPhoto: (f: File | undefined, ranger: (x: Interview, chemin: string) => Interview) => unknown;
  obtenirScript: () => Promise<void>;
  comprendre: () => Promise<void>;
  decoupage: () => Promise<void>;
  mettreEnScene: (tout?: boolean) => Promise<void>;
  preparerTout: () => Promise<void>;
  filmer: () => Promise<void>;
  enregistrer: () => Promise<boolean>;
};

const LANGUES: [string, string][] = [["mg", "Malagasy"], ["fr", "Français"], ["en", "English"], ["es", "Español"], ["pt", "Português"], ["it", "Italiano"], ["de", "Deutsch"], ["ar", "العربية"], ["hi", "हिन्दी"], ["zh", "中文"], ["ja", "日本語"], ["ko", "한국어"], ["ru", "Русский"], ["sw", "Kiswahili"], ["tr", "Türkçe"], ["nl", "Nederlands"], ["ms", "Melayu"]];
const Vide = ({ children }: { children: React.ReactNode }) => <p className="py-6 text-center text-sourdine">{children}</p>;
const SANS_SEQUENCE = "Les séquences apparaissent ici après « Tout générer ».";
const ETATS: Record<string, string> = { en_cours: "En cours", en_attente: "En attente", terminee: "Prête", echouee: "Échec", annulee: "Arrêtée" };
const imageDe = ({ i, liens, av }: Outils, s: Sequence) => {
  const c = I.plateau(i, s);
  return c.chemin ? (liens[c.chemin] ?? "") : (av.images[i.images[c.cle]?.scene ?? ""]?.url ?? "");
};
const GENRES = { parle: "Parole", ecoute: "Écoute", coupe: "Plan de coupe" } as const;

// Pas encore de séquence : on peut les préparer sans rien filmer, pour les relire d'abord
function SansSequence({ i, travail, faire, decoupage }: Outils) {
  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center text-sourdine">
      <p>{SANS_SEQUENCE}</p>
      {i.script.length > 0 && <button type="button" className="bouton-discret" disabled={travail} onClick={() => void faire("Découpage…", decoupage)}>Préparer les séquences sans filmer</button>}
    </div>
  );
}

export function EtapeType({ i, changer }: Outils) {
  return (
    <CartesTypes
      types={ORDRE_TYPES}
      choisi={i.type}
      creer={(t) => {
        if (t !== i.type && (!i.sequences.length || window.confirm("Changer de type refait le découpage des séquences. Le script, les photos et la voix sont gardés. Continuer ?"))) changer((x) => I.changerType(x, t));
      }}
    />
  );
}

export function EtapeSujet(o: Outils) {
  const { i, changer } = o;
  const [libre, setLibre] = useState(![5, 10].includes(i.secondes));
  return (
    <>
      <Champ titre="Sujet" aide={i.source === "audio" ? "Facultatif : l'IA le trouve dans la voix off." : undefined}>
        <textarea className="champ" rows={3} value={i.sujet} onChange={(e) => changer((x) => ({ ...x, sujet: e.target.value }))} />
      </Champ>
      <Reglages i={i} changer={changer} etape="sujet" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Champ titre="Langue parlée">
          <select className="champ" value={i.langue} onChange={(e) => changer((x) => ({ ...x, langue: e.target.value }))}>
            {LANGUES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
          </select>
        </Champ>
        <Champ titre="Durée totale (s)" aide={i.source === "audio" ? "Celle de la voix off." : "Longueur du script écrit par l'IA."}>
          <input type="number" min={5} max={600} className="champ" disabled={i.source === "audio"} value={i.source === "audio" ? Math.round(i.audio?.duree ?? 0) : i.duree} onChange={(e) => changer((x) => ({ ...x, duree: Number(e.target.value) || 30 }))} />
        </Champ>
        <Champ titre="Durée d'une séquence" aide="S'applique au prochain découpage.">
          <span className="flex gap-2">
            <select className="champ" value={libre ? "libre" : i.secondes} onChange={(e) => { const l = e.target.value === "libre"; setLibre(l); if (!l) changer((x) => ({ ...x, secondes: Number(e.target.value) })); }}>
              <option value={5}>5 s</option><option value={10}>10 s</option><option value="libre">Autre</option>
            </select>
            {libre && <input aria-label="Secondes" type="number" min={3} max={15} className="champ w-20" value={i.secondes} onChange={(e) => changer((x) => ({ ...x, secondes: Math.min(15, Math.max(3, Number(e.target.value) || 5)) }))} />}
          </span>
        </Champ>
        <Champ titre="Format" aide="Autre format : écrit dans les prompts, la vidéo du studio garde le format choisi.">
          <span className="flex gap-2">
            <select className="champ" value={i.format} onChange={(e) => changer((x) => ({ ...x, format: e.target.value as Interview["format"], personnes: x.personnes.map((p) => ({ ...p, serre: "" })) }))}>
              <option>9:16</option><option>16:9</option><option>1:1</option>
            </select>
            <input aria-label="Autre format" className="champ w-24" placeholder="4:5…" value={i.formatLibre} onChange={(e) => changer((x) => ({ ...x, formatLibre: e.target.value }))} />
          </span>
        </Champ>
      </div>
    </>
  );
}

export function EtapePersonnes(o: Outils) {
  const { i, changer, liens, voix, travail } = o;
  const d = TYPES[i.type];
  const maj = (id: string, c: Partial<I.Personne>) => changer((x) => ({ ...x, personnes: x.personnes.map((p) => (p.id === id ? { ...p, ...c } : p)) }));
  const texte = (p: I.Personne, c: "apparence" | "tenue" | "accessoires", titre: string, aide: string) => (
    <Champ titre={titre}><input className="champ" value={p[c]} placeholder={aide} onChange={(e) => maj(p.id, { [c]: e.target.value })} /></Champ>
  );
  return (
    <>
      <p className="text-sm text-sourdine">
        La photo fixe le visage, le corps et les vêtements dans toutes les séquences.{i.decorPhoto && " Pour changer les vêtements ou les accessoires, cochez « Créer un nouveau décor »."}
      </p>
      {i.personnes.map((p) => (
        <fieldset key={p.id} className="grid gap-4 rounded-xl border border-ligne p-4 md:grid-cols-[9rem_1fr]">
          <legend className="px-2 text-sm font-semibold">{p.nom}</legend>
          {I.visible(p) ? (
            <label className="flex h-36 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed border-ligne text-center text-sm text-sourdine hover:border-accent">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {liens[p.photo] ? <img src={liens[p.photo]} alt={`Photo de ${p.nom}`} className="size-full object-cover object-top" /> : "Ajouter la photo"}
              <input type="file" accept="image/*" className="sr-only" disabled={travail} onChange={(e) => void o.photoPersonne(p.id, e.target.files?.[0])} />
            </label>
          ) : <p className="self-center text-sm text-sourdine">Voix seulement : cette personne n&apos;apparaît jamais à l&apos;image.</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Champ titre="Nom"><input className="champ" value={p.nom} maxLength={60} onChange={(e) => maj(p.id, { nom: e.target.value })} /></Champ>
            <Champ titre="Rôle">
              <select className="champ" value={p.role} onChange={(e) => maj(p.id, { role: e.target.value as Role })}>
                {d.roles.map((r) => <option key={r} value={r}>{ROLES[r].fr}</option>)}
              </select>
            </Champ>
            <Champ titre="Personne">
              <select className="champ" value={p.sexe} onChange={(e) => maj(p.id, { sexe: e.target.value as "femme" | "homme" })}><option value="femme">Femme</option><option value="homme">Homme</option></select>
            </Champ>
            {I.visible(p) && (
              <>
                {texte(p, "apparence", "Apparence", "Lue sur la photo")}
                {texte(p, "tenue", "Vêtements", "Ceux de la photo")}
                {texte(p, "accessoires", "Accessoires", "Ceux de la photo")}
                <Champ titre="Sur la photo">
                  <select className="champ" value={p.cote} onChange={(e) => maj(p.id, { cote: e.target.value as I.Personne["cote"], serre: "" })}>
                    <option value="">Seule sur la photo</option><option value="gauche">À gauche</option><option value="droite">À droite</option>
                  </select>
                </Champ>
              </>
            )}
            {i.source === "texte" && (
              <Champ titre="Voix">
                <select className="champ" value={p.voixId} onChange={(e) => maj(p.id, { voixId: e.target.value })}>
                  <option value="">Choisie automatiquement</option>
                  {voix.map((v) => <option key={v.id} value={v.id}>{v.nom} ({v.langue})</option>)}
                </select>
              </Champ>
            )}
            {i.personnes.length > 1 && (
              <button type="button" className="bouton-danger self-end justify-self-start" onClick={() => (!i.script.some((l) => l.qui === p.id) || window.confirm(`Les paroles de ${p.nom} passeront à une autre personne. Retirer ?`)) && changer((x) => I.lireInterview({ ...x, personnes: x.personnes.filter((q) => q.id !== p.id) }) ?? x)}>
                <Trash2 aria-hidden className="size-4" /> Retirer
              </button>
            )}
          </div>
        </fieldset>
      ))}
      {i.personnes.length < d.max && (
        <button type="button" className="bouton-discret self-start" onClick={() => changer((x) => {
          const role = d.roles.at(-1)!;
          let n = x.personnes.filter((p) => p.role === role).length;
          while (x.personnes.some((p) => p.nom === I.nouvellePersonne(role, n).nom)) n++;
          return { ...x, personnes: [...x.personnes, I.nouvellePersonne(role, n)], verifier: true };
        })}>Ajouter une personne</button>
      )}
    </>
  );
}

export function EtapeDecor(o: Outils) {
  const { i, changer, liens } = o;
  return (
    <>
      <p className="text-sm text-sourdine">
        {i.decorPhoto
          ? "Le décor de la photo est gardé tel quel : ces textes servent à l'IA et aux prompts. Cochez « Créer un nouveau décor » pour qu'ils changent l'image."
          : "L'IA crée ce décor, une image par caméra, avec les personnes de vos photos."}
      </p>
      <Reglages i={i} changer={changer} etape="decor" />
      {!i.decorPhoto && (
        <div className="flex items-center gap-4">
          <label className="flex h-28 w-44 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed border-ligne text-center text-sm text-sourdine hover:border-accent">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {liens[i.photoLieu] ? <img src={liens[i.photoLieu]} alt="Lieu" className="size-full object-cover object-top" /> : "Photo du lieu (facultatif)"}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => void o.deposerPhoto(e.target.files?.[0], (x, photoLieu) => ({ ...x, photoLieu }))} />
          </label>
          {i.photoLieu && <button type="button" className="bouton-danger" onClick={() => changer((x) => ({ ...x, photoLieu: "" }))}>Retirer</button>}
        </div>
      )}
    </>
  );
}

export function EtapeScript(o: Outils) {
  const { i, changer, travail, faire } = o;
  const [colle, setColle] = useState("");
  const maj = (id: string, c: Partial<I.Ligne>) => changer((x) => ({ ...x, script: x.script.map((l) => (l.id === id ? { ...l, ...c } : l)) }));
  const audio = i.source === "audio";
  return (
    <>
      {audio && i.script.length > 0 && (
        <p className="text-sm text-sourdine">Texte entendu dans la voix off. {i.personnes.length > 1 && "L'IA devine qui parle d'après le sens : vérifiez chaque ligne. "}Corriger un mot ne change pas la voix.</p>
      )}
      {!audio && i.langue === "mg" && <p className="text-sm text-sourdine">L&apos;IA du PC écrit mal le malgache : relisez chaque ligne, ou collez votre propre script.</p>}
      <ol className="flex flex-col gap-2">
        {i.script.map((l, n) => (
          <li key={l.id} className="grid items-start gap-2 sm:grid-cols-[11rem_1fr_auto]">
            <select aria-label={`Qui dit la ligne ${n + 1}`} className="champ" value={l.qui} onChange={(e) => maj(l.id, { qui: e.target.value })}>
              {i.personnes.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select>
            <div>
              <textarea aria-label={`Ligne ${n + 1}`} className="champ" rows={Math.max(1, Math.ceil(l.texte.length / 90))} value={l.texte} onChange={(e) => maj(l.id, { texte: e.target.value })} />
              {l.debut !== undefined && <span className="text-xs text-sourdine">{I.heure(l.debut)} – {I.heure(l.fin ?? l.debut)}{l.ton ? ` · ${l.ton}` : ""}</span>}
            </div>
            {!audio && <button type="button" aria-label={`Supprimer la ligne ${n + 1}`} className="bouton-danger" onClick={() => changer((x) => ({ ...x, script: x.script.filter((y) => y.id !== l.id) }))}><Trash2 className="size-4" /></button>}
          </li>
        ))}
      </ol>
      {!i.script.length && audio && <Vide>Le texte de la voix off apparaît ici après « Tout générer ».</Vide>}
      {!audio && (
        <details open={!i.script.length}>
          <summary className="cursor-pointer text-sm font-semibold">Coller mon script</summary>
          <textarea aria-label="Script à coller" className="champ mt-2" rows={5} placeholder={i.personnes.map((p) => `${p.nom} : …`).join("\n")} value={colle} onChange={(e) => setColle(e.target.value)} />
          <button type="button" className="bouton-discret mt-2" disabled={!colle.trim()} onClick={() => { changer((x) => ({ ...x, script: I.scriptColle(x, colle), sequences: [] })); setColle(""); }}>Utiliser ce script</button>
        </details>
      )}
      <div className="flex flex-wrap gap-3">
        {!audio && <button type="button" className="bouton-discret" onClick={() => changer((x) => ({ ...x, script: [...x.script, { id: crypto.randomUUID(), qui: x.personnes[0].id, texte: "" }] }))}>Ajouter une ligne</button>}
        {(audio ? i.audio : i.sujet) && (
          <button type="button" className="bouton-discret" disabled={travail} onClick={() => (!i.script.length || window.confirm("Remplacer le script actuel ?")) && void faire("Script…", o.obtenirScript)}>{audio ? "Réécouter la voix off" : i.script.length ? "Réécrire avec l'IA" : "Écrire avec l'IA"}</button>
        )}
        {i.sequences.length > 0 && <Redecouper {...o} />}
      </div>
    </>
  );
}

function Redecouper({ travail, faire, decoupage }: Outils) {
  return (
    <button type="button" className="bouton-discret" disabled={travail} onClick={() => window.confirm("Refaire toutes les séquences d'après le script et les réglages ? Les textes modifiés dans les séquences seront perdus.") && void faire("Découpage…", decoupage)}>
      <RefreshCw aria-hidden className="size-4" /> Refaire le découpage
    </button>
  );
}

export function EtapeRealisation(o: Outils) {
  const { i, changer, travail, faire } = o;
  return (
    <>
      <p className="text-sm text-sourdine">{TYPES[i.type].description} L&apos;IA suit ces consignes pour chaque séquence.</p>
      <Reglages i={i} changer={changer} etape="realisation" />
      <div className="flex flex-wrap gap-3">
        <button type="button" className="bouton-discret" disabled={travail || !i.script.length} onClick={() => void faire("Réglages…", o.comprendre)}>Proposer les réglages « Auto »</button>
        {i.sequences.length > 0 && <button type="button" className="bouton-discret" disabled={travail} onClick={() => window.confirm("Remplacer la mise en scène de toutes les séquences ?") && void faire("Mise en scène…", () => o.mettreEnScene(true))}>Refaire toute la mise en scène</button>}
      </div>
    </>
  );
}

export function EtapeStoryboard(o: Outils) {
  const { i, changer } = o;
  if (!i.sequences.length) return <SansSequence {...o} />;
  const temps = I.minutage(i.sequences);
  return (
    <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {i.sequences.map((s, k) => {
        const url = imageDe(o, s);
        const sujet = I.personne(i, s.genre === "ecoute" ? s.avec : s.qui)!;
        return (
          <li key={s.id} className="overflow-hidden rounded-xl border border-ligne">
            <button type="button" className="block w-full text-left" onClick={() => { changer((x) => ({ ...x, etape: 8 })); setTimeout(() => document.getElementById(`seq-${s.id}`)?.scrollIntoView({ block: "center" }), 60); }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {url ? <img src={url} alt="" className="h-48 w-full object-cover object-top" /> : <span className="flex h-40 items-center justify-center bg-surface-2 text-sm text-sourdine">Image créée à la production</span>}
              <span className="block p-3 text-sm">
                <span className="flex justify-between text-xs text-sourdine"><b className="text-encre">{k + 1}</b>{I.heure(temps[k].debut)} – {I.heure(temps[k].fin)}</span>
                <span className="mt-1 block font-semibold">{s.genre === "coupe" ? GENRES.coupe : `${sujet.nom} · ${GENRES[s.genre]}`}</span>
                <span className="line-clamp-2 text-sourdine">« {s.texte} »</span>
                <span className="mt-1 line-clamp-2 block">{s.gestes || s.image}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

const TITRES: Record<(typeof I.CHAMPS_MISE)[number], string> = { gestes: "Gestes", expression: "Expression", regard: "Regard", camera: "Mouvement de caméra", debutPose: "Position de départ", finPose: "Position finale", ecoute: "Réaction de celui qui écoute", image: "Image montrée" };

export function EtapeSequences(o: Outils) {
  const { i, changer, travail, faire, poser, av } = o;
  if (!i.sequences.length) return <SansSequence {...o} />;
  const temps = I.minutage(i.sequences);
  const maj = (id: string, c: Partial<Sequence>) => changer((x) => ({ ...x, sequences: x.sequences.map((s) => (s.id === id ? { ...s, ...c } : s)) }));
  const bouger = (k: number, d: -1 | 1) => changer((x) => { const s = [...x.sequences]; [s[k], s[k + d]] = [s[k + d], s[k]]; return { ...x, sequences: s }; });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-sourdine">{i.sequences.length} séquences · {I.heure(temps.at(-1)!.fin)}. Une séquence déjà filmée ne change qu&apos;avec « Refaire la vidéo ».</p>
        <Redecouper {...o} />
      </div>
      <ol className="flex flex-col gap-4">
        {i.sequences.map((s, k) => {
          const champs = I.CHAMPS_MISE.filter((c) => (s.genre === "coupe" ? c === "image" || c === "camera" : c !== "image" && (c !== "ecoute" || (s.genre === "parle" && I.visibles(i).length > 1))));
          const cadrages = i.decorPhoto ? I.cadragesPossibles(i, s.genre === "ecoute" ? s.avec : s.qui) : (Object.keys(CADRAGES) as Cadrage[]).filter((c) => c !== "detail" && c !== "ensemble" && (!CADRAGES[c].deux || (s.avec && s.genre === "parle")));
          return (
            <li key={s.id} id={`seq-${s.id}`} className="rounded-xl border border-ligne p-4">
              <div className="flex flex-wrap items-center gap-2">
                <b>Séquence {k + 1}</b>
                <span className="text-sm text-sourdine">{I.heure(temps[k].debut)} – {I.heure(temps[k].fin)} · {s.duree} s</span>
                {I.enSuite(i, k) && <span className="pastille bg-surface-2 text-sourdine">suite directe</span>}
                {!s.ia && (s.gestes || s.image) && <span className="pastille bg-surface-2 text-sourdine">mise en scène simple</span>}
                {av.videos[s.id]?.etat && <span className="pastille bg-accent/20 text-accent">Vidéo : {ETATS[av.videos[s.id].etat]}</span>}
                <span className="ml-auto flex">
                  <button type="button" className="p-2 disabled:opacity-30" aria-label={`Monter la séquence ${k + 1}`} disabled={k === 0} onClick={() => bouger(k, -1)}><ArrowUp className="size-4" /></button>
                  <button type="button" className="p-2 disabled:opacity-30" aria-label={`Descendre la séquence ${k + 1}`} disabled={k === i.sequences.length - 1} onClick={() => bouger(k, 1)}><ArrowDown className="size-4" /></button>
                  <button type="button" className="p-2" aria-label={`Copier la séquence ${k + 1}`} onClick={() => changer((x) => ({ ...x, sequences: x.sequences.flatMap((y) => (y.id === s.id ? [y, { ...y, id: crypto.randomUUID() }] : [y])) }))}><Copy className="size-4" /></button>
                  <button type="button" className="p-2 text-alerte" aria-label={`Supprimer la séquence ${k + 1}`} onClick={() => window.confirm(`Supprimer la séquence ${k + 1} ? Ses paroles ne seront plus dans la vidéo.`) && changer((x) => ({ ...x, sequences: x.sequences.filter((y) => y.id !== s.id) }))}><Trash2 className="size-4" /></button>
                </span>
              </div>
              <p className="my-3 text-sm">
                <b>{I.personne(i, s.qui)!.nom} :</b>{" "}
                {i.source === "audio" ? `« ${s.texte} »` : <textarea aria-label="Texte prononcé" className="champ mt-1" rows={2} maxLength={300} value={s.texte} onChange={(e) => maj(s.id, { texte: e.target.value, duree: Math.max(2, Math.round((e.target.value.split(/\s+/).filter(Boolean).length / I.MOTS_S + 0.4) * 2) / 2) })} />}
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Champ titre="Plan">
                  <select className="champ" value={s.genre} onChange={(e) => { const genre = e.target.value as Sequence["genre"]; maj(s.id, { genre, cadrage: genre === "coupe" ? "detail" : s.cadrage === "detail" ? "taille" : s.cadrage, prompt: "", ...(genre === "coupe" && !s.image ? { image: I.miseDeSecours({ ...i, sequences: i.sequences.map((y) => (y.id === s.id ? { ...y, genre } : y)) }, k).image } : {}) }); }}>
                    {I.visible(I.personne(i, s.qui)) && <option value="parle">{GENRES.parle}</option>}
                    {s.avec && s.duree <= I.MUET_MAX && <option value="ecoute">{GENRES.ecoute} : {I.personne(i, s.avec)?.nom}</option>}
                    {(s.duree <= I.MUET_MAX || s.genre === "coupe") && <option value="coupe">{GENRES.coupe}</option>}
                  </select>
                </Champ>
                {s.genre !== "coupe" && (
                  <Champ titre="Cadrage">
                    <select className="champ" value={s.cadrage} onChange={(e) => maj(s.id, { cadrage: e.target.value as Cadrage })}>
                      {[...new Set([s.cadrage, ...cadrages])].map((c) => <option key={c} value={c}>{CADRAGES[c].fr}</option>)}
                    </select>
                  </Champ>
                )}
                {champs.map((c) => (
                  <Champ key={c} titre={TITRES[c]}><textarea className="champ" rows={2} value={s[c]} onChange={(e) => maj(s.id, { [c]: e.target.value })} /></Champ>
                ))}
              </div>
              <button type="button" className="bouton-discret mt-3" disabled={travail} onClick={() => void faire(`Mise en scène de la séquence ${k + 1}…`, async () => {
                const r = await realiser(o.id, i, [k]);
                if ("erreur" in r) throw new Error(r.erreur);
                poser({ ...r.etat, sequences: r.etat.sequences.map((y) => (y.id === s.id ? { ...y, prompt: "" } : y)) });
              })}><RefreshCw aria-hidden className="size-4" /> Refaire la mise en scène</button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function Copier({ texte, children = "Copier" }: { texte: string; children?: React.ReactNode }) {
  const [fait, setFait] = useState(false);
  return (
    <button type="button" className="bouton-discret" onClick={() => void navigator.clipboard.writeText(texte).then(() => { setFait(true); setTimeout(() => setFait(false), 1500); })}>
      <Copy aria-hidden className="size-4" /> {fait ? "Copié" : children}
    </button>
  );
}

export function EtapePrompts(o: Outils) {
  const { id, i, travail, faire, poser, changer } = o;
  const [mode, setMode] = useState<I.Mode>("complet");
  if (!i.sequences.length) return <SansSequence {...o} />;
  const tous = i.sequences.map((_, k) => (mode === "complet" ? "" : `${k + 1}. `) + I.promptSequence(i, k, mode));
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Champ titre="Contenu">
          <select className="champ" value={mode} onChange={(e) => setMode(e.target.value as I.Mode)}>
            {(Object.keys(I.MODES) as I.Mode[]).map((m) => <option key={m} value={m}>{I.MODES[m]}</option>)}
          </select>
        </Champ>
        <Champ titre="Langue des prompts">
          <select className="champ" value={i.prompts} disabled={travail} onChange={(e) => { const l = e.target.value as Langue2; void faire("Traduction des prompts…", async () => { const r = await traduirePrompts(id, i, l); if ("erreur" in r) throw new Error(r.erreur); poser(r.etat); }); }}>
            <option value="en">English (conseillé pour les moteurs)</option><option value="fr">Français</option>
          </select>
        </Champ>
        <Copier texte={tous.join("\n\n")}>Tout copier</Copier>
      </div>
      <ol className="flex flex-col gap-3">
        {i.sequences.map((s, k) => {
          const p = I.promptSequence(i, k, mode);
          return (
            <li key={s.id} className="rounded-xl border border-ligne p-4">
              <div className="mb-2 flex items-center justify-between gap-3"><b>Séquence {k + 1}</b><Copier texte={p} /></div>
              {mode === "video" ? (
                <>
                  <textarea aria-label={`Prompt vidéo ${k + 1}`} className="champ font-mono text-sm!" rows={8} value={p} onChange={(e) => changer((x) => ({ ...x, sequences: x.sequences.map((y) => (y.id === s.id ? { ...y, prompt: e.target.value } : y)) }))} />
                  {s.prompt && <button type="button" className="lien mt-1 text-sm" onClick={() => changer((x) => ({ ...x, sequences: x.sequences.map((y) => (y.id === s.id ? { ...y, prompt: "" } : y)) }))}>Revenir au prompt du studio</button>}
                </>
              ) : <pre className="font-mono text-sm whitespace-pre-wrap">{p}</pre>}
            </li>
          );
        })}
      </ol>
    </>
  );
}

export function EtapeProduction(o: Outils) {
  const { id, i, av, setAv, travail, faire } = o;
  const [voulu, setVoulu] = useState<Record<string, string>>({});
  if (!i.sequences.length) return <SansSequence {...o} />;
  const manque = I.manques(i);
  const reste = i.sequences.filter((s) => !["terminee", "en_cours"].includes(av.videos[s.id]?.etat ?? ""));
  const cameras = I.plateaux(i);
  return (
    <>
      {manque.map((m) => <p key={m} className="message-erreur">{m}</p>)}
      {i.sequences.length > 60 && <p className="message-erreur">Le film assemble 60 séquences au plus : allongez les séquences à 10 s ou coupez la voix en deux.</p>}
      <h3 className="font-semibold">Images de départ</h3>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cameras.map((c) => {
          const scene = i.images[c.cle]?.scene ?? "";
          const im = av.images[scene];
          const url = c.chemin ? o.liens[c.chemin] : im?.url;
          return (
            <li key={c.cle} className="overflow-hidden rounded-xl border border-ligne text-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {url ? <img src={url} alt={c.titre} className="h-48 w-full object-cover object-top" /> : <span className="flex h-40 items-center justify-center bg-surface-2 text-sourdine">{im ? ETATS[im.etat] : "Pas encore créée"}</span>}
              <div className="flex flex-col gap-2 p-3">
                <b>{c.titre}</b>
                <span className="text-xs text-sourdine">Séquences {c.sequences.map((x) => i.sequences.findIndex((s) => s.id === x) + 1).join(", ")}{im?.etat === "en_cours" ? " · en cours" : ""}</span>
                {im?.erreur && <span className="text-xs text-alerte">{im.erreur}</span>}
                {!c.chemin && im && im.etat !== "en_cours" && (
                  <>
                    <input aria-label="Ce qui doit changer" className="champ text-sm!" placeholder="Ce qui doit changer" value={voulu[c.cle] ?? ""} onChange={(e) => setVoulu({ ...voulu, [c.cle]: e.target.value })} />
                    <button type="button" className="bouton-discret" disabled={travail} onClick={() => void faire("Nouvelle image…", async () => { const r = await refaireImage(id, scene, [c.tenue, voulu[c.cle]].filter(Boolean).join(". ")); if ("erreur" in r) throw new Error(r.erreur); setAv(await suivre(id)); })}>Refaire l&apos;image</button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        {cameras.some((c) => !c.chemin) && <button type="button" className="bouton-discret" disabled={travail || manque.length > 0} onClick={() => void faire("Images…", o.preparerTout)}>Créer seulement les images</button>}
        <button type="button" className="bouton" disabled={travail || manque.length > 0 || !reste.length} onClick={() => void faire("Production…", o.filmer)}>{reste.length ? `Filmer ${reste.length} séquence(s)` : "Tout est lancé"}</button>
        {reste.length > 0 && <span className="text-sm text-sourdine">≈ {duree(I.minutesDeCalcul(reste))} de calcul sur le PC</span>}
      </div>
      <h3 className="font-semibold">Vidéos</h3>
      <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {i.sequences.map((s, k) => {
          const v = av.videos[s.id];
          return (
            <li key={s.id} className="flex flex-col gap-2 rounded-xl border border-ligne p-3 text-sm">
              <span className="flex justify-between"><b>Séquence {k + 1}</b><span className="text-sourdine">{ETATS[v?.etat ?? ""] ?? "À faire"}</span></span>
              {v?.url && <video controls preload="none" src={v.url} poster={imageDe(o, s) || undefined} className="max-h-72 w-full rounded-lg bg-black" />}
              {v?.erreur && <span className="text-alerte">{v.erreur}</span>}
              {v?.etat && v.etat !== "en_cours" && (
                <button type="button" className="bouton-discret" disabled={travail} onClick={() => void faire(`Séquence ${k + 1}…`, async () => { await o.preparerTout(); const r = await produire(id, s.id, true); if ("erreur" in r) throw new Error(r.erreur); setAv(await suivre(id)); })}>Refaire la vidéo</button>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

export function EtapeMontage({ id, av, i }: Outils) {
  return (
    <>
      {av.film ? (
        <>
          <video controls src={av.film} className="max-h-[70vh] w-full rounded-xl bg-black" />
          <a href={av.film} download="interview.mp4" className="bouton self-start"><Download aria-hidden className="size-4" /> Télécharger (1080p, 30 images/s)</a>
        </>
      ) : <Vide>{i.sequences.length ? "Le film s'assemble tout seul quand toutes les vidéos sont prêtes." : SANS_SEQUENCE}</Vide>}
      <div className="flex flex-wrap gap-3">
        <Link className="bouton-discret" href={`/projets/${id}/clips`}>Tous les essais de chaque séquence</Link>
        <Link className="bouton-discret" href={`/projets/${id}/montage`}>Montage détaillé (sous-titres, musique…)</Link>
      </div>
    </>
  );
}
