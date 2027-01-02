import type { SupabaseClient } from "@supabase/supabase-js";
import { type Temps, compter } from "@/lib/temps";
import { SERVEURS_LOCAUX } from "@/lib/gpu-local";
import { type Interaction, aPreparer, entreeEcran, preparer, surTelephone } from "@/lib/interactions";
import { motsMalgaches } from "@/lib/objets-photo";
import {
  CONSIGNE_ANALYSE, CONSIGNE_CONTROLE, CONSIGNE_REALISATEUR, type MoteurOmni, NEGATIF_OMNI, type Pas, type RefOmni, type ReglagesOmni, type Role, type SceneOmni, cleFiche, clePlaque, continuite, demandeAnalyse,
  demandeControle, demandeRealisateur, demandeUneScene, lireAnalyse, lireControle, lireScenes, moteurDe, nommer, parId, pasFiche, pasImage, pasPlaque, promptCreation, promptVideo, refsVace, demandeSky, TAILLES_SKY,
} from "@/lib/omni-types";
import { LIEN_TRAVAIL_S, pcInjoignable } from "@/lib/reprise";
import { annulerJob, lancerTravailLocal, lireSortie } from "@/lib/runpod";
import { POIDS, partDuTravail, pourcentage } from "@/lib/progression";

// Menu « Omni Reference ». Étapes : chaque image est regardée, le réalisateur IA écrit les scènes, les références qui
// manquent sont créées, puis viennent les plaques (lieu vide, objets à leur place du moment), les images de départ, leur
// contrôle, les scènes, leur contrôle et le montage. Mémoire : les images d'origine servent à chaque scène, et la place
// des objets est tenue par continuite() (omni-types.ts). Tout est suivi dans takes.controle.omni : la page peut être fermée.

type Travail = { job?: string; ok?: boolean; ratees?: number; erreur?: string };
type Image = Travail & { pas?: number; chemin?: string; essai?: number };
type Controle = { fait?: boolean; defauts?: string[]; illisible?: boolean };
export type SceneEtat = Travail & {
  duree: number; plan?: SceneOmni; demande?: string; moteur?: MoteurOmni; seed?: number; image: Image & { controle?: Controle };
  video?: string; fin?: string; essai?: number; controle?: Controle; memoire?: string; garde?: boolean; inter?: Interaction; utilise?: Exclude<MoteurOmni, "auto">;
};
export type EtapeOmni = "analyse" | "texte" | "references" | "images" | "controle" | "scenes" | "controle-fin" | "montage" | "pret";
export type EtatOmni = {
  v: number; etape: EtapeOmni; debut: number; temps?: Temps; occupe?: number; reglages: ReglagesOmni; refs: RefOmni[]; scenes: SceneEtat[];
  fiches: Record<string, Image>; // références créées, personnes habillées et plaques, rangées par clé
  texteDepuis?: number; textesRates?: number; vue?: { cle: string; url: string }; montage: Travail; pct?: number | null; detail?: string; enFile?: boolean;
};

const BUCKET = "medias";
const OCCUPE_MS = 60_000;
const TEXTE_MAX_MS = 8 * 60_000;
const EN_MEME_TEMPS = 2; // le suivant attend déjà dans la file du PC quand un calcul finit
const IMAGE_ESSAIS = 2; // images de départ refaites au plus quand le contrôle voit un défaut
const VIDEO_ESSAIS = 1;
const SERVEUR = { i2v: SERVEURS_LOCAUX.video, vace: SERVEURS_LOCAUX.vace, sky: SERVEURS_LOCAUX.action } as const;

export const etatOmni = (controle: unknown) => ((controle ?? {}) as { omni?: EtatOmni }).omni;
export const nouvelEtatOmni = (reglages: ReglagesOmni): EtatOmni => ({
  v: 0, etape: "analyse", debut: Date.now(), reglages, refs: reglages.refs.map((r, i) => ({ id: String(i + 1), chemin: r.chemin, role: r.role, choisi: Boolean(r.role) })),
  scenes: reglages.durees.map((duree) => ({ duree, image: {} })), fiches: {}, montage: {},
});

// Même vidéo, reprise : ce qui est fait est gardé, le reste repart. Le montage est toujours refait.
export function reprendreOmni(e: EtatOmni): EtatOmni {
  const net = <T extends Travail>(t: T): T => ({ ...t, job: undefined, ratees: undefined, erreur: undefined });
  return {
    v: 0, etape: "analyse", debut: Date.now(), reglages: e.reglages, refs: e.refs, montage: {},
    fiches: Object.fromEntries(Object.entries(e.fiches).map(([k, f]) => [k, net(f)])),
    scenes: e.scenes.map((s) => ({ ...net(s), image: net(s.image), garde: Boolean(s.ok) })),
  };
}

// Une scène à refaire : autre tirage, autre durée, autre moteur ou autre idée. Les autres scènes sont gardées, sauf si un
// objet n'est plus à la même place pour elles (voir l'étape « texte »).
export function refaireSceneOmni(e: EtatOmni, k: number, p: { demande: string; duree: number; moteur: MoteurOmni; seed: number }): EtatOmni | string {
  const avant = e.scenes[k];
  if (!avant) return "Cette scène n'existe pas.";
  const s = reprendreOmni(e);
  s.scenes[k] = { duree: p.duree, moteur: p.moteur, seed: p.seed, plan: avant.plan, image: {}, ...(p.demande ? { demande: p.demande } : {}) };
  return s;
}

// Un rôle corrigé change toute l'histoire : l'image est relue avec son nouveau rôle, puis les scènes sont réécrites
export function corrigerRoles(e: EtatOmni, roles: Record<string, Role>): EtatOmni | string {
  const change = e.refs.some((r) => !r.creee && roles[r.id] && roles[r.id] !== r.role);
  if (!change) return "Aucun rôle n'a changé.";
  const neuf = nouvelEtatOmni({ ...e.reglages, durees: e.scenes.map((s) => s.duree), refs: e.reglages.refs.map((r, i) => ({ ...r, role: roles[String(i + 1)] ?? r.role })) });
  neuf.refs = neuf.refs.map((r) => { const a = e.refs.find((x) => x.id === r.id); return a?.qui && (!r.role || r.role === a.role) ? { ...a, choisi: a.choisi || Boolean(r.role) } : r; });
  return neuf;
}

async function demanderIA(systeme: string, demande: string, imageUrl?: string): Promise<{ texte?: string } | "attendre"> {
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  if (!url) return {};
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GPU_LOCAL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ systeme, demande, max_tokens: 16000, limite: 60000, delai: 400, temperature: imageUrl ? 0.2 : 0.6, attendre: true, image_url: imageUrl }),
      signal: AbortSignal.timeout(25_000),
    });
    if (r.ok) return (await r.json()) as { texte?: string };
    return r.status >= 500 ? "attendre" : {};
  } catch {
    return "attendre";
  }
}

// Un pas de plus. Lève une erreur (phrase pour la personne) quand la vidéo ne peut pas être faite.
export async function avancerOmni(supabase: SupabaseClient, projectId: string, p: { takeId: string; controle: unknown; video: string }): Promise<"pret" | "attendre"> {
  let controle = { ...((p.controle ?? {}) as Record<string, unknown>) };
  let e = etatOmni(controle);
  if (!e) throw new Error("Réglages de la vidéo introuvables.");
  if (e.etape === "pret") return "pret";
  if (e.occupe && Date.now() - e.occupe < OCCUPE_MS) return "attendre";

  // Un seul passage à la fois : la version change à chaque écriture, le second passage ne trouve plus la sienne
  const ecrire = async (suivant: EtatOmni) => {
    const v = e!.v;
    const neuf = { ...controle, omni: { ...suivant, v: v + 1 } };
    const { data } = await supabase.from("takes").update({ controle: neuf }).eq("id", p.takeId).eq("status", "en_cours").eq("controle->omni->>v", String(v)).select("id");
    if (!data?.length) return false;
    controle = neuf;
    e = neuf.omni;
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
  const s: EtatOmni = structuredClone(e);
  s.occupe = undefined;
  const g = s.reglages;
  const base = `${projectId}/essais/${p.takeId}`;
  const refs = () => parId(s.refs);

  // Réponse de l'IA texte, lue par « lire ». undefined : pas encore prête ; null : illisible trois fois, ou trop longue
  const questionner = async <T>(systeme: string, demande: string, lire: (t?: string) => T | null, image?: string): Promise<T | null | undefined> => {
    s.texteDepuis ??= Date.now();
    // Le même lien d'un passage à l'autre : la passerelle reconnaît la demande qu'elle prépare
    if (image && s.vue?.cle !== image) s.vue = { cle: image, url: await lien(image) };
    const r = await demanderIA(systeme, demande, image ? s.vue!.url : undefined);
    const lu = r === "attendre" ? null : lire(r.texte);
    if (lu === null) {
      if (r !== "attendre") s.textesRates = (s.textesRates ?? 0) + 1;
      if ((s.textesRates ?? 0) < 3 && Date.now() - s.texteDepuis < TEXTE_MAX_MS) return undefined;
    }
    [s.textesRates, s.texteDepuis, s.vue] = [undefined, undefined, undefined];
    return lu;
  };

  // Le travail est lancé s'il ne l'est pas, puis suivi. true : fini à l'instant
  const faire = async (t: Travail, serveur: string, entree: () => Promise<Record<string, unknown>>): Promise<boolean> => {
    if (!t.job) t.job = await lancerTravailLocal(serveur, await entree());
    const r = await lireSortie("photo", t.job, serveur);
    if (r.etat === "en_cours") {
      if (!r.enFile || s.enFile === undefined) [s.pct, s.detail, s.enFile] = [r.pct ?? null, r.etape, Boolean(r.enFile)];
      return false;
    }
    t.job = undefined;
    if (r.etat === "terminee") compter(s, r);
    if (r.etat === "terminee") return (t.ok = true);
    if ((t.ratees ?? 0) >= 1 || /pas encore installé/i.test(r.erreur)) t.erreur = r.erreur || "Le calcul a échoué.";
    t.ratees = (t.ratees ?? 0) + 1;
    return false;
  };

  // Une image en un ou plusieurs pas : chaque pas part du précédent (le moteur lit trois images à la fois)
  type Tache = { nom: string; t: Travail; serveur: string; faire: () => Promise<unknown> };
  const chemins = (r: string, precedent?: string) => {
    if (r === "-") return precedent!;
    const c = r.startsWith("@") ? s.refs.find((x) => x.id === r.slice(1))?.chemin : s.fiches[r]?.chemin;
    if (!c) throw new Error("Une image de référence manque. Relancez la vidéo.");
    return c;
  };
  const composer = (nom: string, t: Image, pas: Pas[], fichier: string, seed: number): Tache => ({
    nom, t, serveur: SERVEURS_LOCAUX.photo,
    faire: async () => {
      const i = t.pas ?? 0;
      const sortie = `${fichier}-${t.essai ?? 0}-${i}.jpg`;
      const fini = await faire(t, SERVEURS_LOCAUX.photo, async () => ({
        mode: "image", prompt: pas[i].prompt, reference_urls: await Promise.all(pas[i].refs.map((r) => lien(chemins(r, t.chemin)))), format: g.format, seed: (seed + 7919 * (t.essai ?? 0)) % 2_147_483_647, image_path: sortie, upload_url: await depot(sortie),
      }));
      if (!fini) return;
      t.chemin = sortie;
      if (i + 1 < pas.length) Object.assign(t, { pas: i + 1, ok: false, ratees: undefined });
    },
  });
  // Deux calculs à la fois, moteur par moteur pour ne pas recharger les modèles ; un raté n'empêche pas les autres
  const avancerTous = async (liste: Tache[]) => {
    const premier = liste.find((x) => x.t.job)?.serveur ?? liste.find((x) => !x.t.ok && !x.t.erreur)?.serveur;
    const reste = liste.filter((x) => !x.t.ok && !x.t.erreur).sort((a, b) => Number(Boolean(b.t.job)) - Number(Boolean(a.t.job)) || Number(b.serveur === premier) - Number(a.serveur === premier));
    for (const x of reste.slice(0, EN_MEME_TEMPS)) await x.faire();
    if (liste.some((x) => !x.t.ok && !x.t.erreur)) return false;
    const rate = liste.find((x) => x.t.erreur);
    if (rate) throw new Error(`${rate.nom} : ${rate.t.erreur} Ce qui est fini est gardé : « Réessayer » ne refait que ce qui manque.`);
    return true;
  };
  const fiche = (cle: string) => (s.fiches[cle] ??= {});
  const numero = (cle: string) => Object.keys(s.fiches).indexOf(cle);

  try {
    [s.pct, s.detail, s.enFile] = [null, undefined, undefined];
    if (s.etape === "analyse") {
      const r = s.refs.find((x) => !x.creee && !x.qui);
      if (r) {
        const lu = await questionner(CONSIGNE_ANALYSE, demandeAnalyse(r.choisi ? r.role : undefined), (t) => lireAnalyse(t, r.choisi ? r.role : undefined), r.chemin!);
        if (lu === null) throw new Error(`L'IA du PC n'a pas pu lire @Image${r.id}. Réessayez, ou changez cette image.`);
        if (lu) Object.assign(r, lu);
      }
      if (s.refs.every((x) => x.creee || x.qui)) s.etape = "texte";
    } else if (s.etape === "texte") {
      const refaite = s.scenes.findIndex((x) => x.demande);
      if (s.scenes.some((x) => !x.plan)) {
        const n = s.scenes.length;
        const r = await questionner(CONSIGNE_REALISATEUR, motsMalgaches(demandeRealisateur(g.script, s.refs, s.scenes.map((x) => x.duree))), (t) => lireScenes(t, s.refs, n, s.scenes.map((x) => x.duree)));
        if (r === null) throw new Error("L'IA du PC n'a pas pu partager l'histoire en scènes. Réessayez, ou écrivez-la plus simplement.");
        if (r) {
          s.refs.push(...r.creees);
          s.scenes.forEach((x, k) => (x.plan = r.scenes[k]));
        }
      } else if (refaite >= 0) {
        const x = s.scenes[refaite];
        const r = await questionner(CONSIGNE_REALISATEUR, motsMalgaches(demandeUneScene(x.demande!, g.script, s.refs, s.scenes.map((y) => y.plan), refaite, x.duree)), (t) => lireScenes(t, s.refs, 1, [x.duree]));
        if (r === null) throw new Error(`L'IA du PC n'a pas pu réécrire la scène ${refaite + 1}. Réessayez.`);
        if (r) {
          s.refs.push(...r.creees);
          Object.assign(x, { plan: r.scenes[0], demande: undefined });
        }
      }
      if (s.scenes.every((x) => x.plan && !x.demande)) {
        const suite = continuite(s.scenes.map((x) => x.plan!));
        s.scenes.forEach((x, k) => {
          x.plan = suite[k];
          // Un objet n'est plus à la même place pour cette scène : elle est refaite, sinon il sauterait d'un endroit à l'autre
          const memoire = JSON.stringify(suite[k].objets);
          if (x.memoire !== undefined && x.memoire !== memoire && x.image.chemin) Object.assign(x, { ok: false, garde: false, essai: undefined, controle: undefined, image: {} });
          x.memoire = memoire;
        });
        s.etape = "references";
      }
    } else if (s.etape === "references") {
      // 1. ce que personne n'a donné ; 2. personnes habillées et plaques, faites d'après les images d'origine
      const creations = s.refs.filter((r) => r.creee).map((r): Tache => {
        const t = fiche(`C${r.id}`);
        const [sortie, video] = [`${base}-creation${r.id}.jpg`, `${base}-creation${r.id}.mp4`];
        if (r.chemin) t.ok = true;
        const [width, height] = r.role !== "decor" || g.format === "16:9" ? [1280, 720] : g.format === "9:16" ? [720, 1280] : [960, 960];
        return {
          nom: `Création de « ${r.qui} »`, t, serveur: SERVEURS_LOCAUX.action,
          faire: async () => {
            const fini = await faire(t, SERVEURS_LOCAUX.action, async () => ({
              mode: "t2v", prompt: promptCreation(r), negative_prompt: "", duration: 1, seed: (g.seed + s.refs.indexOf(r)) % 2_147_483_647, width, height, qualite: "rapide",
              video_path: video, upload_url: await depot(video), last_frame_path: sortie, last_frame_upload_url: await depot(sortie), sans_finition: true,
            }));
            if (fini) r.chemin = sortie;
          },
        };
      });
      if (await avancerTous(creations)) {
        const R = refs();
        const taches = new Map<string, Tache>();
        for (const x of s.scenes) {
          if (x.ok) continue;
          for (const y of x.plan!.gens) {
            const cle = cleFiche(y, R);
            if (cle) taches.set(cle, composer(`Personne ${y.id}`, fiche(cle), pasFiche(y, R), `${base}-fiche${numero(cle)}`, g.seed));
          }
          const cle = clePlaque(x.plan!, R);
          if (cle) taches.set(cle, composer("Lieu", fiche(cle), pasPlaque(x.plan!, R), `${base}-lieu${numero(cle)}`, g.seed));
        }
        if (await avancerTous([...taches.values()])) s.etape = "images";
      }
    } else if (s.etape === "images") {
      const R = refs();
      if (await avancerTous(s.scenes.flatMap((x, k) => (x.ok ? [] : [composer(`Image de la scène ${k + 1}`, x.image, pasImage(x.plan!, R), `${base}-image${k}`, (x.seed ?? g.seed) + k)])))) s.etape = "controle";
    } else if (s.etape === "controle" || s.etape === "controle-fin") {
      const fin = s.etape === "controle-fin";
      const de = (x: SceneEtat) => (fin ? (x.controle ??= {}) : (x.image.controle ??= {}));
      const x = s.scenes.find((y) => (fin ? y.ok : !y.ok) && !de(y).fait);
      if (x) {
        const r = await questionner(CONSIGNE_CONTROLE, demandeControle(x.plan!, refs(), fin), (t) => lireControle(t, x.plan!, refs(), fin), fin ? x.fin! : x.image.chemin!);
        // Contrôle impossible : la vidéo continue, la page dit que cette scène n'a pas été vérifiée
        if (r !== undefined) Object.assign(de(x), { fait: true, defauts: r ?? [], illisible: r === null });
      } else {
        let refaire = false;
        for (const y of s.scenes) {
          const t = fin ? y : y.image;
          if ((fin ? !y.ok || y.garde : y.ok) || !de(y).defauts?.length || (t.essai ?? 0) >= (fin ? VIDEO_ESSAIS : IMAGE_ESSAIS)) continue;
          refaire = true;
          Object.assign(t, { essai: (t.essai ?? 0) + 1, ok: false, ratees: undefined, controle: undefined });
          if (!fin) Object.assign(t, { pas: undefined });
        }
        s.etape = refaire ? (fin ? "scenes" : "images") : fin ? "montage" : "scenes";
      }
    } else if (s.etape === "scenes") {
      const R = refs();
      const liste = s.scenes.map((x, k): Tache => {
        const moteur = (x.utilise = x.ok ? (x.utilise ?? "i2v") : moteurDe(x.plan!, x.moteur ?? g.moteur));
        return {
          nom: `Scène ${k + 1}`, t: x, serveur: SERVEUR[moteur],
          faire: async () => {
            const [video, fin] = [`${base}-scene${k}-${x.essai ?? 0}.mp4`, `${base}-scene${k}-${x.essai ?? 0}.jpg`];
            // Un écran touché dans cette scène (SkyReels n'a pas d'image de départ où le lire)
            const texte = nommer(x.plan!.action, R, x.plan!.gens);
            if (moteur !== "sky" && !x.job && aPreparer(x.inter, texte)) {
              x.inter = await preparer(x.inter, { texte, demande: motsMalgaches(g.script), image: x.image.chemin!, format: g.format, seed: g.seed, base, arrivee: false }, {
                questionner: async (systeme, demande, image, lire, secours) => { const r = await questionner(systeme, demande, lire, image); return r === undefined ? null : (r ?? secours()); },
                faire, lien, depot,
              });
              if (!x.inter.fini) return;
            }
            const fini = await faire(x, SERVEUR[moteur], async () => ({
              ...(moteur === "sky" ? {} : entreeEcran(x.inter, surTelephone(`${texte} ${g.script}`))),
              prompt: promptVideo(x.plan!, R), negative_prompt: NEGATIF_OMNI, image_url: await lien(x.image.chemin!), format: g.format, resolution: moteur === "vace" ? "480p" : "720p", duration: x.duree,
              seed: ((x.seed ?? g.seed) + k + 7919 * (x.essai ?? 0)) % 2_147_483_647, video_path: video, upload_url: await depot(video), last_frame_path: fin, last_frame_upload_url: await depot(fin), sans_finition: true,
              ...(moteur === "vace" ? { mode: "vace", reference_urls: await Promise.all(refsVace(x.plan!, R).map((r) => lien(chemins(r)))) } : {}),
              ...(moteur === "sky" ? { mode: "r2v", prompt: demandeSky(x.plan!, R).prompt, width: TAILLES_SKY[g.format][0], height: TAILLES_SKY[g.format][1], reference_urls: await Promise.all(demandeSky(x.plan!, R).refs.map((r) => lien(chemins(r)))) } : {}),
            }));
            if (fini) Object.assign(x, { video, fin });
          },
        };
      });
      if (await avancerTous(liste)) s.etape = "controle-fin";
    } else if (s.etape === "montage") {
      const fini = await faire(s.montage, SERVEURS_LOCAUX.action, async () => ({
        mode: "montage", clips: await Promise.all(s.scenes.map(async (x) => ({ url: await lien(x.video!), vitesse: 1, coupe: true }))), format: g.format, hauteur: 1080, fps: 30, bruitage: false, seed: g.seed,
        ...(g.son ? { son_url: await lien(g.son) } : {}), video_path: p.video, upload_url: await depot(p.video),
      }));
      if (s.montage.erreur) throw new Error(`Montage : ${s.montage.erreur}`);
      if (fini) s.etape = "pret";
    }
    return (await ecrire(s)) && s.etape === "pret" ? "pret" : "attendre";
  } catch (x) {
    await ecrire(s);
    // PC injoignable un instant : on garde ce qui est fait, le passage suivant continue
    if (pcInjoignable(x instanceof Error ? x.message : String(x))) return "attendre";
    throw x;
  }
}

// Où en est la vidéo : 6 parts par scène (1 pour son image), 2 pour la préparation, 1 pour le montage
export function avancementOmni(controle: unknown): { pct: number | null; etape: string; enFile: boolean } {
  const e = etatOmni(controle);
  if (!e) return { pct: 0, etape: "omni-analyse", enFile: false };
  const scenes = e.scenes.filter((x) => !x.garde);
  const ici = partDuTravail(e);
  const suivi = e.etape === "scenes" ? scenes.findIndex((x) => !x.ok) : e.etape === "images" ? scenes.findIndex((x) => !x.image.ok) : -1;
  const ordre = ["analyse", "texte", "references"].indexOf(e.etape);
  return {
    pct: pourcentage([
      { poids: 2 * POIDS.texte, fait: ordre === 0 ? 0 : ordre === 1 ? 0.5 : 1 },
      { poids: 2 * POIDS.image, fait: ordre >= 0 ? (ordre === 2 ? ici : 0) : 1 },
      ...scenes.flatMap((x, k) => [
        { poids: POIDS.image, fait: x.ok || x.image.ok ? 1 : e.etape === "images" && k === suivi ? ici : 0 },
        { poids: POIDS.secondeDeClip * x.duree, fait: x.ok ? 1 : e.etape === "scenes" && k === suivi ? ici : 0 },
      ]),
      { poids: POIDS.montage, fait: e.etape === "montage" ? ici : 0 },
    ]),
    etape: ordre < 0 && e.detail === "demarrage" ? "omni-charge" : `omni-${e.etape}`, enFile: Boolean(e.enFile),
  };
}

// « Annuler » : les calculs en cours s'arrêtent aussi
export async function arreterOmni(controle: unknown) {
  const e = etatOmni(controle);
  if (!e || e.etape === "pret") return;
  const enCours: [Travail, string][] = [
    [e.montage, SERVEURS_LOCAUX.action],
    ...Object.entries(e.fiches).map(([k, f]): [Travail, string] => [f, k.startsWith("C") ? SERVEURS_LOCAUX.action : SERVEURS_LOCAUX.photo]),
    ...e.scenes.flatMap((x): [Travail, string][] => [[x.image, SERVEURS_LOCAUX.photo], [x, SERVEUR[x.utilise ?? "i2v"]]]),
  ];
  await Promise.all(enCours.flatMap(([t, serveur]) => (t.job && !t.ok ? [annulerJob("photo", t.job, serveur)] : [])));
}
