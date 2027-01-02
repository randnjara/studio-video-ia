import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CAMERAS, INTENSITES, type MoteurCombat, type Plan, type ReglagesCombat, categorieReelle, consigneCombat, demandeCombat, estUnCombat, lireTextesCombat, lireVitesse, negatifDe, personneNommee,
  planifierCombat, promptCombat, promptImageCombat, effetsOublies, rythmeCombat, sansCombat, sansRalentiRefuse, textesSansIA, vitesseLtxCombat,
} from "@/lib/combat-types";
import { type Temps, compter } from "@/lib/temps";
import { type Reprise, type Verif, controlerClips, revenir } from "@/lib/controle-clips";
import { SERVEURS_LOCAUX } from "@/lib/gpu-local";
import { type Interaction, aPreparer, entreeEcran, preparer, surTelephone } from "@/lib/interactions";
import { motsMalgaches } from "@/lib/objets-photo";
import { promptLtx, vitesseLtx } from "@/lib/prompt-ltx";
import { LIEN_TRAVAIL_S, pcInjoignable } from "@/lib/reprise";
import { annulerJob, lancerTravailLocal, lireSortie } from "@/lib/runpod";
import { POIDS, partDuTravail, pourcentage } from "@/lib/progression";

// Menu « Action & Combat Studio ». Étapes d'une vidéo : textes (IA du PC), image de départ si des personnages sont donnés,
// séquences l'une après l'autre (chacune part de la dernière image de la précédente), montage (vitesses, bruits de coups,
// son importé). Tout est suivi dans takes.controle.combat : la page peut être fermée.

type Travail = { job?: string; ok?: boolean; ratees?: number; calcul?: string }; // calcul : dernier travail réussi, gardé pour le diagnostic
export type ClipCombat = Travail & Plan & { verif?: Verif; aide?: string; texte?: string; demande?: string; seed?: number; fin?: string; video?: string; image?: string; garde?: boolean; secours?: string; inter?: Interaction };
export type EtatCombat = {
  v: number;
  etape: "texte" | "image" | "clips" | "controle" | "montage" | "pret";
  debut: number;
  temps?: Temps;
  occupe?: number;
  reglages: ReglagesCombat;
  choix?: Record<string, unknown>; // valeurs envoyées par la page, avant toute relecture (diagnostic)
  texteDepuis?: number;
  textesRates?: number;
  photoUrl?: string;
  depart: Travail & { texte?: string; chemin?: string };
  gens?: string; // qui est vu et ses vêtements, rappelés à chaque séquence
  clips: ClipCombat[];
  reprise?: Reprise<ClipCombat>; // clips refaits par le contrôle (controle-clips.ts), et les prises d'avant
  montage: Travail;
  pct?: number | null;
  detail?: string;
  enFile?: boolean;
};

const BUCKET = "medias";
const OCCUPE_MS = 60_000;
const TEXTE_MAX_MS = 6 * 60_000;
const SERVEUR: Record<MoteurCombat, string> = { t2v: SERVEURS_LOCAUX.action, animate: SERVEURS_LOCAUX.action, i2v: SERVEURS_LOCAUX.video, vace: SERVEURS_LOCAUX.vace, ltx: SERVEURS_LOCAUX.ltx };
const TAILLES = { "480p": { "16:9": [832, 480], "9:16": [480, 832], "1:1": [624, 624] }, "720p": { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [960, 960] } } as const;

export const etatCombat = (controle: unknown) => ((controle ?? {}) as { combat?: EtatCombat }).combat;

export const nouvelEtatCombat = (reglages: ReglagesCombat, choix?: Record<string, unknown>): EtatCombat => ({ v: 0, etape: "texte", debut: Date.now(), reglages, ...(choix ? { choix } : {}), depart: {}, clips: planifierCombat(reglages), montage: {} });

// Même vidéo, reprise : ce qui est fait est gardé, le reste repart. Le montage est toujours refait.
export function reprendreCombat(e: EtatCombat): EtatCombat {
  const net = <T extends Travail>(t: T): T => ({ ...t, job: undefined, ratees: undefined, garde: Boolean(t.ok) });
  return { v: 0, etape: "texte", debut: Date.now(), reglages: e.reglages, choix: e.choix, gens: e.gens, depart: net(e.depart), clips: e.clips.map(net), montage: {} };
}

// Une séquence à refaire. Elle arrive sur la même dernière image quand son moteur sait le faire (I2V, VACE) : la suite reste
// enchaînée. Sinon (T2V, LTX, Animate), les séquences qui partaient d'elle sont refaites aussi.
export function refaireCombat(e: EtatCombat, k: number, demande: string, seed: number, moteur?: MoteurCombat): EtatCombat | string {
  const c = e.clips[k];
  if (!c) return "Cette séquence n'existe pas.";
  const m = moteur ?? c.moteur;
  if ((m === "animate" || m === "vace") && !e.reglages.reference) return "Ce moteur recopie des gestes : cette vidéo n'a pas de vidéo de gestes.";
  if (k === 0 && m !== "t2v" && !e.depart.chemin) return "La première séquence n'a pas d'image de départ : elle ne peut être refaite qu'à partir du texte.";
  const s = reprendreCombat(e);
  const enchainee = Boolean(e.clips[k + 1] && !e.clips[k + 1].coupe);
  const vise = enchainee && (m === "i2v" || m === "vace") && Boolean(c.image);
  s.clips[k] = {
    demandee: c.demandee, duree: c.duree, rythme: rythmeCombat(m, e.reglages.intensite, demande || c.texte || "", c.duree), moteur: m, choisi: Boolean(moteur) || c.choisi, vitesse: c.vitesse, camera: c.camera, seed,
    ...(m === "t2v" && k > 0 ? { coupe: true } : {}),
    ...(m === "animate" || m === "vace" ? { geste: c.geste ?? e.clips.slice(0, k).reduce((t, x) => t + x.duree, 0) } : {}),
    ...(vise ? { fin: c.image } : {}), ...(demande ? { demande } : { texte: c.texte }),
  };
  if (enchainee && !vise)
    for (let i = k + 1; i < s.clips.length && !s.clips[i].coupe; i++) s.clips[i] = { ...s.clips[i], ok: false, garde: false, video: undefined, image: undefined, fin: undefined };
  return s;
}

// Montage seul : vitesses, cadence, taille et sons ; aucune image n'est recalculée par les moteurs
export type Remontage = { vitesses?: unknown; fps?: unknown; resolution?: unknown; bruitage?: unknown };
export function remonterCombat(e: EtatCombat, r: Remontage, relire: (p: ReglagesCombat) => ReglagesCombat | string): EtatCombat | string {
  if (!e.clips.every((c) => c.ok)) return "Toutes les séquences doivent être finies avant un nouveau montage.";
  const g = relire({ ...e.reglages, fps: r.fps, resolution: r.resolution, bruitage: r.bruitage } as ReglagesCombat);
  if (typeof g === "string") return g;
  const s = reprendreCombat({ ...e, reglages: g });
  const v = Array.isArray(r.vitesses) ? r.vitesses : [];
  s.clips = s.clips.map((c, k) => ({ ...c, vitesse: v[k] === undefined ? c.vitesse : lireVitesse(v[k]) }));
  return s;
}

async function demanderTextes<T>(systeme: string, demande: string, imageUrl: string | undefined, lire: (texte?: string) => T | null): Promise<T | "attendre" | null> {
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  if (!url) return null;
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GPU_LOCAL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ systeme, demande: motsMalgaches(personneNommee(demande)), max_tokens: 8000, limite: 60000, delai: 300, attendre: true, image_url: imageUrl }),
      signal: AbortSignal.timeout(25_000),
    });
    if (r.ok) return lire(((await r.json()) as { texte?: string }).texte);
    return r.status >= 500 ? "attendre" : null;
  } catch {
    return "attendre";
  }
}

// Un pas de plus. Lève une erreur (phrase pour la personne) quand la vidéo ne peut pas être faite.
export async function avancerCombat(supabase: SupabaseClient, projectId: string, p: { takeId: string; controle: unknown; video: string }): Promise<"pret" | "attendre"> {
  let controle = { ...((p.controle ?? {}) as Record<string, unknown>) };
  let e = etatCombat(controle);
  if (!e) throw new Error("Réglages de la vidéo introuvables.");
  if (e.etape === "pret") return "pret";
  if (e.occupe && Date.now() - e.occupe < OCCUPE_MS) return "attendre";

  // Un seul passage à la fois : la version change à chaque écriture, le second passage ne trouve plus la sienne
  const ecrire = async (suivant: EtatCombat) => {
    const v = e!.v;
    const neuf = { ...controle, combat: { ...suivant, v: v + 1 } };
    const { data } = await supabase.from("takes").update({ controle: neuf }).eq("id", p.takeId).eq("status", "en_cours").eq("controle->combat->>v", String(v)).select("id");
    if (!data?.length) return false;
    controle = neuf;
    e = neuf.combat;
    return true;
  };
  const lien = async (chemin: string) => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(chemin, LIEN_TRAVAIL_S);
    if (!data?.signedUrl) throw new Error("Un fichier de la vidéo est introuvable dans le stockage.");
    return data.signedUrl;
  };
  const depot = async (chemin: string) => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUploadUrl(chemin, { upsert: true });
    if (!data?.signedUrl) throw new Error("Impossible de préparer l'envoi.");
    return data.signedUrl;
  };

  if (!(await ecrire({ ...e, occupe: Date.now() }))) return "attendre";
  const s: EtatCombat = structuredClone(e);
  s.occupe = undefined;
  const g = s.reglages;
  const base = `${projectId}/essais/${p.takeId}`;
  // Image de départ à créer : des personnages sans image, ou la première image d'une vidéo à transformer
  const aCreer = Boolean(g.transformer || (!g.photo && g.personnages.length));

  const ecrireTextes = async (reglages: ReglagesCombat, plans: Plan[], photo: string | undefined) => {
    s.texteDepuis ??= Date.now();
    s.photoUrl ??= photo ? await lien(photo) : undefined;
    const fini = Date.now() - s.texteDepuis > TEXTE_MAX_MS;
    const r = fini ? null : await demanderTextes(consigneCombat(reglages, plans.length), demandeCombat(reglages, plans), s.photoUrl, (t) => lireTextesCombat(t, plans.length));
    if (r === "attendre") return null;
    // Réponse illisible : redemandée deux fois avant d'envoyer la demande telle quelle
    if (!r && !fini && (s.textesRates ?? 0) < 2) {
      s.textesRates = (s.textesRates ?? 0) + 1;
      return null;
    }
    [s.textesRates, s.texteDepuis, s.photoUrl] = [undefined, undefined, undefined];
    return r ?? textesSansIA(reglages, plans);
  };

  const questionner = async <T,>(systeme: string, demande: string, image: string, lire: (t?: string) => T | null, secours: () => T): Promise<T | null> => {
    s.texteDepuis ??= Date.now();
    s.photoUrl ??= await lien(image);
    const fini = Date.now() - s.texteDepuis > TEXTE_MAX_MS;
    const r = fini ? null : await demanderTextes(systeme, demande, s.photoUrl, lire);
    if (r === "attendre") return null;
    if (!r && !fini && (s.textesRates ?? 0) < 2) {
      s.textesRates = (s.textesRates ?? 0) + 1;
      return null;
    }
    [s.textesRates, s.texteDepuis, s.photoUrl] = [undefined, undefined, undefined];
    return r ?? secours();
  };

  // Le travail est lancé s'il ne l'est pas, puis suivi. false : pas encore fini ; une phrase : raté pour de bon
  const faire = async (t: Travail, serveur: string, entree: () => Promise<Record<string, unknown>>): Promise<boolean | string> => {
    if (t.ok) return true;
    if (!t.job) t.job = await lancerTravailLocal(serveur, await entree());
    const r = await lireSortie("photo", t.job, serveur);
    if (r.etat === "en_cours") {
      [s.pct, s.detail, s.enFile] = [r.pct ?? null, r.etape, Boolean(r.enFile)];
      return false;
    }
    [s.pct, s.detail, s.enFile] = [null, undefined, false];
    if (r.etat === "terminee") compter(s, r);
    if (r.etat === "terminee") {
      t.calcul = t.job;
      if ("facultatif" in t) (t as Verif).mesures = (r.sortie.mesures ?? {}) as Verif["mesures"];
      return (t.ok = true);
    }
    t.job = undefined;
    // Une demande impossible donnerait la même réponse
    if ((t.ratees ?? 0) >= 1 || /pas encore installé|vidéo de référence|illisible/i.test(r.erreur)) return r.erreur || "Le calcul a échoué.";
    t.ratees = 1;
    return false;
  };

  try {
    if (s.etape === "texte") {
      const sans = s.clips.filter((c) => !c.ok && !c.texte);
      const refaite = sans.find((c) => c.demande);
      if (sans.length && !refaite) {
        const r = await ecrireTextes(g, s.clips, g.photo ?? g.personnages[0]?.photo);
        if (r) {
          s.clips.forEach((c, k) => (c.texte ??= r.clips[k]));
          s.depart.texte ??= r.image;
          s.gens ??= r.gens;
        }
      } else if (refaite) {
        const k = s.clips.indexOf(refaite);
        // Une seule séquence d'un combat (« il se relève ») garde les règles du combat
        const categorie = g.categorie === "auto" && !sansCombat(g) ? ("realiste" as const) : g.categorie;
        const seule = { ...g, categorie, demande: refaite.demande!, sequences: [], personnages: [], transformer: undefined };
        const r = await ecrireTextes(seule, [{ ...refaite, demandee: 0 }], refaite.coupe ? undefined : (s.clips[k - 1]?.image ?? s.depart.chemin));
        if (r) refaite.texte = r.clips[0];
      }
      if (s.clips.every((c) => c.ok || c.texte)) s.etape = "image";
    }

    if (s.etape === "image") {
      if (!aCreer) s.depart = { ...s.depart, ok: true, chemin: g.photo };
      else {
        const chemin = `${base}-depart.jpg`;
        const fini = await faire(s.depart, SERVEURS_LOCAUX.photo, async () => ({
          mode: "image", prompt: promptImageCombat(g, s.depart.texte || g.demande), reference_urls: await Promise.all([...(g.photo ? [g.photo] : []), ...g.personnages.map((x) => x.photo)].slice(0, 3).map(lien)),
          format: g.format, seed: g.seed, image_path: chemin, upload_url: await depot(chemin),
        }));
        if (typeof fini === "string") throw new Error(fini);
        if (fini) s.depart.chemin ??= chemin;
      }
      if (s.depart.ok) s.etape = "clips";
    }

    if (s.etape === "clips") {
      const taille = g.resolution === "480p" ? "480p" : "720p"; // 1080p : calculé en 720p, agrandi au montage
      for (const [k, c] of s.clips.entries()) {
        if (c.ok) continue;
        c.video ??= `${base}-sequence${k}.mp4`;
        c.image ??= `${base}-sequence${k}.jpg`;
        const avant = c.coupe ? undefined : (s.clips[k - 1]?.image ?? s.depart.chemin);
        // Première image du plan en cours : elle garde les visages et les couleurs d'une séquence à l'autre
        const ouverture = s.clips.slice(0, k + 1).findLastIndex((x) => x.coupe);
        const ancre = ouverture < 0 ? (s.depart.chemin ?? s.clips[0].image!) : s.clips[ouverture].image!;
        const [largeur, hauteur] = TAILLES[taille][g.format];
        const { intensite } = g;
        const rythme = c.rythme ? rythmeCombat(c.moteur, intensite, c.texte!, c.duree) : 1;
        // Un écran touché dans ce plan (Wan et VACE partent d'une image où le lire)
        if (avant && (c.moteur === "i2v" || c.moteur === "vace") && !c.job && aPreparer(c.inter, c.texte!)) {
          c.inter = await preparer(c.inter, { texte: c.texte!, demande: motsMalgaches(c.demande ?? g.demande), image: avant, format: g.format, seed: g.seed, base, arrivee: false }, { questionner, faire: async () => false, lien, depot });
          if (!c.inter.fini) break;
        }
        const fini = await faire(c, SERVEUR[c.moteur], async () => {
          const commun = {
            // LTX suit mieux un texte court ; l'image de départ lui donne déjà le style
            prompt: c.moteur === "ltx" ? promptLtx(`${INTENSITES[intensite].gestes} ${sansRalentiRefuse(c.texte!)} ${effetsOublies(g, c.texte!)} ${c.aide ?? ""} ${CAMERAS[c.camera].texte}`)
              // Sans image, le texte de départ dit le lieu, la lumière et les tenues (essai du 25/12/2026 : le temple manquait)
              : promptCombat(g, c, c.moteur === "t2v" && k === 0 && s.depart.texte && !c.demande ? `${s.depart.texte} ${c.texte}` : c.aide ? `${c.texte} ${c.aide}` : c.texte!, s.gens), negative_prompt: negatifDe(g), duration: c.duree, seed: c.seed ?? g.seed + k,
            video_path: c.video, upload_url: await depot(c.video!), last_frame_path: c.image, last_frame_upload_url: await depot(c.image!), sans_finition: true, ...(rythme !== 1 ? { rythme } : {}),
            // La séquence suivante part de la dernière image : elle est choisie là où les visages se voient
            ...(s.clips[k + 1] && !s.clips[k + 1].coupe && !c.fin && (c.moteur === "i2v" || c.moteur === "t2v") ? { raccord: true } : {}),
          };
          if (c.moteur === "t2v") return { ...commun, mode: "t2v", width: largeur, height: hauteur, qualite: g.qualite };
          const image_url = await lien(avant!);
          // LTX fait les grands gestes au ralenti : même vitesse que dans le reste du studio
          const vite = c.moteur === "ltx" ? vitesseLtxCombat(vitesseLtx(sansRalentiRefuse(c.texte!), c.duree), intensite, c.texte!) : 1;
          if (c.moteur === "animate") return { ...commun, mode: "animate", image_url, reference_video_url: await lien(g.reference!), debut: (c.geste ?? 0) * rythme, personne: g.personne, width: largeur, height: hauteur };
          return {
            ...commun, image_url, format: g.format, resolution: c.moteur === "vace" ? "480p" : c.moteur === "ltx" ? g.resolution : taille,
            ...(vite > 1 ? { vitesse: vite, combat: estUnCombat(c.texte!) } : {}),
            ...(k > 0 && avant !== ancre ? { ancre_url: await lien(ancre), ...(c.moteur === "ltx" ? {} : { couleurs_douces: true }) } : {}),
            ...(c.moteur === "vace" ? { mode: "vace", pose_url: await lien(g.reference!), pose_debut: (c.geste ?? 0) * rythme, reference_urls: [await lien(ancre)] } : {}),
            ...(c.moteur === "ltx" ? {} : entreeEcran(c.inter, surTelephone(`${g.demande} ${c.texte}`))),
            ...(c.fin && c.moteur !== "ltx" ? { image_fin_url: await lien(c.fin) } : {}),
            ...(g.qualite === "haute" && c.moteur !== "ltx" ? { mouvement: "fort" } : {}),
          };
        });
        if (typeof fini === "string") {
          // Moteur choisi tout seul et en panne : un autre prend la suite, et la page le dit
          const autre: MoteurCombat | null = c.choisi || c.secours ? null : c.moteur === "animate" ? "vace" : c.moteur === "i2v" ? "ltx" : null;
          if (!autre) throw new Error(`Séquence ${k + 1} : ${fini}`);
          Object.assign(c, { moteur: autre, secours: fini.slice(0, 200), ratees: undefined, job: undefined });
          break;
        }
        if (!fini) break;
      }
      if (s.clips.every((c) => c.ok)) s.etape = g.controle === false ? "montage" : "controle";
    }

    if (s.etape === "controle") {
      const mesurer = async (t: Verif, entree: () => Promise<Record<string, unknown>>) => (await faire(t, SERVEURS_LOCAUX.video, entree)) !== false;
      const r = await controlerClips(s, base, g.seed, { mesurer, questionner, lien, depot }, (c) => c.moteur === "i2v" || c.moteur === "vace");
      if (r !== "attendre") s.etape = r === "refaire" ? "clips" : "montage";
    }

    if (s.etape === "montage") {
      const fini = await faire(s.montage, SERVEURS_LOCAUX.action, async () => ({
        mode: "montage",
        clips: await Promise.all(s.clips.map(async (c, k) => ({ url: await lien(c.video!), vitesse: c.vitesse, texte: c.texte, combat: estUnCombat(c.texte ?? "") || categorieReelle(g).combat, coupe: k === 0 || Boolean(c.coupe) }))),
        format: g.format, hauteur: Number.parseInt(g.resolution, 10), fps: g.fps, bruitage: g.bruitage, seed: g.seed,
        ...(g.son ? { son_url: await lien(g.son) } : {}), video_path: p.video, upload_url: await depot(p.video),
      }));
      if (typeof fini === "string") throw new Error(`Montage : ${fini}`);
      if (fini) s.etape = "pret";
    }
    return (await ecrire(s)) && s.etape === "pret" ? "pret" : "attendre";
  } catch (x) {
    if (!pcInjoignable(x instanceof Error ? x.message : String(x)) && (s.etape === "clips" || s.etape === "controle") && revenir(s)) {
      s.etape = "montage";
      await ecrire(s);
      return "attendre";
    }
    await ecrire(s);
    // PC injoignable un instant : on garde ce qui est fait, le passage suivant continue
    if (pcInjoignable(x instanceof Error ? x.message : String(x))) return "attendre";
    throw x;
  }
}

// Où en est la vidéo : 4 parts par séquence, 1 pour l'image de départ, 1 pour le montage. Ce qui était déjà fait ne compte pas.
export function avancementCombat(controle: unknown): { pct: number | null; etape: string; enFile: boolean } {
  const e = etatCombat(controle);
  if (!e) return { pct: 0, etape: "combat-texte", enFile: false };
  const g = e.reglages;
  const clips = e.clips.filter((c) => !c.garde);
  const image = Boolean(g.transformer || (!g.photo && g.personnages.length));
  const ici = partDuTravail(e);
  const suivi = e.etape === "clips" ? clips.findIndex((c) => !c.ok) : -1;
  return {
    pct: pourcentage([
      { poids: POIDS.texte, fait: e.etape === "texte" ? 0 : 1 },
      ...(image ? [{ poids: POIDS.image, fait: e.depart.ok ? 1 : e.etape === "image" ? ici : 0 }] : []),
      ...(clips.length ? clips.map((c, k) => ({ poids: POIDS.secondeDeClip * c.duree, fait: c.ok ? 1 : k === suivi ? ici : 0 })) : [{ poids: POIDS.secondeDeClip * g.duree, fait: 0 }]),
      ...(clips.length && g.controle !== false ? [{ poids: POIDS.controle, fait: e.etape === "montage" ? 1 : e.etape === "controle" ? ici : 0 }] : []),
      { poids: POIDS.montage, fait: e.etape === "montage" ? ici : 0 },
    ]),
    etape: e.etape !== "texte" && e.detail === "demarrage" ? "combat-charge" : e.etape === "clips" && e.reprise ? "combat-refait" : `combat-${e.etape}`,
    enFile: Boolean(e.enFile),
  };
}

// « Annuler » : le calcul en cours s'arrête aussi
export async function arreterCombat(controle: unknown) {
  const e = etatCombat(controle);
  if (!e || e.etape === "pret") return;
  const enCours = [[e.depart, SERVEURS_LOCAUX.photo] as const, ...e.clips.map((c) => [c, SERVEUR[c.moteur]] as const), ...e.clips.flatMap((c) => (c.verif ? [[c.verif, SERVEURS_LOCAUX.video] as const] : [])), [e.montage, SERVEURS_LOCAUX.action] as const];
  await Promise.all(enCours.flatMap(([t, serveur]) => (t.job && !t.ok ? [annulerJob("photo", t.job, serveur)] : [])));
}
