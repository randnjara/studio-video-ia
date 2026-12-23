"use client";

import { Eraser, Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type PointerEvent, useRef, useState } from "react";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { retoucherAnimation } from "./actions";
import { Depot } from "./depot";

export type SequenceFaite = { clip: number; debut: number; duree: number; url: string };

const nombre = (t: string) => Number(t.replace(",", "."));

// Retouche d'une vidéo finie : une séquence refaite seule, ou une zone peinte corrigée ; le reste ne bouge pas
export function Retouches({ id, titre, importee, sequences, fermer }: { id: string; titre: string; importee: boolean; sequences: SequenceFaite[]; fermer: () => void }) {
  const router = useRouter();
  const [choix, setChoix] = useState(0);
  const [mode, setMode] = useState<"refaire" | "corriger">(importee ? "corriger" : "refaire");
  const [remplacer, setRemplacer] = useState(false);
  const [demande, setDemande] = useState("");
  const [debut, setDebut] = useState("0");
  const [fin, setFin] = useState(sequences[0].duree.toFixed(1));
  const [reference, setReference] = useState<File | null>(null);
  const [taille, setTaille] = useState(12);
  const [peint, setPeint] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const toile = useRef<HTMLCanvasElement>(null);
  const avant = useRef<{ x: number; y: number } | null>(null);
  const q = sequences[choix];

  function choisir(i: number) {
    setChoix(i);
    setDebut("0");
    setFin(sequences[i].duree.toFixed(1));
    setPeint(false);
  }

  function preparer() {
    const [v, c] = [video.current, toile.current];
    if (!v || !c || !v.videoWidth) return;
    [c.width, c.height] = [v.videoWidth, v.videoHeight];
  }

  function peindre(e: PointerEvent<HTMLCanvasElement>) {
    const c = toile.current;
    if (!c || !(e.buttons & 1)) return;
    const r = c.getBoundingClientRect();
    const p = { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
    const d = c.getContext("2d")!;
    d.strokeStyle = "#ff2d78";
    d.lineCap = "round";
    d.lineJoin = "round";
    d.lineWidth = (Math.min(c.width, c.height) * taille) / 100;
    d.beginPath();
    d.moveTo(avant.current?.x ?? p.x, avant.current?.y ?? p.y);
    d.lineTo(p.x, p.y);
    d.stroke();
    avant.current = p;
    setPeint(true);
  }

  function effacer() {
    const c = toile.current;
    c?.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setPeint(false);
  }

  // Zone peinte en blanc sur fond noir, à la taille de la vidéo
  async function masque() {
    const c = toile.current!;
    const m = document.createElement("canvas");
    [m.width, m.height] = [c.width, c.height];
    const d = m.getContext("2d")!;
    d.drawImage(c, 0, 0);
    d.globalCompositeOperation = "source-in";
    d.fillStyle = "#fff";
    d.fillRect(0, 0, m.width, m.height);
    d.globalCompositeOperation = "destination-over";
    d.fillStyle = "#000";
    d.fillRect(0, 0, m.width, m.height);
    const b = await new Promise<Blob | null>((ok) => m.toBlob(ok, "image/png"));
    if (!b) throw new Error("La zone peinte n'a pas pu être lue.");
    return new File([b], "masque.png", { type: "image/png" });
  }

  const moments = nombre(fin) > nombre(debut) && nombre(debut) >= 0;
  const pret = !envoi && (mode === "refaire" || (peint && Boolean(demande.trim()) && moments));

  async function envoyer() {
    if (!pret) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await retoucherAnimation(
        id,
        mode === "refaire"
          ? { type: "refaire", clip: q.clip, demande }
          : { type: "corriger", clip: q.clip, demande, remplacer, debut: nombre(debut), fin: nombre(fin), masque: await envoyerPhoto(id, await masque()), reference: reference ? await envoyerPhoto(id, reference) : undefined },
      );
      if ("erreur" in r) throw new Error(r.erreur);
      fermer();
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Le site n'a pas répondu. Réessayez dans un instant.");
      setEnvoi(false);
    }
  }

  return (
    <div className="carte flex flex-col gap-4 p-3 md:p-4">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-semibold">Retoucher : {titre}</h3>
        <button type="button" className="bouton-discret px-2 py-1" onClick={fermer} title="Fermer" aria-label="Fermer">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {sequences.length > 1 ? (
        <div className="flex gap-1 overflow-x-auto pb-1">
          {sequences.map((x, i) => (
            <button key={x.clip} type="button" aria-pressed={choix === i} onClick={() => choisir(i)} className={`shrink-0 rounded-lg border px-3 py-1.5 text-sm transition ${choix === i ? "border-accent bg-surface-2 text-encre" : "border-ligne text-encre/70 hover:text-encre"}`}>
              Séquence {x.clip + 1} <span className="text-xs text-sourdine">{x.debut.toFixed(1)}–{(x.debut + x.duree).toFixed(1)} s</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex min-w-0 flex-col items-center gap-2">
          <div className="relative">
            <video key={q.url} ref={video} src={q.url} controls={mode === "refaire"} muted playsInline onLoadedMetadata={preparer} className="block max-h-[60vh] max-w-full rounded-xl bg-black" />
            {mode === "corriger" ? (
              <canvas
                key={`toile-${q.url}`}
                ref={(c) => {
                  toile.current = c;
                  if (c && c.width === 300 && c.height === 150) preparer();
                }}
                aria-label="Zone à corriger, à peindre"
                className="absolute inset-0 size-full cursor-crosshair touch-none rounded-xl opacity-55"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  avant.current = null;
                  peindre(e);
                }}
                onPointerMove={peindre}
              />
            ) : null}
          </div>
          {mode === "corriger" ? (
            <div className="flex w-full flex-col gap-2 text-sm">
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0">Moment</span>
                <input type="range" min={0} max={q.duree} step={0.04} defaultValue={0} className="min-w-0 flex-1" onChange={(e) => video.current && (video.current.currentTime = Number(e.target.value))} />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 shrink-0">Pinceau</span>
                <input type="range" min={3} max={35} value={taille} className="min-w-0 flex-1" onChange={(e) => setTaille(Number(e.target.value))} />
              </label>
              <button type="button" className="bouton-discret self-start px-2 py-1 text-xs" onClick={effacer} disabled={!peint}>
                <Eraser className="size-4" aria-hidden /> Effacer la zone
              </button>
            </div>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          {importee ? null : (
            <div className="flex gap-1">
              {([["refaire", "Refaire la séquence"], ["corriger", "Corriger une zone"]] as const).map(([m, l]) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setPeint(false); }} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${mode === m ? "bg-surface-2 text-encre" : "text-encre/70 hover:text-encre"}`}>
                  {l}
                </button>
              ))}
            </div>
          )}
          <label>
            <span className="etiquette">{mode === "refaire" ? "Mouvements de cette séquence" : "Ce qu'il faut voir dans la zone"}</span>
            <textarea
              rows={3}
              className="champ max-h-72 min-h-24 resize-y [field-sizing:content]"
              placeholder={mode === "refaire" ? "Vide : même demande, nouvel essai" : "Ex. : la main droite avec cinq doigts, posée sur la table."}
              value={demande}
              onChange={(e) => setDemande(e.target.value)}
            />
          </label>
          {mode === "corriger" ? (
            <>
              <label>
                <span className="etiquette">But</span>
                <select className="champ" value={remplacer ? "remplacer" : "reparer"} onChange={(e) => setRemplacer(e.target.value === "remplacer")}>
                  <option value="reparer">Réparer un défaut (se raccorde aux images voisines)</option>
                  <option value="remplacer">Remplacer ce qu&apos;on voit par autre chose</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                {([["De (s)", debut, setDebut], ["À (s)", fin, setFin]] as const).map(([l, v, change]) => (
                  <div key={l}>
                    <label>
                      <span className="etiquette">{l}</span>
                      <input className="champ" inputMode="decimal" value={v} onChange={(e) => change(e.target.value)} />
                    </label>
                    <button type="button" className="mt-1 text-xs text-accent hover:underline" onClick={() => change((video.current?.currentTime ?? 0).toFixed(2))}>
                      Moment affiché
                    </button>
                  </div>
                ))}
              </div>
              <p className="text-xs text-sourdine">Peignez toute la place où la chose passe entre ces deux moments : la zone reste fixe.</p>
              <Depot genre="image" titre="Image de référence (facultatif)" aide="L'objet ou la personne à respecter" fichier={reference} choisir={setReference} />
            </>
          ) : null}
          <button type="button" className="bouton self-end" disabled={!pret} onClick={envoyer}>
            {envoi ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {mode === "refaire" ? "Refaire cette séquence" : "Corriger la zone"}
          </button>
          {erreur ? <p className="message-erreur">{erreur}</p> : null}
        </div>
      </div>
    </div>
  );
}
