import { NouveauProjet } from "@/components/nouveau-projet";
import type { EspaceListe } from "@/components/liste-projets";
import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { CreationRapide, type VoixRapide } from "./creation-rapide";
import { ArrowRight } from "lucide-react";

const ERREURS: Record<string, string> = {
  "projet-incomplet": "Donnez un titre au projet et choisissez un espace.",
  "projet-refuse": "Le projet n'a pas pu être créé. Réessayez dans un instant.",
};

// Vue d'ensemble : la bannière et le formulaire de création libre, rien d'autre (les styles ont leur menu).
// « ?mode=projet » (depuis « Mes projets ») : projet manuel, plan par plan.
export default async function PageRapide({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; erreur?: string }>;
}) {
  const { mode, erreur } = await searchParams;
  const { supabase, profile } = await requireProfile();
  // Paroles (lip-sync) : les voix du studio, et si le serveur lip-sync existe
  const [{ data: voix }, lipsync] = await Promise.all([
    supabase.from("voix").select("id, nom, langue, genre, reglages").order("par_defaut", { ascending: false }).order("nom"),
    endpointLipsync(),
  ]);
  // Séries déjà faites (création rapide) : un nouvel épisode peut partir de la dernière image de l'une d'elles
  const { data: episodes } = await supabase
    .from("projects")
    .select("id, title")
    .eq("categorie", "clip")
    .order("created_at", { ascending: false })
    .limit(30);
  // Voix naturelles (reglages.naturelle : texte dit en malagasy puis timbre d'une vraie voix d'homme ou de femme) en
  // premier : ce sont elles que les paroles prennent d'office, au lieu des voix de base rendues graves ou aiguës
  const naturelle = (v: { reglages?: unknown }) => Boolean((v.reglages as { naturelle?: boolean } | null)?.naturelle);
  const liste = [...(voix ?? [])].sort((a, b) => Number(naturelle(b)) - Number(naturelle(a)));

  const { data: espacesBruts } = await supabase.from("workspaces").select("id, name, kind, owner_id");
  const espaces = ((espacesBruts ?? []) as EspaceListe[])
    .filter((e) => e.kind === "equipe" || e.owner_id === profile.id)
    .sort((a, b) => (a.kind === "personnel" ? -1 : 1) - (b.kind === "personnel" ? -1 : 1));
  const enProjet = mode === "projet";

  return (
    <div className="flex flex-col gap-6">
      {!enProjet && (
        <>
          {/* Bannière */}
          <section className="relative overflow-hidden rounded-3xl border border-ligne bg-[#120c26] text-white">
            {/* Le cameraman en entier, à droite, fondu dans le fond à gauche */}
            <div className="absolute inset-y-0 right-0 h-full" aria-hidden>
              <img src="/images/banniere-studio.jpg" alt="" className="h-full w-auto max-w-none" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#120c26] via-[#120c26]/0 to-transparent" />
            </div>
            <div className="relative flex max-w-xl flex-col items-start gap-4 p-7 md:p-10">
              <span className="rounded-full border border-white/40 bg-white/10 px-3 py-1 text-sm font-semibold tracking-wide">STUDIO</span>
              <h1 className="text-3xl leading-tight font-bold md:text-[2.6rem]">Créez vos productions à la demande</h1>
              <p className="text-lg text-white/85">Films • Publicités • Événements • Clips • Tutoriels • et plus…</p>
              <a href="#creation" className="degrade mt-1 flex items-center gap-2 rounded-full px-6 py-3 text-lg font-semibold shadow-[0_6px_24px_-6px_var(--accent)]">
                Démarrer un projet <ArrowRight className="size-5" aria-hidden />
              </a>
            </div>
          </section>
          <h2 id="creation" className="scroll-mt-6 text-2xl font-bold">Création libre</h2>
        </>
      )}
      {erreur && ERREURS[erreur] && <p className="message-erreur">{ERREURS[erreur]}</p>}
      {enProjet ? (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          <NouveauProjet espaces={espaces} />
        </div>
      ) : (
        <CreationRapide
          voix={liste.map(({ reglages: _, ...v }) => v) as VoixRapide[]}
          lipsync={Boolean(lipsync)}
          episodes={(episodes ?? []) as { id: string; title: string }[]}
        />
      )}
    </div>
  );
}
