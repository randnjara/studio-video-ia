import { NouveauProjet } from "@/components/nouveau-projet";
import type { EspaceListe } from "@/components/liste-projets";
import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { ContenuLipsync } from "../lipsync/contenu";
import { ContenuVoix } from "../voix/contenu";
import type { VoixRapide } from "./creation-rapide";
import { EspaceCreation } from "./espace-creation";

const ERREURS: Record<string, string> = {
  "projet-incomplet": "Donnez un titre au projet et choisissez un espace.",
  "projet-refuse": "Le projet n'a pas pu être créé. Réessayez dans un instant.",
};

// Accueil : la bannière et le formulaire de création libre, rien d'autre (les styles ont leur menu).
// « ?mode=projet » (depuis « Mes projets ») : projet manuel, plan par plan.
export default async function PageRapide({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; erreur?: string; outil?: string }>;
}) {
  const { mode, erreur, outil } = await searchParams;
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
    <div className="flex flex-col gap-6 pt-3 md:pt-14">
      {!enProjet && (
        <>
          {/* Bannière */}
          <section className="relative overflow-hidden rounded-3xl bg-[#090837]">
            {/* Bannière fournie (texte compris) ; le bouton dessiné dessus est rendu cliquable */}
            <img
              src="/images/banniere-accueil.jpg"
              alt="Studio — Créez vos productions à la demande. Des vidéos, films et contenus créatifs, selon vos idées et vos besoins."
              className="block h-auto w-full"
            />
            <a
              href="#creation"
              aria-label="Démarrer un projet"
              className="absolute rounded-full focus-visible:ring-2 focus-visible:ring-white"
              style={{ left: "2.8%", top: "73%", width: "20.8%", height: "18.5%" }}
            />
          </section>
        </>
      )}
      {erreur && ERREURS[erreur] && <p className="message-erreur">{ERREURS[erreur]}</p>}
      {enProjet ? (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          <NouveauProjet espaces={espaces} />
        </div>
      ) : (
        <EspaceCreation
          depart={outil === "voix" || outil === "lipsync" ? outil : "video"}
          voix={liste.map(({ reglages: _, ...v }) => v) as VoixRapide[]}
          lipsync={Boolean(lipsync)}
          episodes={(episodes ?? []) as { id: string; title: string }[]}
          panneauVoix={<ContenuVoix />}
          panneauLipsync={<ContenuLipsync />}
        />
      )}
    </div>
  );
}
