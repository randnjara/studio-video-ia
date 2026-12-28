// Où en est une demande, et ce que l'on peut en faire ensuite. Lecture seule, sauf quand l'étape d'après doit partir : la
// file du studio (toutes les 15 s) fait avancer les vidéos toute seule.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { videosDuFilm, type PlanFilm } from "@/lib/film-choix";
import { cheminFilm, lancerFilm } from "@/lib/film";
import { lireEtatFile } from "@/lib/file-attente";
import { arreterPhotos } from "@/lib/photos";
import { arreterEssais, serveurDuMoteur } from "@/lib/production";
import { estMoteur, lireStatut } from "@/lib/runpod";
import { promptRapide } from "@/lib/risques";
import { suivreCreations } from "@/lib/voix-serveur";
import * as Combat from "../src/app/(studio)/action-combat/actions";
import * as Animation from "../src/app/(studio)/animation-voix/actions";
import * as Clip from "../src/app/(studio)/clip-musical/actions";
import { commanderFilm, modifierPartie } from "../src/app/(studio)/films/actions";
import { produire, refaireImage } from "../src/app/(studio)/interview/actions";
import { reessayerLipsync } from "../src/app/(studio)/lipsync/actions";
import { regenerer } from "../src/app/(studio)/projets/[id]/clips/actions";
import { refaireImagePub } from "../src/app/(studio)/rapide/produit-actions";
import { type Phase, monter, ou } from "./creer";
import { type Fichier, envoyerImage } from "./fichiers";
import { Refus } from "./schema";
import { requireProfile } from "./session";

export type Suivie = { id: string; type: string; projet: string; corps: Record<string, unknown>; phase: Phase; films: Record<string, string> };
export type Resultat = { nom: string; genre: "video" | "image" | "audio"; chemin: string; date: string };
export type Etat = {
  statut: "en_cours" | "a_valider" | "terminee" | "echec" | "annulee";
  etape?: string | null; progression?: number | null; erreur?: string | null; resultats: Resultat[]; plans?: { plan: number; etat: string; texte?: string; erreur?: string }[]; suite?: boolean; phase?: Phase;
};

type Essai = {
  id: string; status: string; error: string | null; moteur: string | null; video_path: string | null; created_at: string; finished_at: string | null; runpod_job_id: string | null;
  controle: Record<string, unknown> | null;
};
type Plan = { id: string; position: number; motion_prompt: string | null; validated_take_id: string | null; takes: Essai[] };

const client = async () => (await requireProfile()).supabase;
const recents = <T extends { created_at: string }>(l: T[]) => [...l].sort((a, b) => b.created_at.localeCompare(a.created_at));

async function plansDe(projet: string): Promise<Plan[]> {
  const { data, error } = await (await client())
    .from("scenes")
    .select("id, position, motion_prompt, validated_take_id, takes!takes_scene_id_fkey(id, status, error, moteur, video_path, created_at, finished_at, runpod_job_id, controle)")
    .eq("project_id", projet)
    .order("position");
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Plan[];
}

// Ce qui compte pour un plan : la vidéo qui parle si on en a demandé une, sinon la vidéo d'action ; toujours le dernier essai
const dernier = (p: Plan) => recents(p.takes.filter((t) => t.moteur === "lipsync"))[0] ?? recents(p.takes)[0];
const etatPlan = (p: Plan) => (p.takes.some((t) => t.status === "en_cours") ? "en_cours" : (dernier(p)?.status ?? "echouee"));

async function filmDe(projet: string) {
  const { data } = await (await client()).storage.from("medias").list(`${projet}/film`, { limit: 5 });
  const f = data?.find((x) => x.name === "film.mp4");
  return f ? { nom: "film", genre: "video" as const, chemin: cheminFilm(projet), date: String(f.updated_at ?? f.created_at ?? "") } : null;
}

// Pourcentage du calcul en cours sur le PC, quand il y en a un
async function avancement(projet: string, plans: Plan[]) {
  const actifs = plans.flatMap((p) => p.takes.filter((t) => t.status === "en_cours" && t.runpod_job_id?.startsWith("local-") && estMoteur(t.moteur)));
  if (!actifs.length) return null;
  try {
    const etat = await lireEtatFile(await client(), projet);
    for (const t of actifs.slice(0, 3)) {
      const s = await lireStatut(t.moteur as Parameters<typeof lireStatut>[0], t.runpod_job_id!, serveurDuMoteur(t.moteur!, etat) ?? undefined);
      if (s.etat === "en_cours" && !s.enFile) return { pct: s.pct ?? null, etape: s.etape === "finition" ? "netteté et fluidité" : (s.etape ?? null) };
    }
  } catch {
    // Le PC est occupé : le nombre de vidéos faites suffit
  }
  return null;
}

// ------------------------------------------------------------------ créations faites de plusieurs plans
async function photosDe(ids: string[]) {
  const { data } = await (await client()).from("photos").select("scene_id, status, error, image_path, created_at").in("scene_id", ids).order("created_at", { ascending: false });
  return ids.map((id) => ({ id, photo: data?.find((x) => x.scene_id === id) }));
}

async function etatPlans(d: Suivie): Promise<Etat> {
  const images = d.phase.images as string[] | undefined;
  if (images) {
    const l = await photosDe(images);
    const resultats = l.flatMap(({ photo }, k) => (photo?.status === "terminee" ? [{ nom: `image-${k + 1}`, genre: "image" as const, chemin: photo.image_path as string, date: photo.created_at as string }] : []));
    const plans = l.map(({ photo }, k) => ({ plan: k + 1, etat: photo?.status ?? "echouee", ...(photo?.error ? { erreur: photo.error as string } : {}) }));
    if (l.some(({ photo }) => photo?.status === "en_cours")) return { statut: "en_cours", etape: "Images avec le produit", resultats, plans };
    const rates = plans.filter((p) => p.etat !== "terminee");
    if (rates.length) return { statut: "echec", erreur: `Image ${rates.map((p) => p.plan).join(", ")} : ${rates[0].erreur ?? "elle n'a pas pu être faite."}`, resultats, plans };
    return d.corps.validation === true ? { statut: "a_valider", etape: "Images à valider", resultats, plans } : { statut: "en_cours", etape: "Images prêtes", resultats, plans, suite: true };
  }
  const plans = await plansDe(d.projet);
  if (!plans.length) return { statut: "echec", erreur: "Aucune vidéo n'a été lancée.", resultats: [] };
  const vus = plans.map((p, k) => {
    const etat = etatPlan(p);
    const e = dernier(p)?.error;
    return { plan: k + 1, etat, texte: p.motion_prompt ?? "", ...(etat !== "terminee" && etat !== "en_cours" ? { erreur: e ?? "Vidéo non faite." } : {}) };
  });
  const videos: Resultat[] = plans.flatMap((p, k) => {
    const v = videosDuFilm([{ ...p, takes: p.takes.filter((t) => t.status !== "en_cours") }] as PlanFilm[])?.chemins[0];
    return v ? [{ nom: `plan-${k + 1}`, genre: "video" as const, chemin: v, date: recents(p.takes.filter((t) => t.video_path === v))[0]?.finished_at ?? "" }] : [];
  });
  const faits = vus.filter((p) => p.etat === "terminee").length;
  if (vus.some((p) => p.etat === "en_cours")) {
    const a = await avancement(d.projet, plans);
    return { statut: "en_cours", etape: `Vidéo ${Math.min(plans.length, faits + 1)} sur ${plans.length}${a?.etape ? ` : ${a.etape}` : ""}`, progression: Math.round((100 * (faits + (a?.pct ?? 0) / 100)) / plans.length), resultats: videos, plans: vus };
  }
  const rates = vus.filter((p) => p.etat !== "terminee");
  if (rates.length) return { statut: rates.every((p) => p.etat === "annulee") ? "annulee" : "echec", erreur: `Vidéo ${rates.map((p) => p.plan).join(", ")} : ${rates[0].erreur}`, resultats: videos, plans: vus };
  // Une voix déposée : une seule vidéo, qui est le résultat
  if (d.type === "creation" && d.corps.audio) return { statut: "terminee", resultats: videos, plans: vus };
  // Toutes les vidéos sont là : le film (vidéos bout à bout, voix, musique, 1080p à 30 images/s) est demandé par la file
  const film = await filmDe(d.projet);
  const fin = Math.max(...plans.flatMap((p) => p.takes.map((t) => Date.parse(t.finished_at ?? t.created_at))));
  if (film && Date.parse(film.date) >= fin) return { statut: "terminee", resultats: [film, ...videos], plans: vus };
  const cle = `${d.projet.slice(0, 8)}-${videosDuFilm(plans as unknown as PlanFilm[])?.cle}`;
  const etat = d.films[cle];
  if (etat?.startsWith("erreur")) return { statut: "echec", erreur: `Les vidéos sont prêtes, mais pas leur montage : ${etat.slice(9, 300)}`, resultats: videos, plans: vus };
  if (!etat && Date.now() - fin > 90_000) await lancerFilm(await client(), d.projet);
  return { statut: "en_cours", etape: "Montage", progression: 99, resultats: videos, plans: vus };
}

// ------------------------------------------------------------------ une vidéo, un essai (lip-sync, animation, combat, clip)
const CLE_ETAT: Record<string, string> = { "animation-voix": "animation", combat: "combat", "clip-musical": "clip" };
const ETAPES: Record<string, string> = { texte: "L'IA écrit les mouvements", image: "Image de départ", images: "Images des lieux", analyse: "Écoute de la chanson", clips: "Calcul des séquences", plans: "Calcul des plans", bouche: "Bouche calée sur la voix", montage: "Montage", pret: "Montage" };
type Sequence = { video?: string; ok?: boolean; texte?: string };

async function etatEssai(d: Suivie): Promise<Etat> {
  const plans = await plansDe(d.projet);
  const essais = recents(plans.flatMap((p) => p.takes));
  const t = essais[0];
  if (!t) return { statut: "echec", erreur: "La vidéo n'a pas été lancée.", resultats: [] };
  const fini = essais.find((x) => x.status === "terminee" && x.video_path);
  const suivi = (x?: Essai) => x?.controle?.[CLE_ETAT[d.type]] as { etape?: string; pct?: number | null; detail?: string; clips?: Sequence[]; plans?: Sequence[] } | undefined;
  const e = suivi(fini ?? t);
  const sequences = e?.clips ?? e?.plans ?? [];
  const resultats: Resultat[] = [
    ...(fini ? [{ nom: "video", genre: "video" as const, chemin: fini.video_path!, date: fini.finished_at ?? "" }] : []),
    ...sequences.flatMap((c, k) => (c.video && c.ok !== false ? [{ nom: `sequence-${k + 1}`, genre: "video" as const, chemin: c.video, date: fini?.finished_at ?? "" }] : [])),
  ];
  const vus = sequences.length ? sequences.map((c, k) => ({ plan: k + 1, etat: c.ok ? "terminee" : t.status === "en_cours" ? "en_cours" : "echouee", ...(c.texte ? { texte: c.texte } : {}) })) : undefined;
  if (t.status === "en_cours") {
    const s = suivi(t);
    const a = s ? null : await avancement(d.projet, plans);
    return { statut: "en_cours", etape: s?.detail ?? (s?.etape && (ETAPES[s.etape] ?? s.etape)) ?? a?.etape ?? "Dans la file", progression: s?.pct ?? a?.pct ?? null, resultats, plans: vus };
  }
  if (t.status === "terminee") return { statut: "terminee", erreur: t.error, resultats, plans: vus };
  return { statut: t.status === "annulee" ? "annulee" : "echec", erreur: t.error ?? "La vidéo n'a pas pu être faite.", resultats, plans: vus };
}

async function etatVoix(d: Suivie): Promise<Etat> {
  const supabase = await client();
  await suivreCreations(supabase, d.projet);
  const { data: c } = await supabase.from("voix_creations").select("status, audio_path, error, finished_at").eq("project_id", d.projet).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!c) return { statut: "echec", erreur: "La voix n'a pas été lancée.", resultats: [] };
  if (c.status === "en_cours") return { statut: "en_cours", etape: "Création de la voix", resultats: [] };
  return c.status === "terminee" && c.audio_path
    ? { statut: "terminee", resultats: [{ nom: "voix", genre: "audio", chemin: c.audio_path, date: c.finished_at ?? "" }] }
    : { statut: "echec", erreur: c.error ?? "La voix n'a pas pu être créée.", resultats: [] };
}

async function etatMontage(d: Suivie): Promise<Etat> {
  const etat = d.films[String(d.phase.cle)];
  const film = await filmDe(d.projet);
  if (etat?.startsWith("erreur")) return { statut: "echec", erreur: `Montage impossible : ${etat.slice(9, 300)}`, resultats: [] };
  // Passerelle relancée après la fin : elle ne sait plus, mais le fichier est là
  if (film && etat !== "en_cours") return { statut: "terminee", resultats: [film] };
  if (!etat) return { statut: "echec", erreur: "Le montage a été interrompu.", resultats: [] };
  return { statut: "en_cours", etape: "Montage", resultats: [] };
}

async function etatFilm(d: Suivie): Promise<Etat> {
  const supabase = await client();
  const [{ data: f }, { data: parties }] = await Promise.all([
    supabase.from("films").select("etat, etape, erreur").eq("project_id", d.projet).maybeSingle(),
    supabase.from("film_parties").select("position, titre, etat, erreur, projet_id").eq("film_id", d.projet).order("position"),
  ]);
  if (!f) return { statut: "echec", erreur: "Le film est introuvable.", resultats: [] };
  const l = parties ?? [];
  const plans = l.map((p) => ({ plan: p.position as number, etat: p.etat as string, texte: p.titre as string, ...(p.erreur ? { erreur: p.erreur as string } : {}) }));
  const base = { etape: (f.etape as string) || null, plans, phase: { ...d.phase, realisateur: true }, progression: l.length ? Math.round((100 * l.filter((p) => ["faite", "a_revoir"].includes(p.etat)).length) / l.length) : null };
  const parFilm: Resultat[] = l.flatMap((p) => (p.projet_id && ["faite", "a_revoir"].includes(p.etat) ? [{ nom: `partie-${p.position}`, genre: "video" as const, chemin: cheminFilm(p.projet_id), date: "" }] : []));
  if (f.etat === "pret")
    return d.corps.validation === true ? { ...base, statut: "a_valider", etape: "Découpage à valider", resultats: [], phase: { ...d.phase, realisateur: false } } : { ...base, statut: "en_cours", suite: true, resultats: [] };
  if (f.etat === "erreur") return { ...base, statut: "echec", erreur: f.erreur, resultats: parFilm, phase: { ...d.phase, realisateur: false } };
  if (f.etat === "pause") return { ...base, statut: "echec", erreur: f.erreur || "Le film est en pause.", resultats: parFilm, phase: { ...d.phase, realisateur: false } };
  if (f.etat === "termine") {
    // Le film en pleine qualité reste sur le PC (copie allégée dans le stockage au-delà de 450 Mo)
    const complet = join(process.env.API_DONNEES ?? "", "films", d.projet, "film-complet.mp4");
    const film = await filmDe(d.projet);
    const tout = existsSync(complet) ? { nom: "film", genre: "video" as const, chemin: complet, date: film?.date ?? "" } : film;
    return { ...base, statut: "terminee", erreur: f.erreur || null, resultats: [...(tout ? [tout] : []), ...parFilm], phase: { ...d.phase, realisateur: false } };
  }
  return { ...base, statut: "en_cours", resultats: parFilm };
}

const LECTURES: Record<string, (d: Suivie) => Promise<Etat>> = {
  creation: etatPlans, interview: etatPlans, lipsync: etatEssai, "animation-voix": etatEssai, combat: etatEssai, "clip-musical": etatEssai,
  voix: etatVoix, "changer-voix": etatVoix, montage: etatMontage, "film-long": etatFilm,
};
export const lireEtat = (d: Suivie) => LECTURES[d.type](d);

// ------------------------------------------------------------------ après le lancement
export async function arreter(projet: string, type: string) {
  const supabase = await client();
  const projets = [projet];
  if (type === "film-long") {
    await commanderFilm(projet, "pause").catch(() => undefined);
    const { data } = await supabase.from("film_parties").select("projet_id").eq("film_id", projet).not("projet_id", "is", null);
    projets.push(...(data ?? []).map((p) => p.projet_id as string));
  }
  for (const p of projets) {
    // 30 vidéos au plus par appel : on recommence tant qu'il en reste
    for (let k = 0; k < 20 && (await arreterEssais(supabase, p)).restants; k++);
    await arreterPhotos(supabase, p);
  }
}

// Corbeille des projets : la vidéo peut y être restaurée, rien n'est effacé
export async function jeter(projet: string, type: string) {
  await arreter(projet, type);
  const { error } = await (await client()).from("projects").update({ deleted_at: new Date().toISOString() }).eq("id", projet);
  if (error) throw new Error("La vidéo n'a pas pu être mise à la corbeille.");
}

// Le bouton « Refaire » d'un plan rend la page suivante, avec l'erreur s'il y en a une
async function relancer(projet: string, scene: string) {
  const adresse = await regenerer(projet, scene).then(() => "", (e: { adresse?: string; message?: string }) => e.adresse ?? `?erreur=${encodeURIComponent(e.message ?? "")}`);
  const erreur = /[?&]erreur=([^&#]*)/.exec(adresse)?.[1];
  if (erreur) throw new Error(erreur === "budget" ? "Plafond du mois atteint." : `La vidéo n'a pas pu repartir (${decodeURIComponent(erreur)}).`);
}

// Clip : le plan garde sa sorte (chant, danse, histoire) si le programme n'en demande pas une autre
async function genreDuPlan(projet: string, k: number) {
  const t = recents((await plansDe(projet)).flatMap((p) => p.takes)).find((x) => x.status === "terminee");
  return (t?.controle?.clip as { plans?: { genre?: string }[] } | undefined)?.plans?.[k]?.genre ?? "scene";
}

type Action = Suivie & { action: string; valeurs: Record<string, unknown> };
export async function agir(d: Action): Promise<{ phase?: Phase }> {
  const v = d.valeurs;
  const k = Number(v.plan) - 1;
  const texte = String(v.texte ?? "");
  const supabase = await client();
  const images = d.phase.images as string[] | undefined;
  const essai = {
    lipsync: () => reessayerLipsync(d.projet), "animation-voix": () => Animation.reessayerAnimation(d.projet), combat: () => Combat.reessayerCombat(d.projet), "clip-musical": () => Clip.reessayerClip(d.projet),
  }[d.type];
  if (d.action === "reessayer") {
    if (essai) { ou(await essai()); return {}; }
    if (d.type === "montage") return { phase: await monter(d.projet, d.phase.montage as Parameters<typeof monter>[1]) };
    if (d.type === "film-long") {
      const { data } = await supabase.from("film_parties").select("id").eq("film_id", d.projet).eq("etat", "a_revoir");
      for (const p of data ?? []) ou(await modifierPartie(d.projet, p.id, { refaire: "tout" }));
      const { count } = await supabase.from("film_parties").select("id", { count: "exact", head: true }).eq("film_id", d.projet);
      ou(await commanderFilm(d.projet, count ? "generer" : "relire"));
      return { phase: { ...d.phase, realisateur: true } };
    }
    if (images) {
      for (const { id, photo } of await photosDe(images)) if (photo?.status !== "terminee" && photo?.status !== "en_cours") ou(await refaireImagePub(d.projet, id, ""));
      return {};
    }
    const rates = (await plansDe(d.projet)).filter((p) => !["terminee", "en_cours"].includes(etatPlan(p)));
    for (const p of rates) await (d.type === "interview" ? produire(d.projet, p.id, true).then(ou) : relancer(d.projet, p.id));
    // Tout était fait : seul le montage manquait
    if (!rates.length) ou({ erreur: await lancerFilm(supabase, d.projet) });
    return {};
  }
  if (d.action === "remonter") { ou(await Combat.retoucherCombat(d.projet, { type: "remonter", ...v })); return {}; }
  if (d.action === "corriger") {
    const masque = await envoyerImage(d.projet, v.masque as Fichier);
    const reference = v.image ? await envoyerImage(d.projet, v.image as Fichier) : undefined;
    { ou(await Animation.retoucherAnimation(d.projet, { type: "corriger", clip: k, demande: texte, remplacer: v.remplacer === true, debut: Number(v.debut), fin: Number(v.fin), masque, reference })); return {}; }
  }
  // Refaire un plan
  if (d.type === "animation-voix") { ou(await Animation.retoucherAnimation(d.projet, { type: "refaire", clip: k, demande: texte })); return {}; }
  if (d.type === "combat") { ou(await Combat.retoucherCombat(d.projet, { type: "refaire", clip: k, demande: texte, moteur: v.moteur as string | undefined })); return {}; }
  if (d.type === "clip-musical") { ou(await Clip.refairePlanClip(d.projet, k, texte, String(v.genre ?? (await genreDuPlan(d.projet, k))))); return {}; }
  if (d.type === "film-long") {
    const { data: p } = await supabase.from("film_parties").select("id, etat, projet_id").eq("film_id", d.projet).eq("position", k + 1).maybeSingle();
    if (!p) throw new Refus("Cette partie n'existe pas");
    if (texte || v.videos) ou(await modifierPartie(d.projet, p.id, { texte: texte || undefined, clips: v.videos as number | undefined }));
    // Découpage pas encore accepté : la partie est changée, rien n'est lancé
    if (p.etat === "prevue" && !p.projet_id) return {};
    ou(await modifierPartie(d.projet, p.id, { refaire: "tout" }));
    ou(await commanderFilm(d.projet, "generer"));
    return { phase: { ...d.phase, realisateur: true } };
  }
  if (images) {
    if (!images[k]) throw new Refus("Cette image n'existe pas");
    ou(await refaireImagePub(d.projet, images[k], texte));
    return {};
  }
  const p = (await plansDe(d.projet))[k];
  if (!p) throw new Refus("Ce plan n'existe pas");
  if (d.type === "interview") {
    if (texte) ou(await refaireImage(d.projet, p.id, texte));
    ou(await produire(d.projet, p.id, true));
    return {};
  }
  if (texte) {
    const { error } = await supabase.from("scenes").update({ motion_prompt: promptRapide(texte).slice(0, 2000) }).eq("id", p.id).eq("project_id", d.projet);
    if (error) throw new Error("Le texte du plan n'a pas pu être changé.");
  }
  await relancer(d.projet, p.id);
  return {};
}
