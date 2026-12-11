import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { CreationRapide, type VoixRapide } from "./creation-rapide";

export default async function PageRapide() {
  const { supabase } = await requireProfile();
  // Paroles (lip-sync) : les voix du studio, et si le serveur lip-sync existe
  const [{ data: voix }, lipsync] = await Promise.all([
    supabase.from("voix").select("id, nom, langue, genre").order("par_defaut", { ascending: false }).order("nom"),
    endpointLipsync(),
  ]);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight">Que voulez-vous créer ?</h1>
        <p className="mt-1 text-sourdine">Une photo, une phrase : le studio fait la vidéo. Gratuit, sur votre PC.</p>
      </div>
      <CreationRapide voix={(voix ?? []) as VoixRapide[]} lipsync={Boolean(lipsync)} />
    </div>
  );
}
