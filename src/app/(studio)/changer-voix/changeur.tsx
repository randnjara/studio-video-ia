"use client";

import { ArrowUp, Download, FileAudio, Loader2, Mic, Square, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useBrouillon } from "@/lib/brouillon";
import { PREFIXE_CHANGEMENT, PROFILS_VOIX } from "@/lib/changeur-voix";
import { createClient } from "@/lib/supabase/client";
import { creerProjetRapide } from "../rapide/actions";
import { type CibleVoix, lancerChangementVoix, suivreChangements, supprimerChangement } from "./actions";

export type ResultatVoix = {
  id: string;
  nom: string;
  date: string;
  etat: "en_cours" | "prete" | "echec";
  url: string | null;
  original: string | null;
  erreur: string | null;
};

const AUDIO_MAX_MO = 100;

export function Changeur({ voix, resultats }: { voix: { id: string; nom: string }[]; resultats: ResultatVoix[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<"audio" | "micro">("audio");
  const [audio, setAudio] = useState<File | null>(null);
  const [ecoute, setEcoute] = useState<string | null>(null);
  const [enregistre, setEnregistre] = useState(false);
  const [cible, setCible] = useState<string>("enfant"); // un profil, ou « voix:<id> »
  const [force, setForce] = useState(1);
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const entree = useRef<HTMLInputElement>(null);
  const micro = useRef<MediaRecorder | null>(null);

  function choisirAudio(f: File | null) {
    if (ecoute) URL.revokeObjectURL(ecoute);
    setAudio(f);
    setEcoute(f ? URL.createObjectURL(f) : null);
  }
  useBrouillon("changer-voix", { mode: [mode, setMode], cible: [cible, setCible], force: [force, setForce], audio: [audio, choisirAudio] });

  async function demarrerMicro() {
    setErreur(null);
    try {
      const flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const morceaux: Blob[] = [];
      const rec = new MediaRecorder(flux);
      rec.ondataavailable = (e) => morceaux.push(e.data);
      rec.onstop = () => {
        flux.getTracks().forEach((t) => t.stop());
        const type = rec.mimeType.split(";")[0] || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        choisirAudio(new File(morceaux, `micro.${ext}`, { type }));
        setEnregistre(false);
      };
      rec.start();
      micro.current = rec;
      setEnregistre(true);
    } catch {
      setErreur("Le micro n'est pas accessible : autorisez-le dans le navigateur, ou importez un fichier.");
    }
  }

  const pret = Boolean(audio && !etape && !enregistre);
  async function lancer() {
    if (!pret || !audio) return;
    setErreur(null);
    try {
      if (audio.size > AUDIO_MAX_MO * 1024 * 1024) throw new Error(`Audio trop lourd (${AUDIO_MAX_MO} Mo au plus).`);
      setEtape("Préparation…");
      const nom = audio.name.replace(/\.[^.]+$/, "").slice(0, 40) || "Voix";
      const projet = await creerProjetRapide(`${PREFIXE_CHANGEMENT}${nom}`, "16:9");
      if ("erreur" in projet) throw new Error(projet.erreur);
      setEtape("Envoi de la voix…");
      const ext = (audio.name.split(".").pop() || "mp3").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp3";
      const chemin = `${projet.id}/voix/${crypto.randomUUID()}.${ext}`;
      const { error } = await createClient().storage.from("medias").upload(chemin, audio, { contentType: audio.type || "audio/mpeg" });
      if (error) throw new Error(`Envoi de la voix impossible : ${error.message}`);
      setEtape("Changement de la voix…");
      const c: CibleVoix = cible.startsWith("voix:") ? { type: "voix", voixId: cible.slice(5) } : { type: "profil", profil: cible, force };
      const r = await lancerChangementVoix(projet.id, { chemin, nom, cible: c });
      if ("erreur" in r) throw new Error(r.erreur);
      setEtape(null);
      choisirAudio(null);
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inattendue.");
      setEtape(null);
    }
  }

  const choix = (actif: boolean) =>
    `flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition ${actif ? "border-accent bg-accent/15 text-encre" : "border-ligne text-encre/80 hover:border-accent/60"}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="carte flex flex-col gap-4 p-4">
        {/* 1. La voix d'origine */}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">1. La voix à changer</span>
          <div className="flex gap-1">
            {(
              [
                ["audio", "Fichier audio", FileAudio],
                ["micro", "Micro", Mic],
              ] as const
            ).map(([id, libelle, Icone]) => (
              <button key={id} type="button" onClick={() => setMode(id)} className={choix(mode === id)}>
                <Icone className="size-4" aria-hidden /> {libelle}
              </button>
            ))}
          </div>
          {mode === "audio" ? (
            <>
              <button type="button" className="bouton-discret self-start" onClick={() => entree.current?.click()}>
                <Upload className="size-4" aria-hidden /> {audio ? audio.name : "Choisir un audio (MP3, WAV, M4A, WebM)"}
              </button>
              <input ref={entree} type="file" accept="audio/*,video/*" hidden onChange={(e) => choisirAudio(e.target.files?.[0] ?? null)} />
            </>
          ) : (
            <button
              type="button"
              className={`self-start ${enregistre ? "bouton-danger" : "bouton-discret"}`}
              onClick={() => (enregistre ? micro.current?.stop() : demarrerMicro())}
            >
              {enregistre ? <Square className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
              {enregistre ? "Arrêter l'enregistrement" : audio ? "Recommencer l'enregistrement" : "Enregistrer au micro"}
            </button>
          )}
          {ecoute ? <audio controls src={ecoute} className="w-full" /> : null}
        </div>

        {/* 2. La nouvelle voix */}
        <div className="flex flex-col gap-2 border-t border-ligne pt-3">
          <span className="text-sm font-semibold">2. La nouvelle voix</span>
          <div className="flex flex-wrap gap-2">
            {PROFILS_VOIX.map((p) => (
              <button key={p.id} type="button" onClick={() => setCible(p.id)} className={choix(cible === p.id)}>
                <span aria-hidden>{p.emoji}</span> {p.nom}
              </button>
            ))}
          </div>
          {voix.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-sourdine">Ou la voix d&apos;une personne du studio :</span>
              {voix.map((v) => (
                <button key={v.id} type="button" onClick={() => setCible(`voix:${v.id}`)} className={choix(cible === `voix:${v.id}`)}>
                  🎙️ {v.nom}
                </button>
              ))}
            </div>
          ) : null}
          {cible.startsWith("voix:") ? null : (
            <label className="flex items-center gap-3 text-sm">
              <span className="shrink-0 text-sourdine">Intensité</span>
              <input type="range" min={0.4} max={1.5} step={0.1} value={force} onChange={(e) => setForce(Number(e.target.value))} className="w-48" />
              <span className="tabular-nums">{Math.round(force * 100)} %</span>
            </label>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-ligne pt-3">
          {etape ? <span className="text-xs text-sourdine">{etape}</span> : null}
          <button
            type="button"
            disabled={!pret}
            onClick={lancer}
            title="Changer la voix"
            aria-label="Changer la voix"
            className="degrade flex size-10 items-center justify-center rounded-full shadow-[0_6px_20px_-6px_var(--accent)] transition disabled:opacity-35 disabled:shadow-none"
          >
            {etape ? <Loader2 className="size-5 animate-spin" /> : <ArrowUp className="size-5" />}
          </button>
        </div>
      </div>
      {erreur ? <p className="message-erreur">{erreur}</p> : null}
      <Liste resultats={resultats} />
    </div>
  );
}

// Voix changées : celles en cours sont suivies toutes les 5 s, la page se rafraîchit quand l'une est finie
function Liste({ resultats }: { resultats: ResultatVoix[] }) {
  const router = useRouter();
  const enCours = resultats.filter((r) => r.etat === "en_cours").map((r) => r.id);
  const cle = enCours.join(",");
  useEffect(() => {
    if (!cle) return;
    const ids = cle.split(",");
    let dernier = ids.length;
    const boucle = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const n = await suivreChangements(ids).catch(() => dernier);
      if (n < dernier) router.refresh();
      dernier = n;
    }, 5000);
    return () => clearInterval(boucle);
  }, [cle, router]);

  if (resultats.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Vos voix changées</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {resultats.map((r) => (
          <div key={r.id} className="carte flex flex-col gap-2 p-3">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">{r.nom}</span>
              <span className="shrink-0 text-xs text-sourdine">
                {new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
              </span>
              {r.url ? (
                <a href={r.url} download className="bouton-discret px-2 py-1" title="Télécharger">
                  <Download className="size-4" aria-hidden />
                </a>
              ) : null}
              <Supprimer id={r.id} />
            </div>
            {r.etat === "prete" && r.url ? (
              <>
                <audio controls src={r.url} className="w-full" />
                {r.original ? (
                  <details className="text-xs text-sourdine">
                    <summary className="cursor-pointer">Écouter la voix d&apos;origine</summary>
                    <audio controls src={r.original} className="mt-1 w-full" />
                  </details>
                ) : null}
              </>
            ) : r.etat === "en_cours" ? (
              <span className="flex items-center gap-2 text-sm text-sourdine">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Changement de la voix… (quelques secondes)
              </span>
            ) : (
              <span className="text-sm text-alerte">Échec{r.erreur ? ` : ${r.erreur}` : ""}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Supprimer({ id }: { id: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <button
      type="button"
      className="bouton-discret px-2 py-1 text-alerte"
      title="Supprimer"
      aria-label="Supprimer cette voix"
      disabled={enCours}
      onClick={() => {
        if (!confirm("Supprimer cette voix ? (elle va dans la corbeille des projets)")) return;
        demarrer(async () => {
          await supprimerChangement(id).catch(() => null);
          router.refresh();
        });
      }}
    >
      <Trash2 className={`size-4 ${enCours ? "animate-pulse" : ""}`} aria-hidden />
    </button>
  );
}
