import { videosDuPlan } from "@/lib/video-du-plan";
import { NouveauProjet } from "@/components/nouveau-projet";
import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { CreationRapide, type VoixRapide } from "./creation-rapide";
import { lireFilm } from "@/lib/film";
import { Apercu, Conseils, EtapesProjet, type VideoRecente, VideosRecentes } from "./panneaux";

const ERREURS: Record<string, string> = {
  "projet-incomplet": "Donnez un titre au projet et choisissez un espace.",
  "projet-refuse": "Le projet n'a pas pu être créé. Réessayez dans un instant.",
};

// « Créer une vidéo » : un seul formulaire, un seul prompt (gestes, nombre de vidéos, paroles, voix, lip-sync), et les
// étapes d'un projet en raccourcis. « ?mode=projet » (depuis « Mes projets ») : projet manuel, plan par plan.
export default async function PageRapide({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; projet?: string; erreur?: string }>;
}) {
  const { mode, projet: projetChoisi, erreur } = await searchParams;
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

  // Dernier projet (raccourcis vers ses étapes) et dernières vidéos terminées (aperçu, vidéos récentes)
  const [{ data: projetsListe }, { data: espacesBruts }, { data: prises }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, title, scenes!scenes_project_id_fkey(id, validated_take_id)")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(40),
    supabase.from("workspaces").select("id, kind, owner_id"),
    supabase
      .from("takes")
      .select("id, scene_id, moteur, video_path, finished_at, created_at, scenes!takes_scene_id_fkey(duration_s, project_id, projects(title))")
      .eq("status", "terminee")
      .not("video_path", "is", null)
      .order("finished_at", { ascending: false, nullsFirst: false })
      .limit(15),
  ]);
  type Prise = {
    id: string;
    scene_id: string;
    moteur: string;
    video_path: string;
    finished_at: string | null;
    created_at: string;
    scenes: { duration_s: number | null; project_id: string; projects: { title: string } | null } | null;
  };
  // Le clip du mouvement suivi de sa bouche (lip-sync) : une seule vidéo, montrée quand la bouche est faite
  const lues = ((prises ?? []) as unknown as Prise[]).filter((p) => p.scenes);
  const { data: bouches } = lues.length
    ? await supabase
        .from("takes")
        .select("id, scene_id, moteur, status, created_at")
        .eq("moteur", "lipsync")
        .not("status", "in", "(echouee,annulee)")
        .in("scene_id", [...new Set(lues.map((p) => p.scene_id))])
    : { data: [] };
  const etapes = new Set(
    lues.flatMap((p) => {
      const groupe = videosDuPlan([{ ...p, status: "terminee" }, ...(bouches ?? []).filter((b) => b.scene_id === p.scene_id)]).find((g) => g[0].id === p.id);
      return groupe && groupe.length > 1 ? [p.id] : [];
    }),
  );
  const liste5 = lues.filter((p) => !etapes.has(p.id)).slice(0, 5);
  const { data: liens } = liste5.length
    ? await supabase.storage.from("medias").createSignedUrls(liste5.map((p) => p.video_path), 60 * 60 * 3)
    : { data: [] };
  const videos: VideoRecente[] = liste5.flatMap((p, i) => {
    const url = liens?.[i]?.signedUrl;
    return url
      ? [{
          id: p.id,
          url,
          titre: p.scenes?.projects?.title || "Vidéo",
          date: p.finished_at ?? p.created_at,
          duree: Number(p.scenes?.duration_s) || 5,
          projetId: p.scenes!.project_id,
        }]
      : [];
  });
  // Films finis des derniers projets (toutes leurs vidéos bout à bout, voix comprises) : en tête de l'aperçu
  const recents = (projetsListe ?? []).slice(0, 6);
  const films = (await Promise.all(recents.map((p) => lireFilm(supabase, p.id as string)))).flatMap((f, i): VideoRecente[] =>
    f ? [{ id: `film-${recents[i].id}`, url: f.url, titre: `🎬 ${recents[i].title}`, date: f.date, duree: 0, projetId: recents[i].id as string }] : [],
  );
  const toutes = [...films, ...videos].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const dernier = (projetsListe ?? []).find((p) => p.id === projetChoisi) ?? projetsListe?.[0] ?? null;
  const espaces = ((espacesBruts ?? []) as { id: string; kind: "personnel" | "equipe"; owner_id: string | null }[])
    .filter((e) => e.kind === "equipe" || e.owner_id === profile.id)
    .sort((a, b) => (a.kind === "personnel" ? -1 : 1) - (b.kind === "personnel" ? -1 : 1));
  const enProjet = mode === "projet";
  const scenes = ((dernier as { scenes?: { validated_take_id: string | null }[] } | null)?.scenes ?? []);
  const projet = dernier
    ? { id: dernier.id as string, titre: String(dernier.title), plans: scenes.length, valides: scenes.filter((s) => s.validated_take_id).length }
    : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="text-center">
        <h1 className="flex items-center justify-center gap-2 text-3xl font-bold tracking-tight">
          <span aria-hidden className="text-accent">✦</span> Que voulez-vous créer ?
        </h1>
        <p className="mt-1 text-sourdine">Une photo, une phrase : le studio fait la vidéo. Gratuit, sur votre PC.</p>
      </div>
      {erreur && ERREURS[erreur] && <p className="message-erreur">{ERREURS[erreur]}</p>}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        {enProjet ? (
          <div className="flex flex-col gap-6">
            <div className="carte">
              <EtapesProjet projet={projet} projets={(projetsListe ?? []).map((p) => ({ id: p.id as string, titre: String(p.title) }))} />
            </div>
            <NouveauProjet espaces={espaces} />
          </div>
        ) : (
        <CreationRapide
          voix={liste.map(({ reglages: _, ...v }) => v) as VoixRapide[]}
          lipsync={Boolean(lipsync)}
          episodes={(episodes ?? []) as { id: string; title: string }[]}
          entete={<EtapesProjet projet={projet} projets={(projetsListe ?? []).map((p) => ({ id: p.id as string, titre: String(p.title) }))} />}
        />
        )}
        <div className="flex flex-col gap-6">
          <Apercu video={toutes[0] ?? null} />
          <Conseils />
        </div>
      </div>
      <VideosRecentes videos={toutes} />
    </div>
  );
}
