import Link from "next/link";
import { supprimerProjet } from "@/app/(studio)/actions";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import type { ApercuProjet } from "@/lib/apercus-projets";
import { STATUTS_PROJET, couleurStatut, dateCourte } from "@/lib/libelles";

export type EspaceListe = { id: string; name: string; kind: "personnel" | "equipe"; owner_id: string | null };
export type ProjetListe = {
  id: string;
  title: string;
  client_name: string | null;
  status: string;
  aspect_ratio: string;
  workspace_id: string;
  updated_at: string;
  deleted_at: string | null;
  categorie?: string | null;
  scenes: { count: number }[];
};

// Cartes des projets, par espace (mon espace, puis l'espace d'équipe) : « Projets » (vidéos faites) et
// « Nouveau projet » (projets en cours) s'en servent
export function ListeProjets({
  projets,
  espaces,
  apercus = {},
  vide = "Aucun projet ici pour l'instant.",
}: {
  projets: ProjetListe[];
  espaces: EspaceListe[];
  // Image de chaque projet (photo du premier plan ou dernière vidéo), pour le reconnaître d'un coup d'œil
  apercus?: Record<string, ApercuProjet>;
  vide?: string;
}) {
  return (
    <>
        {espaces.map((espace) => {
          const liste = projets.filter((p) => p.workspace_id === espace.id);
          return (
            <section key={espace.id} className="flex flex-col gap-3">
              <h2 className="text-lg font-bold">
                {espace.kind === "personnel" ? "Mon espace" : "Espace équipe"}{" "}
                <span className="font-normal text-sourdine">({liste.length})</span>
              </h2>
              {liste.length === 0 ? (
                <p className="text-sourdine">{vide}</p>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {liste.map((p) => (
                    <li key={p.id} className="carte flex flex-col gap-3 overflow-hidden pt-0 transition hover:border-accent">
                      <Link href={p.categorie === "clip" ? `/projets/${p.id}/clips` : `/projets/${p.id}`} className="-mx-5 block aspect-video shrink-0 overflow-hidden bg-surface-2" tabIndex={-1} aria-hidden>
                        {apercus[p.id]?.type === "image" ? (
                          <img src={apercus[p.id].url} alt="" loading="lazy" className="size-full object-cover" />
                        ) : apercus[p.id]?.type === "video" ? (
                          <video src={`${apercus[p.id].url}#t=0.5`} muted playsInline preload="metadata" className="size-full object-cover" />
                        ) : (
                          <span className="flex size-full items-center justify-center text-4xl text-sourdine/60">🎬</span>
                        )}
                      </Link>
                      <Link href={p.categorie === "clip" ? `/projets/${p.id}/clips` : `/projets/${p.id}`} className="flex flex-col gap-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="font-semibold">{p.title}</span>
                          <span className={`pastille shrink-0 ${couleurStatut(p.status)}`}>{STATUTS_PROJET[p.status]}</span>
                        </span>
                        <span className="text-sm text-sourdine">
                          {[p.client_name, p.aspect_ratio, `${p.scenes?.[0]?.count ?? 0} plans`].filter(Boolean).join(" · ")}
                        </span>
                        <span className="text-xs text-sourdine">Modifié le {dateCourte(p.updated_at)}</span>
                      </Link>
                      <div className="mt-auto flex items-center gap-2 border-t border-ligne pt-3 text-sm">
                        <Link href={p.categorie === "clip" ? `/projets/${p.id}/clips` : `/projets/${p.id}`} className="lien">
                          Ouvrir
                        </Link>
                        {p.categorie !== "clip" && (
                          <>
                            <Link href={`/projets/${p.id}/plans`} className="lien">
                              Plans
                            </Link>
                            <Link href={`/projets/${p.id}/clips`} className="lien">
                              Clips
                            </Link>
                            <Link href={`/projets/${p.id}/montage`} className="lien">
                              Montage
                            </Link>
                          </>
                        )}
                        <form action={supprimerProjet.bind(null, p.id)} className="ml-auto">
                          <BoutonEnvoi
                            className="bouton-danger px-2 py-1"
                            enCours="…"
                            confirmer={`Mettre « ${p.title} » à la corbeille ?`}
                          >
                            Supprimer
                          </BoutonEnvoi>
                        </form>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
    </>
  );
}
