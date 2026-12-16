import Link from "next/link";
import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { FormulaireLipsync, type VoixLipsync } from "./formulaire";

// Menu « Lip-sync » : faire parler une personne d'une photo ou d'une vidéo, séparé de la création vidéo
export default async function PageLipsync() {
  const { supabase } = await requireProfile();
  const [{ data: voix }, serveur, { data: faits }] = await Promise.all([
    supabase.from("voix").select("id, nom, langue, genre, reglages").order("par_defaut", { ascending: false }).order("nom"),
    endpointLipsync(),
    supabase
      .from("projects")
      .select("id, title, created_at")
      .eq("categorie", "clip")
      .like("title", "Lip-sync%")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);
  const naturelle = (v: { reglages?: unknown }) => Boolean((v.reglages as { naturelle?: boolean } | null)?.naturelle);
  const liste = [...(voix ?? [])].sort((a, b) => Number(naturelle(b)) - Number(naturelle(a)));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">👄 Lip-sync</h1>
        <p className="text-sm text-sourdine">
          Une photo ou une vidéo d&apos;une personne + une voix (texte, fichier audio ou micro) : la personne dit cette voix, bouche
          synchronisée. Écrivez les gestes voulus, ou laissez vide : elle fait d&apos;elle-même des gestes naturels.
        </p>
      </div>
      {serveur ? (
        <FormulaireLipsync voix={liste.map(({ reglages: _, ...v }) => v) as VoixLipsync[]} />
      ) : (
        <p className="message-erreur">Le serveur lip-sync n&apos;est pas prêt (page « Équipe »).</p>
      )}
      {faits?.length ? (
        <div className="carte flex flex-col gap-2 p-4">
          <h2 className="font-semibold">Vos vidéos lip-sync</h2>
          {faits.map((p) => (
            <Link key={p.id} href={`/projets/${p.id}/clips`} className="flex justify-between rounded-xl px-3 py-2 hover:bg-surface-2">
              <span className="truncate">{p.title}</span>
              <span className="shrink-0 text-sm text-sourdine">{new Date(p.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
