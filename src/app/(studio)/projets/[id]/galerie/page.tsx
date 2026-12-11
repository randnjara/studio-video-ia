import Link from "next/link";
import { signerLiens } from "@/lib/production";
import { endpointLipsync } from "@/lib/runpod";
import { getClient } from "@/lib/session";
import { Diaporama } from "./diaporama";
import { GalerieVideos, type PlanGalerie } from "./videos";

type Essai = { id: string; status: string; moteur: string; error: string | null; video_path: string | null };

// Galerie : la photo de départ de chaque plan (diaporama du futur film), ou toutes les vidéos des plans avec leurs actions
export default async function PageGalerie({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const vue = sp.vue === "videos" ? "videos" : "photos";
  const supabase = await getClient();
  const [{ data: projet }, { data: scenes }, lipsync] = await Promise.all([
    supabase.from("projects").select("aspect_ratio").eq("id", id).single(),
    supabase
      .from("scenes")
      .select(
        "id, image_path, voiceover_text, duration_s, lieu, cadrage, angle, status, validated_take_id, takes!takes_scene_id_fkey(id, status, moteur, error, video_path), voice_clips!voice_clips_scene_id_fkey(audio_path, duration_s)",
      )
      .eq("project_id", id)
      .order("position")
      .order("created_at", { referencedTable: "takes", ascending: false }),
    endpointLipsync(),
  ]);
  const plans = scenes ?? [];
  const liens = await signerLiens(
    supabase,
    vue === "photos" ? plans.map((p) => p.image_path) : plans.flatMap((p) => (p.takes as Essai[]).map((t) => t.video_path)),
  );
  const images = plans.map((p, i) => ({
    numero: i + 1,
    src: p.image_path ? (liens.get(p.image_path) ?? null) : null,
    voix: p.voiceover_text ?? "",
    duree: Number(p.duration_s) || 5,
    detail: [p.lieu, p.cadrage, p.angle].filter(Boolean).join(" · "),
  }));
  const videos: PlanGalerie[] = plans.map((p, i) => ({
    id: p.id,
    numero: i + 1,
    voix: p.voiceover_text ?? "",
    statut: p.status,
    valide: p.validated_take_id,
    aSaVoix: (p.voice_clips as { audio_path: string | null; duration_s: number | null }[]).some((v) => v.audio_path && v.duration_s !== null),
    essais: (p.takes as Essai[]).map((t) => ({
      id: t.id,
      status: t.status,
      moteur: t.moteur,
      error: t.error,
      video: t.video_path ? (liens.get(t.video_path) ?? null) : null,
    })),
  }));
  const nbVideos = plans.reduce((n, p) => n + (p.takes as Essai[]).filter((t) => t.video_path && t.status === "terminee").length, 0);

  const onglet = (cle: "photos" | "videos", libelle: string) => (
    <Link
      href={`/projets/${id}/galerie${cle === "videos" ? "?vue=videos" : ""}`}
      className={`rounded-full px-3 py-1 text-sm font-semibold ${vue === cle ? "bg-accent text-accent-texte" : "bg-surface-2 text-sourdine hover:text-encre"}`}
    >
      {libelle}
    </Link>
  );

  return (
    <section className="carte flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-lg font-semibold">Galerie</h2>
        {onglet("photos", `🖼 Photos (${images.filter((p) => p.src).length})`)}
        {onglet("videos", `🎬 Vidéos (${nbVideos})`)}
      </div>
      {sp.valide && <p className="message-ok">Clip validé : il est disponible dans Montage.</p>}
      {sp.lances && (
        <p className="message-ok">
          {sp.lances} clip{Number(sp.lances) > 1 ? "s envoyés" : " envoyé"} à la génération.
          {sp.ignores ? ` ${sp.ignores} plan(s) n'ont pas pu partir (photo, mouvement, accord ou voix off manquant).` : ""}
        </p>
      )}
      {sp.supprimes && <p className="message-ok">{sp.supprimes} vidéo(s) supprimée(s).</p>}
      {sp.selection === "vide" && <p className="message-erreur">Cochez d&apos;abord au moins une vidéo.</p>}
      {sp.erreur && <p className="message-erreur">La génération n&apos;a pas pu partir : voyez le détail dans « Clips ».</p>}
      {vue === "photos" ? (
        <>
          <p className="text-sm text-sourdine">
            {images.filter((p) => p.src).length} photos sur {images.length} plans. « Lecture » fait défiler les photos à la durée
            de chaque plan, avec la voix off en sous-titre : un aperçu du futur film.
          </p>
          <Diaporama images={images} format={projet?.aspect_ratio ?? "16:9"} />
        </>
      ) : (
        <>
          <p className="text-sm text-sourdine">
            Toutes les vidéos de chaque plan : regarder, valider, télécharger, supprimer, regénérer ou refaire en lip-sync.
          </p>
          <GalerieVideos projectId={id} plans={videos} lipsync={Boolean(lipsync)} />
        </>
      )}
    </section>
  );
}
