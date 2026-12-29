"use client";

import { Loader2, Trash2, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type PointerEvent, useRef, useState } from "react";
import { type Ecran, type Point, lireEcran } from "@/lib/animation-types";
import { dureeVideo, envoyerParMorceaux } from "@/lib/envoi-gros-fichier";
import { mettreJeu } from "./actions";
import { Depot } from "./depot";

const NOMS = ["haut gauche", "haut droite", "bas droite", "bas gauche"];
const nombre = (t: string) => Number(t.replace(",", "."));
const extension = (f: File) => (f.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";

type Coup = { de: Point; vers: Point; t: string };

// « Jeu sur l'écran » : la vidéo d'un vrai jeu posée sur l'écran d'une vidéo finie, ou des pièces déplacées sur son image.
// url : la vidéo sans jeu ; tout se place sur sa première image
export function JeuEcran({ id, titre, url, pose, fermer }: { id: string; titre: string; url: string; pose: boolean; fermer: () => void }) {
  const router = useRouter();
  const [genre, setGenre] = useState<Ecran["genre"]>("video");
  const [coins, setCoins] = useState<Point[]>([[0.25, 0.15], [0.75, 0.15], [0.75, 0.5], [0.25, 0.5]]);
  const [jeu, setJeu] = useState<File | null>(null);
  const [dureeJeu, setDureeJeu] = useState<number | null>(null);
  const [depart, setDepart] = useState("0");
  const [remplir, setRemplir] = useState(false);
  const [cote, setCote] = useState(0.045);
  const [coups, setCoups] = useState<Coup[]>([]);
  const [piece, setPiece] = useState<Point | null>(null);
  const [souris, setSouris] = useState<Point | null>(null);
  const [placer, setPlacer] = useState(true); // pièces : les coins d'abord, puis les déplacements
  const [video, setVideo] = useState<{ l: number; h: number; d: number } | null>(null);
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const cadre = useRef<HTMLDivElement>(null);
  const tenu = useRef<number | null>(null);
  const enPlace = genre === "video" || placer;

  const ou = (e: PointerEvent): Point => {
    const r = cadre.current!.getBoundingClientRect();
    const b = (v: number) => Math.min(1, Math.max(0, v));
    return [b((e.clientX - r.left) / r.width), b((e.clientY - r.top) / r.height)];
  };

  function appuyer(e: PointerEvent) {
    const p = ou(e);
    if (enPlace) {
      // Le coin le plus proche vient sous le doigt
      const [l, h] = [video?.l ?? 1, video?.h ?? 1];
      tenu.current = coins.map((c, i) => [Math.hypot((c[0] - p[0]) * l, (c[1] - p[1]) * h), i]).sort((a, b) => a[0] - b[0])[0][1];
      e.currentTarget.setPointerCapture(e.pointerId);
      bouger(e);
    } else if (piece) {
      const dernier = coups.at(-1);
      setCoups([...coups, { de: piece, vers: p, t: (dernier ? nombre(dernier.t) + 1.5 : 1).toFixed(1) }]);
      setPiece(null);
    } else setPiece(p);
  }

  function bouger(e: PointerEvent) {
    const p = ou(e);
    setSouris(p);
    if (enPlace && tenu.current !== null) setCoins((l) => l.map((c, i) => (i === tenu.current ? p : c)));
  }

  const demande = (chemin: string) => (genre === "video" ? { genre, coins, jeu: chemin, depart: nombre(depart) || 0, remplir } : { genre, coins, case: cote, coups: coups.map((c) => ({ ...c, t: nombre(c.t) })) });
  const lu = lireEcran(demande("x/mouvements/0"), "x");
  const tard = genre === "pieces" && video ? coups.some((c) => nombre(c.t) >= video.d) : false;
  const manque = genre === "video" && !jeu ? "Ajoutez la vidéo du jeu." : typeof lu === "string" ? lu : tard ? "Un déplacement commence après la fin de la vidéo." : genre === "video" && dureeJeu !== null && nombre(depart) >= dureeJeu ? "Le départ choisi est après la fin de la vidéo du jeu." : null;

  async function envoyer(retirer = false) {
    setErreur(null);
    setEtape("Lancement…");
    try {
      let chemin = "";
      if (!retirer && genre === "video") {
        chemin = `${id}/mouvements/${crypto.randomUUID()}.${extension(jeu!)}`;
        await envoyerParMorceaux(chemin, jeu!, (p) => setEtape(`Envoi du jeu : ${p} %`));
        setEtape("Lancement…");
      }
      const r = await mettreJeu(id, retirer ? null : demande(chemin));
      if ("erreur" in r) throw new Error(r.erreur);
      fermer();
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Le site n'a pas répondu. Réessayez dans un instant.");
      setEtape(null);
    }
  }

  const pct = (v: number) => `${v * 100}%`;
  const [l, h] = [video?.l ?? 100, video?.h ?? 100];
  const c = cote * l; // une case est carrée, en part de la largeur
  const carre = (p: Point) => ({ x: p[0] * l - c / 2, y: p[1] * h - c / 2, width: c, height: c });
  return (
    <div className="carte flex flex-col gap-4 p-3 md:p-4">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-semibold">Jeu sur l&apos;écran : {titre}</h3>
        <button type="button" className="bouton-discret px-2 py-1" onClick={fermer} title="Fermer" aria-label="Fermer">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex min-w-0 flex-col items-center gap-2">
          <div ref={cadre} className="relative cursor-crosshair touch-none select-none" onPointerDown={appuyer} onPointerMove={bouger} onPointerUp={() => (tenu.current = null)} onPointerCancel={() => (tenu.current = null)} onPointerLeave={() => setSouris(null)}>
            <video src={url} muted playsInline preload="auto" onLoadedMetadata={(e) => setVideo({ l: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight, d: e.currentTarget.duration })} className="pointer-events-none block max-h-[70vh] max-w-full rounded-xl bg-black" />
            <svg viewBox={`0 0 ${l} ${h}`} className="pointer-events-none absolute inset-0 size-full" aria-hidden>
              <polygon points={coins.map((p) => `${p[0] * l},${p[1] * h}`).join(" ")} fill={enPlace ? "rgb(255 45 120 / 0.18)" : "none"} stroke="#ff2d78" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              {genre === "pieces"
                ? coups.map((m, i) => (
                    <g key={i} stroke="#22e07a" fill="none" strokeWidth={2}>
                      <rect {...carre(m.de)} vectorEffect="non-scaling-stroke" />
                      <line x1={m.de[0] * l} y1={m.de[1] * h} x2={m.vers[0] * l} y2={m.vers[1] * h} vectorEffect="non-scaling-stroke" />
                      <circle cx={m.vers[0] * l} cy={m.vers[1] * h} r={c / 4} fill="#22e07a" />
                      <text x={m.vers[0] * l} y={m.vers[1] * h} fill="#000" stroke="none" fontSize={c / 2.6} fontWeight={700} textAnchor="middle" dominantBaseline="central">{i + 1}</text>
                    </g>
                  ))
                : null}
              {genre === "pieces" && piece ? <rect {...carre(piece)} fill="rgb(255 200 0 / 0.25)" stroke="#ffc800" strokeWidth={3} vectorEffect="non-scaling-stroke" /> : null}
              {genre === "pieces" && !placer && souris ? <rect {...carre(souris)} fill="none" stroke="#fff" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" /> : null}
            </svg>
            {enPlace ? coins.map((p, i) => <span key={i} title={`Coin ${NOMS[i]}`} className="pointer-events-none absolute size-5 -translate-1/2 rounded-full border-2 border-white bg-[#ff2d78] shadow" style={{ left: pct(p[0]), top: pct(p[1]) }} />) : null}
          </div>
          <p className="text-center text-sm">
            {enPlace ? "Glissez les quatre points sur les coins de l'écran (ou du plateau)." : piece ? "Cliquez maintenant sur la place où la pièce doit aller." : "Cliquez au milieu de la pièce à déplacer."}
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap gap-1">
            {([["video", "Vidéo du vrai jeu"], ["pieces", "Déplacer des pièces"]] as const).map(([g, nom]) => (
              <button key={g} type="button" aria-pressed={genre === g} onClick={() => setGenre(g)} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${genre === g ? "bg-surface-2 text-encre" : "text-encre/70 hover:text-encre"}`}>
                {nom}
              </button>
            ))}
          </div>
          {genre === "video" ? (
            <>
              <Depot
                genre="video"
                titre="Vidéo du jeu"
                aide="La partie filmée à l'écran (n'importe quel jeu)"
                fichier={jeu}
                choisir={(f) => {
                  setJeu(f);
                  setDureeJeu(null);
                  if (f) dureeVideo(f).then((d) => setDureeJeu(d ?? null));
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                <label>
                  <span className="etiquette">Commencer à (s)</span>
                  <input className="champ" inputMode="decimal" value={depart} onChange={(e) => setDepart(e.target.value)} />
                </label>
                <label>
                  <span className="etiquette">Cadrage</span>
                  <select className="champ" value={remplir ? "remplir" : "entier"} onChange={(e) => setRemplir(e.target.value === "remplir")}>
                    <option value="entier">Tout le jeu (bords noirs)</option>
                    <option value="remplir">Remplir l&apos;écran (bords coupés)</option>
                  </select>
                </label>
              </div>
              {dureeJeu !== null && video && dureeJeu - (nombre(depart) || 0) < video.d - 0.05 ? <p className="text-xs text-sourdine">Le jeu est plus court que la vidéo : sa dernière image restera affichée.</p> : null}
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-1">
                {([[true, "1. L'écran ou le plateau"], [false, "2. Les déplacements"]] as const).map(([v, nom]) => (
                  <button key={nom} type="button" aria-pressed={placer === v} onClick={() => { setPlacer(v); setPiece(null); }} className={`rounded-lg border px-3 py-1.5 text-sm transition ${placer === v ? "border-accent bg-surface-2 text-encre" : "border-ligne text-encre/70 hover:text-encre"}`}>
                    {nom}
                  </button>
                ))}
              </div>
              {placer ? null : (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <span className="w-28 shrink-0">Taille d&apos;une case</span>
                    <input type="range" min={0.015} max={0.2} step={0.001} value={cote} className="min-w-0 flex-1" onChange={(e) => setCote(Number(e.target.value))} />
                  </label>
                  <p className="text-xs text-sourdine">Le carré en pointillés doit avoir la taille d&apos;une case. Une pièce déjà sur la place d&apos;arrivée est prise. Les règles du jeu ne sont pas vérifiées.</p>
                  <ol className="flex flex-col gap-1.5">
                    {coups.map((m, i) => (
                      <li key={i} className="flex items-center gap-2 text-sm">
                        <span className="flex-1">Déplacement {i + 1}</span>
                        <label className="flex items-center gap-1">
                          à <input className="champ w-20! py-1!" inputMode="decimal" aria-label={`Moment du déplacement ${i + 1}, en secondes`} value={m.t} onChange={(e) => setCoups(coups.map((x, k) => (k === i ? { ...x, t: e.target.value } : x)))} /> s
                        </label>
                        <button type="button" className="bouton-discret p-1.5!" title="Retirer" aria-label={`Retirer le déplacement ${i + 1}`} onClick={() => setCoups(coups.filter((_, k) => k !== i))}>
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </>
          )}
          {manque ? <p className="text-xs text-sourdine">{manque}</p> : null}
          <div className="mt-auto flex flex-wrap justify-end gap-2">
            {pose ? (
              <button type="button" className="bouton-discret" disabled={Boolean(etape)} onClick={() => envoyer(true)}>
                <Undo2 className="size-4" aria-hidden /> Retirer le jeu
              </button>
            ) : null}
            <button type="button" className="bouton" disabled={Boolean(etape || manque)} onClick={() => envoyer()}>
              {etape ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              {etape ?? "Mettre le jeu"}
            </button>
          </div>
          {erreur ? <p className="message-erreur">{erreur}</p> : null}
        </div>
      </div>
    </div>
  );
}
