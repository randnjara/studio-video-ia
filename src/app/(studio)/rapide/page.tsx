import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { CreationRapide, type VoixRapide } from "./creation-rapide";

export default async function PageRapide() {
  const { supabase } = await requireProfile();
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
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight">Que voulez-vous créer ?</h1>
        <p className="mt-1 text-sourdine">Une photo, une phrase : le studio fait la vidéo. Gratuit, sur votre PC.</p>
      </div>
      <CreationRapide voix={liste.map(({ reglages: _, ...v }) => v) as VoixRapide[]} lipsync={Boolean(lipsync)} episodes={(episodes ?? []) as { id: string; title: string }[]} />
    </div>
  );
}
