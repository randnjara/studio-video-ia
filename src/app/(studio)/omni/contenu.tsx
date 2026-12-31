import { modeLocal } from "@/lib/gpu-local";
import { etatOmni } from "@/lib/omni";
import { PREFIXE_OMNI, nommer, parId } from "@/lib/omni-types";
import { requireProfile } from "@/lib/session";
import { FormulaireOmni } from "./formulaire";
import { type ResultatOmni, ResultatsOmni } from "./resultats";

const COUPE_MS = 5 * 60_000;

export async function ContenuOmni() {
  const { supabase } = await requireProfile();
  const { data: projets } = await supabase.from("projects").select("id, title, created_at").like("title", `${PREFIXE_OMNI}%`).is("deleted_at", null).order("created_at", { ascending: false }).limit(24);
  const ids = (projets ?? []).map((p) => p.id);
  const { data: prises } = ids.length
    ? await supabase.from("takes").select("status, video_path, error, controle, scenes!takes_scene_id_fkey!inner(project_id)").in("scenes.project_id", ids).order("created_at", { ascending: false })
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
  const etat = (id: string) => etatOmni(derniere.get(id)?.controle);
  const chemins = ids.flatMap((id) => {
    const e = etat(id);
    return [finie.get(id)?.video_path, ...(e?.refs.map((r) => r.chemin) ?? []), ...(e?.scenes.flatMap((x) => [x.image.ok ? x.image.chemin : null, x.ok ? x.video : null]) ?? [])].filter((c): c is string => Boolean(c));
  });
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls([...new Set(chemins)], 3 * 60 * 60) : { data: [] };
  const lien = new Map((liens ?? []).map((l) => [l.path, l.signedUrl]));
  const maintenant = new Date().getTime();
  const resultats: ResultatOmni[] = (projets ?? []).map((p) => {
    const t = derniere.get(p.id);
    const f = finie.get(p.id);
    const e = etat(p.id);
    const refs = parId(e?.refs ?? []);
    return {
      id: p.id,
      titre: p.title.slice(PREFIXE_OMNI.length),
      date: p.created_at,
      etat: !t
        ? maintenant - Date.parse(p.created_at) > COUPE_MS ? "non_partie" : "attente"
        : t.status === "en_cours" ? "en_cours" : t.status === "annulee" ? "annulee" : t.status === "terminee" && t.video_path ? "prete" : "echec",
      url: f ? (lien.get(f.video_path!) ?? null) : null,
      version: `${p.id}${t?.status}${t?.video_path ?? ""}${e?.debut ?? ""}`,
      erreur: t?.error ?? null,
      refs: (e?.refs ?? []).map((r) => ({ id: r.id, creee: Boolean(r.creee), role: r.role ?? null, nom: r.qui ?? "", url: (r.chemin && lien.get(r.chemin)) || null })),
      scenes: (e?.scenes ?? []).map((x) => ({
        duree: x.duree, moteur: x.moteur ?? e!.reglages.moteur, utilise: x.utilise ?? null,
        image: (x.image.ok && x.image.chemin && lien.get(x.image.chemin)) || null, url: (x.ok && x.video && lien.get(x.video)) || null,
        texte: x.plan ? nommer(x.plan.action, refs, x.plan.gens) : "",
        references: x.plan ? [x.plan.lieu, ...x.plan.gens.flatMap((g) => [g.id, ...(g.tenue ? [g.tenue] : [])]), ...x.plan.objets.map((o) => o.id)] : [],
        defauts: [...(x.image.controle?.defauts ?? []), ...(x.controle?.defauts ?? []).map((d) => `à la fin : ${d}`)],
        verifiee: Boolean(x.image.controle?.fait && !x.image.controle.illisible && x.controle?.fait && !x.controle.illisible),
      })),
    };
  });
  if (!modeLocal()) return <p className="message-erreur">Ce menu a besoin du serveur du PC (page « Équipe »).</p>;
  return (
    <>
      <FormulaireOmni />
      <ResultatsOmni resultats={resultats} />
    </>
  );
}
