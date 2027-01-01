"use client";

import { strFromU8, unzipSync } from "fflate";
import { FileText, Loader2, MapPin, Plus, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import { ViderFormulaire } from "@/components/vider-formulaire";
import { useBrouillon } from "@/lib/brouillon";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { SCENARIO_MAX, clipsDuTexte } from "@/lib/scenario";
import type { VoixRapide } from "../rapide/creation-rapide";
import { confierFilm, creerFilm } from "./actions";
import { LIBELLE_ETAT } from "./libelles";

type Photo = { cle: string; fichier: File; url: string; nom: string; sexe: "homme" | "femme"; voix: string };
export type FilmListe = { id: string; titre: string; etat: string };

const DUREES = [
  { s: 0, libelle: "Selon le scénario" },
  { s: 60, libelle: "1 minute" },
  { s: 120, libelle: "2 minutes" },
  { s: 300, libelle: "5 minutes" },
  { s: 600, libelle: "10 minutes" },
  { s: 1200, libelle: "20 minutes" },
  { s: 1800, libelle: "30 minutes" },
  { s: 3600, libelle: "60 minutes" },
];

// « IMG_2045.jpg » n'est pas un nom : laissé vide ; « rabe.jpg » donne « Rabe »
const nomDuFichier = (f: File) => {
  const n = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return /\d{3,}|whatsapp|screenshot|capture/i.test(n) ? "" : n.charAt(0).toUpperCase() + n.slice(1);
};

// Scénario en fichier texte ou Word (.docx : un ZIP dont on garde les paragraphes)
async function lireFichier(f: File): Promise<string> {
  if (!/\.docx$/i.test(f.name)) return f.text();
  const xml = unzipSync(new Uint8Array(await f.arrayBuffer()))["word/document.xml"];
  if (!xml) throw new Error("Document Word illisible.");
  const t = document.createElement("textarea");
  t.innerHTML = strFromU8(xml)
    .replace(/<w:(?:br|cr)[^>]*\/>/g, "\n")
    .replace(/<w:tab\/>/g, " ")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "");
  return t.value.trim();
}

// Page Film & Série : la création habituelle, ou le film long
export function BasculeFilm({ children, voix, films }: { children: ReactNode; voix: VoixRapide[]; films: FilmListe[] }) {
  const [long, setLong] = useState(false);
  useBrouillon("film-onglet", { long: [long, setLong] });
  return (
    <div className="flex flex-col gap-5">
      <div className="mx-auto flex gap-1 rounded-full border border-ligne bg-surface-2/60 p-1 text-sm font-semibold">
        {[false, true].map((x) => (
          <button key={String(x)} type="button" onClick={() => setLong(x)} aria-pressed={long === x} className={`rounded-full px-5 py-1.5 transition ${long === x ? "degrade text-white" : "text-encre/75 hover:text-encre"}`}>
            {x ? "Film long" : "Vidéo courte"}
          </button>
        ))}
      </div>
      <div className={long ? "hidden" : ""}>{children}</div>
      {long && <FilmLong voix={voix} films={films} />}
    </div>
  );
}

const avecUrl = (l: Photo[]) => l.filter((p) => p.fichier).map((p) => ({ ...p, url: URL.createObjectURL(p.fichier) }));

function FilmLong({ voix, films }: { voix: VoixRapide[]; films: FilmListe[] }) {
  const router = useRouter();
  const [titre, setTitre] = useState("");
  const [scenario, setScenario] = useState("");
  const [format, setFormat] = useState("16:9");
  const [secondes, setSecondes] = useState(0);
  const [personnages, setPersonnages] = useState<Photo[]>([]);
  const [lieux, setLieux] = useState<Photo[]>([]);
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const fichierTexte = useRef<HTMLInputElement>(null);
  const brouillon = useBrouillon("film-long", {
    titre: [titre, setTitre], scenario: [scenario, setScenario], format: [format, setFormat], secondes: [secondes, setSecondes], personnages: [personnages, (l: Photo[]) => setPersonnages(avecUrl(l))], lieux: [lieux, (l: Photo[]) => setLieux(avecUrl(l))],
  });

  const photos = [...personnages, ...lieux];
  const sansNom = photos.some((p) => !p.nom.trim());
  const manque = !scenario.trim() ? "Ajoutez le scénario." : !photos.length ? "Ajoutez au moins une photo de personnage ou de lieu." : sansNom ? "Donnez un nom à chaque photo, comme dans le scénario." : null;
  const estime = scenario.trim() ? (secondes || clipsDuTexte(scenario) * 5) : 0;

  async function envoyer() {
    if (manque || etape) return;
    setErreur(null);
    try {
      setEtape("Création du film…");
      const film = await creerFilm({ titre, format, scenario });
      if ("erreur" in film) throw new Error(film.erreur);
      const refs = [];
      for (const [i, p] of photos.entries()) {
        setEtape(`Envoi des photos : ${i + 1} / ${photos.length}…`);
        refs.push({ nom: p.nom, genre: lieux.includes(p) ? ("lieu" as const) : ("personnage" as const), chemin: await envoyerPhoto(film.id, p.fichier), sexe: p.sexe, voix: p.voix || undefined });
      }
      const r = await confierFilm(film.id, refs, secondes);
      if ("erreur" in r) throw new Error(r.erreur);
      brouillon.vider();
      router.push(`/films/${film.id}`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
      setEtape(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="carte flex flex-col gap-4 p-4">
        <div className="flex flex-wrap gap-3">
          <input className="champ min-w-60 flex-1" value={titre} maxLength={80} onChange={(e) => setTitre(e.target.value)} placeholder="Titre du film" aria-label="Titre du film" />
          <select className="champ !w-auto" value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Format">
            {["16:9", "9:16", "1:1"].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <select className="champ !w-auto" value={secondes} onChange={(e) => setSecondes(Number(e.target.value))} aria-label="Durée du film">
            {DUREES.map((d) => (
              <option key={d.s} value={d.s}>
                {d.libelle}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="scenario-film" className="font-semibold">
              Scénario complet
            </label>
            <button type="button" className="bouton-discret flex items-center gap-2 text-sm" onClick={() => fichierTexte.current?.click()}>
              <FileText className="size-4" aria-hidden /> Importer un fichier (Word ou texte)
            </button>
            <input
              ref={fichierTexte}
              type="file"
              accept=".txt,.md,.docx"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  setScenario((await lireFichier(f)).slice(0, SCENARIO_MAX));
                  if (!titre) setTitre(nomDuFichier(f));
                  setErreur(null);
                } catch {
                  setErreur("Ce fichier n'a pas pu être lu : collez plutôt le texte.");
                }
              }}
            />
          </div>
          <textarea id="scenario-film" className="champ min-h-64 resize-y" value={scenario} maxLength={SCENARIO_MAX} onChange={(e) => setScenario(e.target.value)} placeholder={"Collez tout le film ici : scènes, lieux, actions et dialogues entre guillemets.\n\nEx. : SCÈNE 1, la maison, le matin. Rabe entre. Rabe : « Salama e! »"} />
          <p className="text-sm text-sourdine">
            {scenario.length.toLocaleString("fr-FR")} caractères
            {estime > 0 && ` · environ ${estime < 60 ? `${estime} s` : `${Math.round(estime / 60)} min`} de film, ${Math.ceil(estime / 5)} vidéos`}
          </p>
        </div>
        <Photos titre="Personnages" aide="Le nom doit être celui du scénario. Deux personnages ou plus : une photo chacun." Icone={UserRound} liste={personnages} changer={setPersonnages} voix={voix} />
        <Photos titre="Lieux et décors" aide="Facultatif : un lieu sans photo est créé d'après le scénario, puis gardé." Icone={MapPin} liste={lieux} changer={setLieux} />
        {erreur && <p className="message-erreur">{erreur}</p>}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-ligne pt-3">
          <span className="text-sm text-sourdine">{etape ?? manque ?? "Le studio lit d'abord le scénario. Aucune vidéo ne part avant votre accord."}</span>
          <ViderFormulaire brouillon={brouillon} inactif={Boolean(etape)} />
          <button type="button" className="bouton flex items-center gap-2" disabled={Boolean(manque || etape)} onClick={envoyer}>
            {etape && <Loader2 className="size-4 animate-spin" aria-hidden />} Lire le scénario
          </button>
        </div>
      </div>
      {films.length > 0 && (
        <div className="carte flex flex-col gap-2 p-4">
          <h2 className="font-semibold">Mes films longs</h2>
          <ul className="divide-y divide-ligne">
            {films.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 py-2">
                <Link href={`/films/${f.id}`} className="lien truncate">
                  {f.titre}
                </Link>
                <span className="etiquette shrink-0">{LIBELLE_ETAT[f.etat] ?? f.etat}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Photos({ titre, aide, Icone, liste, changer, voix }: { titre: string; aide: string; Icone: typeof UserRound; liste: Photo[]; changer: (f: (l: Photo[]) => Photo[]) => void; voix?: VoixRapide[] }) {
  const entree = useRef<HTMLInputElement>(null);
  const maj = (cle: string, champs: Partial<Photo>) => changer((l) => l.map((p) => (p.cle === cle ? { ...p, ...champs } : p)));
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <Icone className="size-4" aria-hidden /> {titre}
        </h3>
        <p className="text-sm text-sourdine">{aide}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        {liste.map((p) => (
          <div key={p.cle} className="flex w-40 flex-col gap-1.5">
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.nom || titre} className="h-40 w-full rounded-xl border border-ligne object-cover" />
              <button type="button" onClick={() => changer((l) => l.filter((x) => x.cle !== p.cle))} className="absolute top-1 right-1 rounded-full bg-black/70 p-1 text-white" aria-label={`Retirer ${p.nom || "la photo"}`}>
                <X className="size-3.5" />
              </button>
            </div>
            <input className="champ text-sm" value={p.nom} maxLength={60} placeholder="Nom" aria-label={`Nom (${titre})`} onChange={(e) => maj(p.cle, { nom: e.target.value })} />
            {voix && (
              <>
                <select className="champ text-sm" value={p.sexe} aria-label={`Homme ou femme : ${p.nom}`} onChange={(e) => maj(p.cle, { sexe: e.target.value as Photo["sexe"], voix: "" })}>
                  <option value="homme">Homme</option>
                  <option value="femme">Femme</option>
                </select>
                <select className="champ text-sm" value={p.voix} aria-label={`Voix : ${p.nom}`} onChange={(e) => maj(p.cle, { voix: e.target.value })}>
                  <option value="">Voix automatique</option>
                  {[...voix].sort((a, b) => Number(b.genre === p.sexe) - Number(a.genre === p.sexe)).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nom}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
        ))}
        <button type="button" onClick={() => entree.current?.click()} className="flex h-40 w-40 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-ligne bg-surface-2/50 text-sm text-sourdine transition hover:border-accent hover:text-encre">
          <Plus className="size-6" aria-hidden /> Ajouter des photos
        </button>
        <input
          ref={entree}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const neuves = [...(e.target.files ?? [])].filter((f) => f.type.startsWith("image/")).map((fichier) => ({ cle: crypto.randomUUID(), fichier, url: URL.createObjectURL(fichier), nom: nomDuFichier(fichier), sexe: "homme" as const, voix: "" }));
            e.target.value = "";
            changer((l) => [...l, ...neuves].slice(0, 30));
          }}
        />
      </div>
    </section>
  );
}
