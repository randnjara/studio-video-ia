import { Video } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import Link from "next/link";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { lireInterview } from "@/lib/interview";
import { ORDRE_TYPES, TYPES } from "@/lib/interview-types";
import { requireProfile } from "@/lib/session";
import { creerInterview, supprimerInterview } from "./actions";
import { CartesTypes } from "./cartes";

export const metadata = { title: "Interview & Reportage" };

export default async function PageInterview({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  const [{ supabase }, { erreur }] = await Promise.all([requireProfile(), searchParams]);
  const { data } = await supabase
    .from("project_versions")
    .select("project_id, created_at, interview:data->interview, projects!inner(title, deleted_at)")
    .not("data->interview", "is", null)
    .is("projects.deleted_at", null)
    .order("id", { ascending: false })
    .limit(24);
  const liste = (data ?? []).flatMap((v) => {
    const etat = lireInterview(v.interview);
    return etat ? [{ id: v.project_id as string, titre: (v.projects as unknown as { title: string }).title, etat }] : [];
  });
  return (
    <div className="flex flex-col gap-8">
      <EnTete Icone={Video} titre="Interview &amp;" dore="Reportage">
        Choisissez un type : vous donnez les photos et la voix off, l&apos;IA prépare et filme le reste.
      </EnTete>
      {erreur && <p className="message-erreur">L&apos;interview n&apos;a pas pu être créée. Réessayez.</p>}
      <CartesTypes creer={creerInterview} types={ORDRE_TYPES} />
      {liste.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Mes interviews</h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {liste.map((x) => (
              <li key={x.id} className="carte flex items-center gap-3 p-4!">
                <Link href={`/interview/${x.id}`} className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{x.titre}</span>
                  <span className="text-sm text-sourdine">{TYPES[x.etat.type].libelle} · {x.etat.sequences.length ? `${x.etat.sequences.length} séquences` : "en préparation"}</span>
                </Link>
                <form action={supprimerInterview.bind(null, x.id)}>
                  <BoutonEnvoi className="bouton-danger">Supprimer</BoutonEnvoi>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
