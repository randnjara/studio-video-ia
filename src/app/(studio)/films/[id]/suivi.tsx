"use client";

import { ArrowLeft, ArrowRight, Clapperboard, Loader2, Pause, Play, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { memeNom } from "@/lib/scenario";
import { commanderFilm, modifierPartie } from "../actions";
import { LIBELLE_ETAT, LIBELLE_PARTIE } from "../libelles";

export type PartieVue = {
  id: string;
  position: number;
  titre: string;
  lieu: string;
  moment: string;
  presents: { nom: string; etat: string }[];
  texte: string;
  clips: number;
  etat: string;
  erreur: string;
  image: string | null;
  projet_id: string | null;
};

const ACTIFS = ["analyse", "en_cours", "assemblage"];
const COULEUR: Record<string, string> = { faite: "bg-emerald-500", a_revoir: "bg-amber-500", videos: "bg-accent animate-pulse", ecriture: "bg-accent animate-pulse", prevue: "bg-surface-2" };
// Une vidéo de 5 s : environ 8 min sur ce PC, finition comprise (mesuré le 19/12/2026)
const MINUTES_PAR_VIDEO = 8;
const duree = (min: number) => (min < 60 ? `${Math.round(min)} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${(min / 1440).toFixed(1).replace(".", ",")} jours`);
const minutes = (clips: number) => (clips * 5 < 60 ? `${clips * 5} s` : `${Math.floor((clips * 5) / 60)} min ${String((clips * 5) % 60).padStart(2, "0")}`);

export function SuiviFilm(p: {
  id: string;
  titre: string;
  etat: string;
  etape: string;
  erreur: string;
  personnages: string[];
  lieux: string[];
  refs: { nom: string; genre: string; url: string }[];
  parties: PartieVue[];
  film: string | null;
}) {
  const router = useRouter();
  const [choisie, setChoisie] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, demarrer] = useTransition();
  const actif = ACTIFS.includes(p.etat);

  // Le PC avance tout seul : la page se relit tant que quelque chose est en cours et qu'elle est visible
  useEffect(() => {
    if (!actif) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 12_000);
    return () => clearInterval(t);
  }, [actif, router]);

  const faire = (action: () => Promise<{ ok: true } | { erreur: string }>) =>
    demarrer(async () => {
      const r = await action();
      setMessage("erreur" in r ? r.erreur : null);
      router.refresh();
    });

  const total = p.parties.reduce((t, x) => t + x.clips, 0);
  const faites = p.parties.filter((x) => ["faite", "a_revoir"].includes(x.etat)).reduce((t, x) => t + x.clips, 0);
  const reste = (total - faites) * MINUTES_PAR_VIDEO;
  const partie = p.parties.find((x) => x.id === choisie);
  const place = p.parties.findIndex((x) => x.id === choisie);
  const photoDe = (nom: string, genre: string) => p.refs.find((r) => r.genre === genre && memeNom(r.nom) === memeNom(nom))?.url;

  return (
    <div className="flex flex-col gap-5 pt-3 md:pt-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link href="/creer/drame" className="lien text-sm">
            ← Film & Série
          </Link>
          <h1 className="titre truncate text-2xl">{p.titre}</h1>
          <p className="flex items-center gap-2 text-sourdine">
            {actif && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {p.etape || LIBELLE_ETAT[p.etat]}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {["pret", "pause", "termine", "erreur"].includes(p.etat) && p.parties.length > 0 && p.parties.some((x) => !["faite", "a_revoir"].includes(x.etat)) && (
            <button type="button" className="bouton flex items-center gap-2" disabled={occupe} onClick={() => faire(() => commanderFilm(p.id, "generer"))}>
              <Play className="size-4" aria-hidden /> {faites || p.etat === "pause" ? "Reprendre le film" : "Générer le film complet"}
            </button>
          )}
          {p.etat === "en_cours" && (
            <button type="button" className="bouton-discret flex items-center gap-2" disabled={occupe} onClick={() => faire(() => commanderFilm(p.id, "pause"))}>
              <Pause className="size-4" aria-hidden /> Pause
            </button>
          )}
          {["pause", "termine", "erreur"].includes(p.etat) && faites > 0 && (
            <button type="button" className="bouton-discret flex items-center gap-2" disabled={occupe} onClick={() => faire(() => commanderFilm(p.id, "assembler"))}>
              <Clapperboard className="size-4" aria-hidden /> Assembler les parties faites
            </button>
          )}
          {["pret", "erreur"].includes(p.etat) && faites === 0 && (
            <button type="button" className="bouton-discret flex items-center gap-2" disabled={occupe} onClick={() => faire(() => commanderFilm(p.id, "relire"))}>
              <RefreshCw className="size-4" aria-hidden /> Relire
            </button>
          )}
        </div>
      </div>

      {(message || p.erreur) && <p className="message-erreur">{message ?? p.erreur}</p>}

      {p.film && (
        <div className="carte flex flex-col gap-3 p-4">
          <video src={p.film} controls playsInline className="max-h-[60vh] w-full rounded-xl bg-black" />
          <a href={p.film} download={`${p.titre}.mp4`} className="lien self-start">
            Télécharger le film (MP4)
          </a>
        </div>
      )}

      {p.parties.length > 0 && (
        <section className="carte flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Timeline</h2>
            <p className="text-sm text-sourdine">
              {p.parties.length} parties · {total} vidéos · film de {minutes(total)} environ
              {reste > 0 && ` · calcul restant : ${duree(reste)} environ`}
            </p>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-2">
            {p.parties.map((x) => (
              <button
                key={x.id}
                type="button"
                onClick={() => setChoisie(x.id === choisie ? null : x.id)}
                aria-pressed={x.id === choisie}
                className={`flex shrink-0 flex-col overflow-hidden rounded-xl border text-left transition ${x.id === choisie ? "border-accent" : "border-ligne hover:border-accent"}`}
                style={{ width: `${Math.max(120, x.clips * 22)}px` }}
              >
                <span className={`h-1.5 w-full ${COULEUR[x.etat]}`} />
                {x.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={x.image} alt="" loading="lazy" className="h-20 w-full object-cover" />
                ) : (
                  <span className="flex h-20 w-full items-center justify-center bg-surface-2/60 text-2xl font-bold text-sourdine">{x.position}</span>
                )}
                <span className="truncate px-2 pt-1.5 text-sm font-medium">
                  {x.position}. {x.titre}
                </span>
                <span className="px-2 pb-1.5 text-xs text-sourdine">
                  {minutes(x.clips)} · {LIBELLE_PARTIE[x.etat]}
                </span>
              </button>
            ))}
          </div>
          {partie && (
            <Partie key={partie.id} filmId={p.id} partie={partie} premiere={place === 0} derniere={place === p.parties.length - 1} occupe={occupe} faire={faire} fermer={() => setChoisie(null)} />
          )}
        </section>
      )}

      {(p.personnages.length > 0 || p.lieux.length > 0) && (
        <section className="grid gap-4 md:grid-cols-2">
          {[
            { titre: "Personnages", noms: p.personnages, genre: "personnage", sans: "sans photo : son visage peut changer d'une scène à l'autre" },
            { titre: "Lieux", noms: p.lieux, genre: "lieu", sans: "créé d'après le scénario" },
          ].map((g) => (
            <div key={g.genre} className="carte flex flex-col gap-2 p-4">
              <h2 className="font-semibold">{g.titre}</h2>
              <ul className="flex flex-col gap-2 text-sm">
                {g.noms.map((nom) => {
                  const url = photoDe(nom, g.genre);
                  return (
                    <li key={nom} className="flex items-center gap-3">
                      {url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={url} alt="" className="size-10 rounded-lg object-cover" />
                      ) : (
                        <span className="size-10 rounded-lg bg-surface-2" />
                      )}
                      <span>
                        {nom}
                        {!url && <span className="block text-xs text-sourdine">{g.sans}</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function Partie({ filmId, partie: x, premiere, derniere, occupe, faire, fermer }: { filmId: string; partie: PartieVue; premiere: boolean; derniere: boolean; occupe: boolean; faire: (a: () => Promise<{ ok: true } | { erreur: string }>) => void; fermer: () => void }) {
  const [texte, setTexte] = useState(x.texte);
  const [clips, setClips] = useState(x.clips);
  const prevue = x.etat === "prevue";
  const libre = !["ecriture", "videos"].includes(x.etat);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-ligne p-3">
      <p className="text-sm text-sourdine">
        {[x.lieu, x.moment, x.presents.map((q) => (q.etat ? `${q.nom} (${q.etat})` : q.nom)).join(", ")].filter(Boolean).join(" · ")}
      </p>
      {x.erreur && <p className="message-erreur">{x.erreur}</p>}
      <textarea className="champ min-h-32 resize-y text-sm" value={texte} readOnly={!prevue} onChange={(e) => setTexte(e.target.value)} aria-label="Texte de la partie" />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className="bouton-discret" disabled={occupe || premiere} aria-label="Avancer cette partie" title="Plus tôt" onClick={() => faire(() => modifierPartie(filmId, x.id, { deplacer: -1 }))}>
          <ArrowLeft className="size-4" />
        </button>
        <button type="button" className="bouton-discret" disabled={occupe || derniere} aria-label="Reculer cette partie" title="Plus tard" onClick={() => faire(() => modifierPartie(filmId, x.id, { deplacer: 1 }))}>
          <ArrowRight className="size-4" />
        </button>
        {prevue ? (
          <>
            <label className="flex items-center gap-2">
              Vidéos
              <input type="number" min={1} max={12} value={clips} onChange={(e) => setClips(Number(e.target.value))} className="champ !w-20" />
            </label>
            <button type="button" className="bouton" disabled={occupe || (texte === x.texte && clips === x.clips)} onClick={() => faire(() => modifierPartie(filmId, x.id, { texte, clips }))}>
              Enregistrer
            </button>
          </>
        ) : (
          libre && (
            <>
              <button type="button" className="bouton-discret" disabled={occupe} onClick={() => faire(() => modifierPartie(filmId, x.id, { refaire: "tout" }))}>
                Refaire les vidéos
              </button>
              <button type="button" className="bouton-discret" disabled={occupe} onClick={() => faire(() => modifierPartie(filmId, x.id, { refaire: "image" }))}>
                Refaire aussi l&apos;image de départ
              </button>
            </>
          )
        )}
        {x.projet_id && (
          <Link href={`/projets/${x.projet_id}/clips`} className="lien">
            Ouvrir ses plans
          </Link>
        )}
        {libre && (
          <button
            type="button"
            className="bouton-danger ml-auto flex items-center gap-2"
            disabled={occupe}
            onClick={() => {
              if (!window.confirm(`Retirer « ${x.titre} » du film ? Ses vidéos restent dans Mes productions.`)) return;
              faire(() => modifierPartie(filmId, x.id, { retirer: true }));
              fermer();
            }}
          >
            <Trash2 className="size-4" aria-hidden /> Retirer
          </button>
        )}
      </div>
    </div>
  );
}
