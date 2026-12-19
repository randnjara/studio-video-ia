import { notFound } from "next/navigation";
import { lireFilm } from "@/lib/film";
import { requireProfile } from "@/lib/session";
import { type PartieVue, SuiviFilm } from "./suivi";

export default async function PageFilmLong({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireProfile();
  const [{ data: film }, { data: parties }, { data: refs }, complet] = await Promise.all([
    supabase.from("films").select("etat, etape, erreur, fiches, projects(title)").eq("project_id", id).maybeSingle(),
    supabase.from("film_parties").select("id, position, titre, lieu, moment, presents, texte, clips, etat, erreur, image_path, projet_id").eq("film_id", id).order("position"),
    supabase.from("film_refs").select("nom, genre, image_path").eq("project_id", id).order("created_at"),
    lireFilm(supabase, id),
  ]);
  if (!film) notFound();
  const chemins = [...(refs ?? []).map((r) => r.image_path), ...(parties ?? []).flatMap((p) => p.image_path ?? [])];
  const { data: liens } = chemins.length ? await supabase.storage.from("medias").createSignedUrls(chemins, 3 * 3600) : { data: [] };
  const urls = new Map((liens ?? []).map((l) => [l.path, l.signedUrl]));
  const fiches = (film.fiches ?? {}) as { personnages?: { nom: string; description: string }[]; lieux?: string[] };
  return (
    <SuiviFilm
      id={id}
      titre={(film.projects as unknown as { title: string } | null)?.title ?? "Film"}
      etat={film.etat}
      etape={film.etape}
      erreur={film.erreur}
      personnages={(fiches.personnages ?? []).map((p) => p.nom)}
      lieux={fiches.lieux ?? []}
      refs={(refs ?? []).map((r) => ({ nom: r.nom, genre: r.genre, url: urls.get(r.image_path) ?? "" }))}
      parties={(parties ?? []).map(({ image_path, ...p }) => ({ ...p, image: image_path ? (urls.get(image_path) ?? null) : null })) as PartieVue[]}
      film={complet?.url ?? null}
    />
  );
}
