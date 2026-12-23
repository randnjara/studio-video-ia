"use client";

import { Download, RotateCcw, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Avancement } from "@/lib/video-du-plan";
import { actualiserEssais } from "../projets/[id]/clips/actions";
import { Assemblage } from "./assemblage";
import { annulerLipsync, reessayerLipsync, supprimerLipsync } from "./actions";

const ETAPES: Record<string, string> = {
  demarrage: "Démarrage du moteur",
  telechargement: "Préparation",
  calcul: "Création de la vidéo",
  envoi: "Envoi de la vidéo",
  finition: "Finition : netteté et fluidité",
  "objet-lecture": "Lecture de la photo et de la voix",
  objet: "La personne prend l'objet",
  "objet-montage": "Assemblage et finition",
};

export type ResultatLipsync = {
  id: string;
  titre: string;
  date: string;
  etat: "attente" | "en_cours" | "prete" | "echec" | "annulee" | "non_partie";
  url: string | null;
  erreur: string | null;
};

// Vidéos lip-sync envoyées : celles en cours sont suivies toutes les 10 s (envoi au PC, avancement, rangement), et la
// page se rafraîchit quand l'une est finie
export function Resultats({ resultats }: { resultats: ResultatLipsync[] }) {
  const router = useRouter();
  // Avancement de chaque vidéo en cours (pourcentage envoyé par le PC), par envoi
  const [avancements, setAvancements] = useState<Record<string, Avancement>>({});
  // Vidéos cochées pour être assemblées, dans l'ordre où elles ont été cochées
  const [cochees, setCochees] = useState<string[]>([]);
  const cocher = (id: string) => setCochees((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const enCours = resultats.filter((r) => r.etat === "en_cours").map((r) => r.id);
  const cle = enCours.join(",");

  useEffect(() => {
    if (!cle) return;
    let actif = true;
    const ids = cle.split(",");
    const tour = async () => {
      const r = await Promise.all(ids.map((id) => actualiserEssais(id).catch(() => null)));
      if (!actif) return;
      setAvancements((avant) => {
        const suite = { ...avant };
        r.forEach((x, i) => {
          const a = x && Object.values(x.avancements ?? {})[0];
          if (a) suite[ids[i]] = a;
        });
        return suite;
      });
      if (r.some((x) => x && x.restants === 0)) router.refresh();
    };
    tour();
    const boucle = setInterval(tour, 5_000);
    return () => {
      actif = false;
      clearInterval(boucle);
    };
  }, [cle, router]);

  // Envoi pas encore parti : la page se relit de temps en temps, pour ne pas rester sur « Envoi au PC… »
  const enAttente = resultats.some((r) => r.etat === "attente");
  useEffect(() => {
    if (!enAttente) return;
    const boucle = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(boucle);
  }, [enAttente, router]);

  if (resultats.length === 0) return null;
  const pretes = new Map(resultats.filter((r) => r.etat === "prete" && r.url).map((r) => [r.id, r]));
  const choisies = cochees.filter((id) => pretes.has(id)).map((id) => ({ id, titre: pretes.get(id)!.titre, url: pretes.get(id)!.url! }));
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Vos vidéos lip-sync</h2>
      {pretes.size >= 2 ? (
        <p className="text-sm text-sourdine">Cochez les vidéos à mettre bout à bout : elles s&apos;assemblent toutes seules.</p>
      ) : null}
      <Assemblage choisies={choisies} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {resultats.map((r) => (
          <div key={r.id} className="carte flex flex-col gap-2 p-3">
            {r.etat === "prete" && r.url ? (
              <video src={r.url} controls playsInline className="max-h-[60vh] w-full rounded-xl bg-black" />
            ) : (
              <div className="flex aspect-video items-center justify-center gap-3 rounded-xl bg-surface-2/50 p-4 text-center text-sm">
                {r.etat === "non_partie" ? (
                  <span className="text-alerte">Cette vidéo n&apos;est pas partie : l&apos;envoi a été coupé. Supprimez-la, puis envoyez-la de nouveau.</span>
                ) : r.etat === "annulee" ? (
                  <div className="flex flex-col items-center gap-3">
                    <span className="text-sourdine">Vidéo annulée.</span>
                    <Reessayer id={r.id} />
                  </div>
                ) : r.etat === "echec" ? (
                  <div className="flex flex-col items-center gap-3">
                    <span className="text-alerte">Échec{r.erreur ? ` : ${r.erreur}` : ""}</span>
                    <Reessayer id={r.id} />
                  </div>
                ) : (
                  <EnCours a={avancements[r.id]} />
                )}
              </div>
            )}
            {r.etat === "prete" && r.erreur ? <p className="text-xs text-alerte">{r.erreur}</p> : null}
            <div className="flex items-center gap-2">
              {pretes.has(r.id) ? (
                <label className="flex shrink-0 cursor-pointer items-center gap-1" title="Assembler cette vidéo avec d'autres">
                  <input type="checkbox" className="size-4" checked={cochees.includes(r.id)} onChange={() => cocher(r.id)} />
                  {cochees.includes(r.id) ? (
                    <span className="text-xs font-bold tabular-nums">{choisies.findIndex((c) => c.id === r.id) + 1}</span>
                  ) : null}
                </label>
              ) : null}
              <span className="min-w-0 flex-1 truncate font-medium">{r.titre}</span>
              <span className="shrink-0 text-xs text-sourdine">
                {new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
              </span>
              {r.etat === "prete" && r.url ? (
                <a href={r.url} download className="bouton-discret px-2 py-1" title="Télécharger">
                  <Download className="size-4" aria-hidden />
                </a>
              ) : null}
              {r.etat === "en_cours" || r.etat === "attente" ? <Annuler id={r.id} /> : null}
              <Supprimer id={r.id} enCours={r.etat === "en_cours" || r.etat === "attente"} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Barre et pourcentage de la vidéo en cours
function EnCours({ a }: { a?: Avancement }) {
  const pct = a?.pct ?? null;
  const texte = !a
    ? "Envoi au PC…"
    : a.enFile
      ? "En attente de son tour…"
      : `${ETAPES[a.etape ?? ""] ?? "Création de la vidéo"}${pct !== null ? ` : ${Math.round(pct)} %` : "…"}`;
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <span className="text-3xl font-bold tabular-nums">{pct !== null && !a?.enFile ? `${Math.round(pct)} %` : "…"}</span>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className={`degrade h-full rounded-full transition-all duration-700 ${pct === null ? "w-1/4 animate-pulse" : ""}`}
          style={pct !== null ? { width: `${Math.max(3, Math.min(100, pct))}%` } : undefined}
        />
      </div>
      <span className="text-sourdine">{texte}</span>
      <span className="text-xs text-sourdine">Gardez cette page ouverte : la vidéo s&apos;affiche ici dès qu&apos;elle est finie.</span>
    </div>
  );
}

// Relance la même vidéo (même photo, même voix, mêmes gestes) sans rien réécrire
function Reessayer({ id }: { id: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState("");
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        className="bouton flex items-center gap-2 px-3 py-1.5"
        disabled={enCours}
        onClick={() =>
          demarrer(async () => {
            setErreur("");
            const r = await reessayerLipsync(id).catch(() => ({ erreur: "La vidéo n'a pas pu partir." }));
            if ("erreur" in r && r.erreur) setErreur(r.erreur);
            else router.refresh();
          })
        }
      >
        <RotateCcw className={`size-4 ${enCours ? "animate-spin" : ""}`} aria-hidden />
        {enCours ? "Relance…" : "Réessayer"}
      </button>
      {erreur ? <span className="text-xs text-alerte">{erreur}</span> : null}
    </div>
  );
}

// Arrête la vidéo en cours ; elle reste dans la liste (« Réessayer » la relance)
function Annuler({ id }: { id: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <button
      type="button"
      className="bouton-discret flex items-center gap-1 px-2 py-1 text-xs"
      title="Annuler cette vidéo"
      disabled={enCours}
      onClick={() => {
        if (!confirm("Arrêter cette vidéo ?")) return;
        demarrer(async () => {
          await annulerLipsync(id).catch(() => null);
          router.refresh();
        });
      }}
    >
      <X className="size-4" aria-hidden />
      {enCours ? "Annulation…" : "Annuler"}
    </button>
  );
}

// Retire la vidéo de la liste (arrêtée d'abord si elle tourne) ; elle reste restaurable depuis la corbeille des projets
function Supprimer({ id, enCours: tourne }: { id: string; enCours: boolean }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <button
      type="button"
      className="bouton-discret px-2 py-1 text-alerte"
      title="Supprimer cette vidéo"
      aria-label="Supprimer cette vidéo"
      disabled={enCours}
      onClick={() => {
        if (!confirm(tourne ? "Arrêter et supprimer cette vidéo ?" : "Supprimer cette vidéo ? (elle va dans la corbeille des projets)")) return;
        demarrer(async () => {
          const r = await supprimerLipsync(id).catch(() => ({ erreur: "La vidéo n'a pas pu être supprimée." }));
          if ("erreur" in r && r.erreur) alert(r.erreur);
          router.refresh();
        });
      }}
    >
      <Trash2 className={`size-4 ${enCours ? "animate-pulse" : ""}`} aria-hidden />
    </button>
  );
}
