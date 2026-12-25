import { BoutonEnvoi } from "@/components/bouton-envoi";
import { getClient, requireProfile } from "@/lib/session";
import { dateCourte } from "@/lib/libelles";
import { projetsFaits } from "@/lib/projets-faits";
import { apercusProjets } from "@/lib/apercus-projets";
import { type EspaceListe, ListeProjets, type ProjetListe } from "@/components/liste-projets";
import { restaurerProjet, viderCorbeille } from "../actions";

type Espace = EspaceListe;
type Projet = ProjetListe;

export default async function Accueil({
  searchParams,
}: {
  searchParams: Promise<{ corbeille?: string; supprime?: string; vide?: string }>;
}) {
  const { corbeille, supprime, vide } = await searchParams;
  const supabase = await getClient();

  const [{ profile }, { data: espacesBruts }, { data: projetsBruts }] = await Promise.all([
    requireProfile(),
    supabase.from("workspaces").select("id, name, kind, owner_id"),
    supabase
      .from("projects")
      .select("id, title, client_name, status, aspect_ratio, workspace_id, updated_at, deleted_at, categorie, scenes(count)")
      // Vidéos du menu « Lip-sync » : rangées et montrées sur leur propre page, pas parmi les projets
      .not("title", "like", "Lip-sync ·%")
      .not("title", "like", "Animation & Voix ·%")
      .not("title", "like", "Action & Combat %")
      .order("updated_at", { ascending: false }),
  ]);

  // Mon espace personnel d'abord, puis l'espace d'équipe
  const espaces = ((espacesBruts ?? []) as Espace[])
    .filter((e) => e.kind === "equipe" || e.owner_id === profile.id)
    .sort((a, b) => (a.kind === "personnel" ? -1 : 1) - (b.kind === "personnel" ? -1 : 1));
  const tous = (projetsBruts ?? []) as Projet[];
  const projets = tous.filter((p) => !p.deleted_at);
  const supprimes = tous.filter((p) => p.deleted_at);
  // En cours (aucune vidéo terminée) en haut, puis les projets qui ont des vidéos faites
  const [avecVideo, apercus] = await Promise.all([
    projetsFaits(supabase, projets.map((p) => p.id)),
    apercusProjets(supabase, projets.map((p) => p.id)),
  ]);
  const faits = projets.filter((p) => avecVideo.has(p.id));
  const enCours = projets.filter((p) => !avecVideo.has(p.id));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mes projets</h1>
          <p className="text-sourdine">
            {enCours.length} en cours · {faits.length} avec des vidéos faites · tout est enregistré : ouvrez un projet pour le
            reprendre ou le modifier, même après un arrêt du PC.
          </p>
        </div>
      </div>

      {supprime && <p className="message-ok">Projet mis à la corbeille. Vous pouvez le restaurer en bas de la page.</p>}
      {vide && <p className="message-ok">Corbeille vidée.</p>}


      {enCours.length > 0 && (
        <div className="flex flex-col gap-4">
          <h2 className="text-xl font-bold">⏳ Projets en cours</h2>
          <ListeProjets projets={enCours} espaces={espaces} apercus={apercus} vide="Aucun projet en cours ici." />
        </div>
      )}
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">✅ Vidéos faites</h2>
        <ListeProjets projets={faits} espaces={espaces} apercus={apercus} vide="Aucune vidéo terminée ici pour l'instant." />
      </div>

      {supprimes.length > 0 && (
        <details className="carte" open={Boolean(corbeille)}>
          <summary className="cursor-pointer font-semibold">Corbeille ({supprimes.length})</summary>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <p className="flex-1 text-sm text-sourdine">Les projets de la corbeille peuvent être restaurés.</p>
            <form action={viderCorbeille}>
              <BoutonEnvoi
                className="bouton-danger"
                enCours="Suppression…"
                confirmer={`Effacer définitivement ${supprimes.length} projet(s), avec leurs plans ? C'est irréversible.`}
              >
                Vider la corbeille
              </BoutonEnvoi>
            </form>
          </div>
          <ul className="mt-3 divide-y divide-ligne">
            {supprimes.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="flex-1 truncate">{p.title}</span>
                <span className="text-sourdine">supprimé le {dateCourte(p.deleted_at)}</span>
                <form action={restaurerProjet.bind(null, p.id)}>
                  <BoutonEnvoi className="lien" enCours="…">
                    Restaurer
                  </BoutonEnvoi>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
