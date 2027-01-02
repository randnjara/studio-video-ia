import { etatCombat } from "@/lib/combat-studio";
import { MOTEURS_COMBAT, PREFIXE_COMBAT, dureeFinale } from "@/lib/combat-types";
import { phrasesControle } from "@/lib/controle-clips";
import { modeTechnique } from "@/lib/technique";
import { phraseTemps } from "@/lib/temps";
import { modeLocal } from "@/lib/gpu-local";
import { requireProfile } from "@/lib/session";
import type { Bibliotheque } from "./actions";
import { AtelierCombat } from "./atelier";
import type { ResultatCombat } from "./resultats";

const COUPE_MS = 5 * 60_000;

export async function ContenuCombat({ bibliotheque, responsable }: { bibliotheque: Bibliotheque; responsable: boolean }) {
  const { supabase, profile } = await requireProfile();
  const technique = await modeTechnique(profile);
  const { data: projets } = await supabase.from("projects").select("id, title, created_at").like("title", `${PREFIXE_COMBAT}%`).is("deleted_at", null).order("created_at", { ascending: false }).limit(48);
  const ids = (projets ?? []).map((p) => p.id);
  const { data: prises } = ids.length
    ? await supabase.from("takes").select("status, video_path, error, created_at, controle, scenes!takes_scene_id_fkey!inner(project_id)").in("scenes.project_id", ids).order("created_at", { ascending: false })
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
  // Séquences montrées : celles de la version finie, sinon celles déjà calculées de la vidéo en cours
  const montree = (id: string) => etatCombat((finie.get(id) ?? derniere.get(id))?.controle);
  const chemins = ids.flatMap((id) => [finie.get(id)?.video_path ?? [], ...(montree(id)?.clips.flatMap((c) => (c.ok ? [c.video ?? [], c.image ?? []].flat() : [])) ?? [])].flat());
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 3 * 60 * 60) : { data: [] };
  const lien = new Map((liens ?? []).map((l) => [l.path, l.signedUrl]));
  const maintenant = new Date().getTime();
  const resultats: ResultatCombat[] = (projets ?? []).map((p) => {
    const t = derniere.get(p.id);
    const f = finie.get(p.id);
    const e = montree(p.id);
    const image = f ? e?.clips.at(-1)?.image : undefined;
    return {
      id: p.id,
      titre: p.title.slice(PREFIXE_COMBAT.length),
      date: p.created_at,
      etat: !t
        ? maintenant - Date.parse(p.created_at) > COUPE_MS ? "non_partie" : "attente"
        : t.status === "en_cours" ? "en_cours" : t.status === "annulee" ? "annulee" : t.status === "terminee" && t.video_path ? "prete" : "echec",
      url: f ? (lien.get(f.video_path!) ?? null) : null,
      version: f?.video_path ?? "",
      image: (image && lien.get(image)) || null,
      format: e?.reglages.format ?? "16:9",
      fps: e?.reglages.fps ?? 30,
      resolution: e?.reglages.resolution ?? "1080p",
      bruitage: e?.reglages.bruitage ?? true,
      gestes: Boolean(e?.reglages.reference),
      duree: e ? dureeFinale(e.clips) : 0,
      controle: e ? [...phrasesControle(e), ...(technique ? phraseTemps(e.temps) : [])] : [],
      sequences: (e?.clips ?? []).map((c) => ({
        url: (c.ok && c.video && lien.get(c.video)) || null, texte: c.texte ?? "", duree: c.duree, vitesse: c.vitesse, moteur: MOTEURS_COMBAT[c.moteur].nom,
        secours: c.secours ?? null, coupe: Boolean(c.coupe), seed: c.seed ?? null,
      })),
      erreur: t?.error ?? null,
    };
  });
  return <AtelierCombat resultats={resultats} bibliotheque={bibliotheque} serveur={modeLocal()} responsable={responsable} />;
}
