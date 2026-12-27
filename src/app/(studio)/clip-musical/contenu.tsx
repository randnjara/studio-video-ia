import { etatClip } from "@/lib/clip-musical";
import { PREFIXE_CLIP, dureePlan } from "@/lib/clip-types";
import { modeLocal } from "@/lib/gpu-local";
import { requireProfile } from "@/lib/session";
import { FormulaireClip } from "./formulaire";
import { type ResultatClip, ResultatsClip } from "./resultats";

const COUPE_MS = 5 * 60_000;

export async function ContenuClip() {
  const { supabase } = await requireProfile();
  const { data: projets } = await supabase.from("projects").select("id, title, created_at").like("title", `${PREFIXE_CLIP}%`).is("deleted_at", null).order("created_at", { ascending: false }).limit(24);
  const ids = (projets ?? []).map((p) => p.id);
  const { data: prises } = ids.length
    ? await supabase.from("takes").select("status, video_path, error, created_at, controle, scenes!takes_scene_id_fkey!inner(project_id)").in("scenes.project_id", ids).order("created_at", { ascending: false })
    : { data: [] };
  type Prise = { status: string; video_path: string | null; error: string | null; controle: unknown };
  // Dernier essai de chaque clip, et dernière version finie (montrée pendant une retouche, ou si elle échoue)
  const derniere = new Map<string, Prise>();
  const finie = new Map<string, Prise>();
  for (const t of prises ?? []) {
    const pid = (t.scenes as unknown as { project_id: string }).project_id;
    if (!derniere.has(pid)) derniere.set(pid, t);
    if (t.status === "terminee" && t.video_path && !finie.has(pid)) finie.set(pid, t);
  }
  const montre = (id: string) => etatClip((finie.get(id) ?? derniere.get(id))?.controle);
  const chemins = ids.flatMap((id) => [finie.get(id)?.video_path ?? [], montre(id)?.plans.flatMap((p) => (p.ok && p.video ? [p.video] : [])) ?? []].flat());
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 3 * 60 * 60) : { data: [] };
  const lien = new Map((liens ?? []).map((l) => [l.path, l.signedUrl]));
  const maintenant = new Date().getTime();
  const resultats: ResultatClip[] = (projets ?? []).map((p) => {
    const t = derniere.get(p.id);
    const f = finie.get(p.id);
    const plans = montre(p.id)?.plans ?? [];
    return {
      id: p.id,
      titre: p.title.slice(PREFIXE_CLIP.length),
      date: p.created_at,
      etat: !t
        ? maintenant - Date.parse(p.created_at) > COUPE_MS ? "non_partie" : "attente"
        : t.status === "en_cours" ? "en_cours" : t.status === "annulee" ? "annulee" : t.status === "terminee" && t.video_path ? "prete" : "echec",
      url: f ? (lien.get(f.video_path!) ?? null) : null,
      version: f?.video_path ?? "",
      duree: plans.reduce((s, x) => s + dureePlan(x), 0),
      plans: plans.map((x) => ({ url: (x.ok && x.video && lien.get(x.video)) || null, genre: x.genre, debut: x.debut, duree: dureePlan(x), texte: x.texte?.action ?? "" })),
      erreur: t?.error ?? null,
    };
  });
  if (!modeLocal()) return <p className="message-erreur">Ce menu a besoin du serveur du PC (page « Équipe »).</p>;
  return (
    <>
      <FormulaireClip />
      <ResultatsClip resultats={resultats} />
    </>
  );
}
