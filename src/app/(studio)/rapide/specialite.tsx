import { ICONES_GENRES } from "@/components/icones-genres";
import { GENRES } from "@/lib/genres";
import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { BasculeFilm, type FilmListe } from "../films/film-long";
import { CreationRapide, type Specialite, type VoixRapide } from "./creation-rapide";

// Page d'un menu à part (Publicité, Film / Action) : le formulaire de création, genre fixé, rien des autres genres
const SOUS_TITRES: Partial<Record<Specialite, string>> = {
  publicite: "Une photo de la personne, la photo du produit, et le studio fait la publicité.",
  action: "Une photo des personnages et l'histoire : combats, poursuites, scènes de film.",
};

export async function PageSpecialite({ specialite }: { specialite: Specialite }) {
  const titre = GENRES[specialite].libelle;
  const Icone = ICONES_GENRES[specialite];
  const sousTitre = SOUS_TITRES[specialite] ?? "Une photo et un texte : le studio fait la vidéo dans ce style.";
  const { supabase } = await requireProfile();
  const [{ data: voix }, lipsync, { data: episodes }, { data: films }] = await Promise.all([
    supabase.from("voix").select("id, nom, langue, genre, reglages").order("par_defaut", { ascending: false }).order("nom"),
    endpointLipsync(),
    supabase.from("projects").select("id, title").eq("categorie", "clip").order("created_at", { ascending: false }).limit(30),
    // Film & Série : les films longs déjà commencés
    specialite === "drame"
      ? supabase.from("films").select("project_id, etat, projects!inner(title, deleted_at)").is("projects.deleted_at", null).order("created_at", { ascending: false }).limit(20)
      : Promise.resolve({ data: null }),
  ]);
  const naturelle = (v: { reglages?: unknown }) => Boolean((v.reglages as { naturelle?: boolean } | null)?.naturelle);
  const liste = [...(voix ?? [])].sort((a, b) => Number(naturelle(b)) - Number(naturelle(a)));
  const voixDuStudio = liste.map(({ reglages: _, ...v }) => v) as VoixRapide[];
  const formulaire = (
    <CreationRapide
      voix={voixDuStudio}
      lipsync={Boolean(lipsync)}
      episodes={(episodes ?? []) as { id: string; title: string }[]}
      specialite={specialite}
    />
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="text-center">
        <h1 className="flex items-center justify-center gap-3 text-3xl font-bold tracking-tight md:text-[2.4rem]">
          <span className="degrade flex size-11 items-center justify-center rounded-2xl" aria-hidden>
            <Icone className="size-6" />
          </span>
          {titre}
        </h1>
        <p className="mt-2 text-lg text-encre/80">{sousTitre}</p>
      </div>
      {specialite === "drame" ? (
        <BasculeFilm
          voix={voixDuStudio}
          films={(films ?? []).map((f) => ({ id: f.project_id, titre: (f.projects as unknown as { title: string }).title, etat: f.etat })) as FilmListe[]}
        >
          {formulaire}
        </BasculeFilm>
      ) : (
        formulaire
      )}
    </div>
  );
}
