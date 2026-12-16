import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { CreationRapide, type Specialite, type VoixRapide } from "./creation-rapide";

// Page d'un menu à part (Publicité, Film / Action) : le formulaire de création, genre fixé, rien des autres genres
export async function PageSpecialite({ specialite, titre, sousTitre }: { specialite: Specialite; titre: string; sousTitre: string }) {
  const { supabase } = await requireProfile();
  const [{ data: voix }, lipsync, { data: episodes }] = await Promise.all([
    supabase.from("voix").select("id, nom, langue, genre, reglages").order("par_defaut", { ascending: false }).order("nom"),
    endpointLipsync(),
    supabase.from("projects").select("id, title").eq("categorie", "clip").order("created_at", { ascending: false }).limit(30),
  ]);
  const naturelle = (v: { reglages?: unknown }) => Boolean((v.reglages as { naturelle?: boolean } | null)?.naturelle);
  const liste = [...(voix ?? [])].sort((a, b) => Number(naturelle(b)) - Number(naturelle(a)));
  return (
    <div className="flex flex-col gap-6">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight md:text-[2.4rem]">{titre}</h1>
        <p className="mt-2 text-lg text-encre/80">{sousTitre}</p>
      </div>
      <CreationRapide
        voix={liste.map(({ reglages: _, ...v }) => v) as VoixRapide[]}
        lipsync={Boolean(lipsync)}
        episodes={(episodes ?? []) as { id: string; title: string }[]}
        specialite={specialite}
      />
    </div>
  );
}
