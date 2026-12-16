"use client";

import { Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { actualiserEssais } from "../projets/[id]/clips/actions";

export type ResultatLipsync = {
  id: string;
  titre: string;
  date: string;
  etat: "attente" | "en_cours" | "prete" | "echec";
  url: string | null;
  erreur: string | null;
};

// Vidéos lip-sync envoyées : celles en cours sont suivies toutes les 10 s (envoi au PC, avancement, rangement), et la
// page se rafraîchit quand l'une est finie
export function Resultats({ resultats }: { resultats: ResultatLipsync[] }) {
  const router = useRouter();
  const enCours = resultats.filter((r) => r.etat === "en_cours").map((r) => r.id);
  const cle = enCours.join(",");

  useEffect(() => {
    if (!cle) return;
    let actif = true;
    const ids = cle.split(",");
    const tour = async () => {
      const r = await Promise.all(ids.map((id) => actualiserEssais(id).catch(() => null)));
      if (actif && r.some((x) => x && x.restants === 0)) router.refresh();
    };
    tour();
    const boucle = setInterval(tour, 10_000);
    return () => {
      actif = false;
      clearInterval(boucle);
    };
  }, [cle, router]);

  if (resultats.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Vos vidéos lip-sync</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {resultats.map((r) => (
          <div key={r.id} className="carte flex flex-col gap-2 p-3">
            {r.etat === "prete" && r.url ? (
              <video src={r.url} controls playsInline className="max-h-[60vh] w-full rounded-xl bg-black" />
            ) : (
              <div className="flex aspect-video items-center justify-center gap-3 rounded-xl bg-surface-2/50 p-4 text-center text-sm">
                {r.etat === "echec" ? (
                  <span className="text-alerte">Échec{r.erreur ? ` : ${r.erreur}` : ""}</span>
                ) : (
                  <>
                    <span className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    <span>Vidéo en cours… (quelques minutes, gardez la page ouverte)</span>
                  </>
                )}
              </div>
            )}
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">{r.titre}</span>
              <span className="shrink-0 text-xs text-sourdine">
                {new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
              </span>
              {r.etat === "prete" && r.url ? (
                <a href={r.url} download className="bouton-discret px-2 py-1" title="Télécharger">
                  <Download className="size-4" aria-hidden />
                </a>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
