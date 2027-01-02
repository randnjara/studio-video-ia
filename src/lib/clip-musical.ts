import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type Analyse, CONSIGNE_CLIP, type GenrePlan, NEGATIF_CLIP, type PlanClip, type ReglagesClip, type TextePlan, demandePlans, dureePlan, lirePlans, planSansIA, planifierClip, promptImageClip, promptPlan,
} from "@/lib/clip-types";
import { type Temps, compter } from "@/lib/temps";
import { SERVEURS_LOCAUX } from "@/lib/gpu-local";
import { motsMalgaches } from "@/lib/objets-photo";
import { LIEN_TRAVAIL_S, pcInjoignable } from "@/lib/reprise";
import { annulerJob, lancerTravailLocal, lireSortie } from "@/lib/runpod";
import { POIDS, partDuTravail, pourcentage } from "@/lib/progression";

// Menu « Clip musical ». Étapes : la chanson est écoutée (temps, passages chantés, voix séparée), partagée en plans, les
// textes sont écrits par l'IA du PC, puis viennent les images de départ, les plans et le montage sur la chanson d'origine.
// - plan chanté : LongCat-Video-Avatar, bouche et corps d'après la voix seule ;
// - danse et histoire : Wan 2.2 (VACE quand une vidéo de danse est recopiée).
// Les plans ne s'enchaînent pas : ils sont faits moteur par moteur, ce qui évite de recharger les modèles.
// Tout est suivi dans takes.controle.clip : la page peut être fermée.

type Travail = { job?: string; ok?: boolean; ratees?: number; erreur?: string };
export type PlanEtat = PlanClip & Travail & { texte?: TextePlan; demande?: string; seed?: number; photoFaite?: Travail & { chemin?: string }; video?: string; garde?: boolean };
export type EtatClip = {
  v: number;
  etape: "analyse" | "texte" | "images" | "plans" | "montage" | "pret";
  debut: number;
  temps?: Temps;
  occupe?: number;
  reglages: ReglagesClip;
  ecoute: Travail & { voix?: string };
  analyse?: Analyse;
  plans: PlanEtat[];
  texteDepuis?: number;
  textesRates?: number;
  photoUrl?: string;
  montage: Travail;
  pct?: number | null;
  detail?: string;
  enFile?: boolean;
};

const BUCKET = "medias";
const OCCUPE_MS = 60_000;
const TEXTE_MAX_MS = 6 * 60_000;
const PLANS_PAR_TEXTE = 8;
const EN_MEME_TEMPS = 2; // le suivant attend déjà dans la file du PC quand un plan finit

export const etatClip = (controle: unknown) => ((controle ?? {}) as { clip?: EtatClip }).clip;
export const nouvelEtatClip = (reglages: ReglagesClip): EtatClip => ({ v: 0, etape: "analyse", debut: Date.now(), reglages, ecoute: {}, plans: [], montage: {} });

const serveurDuPlan = (g: ReglagesClip, genre: GenrePlan) => (genre === "chant" ? SERVEURS_LOCAUX.lipsync : genre === "danse" && g.gestes ? SERVEURS_LOCAUX.vace : SERVEURS_LOCAUX.video);
const ORDRE: string[] = [SERVEURS_LOCAUX.video, SERVEURS_LOCAUX.vace, SERVEURS_LOCAUX.lipsync];

// Même clip, reprise : ce qui est fait est gardé, le reste repart. Le montage est toujours refait.
export function reprendreClip(e: EtatClip): EtatClip {
  const net = <T extends Travail>(t: T): T => ({ ...t, job: undefined, ratees: undefined, erreur: undefined });
  return {
    v: 0, etape: "analyse", debut: Date.now(), reglages: e.reglages, ecoute: net(e.ecoute), analyse: e.analyse, montage: {},
    plans: e.plans.map((p) => ({ ...net(p), garde: Boolean(p.ok), ...(p.photoFaite ? { photoFaite: net(p.photoFaite) } : {}) })),
  };
}

// Un seul plan à refaire : autre tirage, ou autre idée (nouveau texte, nouvelle image). Sa place dans la chanson ne bouge pas.
export function refairePlan(e: EtatClip, k: number, demande: string, genre: GenrePlan, seed: number): EtatClip | string {
  const p = e.plans[k];
  if (!p) return "Ce plan n'existe pas.";
  if (genre !== "chant" && dureePlan(p) > 5.3) return "Ce plan est trop long pour la danse ou l'histoire : gardez le chant.";
  const s = reprendreClip(e);
  const autre = Boolean(demande) || genre !== p.genre;
  s.plans[k] = { genre, debut: p.debut, images: p.images, photo: p.photo, seed, ...(autre ? { demande: demande || e.reglages.demande } : { texte: p.texte, photoFaite: s.plans[k].photoFaite }) };
  return s;
}

async function demanderTextes(demande: string, imageUrl: string, n: number): Promise<TextePlan[] | "attendre" | null> {
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  if (!url) return null;
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GPU_LOCAL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ systeme: CONSIGNE_CLIP, demande: motsMalgaches(demande), max_tokens: 8000, limite: 60000, delai: 300, attendre: true, image_url: imageUrl }),
      signal: AbortSignal.timeout(25_000),
    });
    if (r.ok) return lirePlans(((await r.json()) as { texte?: string }).texte, n);
    return r.status >= 500 ? "attendre" : null;
  } catch {
    return "attendre";
  }
}

// Un pas de plus. Lève une erreur (phrase pour la personne) quand le clip ne peut pas être fait.
export async function avancerClip(supabase: SupabaseClient, projectId: string, p: { takeId: string; controle: unknown; video: string }): Promise<"pret" | "attendre"> {
  let controle = { ...((p.controle ?? {}) as Record<string, unknown>) };
  let e = etatClip(controle);
  if (!e) throw new Error("Réglages du clip introuvables.");
  if (e.etape === "pret") return "pret";
  if (e.occupe && Date.now() - e.occupe < OCCUPE_MS) return "attendre";

  // Un seul passage à la fois : la version change à chaque écriture, le second passage ne trouve plus la sienne
  const ecrire = async (suivant: EtatClip) => {
    const v = e!.v;
    const neuf = { ...controle, clip: { ...suivant, v: v + 1 } };
    const { data } = await supabase.from("takes").update({ controle: neuf }).eq("id", p.takeId).eq("status", "en_cours").eq("controle->clip->>v", String(v)).select("id");
    if (!data?.length) return false;
    controle = neuf;
    e = neuf.clip;
    return true;
  };
  const lien = async (chemin: string) => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(chemin, LIEN_TRAVAIL_S);
    if (!data?.signedUrl) throw new Error("Un fichier du clip est introuvable dans le stockage.");
    return data.signedUrl;
  };
  const depot = async (chemin: string) => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUploadUrl(chemin, { upsert: true });
    if (!data?.signedUrl) throw new Error("Impossible de préparer l'envoi.");
    return data.signedUrl;
  };

  if (!(await ecrire({ ...e, occupe: Date.now() }))) return "attendre";
  const s: EtatClip = structuredClone(e);
  s.occupe = undefined;
  const g = s.reglages;
  const base = `${projectId}/essais/${p.takeId}`;

  // Le travail est lancé s'il ne l'est pas, puis suivi. Renvoie sa sortie, ou null : pas encore fini, ou raté pour de bon (t.erreur)
  const faire = async (t: Travail, serveur: string, entree: () => Promise<Record<string, unknown>>): Promise<Record<string, unknown> | null> => {
    if (!t.job) t.job = await lancerTravailLocal(serveur, await entree());
    const r = await lireSortie("photo", t.job, serveur);
    if (r.etat === "en_cours") {
      // Le plus avancé des travaux en cours est montré
      if (!r.enFile || s.enFile === undefined) [s.pct, s.detail, s.enFile] = [r.pct ?? null, r.etape, Boolean(r.enFile)];
      return null;
    }
    t.job = undefined;
    if (r.etat === "terminee") compter(s, r);
    if (r.etat === "terminee") {
      t.ok = true;
      return r.sortie;
    }
    if ((t.ratees ?? 0) >= 1) t.erreur = r.erreur || "Le calcul a échoué.";
    t.ratees = (t.ratees ?? 0) + 1;
    return null;
  };
  // Plusieurs plans : ceux qui restent, deux à la fois ; un plan raté n'empêche pas les autres d'être faits
  const avancerTous = async (liste: { k: number; t: Travail; serveur: string; entree: () => Promise<Record<string, unknown>> }[]) => {
    const reste = liste.filter((x) => !x.t.ok && !x.t.erreur).sort((a, b) => Number(Boolean(b.t.job)) - Number(Boolean(a.t.job)) || ORDRE.indexOf(a.serveur) - ORDRE.indexOf(b.serveur) || a.k - b.k);
    for (const x of reste.slice(0, EN_MEME_TEMPS)) await faire(x.t, x.serveur, x.entree);
    if (liste.some((x) => !x.t.ok && !x.t.erreur)) return false;
    const rates = liste.filter((x) => x.t.erreur);
    if (rates.length) throw new Error(`Plan ${rates.map((x) => x.k + 1).join(", ")} : ${rates[0].t.erreur} Les autres plans sont gardés : « Réessayer » ne refait que celui-là.`);
    return true;
  };

  try {
    [s.pct, s.detail, s.enFile] = [null, undefined, undefined];
    if (s.etape === "analyse") {
      if (!s.ecoute.ok) {
        const voix = `${base}-voix.wav`;
        const r = await faire(s.ecoute, SERVEURS_LOCAUX.lipsync, async () => ({
          mode: "chanson-analyse", audio_url: await lien(g.chanson), debut: g.debut, ...(g.fin ? { fin: g.fin } : {}), upload_url: await depot(voix),
        }));
        if (s.ecoute.erreur) throw new Error(`Chanson : ${s.ecoute.erreur}`);
        if (r) {
          s.ecoute.voix = voix;
          s.analyse = r as unknown as Analyse;
          s.plans = planifierClip(s.analyse, g);
        }
      }
      if (s.ecoute.ok) s.etape = "texte";
    } else if (s.etape === "texte") {
      const sans = s.plans.flatMap((x, k) => (x.ok || x.texte ? [] : [k]));
      const refait = sans.find((k) => s.plans[k].demande);
      const ks = refait !== undefined ? [refait] : sans.slice(0, PLANS_PAR_TEXTE);
      if (ks.length) {
        s.texteDepuis ??= Date.now();
        // Le même lien d'un passage à l'autre : la passerelle reconnaît la demande qu'elle prépare
        s.photoUrl ??= await lien(g.photos[s.plans[ks[0]].photo]);
        const demande = refait !== undefined ? s.plans[refait].demande! : g.demande;
        const deja = s.plans.flatMap((x, k) => (x.texte && k !== refait ? [`${k + 1}. ${x.texte.image.slice(0, 160)}`] : [])).slice(-12);
        const fini = Date.now() - s.texteDepuis > TEXTE_MAX_MS;
        const r = fini ? null : await demanderTextes(demandePlans({ ...g, demande }, s.plans, ks, deja), s.photoUrl, ks.length);
        if (r === "attendre") s.textesRates ??= 0;
        // Réponse illisible : redemandée deux fois avant d'envoyer la demande telle quelle
        else if (!r && !fini && (s.textesRates ?? 0) < 2) s.textesRates = (s.textesRates ?? 0) + 1;
        else {
          ks.forEach((k, i) => (s.plans[k].texte = r?.[i] ?? planSansIA(g, s.plans[k].genre, demande)));
          [s.textesRates, s.texteDepuis, s.photoUrl] = [undefined, undefined, undefined];
        }
      }
      if (s.plans.every((x) => x.ok || x.texte)) s.etape = "images";
    } else if (s.etape === "images") {
      const liste = s.plans.map((x, k) => {
        x.photoFaite ??= {};
        const chemin = `${base}-plan${k}.jpg`;
        if (g.decors === "photo" || x.ok) Object.assign(x.photoFaite, { ok: true, chemin: x.photoFaite.chemin ?? g.photos[x.photo] });
        return {
          k, t: x.photoFaite, serveur: SERVEURS_LOCAUX.photo,
          entree: async () => {
            x.photoFaite!.chemin = chemin;
            return { mode: "image", prompt: promptImageClip(x.genre, x.texte!.image), reference_urls: [await lien(g.photos[x.photo])], format: g.format, seed: (x.seed ?? g.seed) + k, image_path: chemin, upload_url: await depot(chemin) };
          },
        };
      });
      if (await avancerTous(liste)) s.etape = "plans";
    } else if (s.etape === "plans") {
      const liste = s.plans.map((x, k) => ({
        k, t: x as Travail, serveur: serveurDuPlan(g, x.genre),
        entree: async () => {
          x.video = `${base}-plan${k}.mp4`;
          const duree = dureePlan(x);
          const commun = {
            prompt: promptPlan(x.genre, x.texte!.action), image_url: await lien(x.photoFaite!.chemin!), format: g.format, seed: (x.seed ?? g.seed) + k,
            video_path: x.video, upload_url: await depot(x.video), ...(g.qualite === "rapide" ? { sans_finition: true } : {}),
          };
          if (x.genre === "chant")
            // Même photo pour plusieurs plans : une fois sur deux, le cadre se resserre sur le visage
            return { ...commun, mode: "lipsync", audio_url: await lien(s.ecoute.voix!), audio_debut: x.debut, duration: Math.round((duree + 0.08) * 100) / 100, ...(g.decors === "photo" && k % 2 ? { cadre_serre: true } : {}) };
          const vace = serveurDuPlan(g, x.genre) === SERVEURS_LOCAUX.vace;
          // La danse recopiée suit la chanson ; une vidéo plus courte que la chanson reprend au début
          const place = g.dureeGestes ? x.debut % Math.max(0.1, g.dureeGestes - duree) : x.debut;
          return {
            ...commun, negative_prompt: NEGATIF_CLIP, duration: Math.ceil((duree + 0.1) * 4) / 4, resolution: vace ? "480p" : "720p",
            ...(vace ? { mode: "vace", pose_url: await lien(g.gestes!), pose_debut: Math.round(place * 100) / 100, reference_urls: [await lien(g.photos[x.photo])] } : x.genre === "danse" ? { mouvement: "fort" } : {}),
          };
        },
      }));
      if (await avancerTous(liste)) s.etape = "montage";
    } else if (s.etape === "montage") {
      const r = await faire(s.montage, SERVEURS_LOCAUX.lipsync, async () => {
        const { data } = await supabase.storage.from(BUCKET).createSignedUrls(s.plans.map((x) => x.video!), LIEN_TRAVAIL_S);
        const urls = new Map((data ?? []).map((l) => [l.path, l.signedUrl]));
        if (s.plans.some((x) => !urls.get(x.video!))) throw new Error("Un plan du clip est introuvable dans le stockage.");
        return {
          mode: "chanson-monter", plans: s.plans.map((x) => ({ url: urls.get(x.video!), images: x.images })), audio_url: await lien(g.chanson), debut: g.debut, coupee: Boolean(g.fin),
          format: g.format, video_path: p.video, upload_url: await depot(p.video), sans_finition: true,
        };
      });
      if (s.montage.erreur) throw new Error(`Montage : ${s.montage.erreur}`);
      if (r) s.etape = "pret";
    }
    return (await ecrire(s)) && s.etape === "pret" ? "pret" : "attendre";
  } catch (x) {
    await ecrire(s);
    // PC injoignable un instant : on garde ce qui est fait, le passage suivant continue
    if (pcInjoignable(x instanceof Error ? x.message : String(x))) return "attendre";
    throw x;
  }
}

// Où en est le clip : 6 parts par plan (1 pour son image), 1 pour l'écoute, 1 pour le montage. Ce qui était déjà fait ne compte pas.
export function avancementClip(controle: unknown): { pct: number | null; etape: string; enFile: boolean } {
  const e = etatClip(controle);
  if (!e) return { pct: 0, etape: "clip-analyse", enFile: false };
  const plans = e.plans.filter((p) => !p.garde);
  const ici = partDuTravail(e);
  const suivi = e.etape === "plans" ? plans.findIndex((p) => !p.ok) : e.etape === "images" ? plans.findIndex((p) => !p.photoFaite?.ok) : -1;
  return {
    pct: pourcentage([
      { poids: 2 * POIDS.texte, fait: e.etape === "analyse" ? 0.4 * ici : e.etape === "texte" ? 0.5 : 1 },
      ...plans.flatMap((p, k) => [
        { poids: POIDS.image, fait: p.ok || p.photoFaite?.ok ? 1 : e.etape === "images" && k === suivi ? ici : 0 },
        { poids: 5 * POIDS.secondeDeClip, fait: p.ok ? 1 : e.etape === "plans" && k === suivi ? ici : 0 },
      ]),
      ...(plans.length ? [] : [{ poids: 5 * POIDS.secondeDeClip, fait: 0 }]),
      { poids: 2 * POIDS.montage, fait: e.etape === "montage" ? ici : 0 },
    ]),
    etape: !["analyse", "texte"].includes(e.etape) && e.detail === "demarrage" ? "clip-charge" : `clip-${e.etape}`,
    enFile: Boolean(e.enFile),
  };
}

// « Annuler » : les calculs en cours s'arrêtent aussi
export async function arreterClip(controle: unknown) {
  const e = etatClip(controle);
  if (!e || e.etape === "pret") return;
  const enCours = [
    [e.ecoute, SERVEURS_LOCAUX.lipsync] as const, [e.montage, SERVEURS_LOCAUX.lipsync] as const,
    ...e.plans.flatMap((p) => [[p.photoFaite ?? {}, SERVEURS_LOCAUX.photo] as const, [p, serveurDuPlan(e.reglages, p.genre)] as const]),
  ];
  await Promise.all(enCours.flatMap(([t, serveur]: readonly [Travail, string]) => (t.job && !t.ok ? [annulerJob("photo", t.job, serveur)] : [])));
}
