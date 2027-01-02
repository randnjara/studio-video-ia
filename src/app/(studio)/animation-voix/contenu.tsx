import { PREFIXE_ANIMATION } from "@/lib/animation-types";
import { etatAnimation } from "@/lib/animation-voix";
import { phrasesControle } from "@/lib/controle-clips";
import { modeTechnique } from "@/lib/technique";
import { phraseTemps } from "@/lib/temps";
import { modeLocal } from "@/lib/gpu-local";
import { requireProfile } from "@/lib/session";
import { Atelier } from "./atelier";
import type { ResultatAnimation } from "./resultats";

const COUPE_MS = 5 * 60_000;

export async function ContenuAnimation() {
  const { supabase, profile } = await requireProfile();
  const technique = await modeTechnique(profile);
  const { data: projets } = await supabase
    .from("projects")
    .select("id, title, created_at")
    .like("title", "Animation & Voix ·%")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(24);
  const ids = (projets ?? []).map((p) => p.id);
  const { data: prises } = ids.length
    ? await supabase
        .from("takes")
        .select("status, video_path, error, created_at, controle, scenes!takes_scene_id_fkey!inner(project_id)")
        .in("scenes.project_id", ids)
        .order("created_at", { ascending: false })
    : { data: [] };
  type Prise = { status: string; video_path: string | null; error: string | null; controle: unknown };
  // Dernier essai de chaque vidéo, et dernière version finie (montrée pendant une retouche, ou si elle échoue)
  const derniere = new Map<string, Prise>();
  const finie = new Map<string, Prise>();
  for (const t of prises ?? []) {
    const pid = (t.scenes as unknown as { project_id: string }).project_id;
    if (!derniere.has(pid)) derniere.set(pid, t);
    if (t.status === "terminee" && t.video_path && !finie.has(pid)) finie.set(pid, t);
  }
  const chemins = [...finie.values()].flatMap((t) => [t.video_path!, ...[etatAnimation(t.controle)?.sansEcran ?? []].flat(), ...(etatAnimation(t.controle)?.clips.flatMap((c) => [c.video ?? [], c.image ?? []].flat()) ?? [])]);
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 3 * 60 * 60) : { data: [] };
  const lien = new Map((liens ?? []).map((l) => [l.path, l.signedUrl]));
  const maintenant = new Date().getTime();
  const resultats: ResultatAnimation[] = (projets ?? []).map((p) => {
    const t = derniere.get(p.id);
    const f = finie.get(p.id);
    const e = etatAnimation(f?.controle);
    const demandee = etatAnimation(t?.controle);
    const derniereImage = e?.clips.at(-1)?.image;
    return {
      id: p.id,
      titre: p.title.slice(PREFIXE_ANIMATION.length),
      date: p.created_at,
      etat: !t
        ? maintenant - Date.parse(p.created_at) > COUPE_MS ? "non_partie" : "attente"
        : t.status === "en_cours" ? "en_cours" : t.status === "annulee" ? "annulee" : t.status === "terminee" && t.video_path ? "prete" : "echec",
      url: f ? (lien.get(f.video_path!) ?? null) : null,
      version: f?.video_path ?? "",
      // Une vidéo en cours peut déjà être continuée : la suite attend sa fin
      suite: demandee?.reglages.photo && (f || t?.status === "en_cours") ? { format: demandee.reglages.format, resolution: demandee.reglages.resolution, fps: String(demandee.reglages.fps), image: (derniereImage && lien.get(derniereImage)) || null } : null,
      importee: Boolean(e?.reglages.source),
      sequences: (e?.clips ?? []).flatMap((c, k) => {
        const url = c.video ? lien.get(c.video) : undefined;
        return url ? [{ clip: k, debut: c.debut, duree: c.duree, url }] : [];
      }),
      jeu: e?.sansEcran ? { avant: lien.get(e.sansEcran) ?? null } : null,
      controle: e ? [...phrasesControle(e), ...(technique ? phraseTemps(e.temps) : [])] : [],
      fondLibre: (e?.clips ?? []).flatMap((c, k) => (c.fond && !c.fond.fait ? [`${e!.clips.length > 1 ? `Séquence ${k + 1} : ` : ""}${c.fond.raison ?? "raison inconnue"}`] : [])),
      ecranLibre: (e?.clips ?? []).flatMap((c, k) => (c.ecranVivant && !c.ecranVivant.fait ? [`${e!.clips.length > 1 ? `Séquence ${k + 1} : ` : ""}${c.ecranVivant.raison ?? "raison inconnue"}`] : [])),
      jeuLibre: e?.clips[0]?.echecs && "raison" in e.clips[0].echecs ? `${e.clips[0].echecs.jeu ? "Dominos vus" : "Échiquier vu"}, mais aucune partie n'est jouée : ${e.clips[0].echecs.raison}.` : null,
      erreur: t?.error ?? null,
    };
  });
  return <Atelier resultats={resultats} serveur={modeLocal()} />;
}
