import Link from "next/link";
import { supprimerProjet } from "@/app/(studio)/actions";
import { BoutonEnvoi } from "@/components/bouton-envoi";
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
  scenes: { count: number }[];
};

// Cartes des projets, par espace (mon espace, puis l'espace d'équipe) : « Projets » (vidéos faites) et
// « Nouveau projet » (projets en cours) s'en servent
export function ListeProjets({ projets, espaces, vide = "Aucun projet ici pour l'instant." }: { projets: ProjetListe[]; espaces: EspaceListe[]; vide?: string }) {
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
                    <li key={p.id} className="carte flex flex-col gap-3 transition hover:border-accent">
                      <Link href={`/projets/${p.id}`} className="flex flex-col gap-1">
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
                        <Link href={`/projets/${p.id}`} className="lien">
                          Ouvrir
                        </Link>
                        <Link href={`/projets/${p.id}/plans`} className="lien">
                          Plans
                        </Link>
                        <Link href={`/projets/${p.id}/clips`} className="lien">
                          Clips
                        </Link>
                        <Link href={`/projets/${p.id}/montage`} className="lien">
                          Montage
                        </Link>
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
