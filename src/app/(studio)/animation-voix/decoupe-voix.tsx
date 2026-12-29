"use client";

import { Check, Combine, Pause, Play, Scissors } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { morceauWav } from "@/lib/decoupe-audio";
import { MORCEAU_MIN_S, PAS_NIVEAU_S, bornesVoix, couperA } from "@/lib/decoupe-voix";
import { Onde, useOnde } from "./onde";
import { nombre } from "./timeline";

export type Morceau = { debut: number; fin: number };
const cle = (m: Morceau) => `${m.debut}-${m.fin}`;
const moment = (t: number) => {
  const d = Math.round(t * 10); // dixièmes, arrondis d'abord : jamais « 0:60.0 »
  return `${Math.floor(d / 600)}:${((d % 600) / 10).toFixed(1).padStart(4, "0")}`;
};

// Volume toutes les 20 ms, pour couper dans les silences
function niveauxDe(son: AudioBuffer) {
  const d = son.getChannelData(0);
  const pas = Math.round(son.sampleRate * PAS_NIVEAU_S);
  return Array.from({ length: Math.floor(d.length / pas) }, (_, i) => {
    let s = 0;
    for (let k = i * pas; k < (i + 1) * pas; k += 4) s += Math.abs(d[k]);
    return s;
  });
}

// Une longue voix partagée en morceaux : on écoute, on choisit celui qui servira de voix à cette vidéo.
// Tout se passe dans le navigateur ; la voix d'origine n'est pas modifiée.
export function DecoupeVoix({ fichier, choisi, choisir, faits, inactif }: { fichier: File; choisi: Morceau | null; choisir: (m: Morceau | null, f: File) => void; faits: Morceau[]; inactif: boolean }) {
  const [son, setSon] = useState<AudioBuffer | null>(null);
  const [bornes, setBornes] = useState<number[]>([]);
  const [longueur, setLongueur] = useState<number | null>(null);
  const [libre, setLibre] = useState("");
  const [silences, setSilences] = useState(true);
  const [temps, setTemps] = useState(0);
  const [joue, setJoue] = useState<string | null>(null);
  const lecteur = useRef<HTMLAudioElement>(null);
  const arret = useRef(0);
  const onde = useOnde(fichier, 1200);
  const url = useMemo(() => URL.createObjectURL(fichier), [fichier]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  useEffect(() => {
    let vif = true;
    fichier
      .arrayBuffer()
      .then((b) => new OfflineAudioContext(1, 1, 48_000).decodeAudioData(b))
      .then((s) => {
        if (!vif) return;
        setSon(s);
        setBornes([0, s.duration]);
      }, () => {});
    return () => {
      vif = false;
    };
  }, [fichier]);
  const niveaux = useMemo(() => (son ? niveauxDe(son) : []), [son]);
  // Arrêt précis à la fin du morceau (l'événement du lecteur ne passe que 4 fois par seconde)
  useEffect(() => {
    if (!joue) return;
    let id = 0;
    const suivre = () => {
      const a = lecteur.current;
      if (a) {
        if (a.currentTime >= arret.current) a.pause();
        setTemps(Math.min(a.currentTime, arret.current));
      }
      id = requestAnimationFrame(suivre);
    };
    id = requestAnimationFrame(suivre);
    return () => cancelAnimationFrame(id);
  }, [joue]);
  if (!son) return null;

  const duree = son.duration;
  const morceaux = bornes.slice(1).map((fin, i) => ({ debut: bornes[i], fin }));
  const partage = morceaux.length > 1;
  const refaire = (b: number[]) => {
    setBornes(b);
    lecteur.current?.pause();
    // Le morceau choisi n'existe plus : la vidéo reprend toute la voix
    if (choisi && !b.some((x, i) => x === choisi.debut && b[i + 1] === choisi.fin)) choisir(null, fichier);
  };
  const partager = (l: number, s = silences) => {
    setLongueur(l);
    refaire(bornesVoix(duree, l, s ? niveaux : undefined));
  };
  const ecouter = (m: Morceau) => {
    const a = lecteur.current!;
    if (joue === cle(m)) return a.pause();
    arret.current = m.fin;
    a.currentTime = m.debut;
    void a.play().then(() => setJoue(cle(m)), () => {});
  };
  const prendre = (m: Morceau) => {
    const nom = fichier.name.replace(/\.[^.]+$/, "");
    choisir(m, new File([morceauWav(son, m.debut, m.fin)], `${nom} ${moment(m.debut)}-${moment(m.fin)}.wav`, { type: "audio/wav" }));
  };
  const coupe = couperA(bornes, temps);
  const iChoisi = choisi ? morceaux.findIndex((m) => cle(m) === cle(choisi)) : -1;
  const pct = (t: number) => `${(100 * t) / duree}%`;
  const viser = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointermove" && !(e.buttons & 1)) return;
    const r = e.currentTarget.getBoundingClientRect();
    lecteur.current?.pause();
    setTemps(Math.min(duree, Math.max(0, ((e.clientX - r.left) / r.width) * duree)));
  };
  const saisi = nombre(libre);
  return (
    <section className={`panneau flex flex-col gap-2.5 px-3 py-2.5 md:px-6 ${inactif ? "pointer-events-none opacity-50" : ""}`} aria-label="Découper la voix">
      <div className="flex flex-wrap items-center gap-2">
        <span className="tuile" aria-hidden>
          <Scissors className="size-[18px]" />
        </span>
        <h2 className="mr-auto text-xl">
          Découper la voix <span className="text-sm font-normal text-sourdine">{moment(duree)}</span>
        </h2>
        <span className="text-sm">Un morceau toutes les</span>
        {[1, 5, 10].map((l) => (
          <button key={l} type="button" className={`onglet px-3! py-1! ${longueur === l ? "onglet-actif" : ""}`} aria-pressed={longueur === l} disabled={duree <= l} onClick={() => partager(l)}>
            {l} s
          </button>
        ))}
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (saisi >= MORCEAU_MIN_S) partager(saisi);
          }}
        >
          <input className="champ w-20! px-2! py-1!" inputMode="decimal" placeholder="autre" value={libre} onChange={(e) => setLibre(e.target.value)} aria-label="Autre longueur, en secondes" />
          <button type="submit" className="bouton-discret px-2.5! py-1!" disabled={!(saisi >= MORCEAU_MIN_S)}>
            OK
          </button>
        </form>
      </div>

      <div className="relative h-16 cursor-pointer touch-none overflow-hidden rounded-md border border-[#1fb7c9]/70 bg-[#04233f] select-none" onPointerDown={viser} onPointerMove={viser}>
        <Onde valeurs={onde} couleur="#25e4ee" className="h-full w-full text-[#25e4ee]" />
        {choisi ? <span className="absolute inset-y-0 border-x-2 border-or bg-or/20" style={{ left: pct(choisi.debut), width: pct(choisi.fin - choisi.debut) }} /> : null}
        {bornes.slice(1, -1).map((b) => (
          <span key={b} className="absolute inset-y-0 border-l border-dashed border-white/80" style={{ left: pct(b) }} />
        ))}
        <span className="absolute inset-y-0 w-0.5 bg-or" style={{ left: pct(temps) }} />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className="bouton-discret px-3! py-1!" disabled={!coupe} onClick={() => coupe && (setLongueur(null), refaire(coupe))} title={`Cliquez sur l'onde pour placer le trait, puis coupez. Un morceau dure au moins ${MORCEAU_MIN_S} seconde.`}>
          <Scissors className="size-4" aria-hidden /> Couper à {moment(temps)}
        </button>
        <button type="button" className="bouton-discret px-3! py-1!" disabled={iChoisi < 0 || iChoisi >= morceaux.length - 1} onClick={() => (setLongueur(null), refaire(bornes.filter((_, i) => i !== iChoisi + 1)))} title="Réunir le morceau choisi et celui d'après">
          <Combine className="size-4" aria-hidden /> Joindre au suivant
        </button>
        <label className="flex items-center gap-2" title="Les coupes reculent un peu pour tomber dans un silence">
          <input
            type="checkbox"
            className="size-4"
            checked={silences}
            onChange={(e) => {
              setSilences(e.target.checked);
              if (longueur) partager(longueur, e.target.checked);
            }}
          />
          Ne pas couper au milieu d&apos;un mot
        </label>
        {partage ? (
          <button type="button" className={`onglet ml-auto px-3! py-1! ${choisi ? "" : "onglet-actif"}`} aria-pressed={!choisi} onClick={() => choisir(null, fichier)}>
            Toute la voix
          </button>
        ) : null}
      </div>

      {partage ? (
        <>
          <p className="text-sm text-sourdine">{choisi ? "Le morceau choisi est la voix de cette vidéo." : "Choisissez le morceau qui servira de voix à cette vidéo."}</p>
          <ul className="grid max-h-72 grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-2 overflow-y-auto p-0.5">
            {morceaux.map((m, i) => {
              const pris = i === iChoisi;
              const fait = faits.some((x) => cle(x) === cle(m));
              return (
                <li key={cle(m)} className={`flex items-center gap-2 rounded-lg border bg-surface-2/60 p-1.5 ${pris ? "border-or ring-1 ring-or" : "border-ligne"}`}>
                  <button type="button" className="degrade flex size-8 shrink-0 items-center justify-center rounded-full" aria-label={joue === cle(m) ? "Pause" : `Écouter le morceau ${i + 1}`} onClick={() => ecouter(m)}>
                    {joue === cle(m) ? <Pause className="size-4 fill-current" aria-hidden /> : <Play className="size-4 fill-current" aria-hidden />}
                  </button>
                  <button type="button" className="min-w-0 flex-1 text-left leading-tight" aria-pressed={pris} title="Prendre ce morceau pour la vidéo" onClick={() => prendre(m)}>
                    <span className="flex items-center gap-1 text-sm font-semibold">
                      Morceau {i + 1}
                      {fait ? <Check className="size-4 text-succes" aria-label="Vidéo déjà lancée avec ce morceau" /> : null}
                    </span>
                    <span className="block text-xs whitespace-nowrap text-sourdine tabular-nums">
                      {moment(m.debut)} – {moment(m.fin)} · {(m.fin - m.debut).toFixed(1)} s
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      <audio ref={lecteur} src={url} preload="auto" onPause={() => setJoue(null)} onEnded={() => setJoue(null)} />
    </section>
  );
}
