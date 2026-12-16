import { videosDuPlan } from "@/lib/video-du-plan";
import { NouveauProjet } from "@/components/nouveau-projet";
import type { EspaceListe } from "@/components/liste-projets";
import { endpointLipsync } from "@/lib/runpod";
import { requireProfile } from "@/lib/session";
import { CreationRapide, type VoixRapide } from "./creation-rapide";
import { lireFilm } from "@/lib/film";
import { type VideoRecente, VideosRecentes } from "./panneaux";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ICONES_GENRES, MODELES } from "@/components/icones-genres";

const ERREURS: Record<string, string> = {
  "projet-incomplet": "Donnez un titre au projet et choisissez un espace.",
  "projet-refuse": "Le projet n'a pas pu être créé. Réessayez dans un instant.",
};

// « Créer une vidéo » : un seul formulaire, un seul prompt (gestes, nombre de vidéos, paroles, voix, lip-sync), et les
// vidéos récentes. « ?mode=projet » (depuis « Mes projets ») : projet manuel, plan par plan.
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

  // Derniers projets (leurs films finis) et dernières vidéos terminées (vidéos récentes)
  const [{ data: projetsListe }, { data: espacesBruts }, { data: prises }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, title")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(40),
    supabase.from("workspaces").select("id, name, kind, owner_id"),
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
            <img src="/images/banniere-studio.jpg" alt="" className="absolute inset-y-0 right-0 h-full w-3/5 object-cover" aria-hidden />
            <div className="absolute inset-0 bg-gradient-to-r from-[#120c26] via-[#120c26]/90 to-[#120c26]/10" aria-hidden />
            <div className="relative flex max-w-xl flex-col items-start gap-4 p-7 md:p-10">
              <span className="rounded-full border border-white/40 bg-white/10 px-3 py-1 text-sm font-semibold tracking-wide">STUDIO</span>
              <h1 className="text-3xl leading-tight font-bold md:text-[2.6rem]">Créez vos productions à la demande</h1>
              <p className="text-lg text-white/85">Films • Publicités • Événements • Clips • Tutoriels • et plus…</p>
              <a href="#creation" className="degrade mt-1 flex items-center gap-2 rounded-full px-6 py-3 text-lg font-semibold shadow-[0_6px_24px_-6px_var(--accent)]">
                Démarrer un projet <ArrowRight className="size-5" aria-hidden />
              </a>
            </div>
          </section>
          <VideosRecentes videos={toutes} />
          {/* Modèles de projet : chacun ouvre sa page à part */}
          <section className="flex flex-col gap-4">
            <h2 className="text-2xl font-bold">Modèles de projet</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-9">
              {MODELES.map(({ genre, libelle }) => {
                const Icone = ICONES_GENRES[genre];
                return (
                  <Link
                    key={genre}
                    href={`/creer/${genre}`}
                    className="flex aspect-[4/3] flex-col items-center justify-center gap-3 rounded-2xl border border-ligne bg-surface-2/40 p-3 text-center text-[15px] font-semibold transition hover:border-accent hover:bg-accent/15"
                  >
                    <Icone className="size-9 text-accent" aria-hidden />
                    {libelle}
                  </Link>
                );
              })}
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
