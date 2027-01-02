import type { SupabaseClient } from "@supabase/supabase-js";
import { type Temps, compter } from "@/lib/temps";
import { CONSIGNE_BRAS, CONSIGNE_CORRECTION, CONSIGNE_IMPRIMES, CONSIGNE_MOUVEMENT, type Cadre, type Coup, type Echiquier, type Ecran, NEGATIF_ANIMATION, type Partie, type Reglages, type Sequence, decouper, demandeScene, demandeTextes, lireClips, lireEchiquier, lireImprimes, partagerPhrases, partsDeLaDemande, promptDuClip, brasDuBonCote, brasSansCote, lireBras, sansCoteInvente, textesDeSecours } from "@/lib/animation-types";
import { type Reprise, type Verif, controlerClips, revenir } from "@/lib/controle-clips";
import { estUnCombat } from "@/lib/combat-types";
import { SERVEURS_LOCAUX } from "@/lib/gpu-local";
import { type Interaction, aPreparer, preparer, surTelephone, toucheDuDoigt } from "@/lib/interactions";
import { type Fidelite, CONSIGNE_FIDELITE, demandeFidelite, fidele, lireFidelite, remarques } from "@/lib/fidelite";
import { CONSIGNE_MEMOIRE, demandeMemoire, lireMemoire } from "@/lib/memoire";
import { motsMalgaches } from "@/lib/objets-photo";
import { LIEN_TRAVAIL_S, pcInjoignable } from "@/lib/reprise";
import { annulerJob, lancerTravailLocal, lireSortie } from "@/lib/runpod";
import { POIDS, partDuTravail, pourcentage } from "@/lib/progression";

// Menu « Animation & Voix ». Quel moteur fait quoi (compatibilité vérifiée sur ce PC le 23/12/2026) :
// - image de départ seule : Wan 2.2 I2V ; image de départ + image d'arrivée (image finale, image clé) : le même modèle,
//   qui prend la première et la dernière image (FLF2V) ;
// - vidéo de gestes : Wan 2.2 VACE (squelettes), avec image d'arrivée aussi ; zone peinte : VACE par masque ;
// - voix : LatentSync 1.6, toujours refait à la fin, donc aussi après une séquence refaite ou une zone corrigée.
// Une séquence part de la dernière image de la précédente. Pas d'étape de netteté. Tout est suivi dans
// takes.controle.animation : la page peut être fermée.

type Travail = { job?: string; ok?: boolean; ratees?: number };
export type Clip = Travail & Sequence & { verif?: Verif; aide?: string; etat?: string[]; texte?: string; bras?: boolean; demande?: string; seed?: number; video?: string; image?: string; garde?: boolean; fond?: { fait: boolean; raison?: string }; echecs?: Echiquier | { raison: string; jeu?: "dominos" }; inter?: Interaction; ecranVivant?: { fait: boolean; raison?: string; touches?: { t: number; doigt: boolean }[]; gestes?: { genre: string; debut: number; fin: number }[]; fin?: number; coins_fin?: [number, number][]; ecart?: number } };
export type Correction = Travail & { clip: number; masque: string; debut: number; fin: number; demande: string; remplacer?: boolean; texte?: string; reference?: string; garde?: boolean };
// Où en est la partie d'échecs à la fin d'une vidéo : la suivante la continue. depart : la position dessinée dans la photo
export type Suite = { depart: string; coups: Coup[]; plateau: string; blancs: boolean };
export type Etat = {
  v: number;
  etape: "texte" | "interactions" | "clips" | "controle" | "corrections" | "bouche" | "ecran" | "musique" | "pret";
  debut: number;
  temps?: Temps;
  occupe?: number;
  reglages: Reglages;
  texteDepuis?: number;
  relu?: { doute?: boolean; remarques?: Fidelite; avant?: string[]; fini?: boolean; raison?: string }; // textes relus contre la demande
  textesRates?: number;
  photoUrl?: string;
  clips: Clip[];
  reprise?: Reprise<Clip>; // clips refaits par le contrôle (controle-clips.ts), et les prises d'avant
  corrections: Correction[];
  precedent?: { video: string; t: number; image: string; fond?: string; partie?: Suite }; // fin de la vidéo continuée (reglages.suite)
  objets?: Record<string, Cadre[]>; // objets imprimés de chaque photo de référence
  bouche: Travail;
  // Jeu montré sur l'écran, posé en dernier. sansEcran : la même vidéo avant lui, pour en changer sans rien recréer
  ecran?: Travail & (Ecran | (Partie & { apres?: Suite }));
  sansEcran?: string;
  // Musique de fond, posée en tout dernier. sansMusique : la même vidéo avant elle
  musique?: Travail;
  sansMusique?: string;
  // Pour la barre d'avancement
  pct?: number | null;
  detail?: string;
  enFile?: boolean;
};

const BUCKET = "medias";
const OCCUPE_MS = 60_000;
const TEXTE_MAX_MS = 6 * 60_000;

export const etatAnimation = (controle: unknown) => ((controle ?? {}) as { animation?: Etat }).animation;

// Vidéo importée : une seule séquence, déjà faite. Sinon, le partage d'après les images clés et la timeline
export const nouvelEtat = (reglages: Reglages): Etat => ({
  v: 0, etape: "texte", debut: Date.now(), reglages, corrections: [], bouche: {},
  clips: reglages.source ? [{ debut: 0, duree: reglages.duree, video: reglages.source, ok: true, garde: true }] : decouper(reglages),
});

// Même vidéo, reprise : ce qui est fait est gardé, le reste repart. La bouche est toujours refaite.
export function reprendre(e: Etat): Etat {
  const net = <T extends Travail>(t: T): T => ({ ...t, job: undefined, ratees: undefined, garde: Boolean(t.ok) });
  return { v: 0, etape: "texte", debut: Date.now(), reglages: e.reglages, precedent: e.precedent, objets: e.objets, clips: e.clips.map(net), corrections: e.corrections.filter((c) => !c.ok).map(net), bouche: {}, ...(e.ecran ? { ecran: refait(e.ecran) } : {}) };
}
// L'image où arrive un clip : celle de la personne, sinon celle que l'action demande (interactions.ts)
export const arriveeDe = (c: Clip) => c.fin ?? c.inter?.image;
const refait = (x: NonNullable<Etat["ecran"]>) => ({ ...x, job: undefined, ratees: undefined, ok: undefined });

// Une vidéo finie dont seul l'écran change (null : elle revient sans jeu) ; image, gestes et bouche restent exactement les mêmes
export function changerEcran(e: Etat, video: string, ecran: Ecran | null): Etat | string {
  if (!ecran && !e.sansEcran) return "Cette vidéo n'a pas de jeu à retirer.";
  return { v: 0, etape: "ecran", debut: Date.now(), reglages: e.reglages, precedent: e.precedent, objets: e.objets, clips: e.clips.map((c) => ({ ...c, garde: true, ...(ecran ? {} : { echecs: undefined }) })), corrections: [], bouche: { ok: true }, sansEcran: e.sansEcran ?? e.sansMusique ?? video, ...(ecran ? { ecran } : {}) };
}

// « Réessayer » : si seul le jeu ou la musique manquait, la bouche n'est pas refaite
export const reessayer = (e: Etat): Etat => (e.etape === "musique" && e.sansMusique ? { ...e, v: 0, occupe: undefined, debut: Date.now(), musique: undefined } : e.etape === "ecran" && e.sansEcran ? { ...e, v: 0, occupe: undefined, debut: Date.now(), ...(e.ecran ? { ecran: refait(e.ecran) } : {}) } : reprendre(e));

// Une séquence à refaire : elle repart de la même image et arrive sur la même, pour que la suivante s'enchaîne sans saut
export function refaireSequence(e: Etat, k: number, demande: string, seed: number): Etat | string {
  const c = e.clips[k];
  if (!c || e.reglages.source) return "Cette séquence n'existe pas.";
  const s = reprendre(e);
  s.clips[k] = {
    debut: c.debut, duree: c.duree, depart: c.depart, seed,
    fin: c.fin ?? (k < e.clips.length - 1 && !e.clips[k + 1].depart ? c.image : undefined),
    ...(demande ? { demande } : { texte: c.texte }),
  };
  return s;
}

export function corrigerZone(e: Etat, c: Omit<Correction, keyof Travail>): Etat | string {
  const cible = e.clips[c.clip];
  if (!cible?.video) return "Cette séquence n'existe pas.";
  if (!(c.fin > c.debut) || c.debut >= cible.duree) return "Choisissez le début et la fin de la correction dans la séquence.";
  const s = reprendre(e);
  s.corrections.push(c);
  return s;
}

// Où s'arrête la vidéo à continuer. null : pas encore finie, on attend (plusieurs parties peuvent être demandées d'un coup)
export function finDe(essais: { status: string; controle: unknown }[]): { precedent: NonNullable<Etat["precedent"]>; objets?: Cadre[] } | null {
  if (essais.some((t) => t.status === "en_cours")) return null;
  const e = etatAnimation(essais.find((t) => t.status === "terminee")?.controle);
  const c = e?.clips.at(-1);
  if (!e || !c?.video || !c.image) throw new Error("La vidéo à continuer n'est pas finie. Relancez-la, puis réessayez celle-ci.");
  // Le clip dépasse un peu la fin de la vidéo : on repart de l'image qui suit la dernière montrée
  return { precedent: { video: c.video, t: Math.min(c.duree, Math.max(0, e.reglages.duree - c.debut)), image: c.image, fond: fondDe(e, e.clips.length), partie: e.ecran?.genre === "echecs" ? e.ecran.apres : undefined }, objets: e.objets?.[photoDeReference(e)] };
}

// L'échiquier trouvé sur la première image, si tout y est sûr. Une vidéo continuée reprend la partie : ses images montrent encore
// la position de départ, les coups déjà joués y sont remis d'abord.
export function partieDe(e: Pick<Etat, "clips" | "precedent">): Partie | undefined {
  const [vu, avant] = [e.clips[0]?.echecs, e.precedent?.partie];
  if (!vu || "raison" in vu) return undefined;
  return avant?.depart === vu.plateau ? { genre: "echecs", ...vu, plateau: avant.plateau, depart: avant.depart, avant: avant.coups, blancs: avant.blancs } : { genre: "echecs", ...vu, avant: [] };
}

// « tanana havanana » est la main droite de la personne : sans cela, « havanana » seul est traduit « à droite de l'image » et c'est l'autre main qui bouge
const MEMBRE = String.raw`\b((?:tanana?|tanany|tànana|tànany|sandry|sandriny|rantsantanana|rantsantanany|tongotra|tongony|ratsan-tanana)(?:\s+(?:ny|ilay|an'ny))?)\s+(?:h|ank)?`;
export const mainsNommees = (texte: string) => texte.replace(new RegExp(`${MEMBRE}avanana\\b`, "gi"), "$1 (the person's own RIGHT one)").replace(new RegExp(`${MEMBRE}avia\\b`, "gi"), "$1 (the person's own LEFT one)").replace(/\b(manao|hanao|manaova) veloma\b/gi, "$& (wave goodbye with an open hand)");

function suiteDe(p: Partie, sortie: unknown): Suite | undefined {
  const o = (sortie ?? {}) as { coups?: Coup[]; plateau?: string; blancs?: boolean };
  if (!Array.isArray(o.coups) || typeof o.plateau !== "string") return undefined;
  return { depart: p.avant.length ? (p.depart ?? p.plateau) : p.plateau, coups: [...p.avant, ...o.coups.map(({ de, vers }) => ({ de, vers }))], plateau: o.plateau, blancs: o.blancs === true };
}

// Photo qui donne les couleurs et les textes à la fin d'une vidéo : sa dernière image clé, sinon sa photo
export const photoDeReference = (e: Etat) => e.clips.findLast((x) => x.depart)?.depart ?? e.reglages.photo!;

// Décor montré quand commence la séquence k : l'image clé d'où elle part, ou celle où la précédente est arrivée
export const fondDe = (e: Pick<Etat, "clips" | "precedent" | "reglages">, k: number): string => {
  if (e.clips[k]?.depart) return e.clips[k].depart!;
  const c = e.clips[k - 1];
  return c ? (arriveeDe(c) ?? fondDe(e, k - 1)) : (e.precedent?.fond ?? e.reglages.photo!);
};

async function demanderTexte<T>(systeme: string, demande: string, imageUrl: string | undefined, lire: (texte?: string) => T | null): Promise<T | "attendre" | null> {
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  if (!url) return null;
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GPU_LOCAL_TOKEN}`, "Content-Type": "application/json" },
      // Mots malgaches des couleurs et des gestes : leur sens est ajouté (« manga » était lu « rouge »)
      body: JSON.stringify({ systeme, demande: motsMalgaches(mainsNommees(demande)), max_tokens: 8000, limite: 60000, delai: 300, attendre: true, image_url: imageUrl }),
      signal: AbortSignal.timeout(25_000),
    });
    if (r.ok) return lire(((await r.json()) as { texte?: string }).texte);
    return r.status >= 500 ? "attendre" : null;
  } catch {
    return "attendre";
  }
}

// Un pas de plus. Lève une erreur (phrase pour la personne) quand la vidéo ne peut pas être faite.
export async function avancerAnimation(supabase: SupabaseClient, projectId: string, p: { takeId: string; controle: unknown; video: string }): Promise<"pret" | "attendre"> {
  let controle = { ...((p.controle ?? {}) as Record<string, unknown>) };
  let e = etatAnimation(controle);
  if (!e) throw new Error("Réglages de la vidéo introuvables.");
  if (e.etape === "pret") return "pret";
  if (e.occupe && Date.now() - e.occupe < OCCUPE_MS) return "attendre";

  // Un seul passage à la fois : la version change à chaque écriture, le second passage ne trouve plus la sienne
  const ecrire = async (suivant: Etat) => {
    const v = e!.v;
    const neuf = { ...controle, animation: { ...suivant, v: v + 1 } };
    const { data } = await supabase.from("takes").update({ controle: neuf }).eq("id", p.takeId).eq("status", "en_cours").eq("controle->animation->>v", String(v)).select("id");
    if (!data?.length) return false;
    controle = neuf;
    e = neuf.animation;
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
  const s: Etat = structuredClone(e);
  s.occupe = undefined;
  const g = s.reglages;
  const base = `${projectId}/essais/${p.takeId}`;
  const avantDe = (k: number) => s.clips[k].depart ?? s.clips[k - 1]?.image ?? s.precedent?.image ?? g.photo;

  // Texte anglais d'un clip refait ou d'une correction. Le lien de l'image reste le même d'un passage à l'autre :
  // la passerelle reconnaît ainsi la demande qu'elle est en train de préparer.
  const ecrireTexte = (systeme: string, demande: string, photo: string | undefined, n: number, secours: () => string[]) => lireAvecIA(systeme, demande, photo, (t) => lireClips(t, n), secours);
  const lireAvecIA = async <T,>(systeme: string, demande: string, photo: string | undefined, lire: (texte?: string) => T | null, secours: () => T): Promise<T | null> => {
    s.texteDepuis ??= Date.now();
    s.photoUrl ??= photo ? await lien(photo) : undefined;
    const r = Date.now() - s.texteDepuis > TEXTE_MAX_MS ? null : await demanderTexte(systeme, demande, s.photoUrl, lire);
    if (r === "attendre") return null;
    // Réponse illisible : redemandée deux fois avant d'envoyer la demande telle quelle
    if (!r && (s.textesRates ?? 0) < 2 && Date.now() - s.texteDepuis < TEXTE_MAX_MS) {
      s.textesRates = (s.textesRates ?? 0) + 1;
      return null;
    }
    s.textesRates = undefined;
    s.texteDepuis = undefined;
    s.photoUrl = undefined;
    return r ?? secours();
  };

  // Dernière image clé passée : elle donne les couleurs et les textes des objets, qui ne dérivent pas de séquence en séquence
  const cleDe = (k: number) => s.clips.slice(0, k + 1).findLast((x) => x.depart)?.depart ?? g.photo!;
  const brasALire = () => s.clips.find((x) => !x.ok && x.texte && !x.bras && brasSansCote(x.texte));
  // Les textes sont relus une fois contre la demande, avant tout calcul : un geste oublié, ajouté ou donné à la mauvaise personne est réécrit
  const relire = () => (!g.source && !g.scenes && g.prompt.trim() && !s.relu?.fini && s.clips.every((c) => c.texte && !c.ok && !c.demande) ? (s.relu ??= {}) : null);
  const relecture = async (r: NonNullable<Etat["relu"]>) => {
    if (r.remarques && !r.avant) {
      const t = await ecrireTexte(CONSIGNE_MOUVEMENT, demandeTextes(g, s.clips) + remarques(r.remarques), avantDe(0), s.clips.length, () => s.clips.map((c) => c.texte!));
      if (!t) return;
      r.avant = s.clips.map((c) => c.texte!);
      t.forEach((x, k) => Object.assign(s.clips[k], { texte: sansCoteInvente(`${g.prompt} ${g.actions.map((a) => a.texte).join(" ")}`, x), bras: undefined }));
      return;
    }
    const f = await lireAvecIA<Fidelite | "illisible">(CONSIGNE_FIDELITE, demandeFidelite([g.prompt, ...g.actions.map((a) => a.texte)].join("\n"), s.clips.map((c) => c.texte!)) + (r.doute ? "\n(second reading)" : ""), undefined, lireFidelite, () => "illisible");
    if (!f) return;
    if (f === "illisible") Object.assign(r, { fini: true, raison: "relecture impossible" });
    // Un texte juste a été réécrit, et a perdu ses deux clics, sur un seul avis (r-ordi-11, 02/01/2027) : il en faut deux
    else if (!r.avant && !fidele(f) && !r.doute) r.doute = true;
    else if (!r.avant && !fidele(f)) r.remarques = f;
    else {
      // La seconde version n'est gardée que si rien n'y manque et qu'elle est plus fidèle
      if (r.avant && (f.manque.length || f.ajoute.length >= r.remarques!.manque.length + r.remarques!.ajoute.length)) r.avant.forEach((x, k) => (s.clips[k].texte = x));
      r.fini = true;
    }
  };
  // Où est chaque chose à la fin de chaque clip : l'image d'arrivée et le contrôle s'y tiennent, d'un plan à l'autre
  const sansEtat = () => !g.source && !g.scenes && s.clips.every((c) => c.texte && !c.ok && !c.demande) && s.clips.some((c) => !c.etat);
  const retenir = async () => {
    const r = await lireAvecIA(CONSIGNE_MEMOIRE, demandeMemoire(g.prompt, s.clips.map((c) => c.texte!)), avantDe(0), (t) => lireMemoire(t, s.clips.length), () => s.clips.map((): string[] => []));
    r?.forEach((x, k) => (s.clips[k].etat = x));
  };
  const photoALire = () => s.clips.map((c, k) => (c.ok ? null : cleDe(k))).find((p) => p && !s.objets?.[p]);

  // Le travail est lancé s'il ne l'est pas, puis suivi ; raté une fois, il est refait. false : pas encore fini
  const faire = async (t: Travail, serveur: string, entree: () => Promise<Record<string, unknown>>) => {
    if (t.ok) return true;
    if (!t.job) {
      t.job = await lancerTravailLocal(serveur, await entree());
      // Noté tout de suite : le site coupé juste après (erreur 503) relançait le même calcul au passage suivant
      await ecrire({ ...s, occupe: Date.now() });
    }
    const r = await lireSortie("photo", t.job, serveur);
    if (r.etat === "en_cours") {
      [s.pct, s.detail, s.enFile] = [r.pct ?? null, r.etape, Boolean(r.enFile)];
      return false;
    }
    [s.pct, s.detail, s.enFile] = [null, undefined, false];
    if (r.etat === "terminee") compter(s, r);
    if (r.etat === "terminee") {
      if ("facultatif" in t) (t as Verif).mesures = (r.sortie.mesures ?? {}) as Verif["mesures"];
      const fond = (r.sortie.fiche as { fond?: Clip["fond"] } | undefined)?.fond;
      if (fond) (t as Clip).fond = { fait: fond.fait === true, ...(fond.raison ? { raison: String(fond.raison).slice(0, 200) } : {}) };
      const vivant = (r.sortie.fiche as { interface?: Clip["ecranVivant"] } | undefined)?.interface;
      if (vivant) (t as Clip).ecranVivant = vivant;
      const vu = lireEchiquier((r.sortie.fiche as { echecs?: unknown } | undefined)?.echecs);
      if (vu) (t as Clip).echecs = vu;
      if (t === s.ecran && s.ecran.genre === "echecs") s.ecran.apres = suiteDe(s.ecran, r.sortie.partie);
      return (t.ok = true);
    }
    if ("facultatif" in t) return (t.ok = true); // un contrôle impossible ne bloque pas la vidéo
    // Une demande impossible (aucun visage, masque vide…) donnerait la même réponse
    if (t === s.ecran && s.ecran.genre === "echecs") {
      // Le jeu automatique est un plus : la vidéo sort quand même, sans lui
      s.clips[0].echecs = { raison: (r.erreur || "le calcul a échoué").slice(0, 200), ...(s.ecran.jeu ? { jeu: s.ecran.jeu } : {}) };
      s.ecran = s.sansEcran = undefined;
      return true;
    }
    if ((t.ratees ?? 0) >= 1 || /visage|masque|pièce|quatre coins|taille d'une case/i.test(r.erreur)) throw new Error(r.erreur || "Le calcul a échoué.");
    t.ratees = 1;
    t.job = undefined;
    return false;
  };

  // Ce que chaque geste change (objets déplacés, verre rempli, écran touché), préparé avant le calcul du clip (interactions.ts)
  const aVoir = (c: Clip) => !g.source && !c.ok && !c.job && aPreparer(c.inter, c.texte!);
  const departConnu = (k: number) => k === 0 || Boolean(s.clips[k].depart || s.clips[k - 1].ok);
  // D'où part un clip : l'état laissé par le précédent, tel qu'il est déjà connu
  const departDe = (k: number): string => s.clips[k].depart ?? (k ? (s.clips[k - 1].ok ? s.clips[k - 1].image! : (arriveeDe(s.clips[k - 1]) ?? departDe(k - 1))) : (s.precedent?.image ?? g.photo!));
  // L'enregistrement de l'écran reprend là où le clip d'avant l'a laissé
  // Un clip qui continue le précédent garde la place exacte de l'écran : la relire faisait sauter la page au raccord (02/01/2027)
  const placeEcran = (k: number) => {
    const c = k && !s.clips[k].depart ? s.clips[k - 1].ecranVivant?.coins_fin : undefined;
    return c?.length === 4 ? { coins: c, surs: true } : {};
  };
  const finEcran = (k: number) => (k && !s.clips[k].depart ? s.clips[k - 1].ecranVivant?.fin : undefined);
  const preparerClip = async (k: number) => {
    const c = s.clips[k];
    if (c.inter?.pour !== c.texte) c.inter = { pour: c.texte };
    c.inter = await preparer(c.inter, { texte: c.texte!, etat: c.etat, demande: g.prompt, image: departDe(k), format: g.format, seed: c.seed ?? g.seed + k, base: `${base}-sequence${k}`, arrivee: !c.fin && !g.gestes && s.clips.length > 1 && !estUnCombat(c.texte!), capture: Boolean(g.capture), provisoire: !departConnu(k) }, { questionner: lireAvecIA, faire, lien, depot });
    return Boolean(c.inter.fini);
  };

  try {
    if (g.suite && !s.precedent) {
      const { data, error } = await supabase.from("takes").select("status, controle, scenes!takes_scene_id_fkey!inner(project_id)").eq("scenes.project_id", g.suite).order("created_at", { ascending: false });
      const r = error ? null : finDe(data ?? []);
      if (r) {
        s.precedent = r.precedent;
        if (r.objets) s.objets = { ...s.objets, [g.photo!]: r.objets };
      }
      await ecrire(s);
      return "attendre";
    }

    if (s.etape === "texte") {
      const sansTexte = s.clips.filter((c) => !c.ok && !c.texte);
      if (sansTexte.length && !sansTexte.some((c) => c.demande)) {
        // Scènes différentes : chacune est écrite d'après sa propre photo
        const debuts = s.clips.flatMap((c, k) => (k === 0 || c.depart ? [k] : []));
        const i = g.scenes ? debuts.findLastIndex((k) => k <= s.clips.indexOf(sansTexte[0])) : -1;
        const groupe = i < 0 ? s.clips : s.clips.slice(debuts[i], debuts[i + 1]);
        // Première fois : toutes les séquences ensemble, pour que chaque geste ne soit fait qu'une fois
        const r = await ecrireTexte(CONSIGNE_MOUVEMENT, i < 0 ? demandeTextes(g, groupe) : demandeScene(g, groupe, i, debuts.length), avantDe(i < 0 ? 0 : debuts[i]), groupe.length, () =>
          i < 0 ? textesDeSecours(g, groupe) : textesDeSecours({ ...g, prompt: partsDeLaDemande(g.prompt, debuts.length)?.[i] ?? partagerPhrases(g.prompt, debuts.length)[i] }, groupe));
        r?.forEach((t, k) => (groupe[k].texte ??= sansCoteInvente(`${g.prompt} ${g.actions.map((a) => a.texte).join(" ")}`, t)));
      } else if (sansTexte.length) {
        const c = sansTexte.find((x) => x.demande)!;
        const seul = { ...g, prompt: c.demande!, actions: [] };
        const r = await ecrireTexte(CONSIGNE_MOUVEMENT, demandeTextes(seul, [{ ...c, debut: 0 }]), avantDe(s.clips.indexOf(c)), 1, () => [c.demande!]);
        if (r) c.texte = sansCoteInvente(c.demande!, r[0]);
      } else {
        const c = s.corrections.find((x) => !x.ok && !x.texte);
        const montre = brasALire();
        if (montre) {
          const r = await lireAvecIA(CONSIGNE_BRAS, `What happens: ${montre.texte}`, cleDe(s.clips.indexOf(montre)), lireBras, () => "aucun" as const);
          if (r) [montre.texte, montre.bras] = [brasDuBonCote(montre.texte!, r), true];
        } else if (c) {
          const r = await ecrireTexte(CONSIGNE_CORRECTION, `Request: ${c.demande}`, g.source ? undefined : avantDe(c.clip), 1, () => [c.demande]);
          if (r) c.texte = r[0];
        } else {
          const photo = photoALire();
          const aRelire = relire();
          if (aRelire) await relecture(aRelire);
          else if (sansEtat()) await retenir();
          else if (photo) {
            const r = await lireAvecIA<Cadre[]>(CONSIGNE_IMPRIMES, "The photo.", photo, lireImprimes, () => []);
            if (r) s.objets = { ...s.objets, [photo]: r };
          }
        }
      }
      if (!photoALire() && !brasALire() && !relire() && !sansEtat() && s.clips.every((c) => c.ok || c.texte) && s.corrections.every((c) => c.ok || c.texte)) s.etape = "interactions";
    }

    if (s.etape === "interactions") {
      const k = s.clips.findIndex((c, j) => aVoir(c) && (departConnu(j) || !(c.inter?.pour === c.texte && c.inter?.sens && (g.capture || c.inter.sens.ecran))));
      if (k < 0) s.etape = "clips";
      else await preparerClip(k);
    }

    if (s.etape === "clips") {
      for (const [k, c] of s.clips.entries()) {
        if (c.ok) continue;
        // Un écran utilisé après un autre clip : sa place se lit sur la vraie dernière image de celui-ci
        if (aVoir(c) && !(await preparerClip(k))) break;
        c.video ??= `${base}-sequence${k}.mp4`;
        c.image ??= `${base}-sequence${k}.jpg`;
        const cle = cleDe(k);
        const fini = await faire(c, g.gestes ? SERVEURS_LOCAUX.vace : SERVEURS_LOCAUX.video, async () => ({
          prompt: promptDuClip(c.aide ? `${c.texte} ${c.aide}` : c.texte!, g.synchro, Boolean(arriveeDe(c)), g.fond === "fixe"),
          negative_prompt: g.negatif || NEGATIF_ANIMATION,
          image_url: await lien(avantDe(k)!),
          ...(k === 0 && s.precedent && !c.depart ? { depart_video_url: await lien(s.precedent.video), depart_t: s.precedent.t } : {}),
          ...(c.depart ? {} : { ancre_url: await lien(cle), couleurs_douces: true }),
          ...(g.gestes ? { mode: "vace", pose_url: await lien(g.gestes), pose_debut: c.debut, reference_urls: [await lien(cle)] } : {}),
          ...(arriveeDe(c) ? { image_fin_url: await lien(arriveeDe(c)!) } : {}),
          ...(c.inter?.usage && c.inter.usage !== "aucun" ? { interface: { ...c.inter.usage, ...placeEcran(k), uni: true, tactile: toucheDuDoigt(c.inter, surTelephone(`${g.prompt} ${c.texte}`)), ...(g.capture ? { capture_url: await lien(g.capture), depart: finEcran(k) ?? c.debut, ...(g.captureMode ? { mode: g.captureMode } : {}) } : {}) } } : {}),
          resolution: g.resolution === "480p" || g.gestes ? "480p" : "720p",
          format: g.format, duration: c.duree, seed: c.seed ?? g.seed + k,
          ...(s.objets?.[cle]?.length ? { objets: s.objets[cle], objets_photo_url: await lien(cle), objets_cote: Number.parseInt(g.resolution, 10) } : {}),
          ...(g.fond === "fixe" ? { fond_url: await lien(fondDe(s, k)), ...(arriveeDe(c) ? { fond_fin_url: await lien(arriveeDe(c)!) } : {}) } : {}),
          ...(g.mouvement === "fort" ? { mouvement: "fort" } : {}),
          ...(g.etapes ? { etapes: g.etapes } : {}),
          ...(g.guidage ? { guidage: g.guidage } : {}),
          ...(k === 0 && !g.gestes && !g.capture && !s.ecran ? { chercher_jeu: true } : {}),
          video_path: c.video, upload_url: await depot(c.video!), last_frame_path: c.image, last_frame_upload_url: await depot(c.image!),
          sans_finition: true,
        }));
        if (!fini) break;
      }
      if (s.clips.every((c) => c.ok)) s.etape = g.source || g.controle === false ? "corrections" : "controle";
    }

    if (s.etape === "controle") {
      const r = await controlerClips(s, base, g.seed, { mesurer: (t, entree) => faire(t, SERVEURS_LOCAUX.video, entree), questionner: lireAvecIA, lien, depot }, undefined, (c) => doigtAbsent(c, toucheDuDoigt(c.inter, surTelephone(`${g.prompt} ${c.texte}`))));
      if (r !== "attendre") s.etape = r === "refaire" ? "clips" : "corrections";
    }

    if (s.etape === "corrections") {
      for (const [i, c] of s.corrections.entries()) {
        if (c.ok) continue;
        const cible = s.clips[c.clip];
        const [video, image] = [`${base}-correction${i}.mp4`, `${base}-correction${i}.jpg`];
        const fini = await faire(c, SERVEURS_LOCAUX.vace, async () => ({
          mode: "vace", prompt: c.texte, negative_prompt: g.negatif || NEGATIF_ANIMATION,
          video_url: await lien(cible.video!), masque_url: await lien(c.masque), debut: c.debut, fin: c.fin,
          ...(c.reference ? { reference_urls: [await lien(c.reference)] } : {}),
          // Les images communes avec les séquences voisines ne changent pas : pas de saut au raccord
          garder_debut: c.clip > 0, garder_fin: c.clip < s.clips.length - 1, remplacer: Boolean(c.remplacer),
          // Remplacer demande de suivre le texte : premier expert sans LoRA rapide, avec guidage (la version rapide a posé une boîte
          // orange au lieu de verte, le 23/12/2026)
          ...(c.remplacer || g.mouvement === "fort" ? { mouvement: "fort" } : {}),
          seed: g.seed + 100 + i, ...(g.etapes ? { etapes: g.etapes } : {}), ...(g.guidage ? { guidage: g.guidage } : {}),
          video_path: video, upload_url: await depot(video), ...(g.source ? {} : { last_frame_path: image, last_frame_upload_url: await depot(image) }),
          sans_finition: true,
        }));
        if (!fini) break;
        cible.video = video;
        if (!g.source) cible.image = image;
      }
      if (s.corrections.every((c) => c.ok)) s.etape = "bouche";
    }

    if (s.etape === "bouche") {
      const fini = await faire(s.bouche, SERVEURS_LOCAUX.latentsync, async () => ({
        video_urls: await Promise.all(s.clips.map((c) => lien(c.video!))),
        enchaines: !g.source,
        ...(g.voix ? { audio_url: await lien(g.voix) } : {}),
        synchro: g.synchro, duree: g.duree, format: g.format, hauteur: Number.parseInt(g.resolution, 10), fps: g.fps, seed: g.seed,
        ...(g.etapesBouche ? { etapes_bouche: g.etapesBouche } : {}),
        ...(g.guidageBouche ? { guidage_bouche: g.guidageBouche } : {}),
        video_path: p.video, upload_url: await depot(p.video),
      }));
      if (fini) s.etape = "pret";
      if (fini) s.ecran ??= partieDe(s);
      if (fini && s.ecran) s.etape = "ecran";
    }

    if (s.etape === "ecran") {
      if (!s.sansEcran) {
        const copie = `${base}-sans-ecran.mp4`;
        const { error } = await supabase.storage.from(BUCKET).copy(p.video, copie);
        if (error && !/exist|duplicate/i.test(error.message)) throw new Error("La vidéo n'a pas pu être préparée pour le jeu.");
        s.sansEcran = copie;
      }
      const x = s.ecran;
      if (!x) {
        const { error } = await supabase.storage.from(BUCKET).copy(s.sansEcran, p.video);
        if (error && !/exist|duplicate/i.test(error.message)) throw new Error("La vidéo sans le jeu est introuvable.");
        s.sansEcran = undefined;
        s.etape = "pret";
      } else {
        const fini = await faire(x, SERVEURS_LOCAUX.video, async () => ({
          mode: "ecran", video_url: await lien(s.sansEcran!), coins: x.coins,
          ...(x.genre === "echecs" ? { partie: { ...(x.jeu ? { jeu: x.jeu, taille: x.taille, tuiles: x.tuiles } : {}), plateau: x.plateau, retourne: x.retourne, avant: x.avant, blancs: x.blancs, texte: g.prompt, tactile: surTelephone(`${g.prompt} ${s.clips[0].texte ?? ""}`) } }
            : x.genre === "video" ? { jeu_url: await lien(x.jeu), depart: x.depart, remplir: x.remplir } : { coups: x.coups, case: x.case }),
          video_path: p.video, upload_url: await depot(p.video), sans_finition: true,
        }));
        if (fini) s.etape = "pret";
      }
    }
    // Une vidéo importée sans voix garde son propre son
    if (s.etape === "pret" && sonAPoser(g) && !s.musique?.ok) s.etape = "musique";
    if (s.etape === "musique") {
      if (!s.sansMusique) {
        const copie = `${base}-sans-musique.mp4`;
        const { error } = await supabase.storage.from(BUCKET).copy(p.video, copie);
        if (error && !/exist|duplicate/i.test(error.message)) throw new Error("La vidéo n'a pas pu être préparée pour la musique.");
        s.sansMusique = copie;
      }
      const fini = await faire((s.musique ??= {}), SERVEURS_LOCAUX.video, async () => ({
        mode: "musique", video_url: await lien(s.sansMusique!), ...(g.musique ? { musique_url: await lien(g.musique) } : {}), ...(g.source && !g.voix ? { son_url: await lien(g.source) } : {}), voix: Boolean(g.voix), volume: g.volumeMusique,
        video_path: p.video, upload_url: await depot(p.video), sans_finition: true,
      }));
      if (fini) s.etape = "pret";
    }
    return (await ecrire(s)) && s.etape === "pret" ? "pret" : "attendre";
  } catch (x) {
    const erreur = x instanceof Error ? x.message : String(x);
    if (!pcInjoignable(erreur) && (s.etape === "clips" || s.etape === "controle") && revenir(s)) {
      s.etape = "corrections";
      await ecrire(s);
      return "attendre";
    }
    await ecrire(s);
    // PC injoignable un instant : on garde ce qui est fait, le passage suivant continue
    if (pcInjoignable(erreur)) return "attendre";
    throw x;
  }
}

// Un écran tactile devait être touché, et aucun doigt n'y a été lu : l'écran a changé tout seul
export function doigtAbsent(c: Pick<Clip, "inter" | "ecranVivant">, tactile: boolean): boolean | "souris" {
  const [u, e] = [c.inter?.usage, c.ecranVivant];
  if (!u || u === "aucun" || !u.touches.length || !e?.fait) return false;
  // Un ordinateur se commande à la souris : une main posée sur l'écran est un geste faux
  if (!tactile) return u.commande && (e.gestes?.some((g) => g.genre === "glisse") || e.touches?.some((t) => t.doigt)) ? "souris" : false;
  // Posé à côté de ce qui devait être touché (distance mesurée par worker/ecran.py, en largeurs d'écran) : l'écran répondrait ailleurs que sous le doigt. Essais du 02/01/2027 : 0 et 0,14 justes, 0,68 et 1,48 à côté
  return (e.ecart ?? 0) > 0.2 || (!e.gestes?.length && !e.touches?.some((t) => t.doigt));
}

// Où en est la vidéo : une séquence compte pour 4 parts, une correction pour 3, la bouche pour 1. Ce qui était déjà fait
// avant une retouche ne compte pas.
export function avancementAnimation(controle: unknown): { pct: number | null; etape: string; enFile: boolean } {
  const e = etatAnimation(controle);
  if (!e) return { pct: 0, etape: "animation-texte", enFile: false };
  if (e.reglages.suite && !e.precedent) return { pct: 0, etape: "animation-attend", enFile: false };
  const [clips, zones] = [e.clips.filter((c) => !c.garde), e.corrections.filter((c) => !c.garde)];
  const seul = Boolean(e.bouche.ok && (e.etape === "ecran" || (e.etape === "musique" && e.ecran)) && !clips.length); // seul l'écran change
  const ecrit = !["texte", "interactions"].includes(e.etape);
  const ici = partDuTravail(e);
  // Le travail suivi est le premier qui n'est pas fini, dans l'étape en cours
  const parts = (l: { ok?: boolean }[], etape: string) => {
    const suivi = e.etape === etape ? l.findIndex((x) => !x.ok) : -1;
    return l.map((x, k) => (x.ok ? 1 : k === suivi ? ici : 0));
  };
  const [pc, pz] = [parts(clips, "clips"), parts(zones, "corrections")];
  const apres = (etape: string, suivantes: string[]) => (suivantes.includes(e.etape) ? 1 : e.etape === etape ? ici : 0);
  return {
    pct: pourcentage([
      { poids: seul ? 0 : POIDS.texte, fait: ecrit ? 1 : e.etape === "interactions" ? 0.6 : 0 },
      // Avant que l'IA ait partagé la demande, la durée voulue dit déjà ce qu'il y aura à calculer
      ...(clips.length || ecrit ? clips.map((c, k) => ({ poids: POIDS.secondeDeClip * (c.duree || 5), fait: pc[k] })) : [{ poids: POIDS.secondeDeClip * (e.reglages.duree || 5), fait: 0 }]),
      ...(clips.length && e.reglages.controle !== false ? [{ poids: POIDS.controle, fait: apres("controle", ["corrections", "bouche", "ecran", "musique"]) }] : []),
      ...zones.map((_, k) => ({ poids: 3 * POIDS.secondeDeClip, fait: pz[k] })),
      ...(seul ? [] : [{ poids: POIDS.bouche, fait: apres("bouche", ["ecran", "musique"]) }]),
      ...(e.ecran ? [{ poids: POIDS.montage, fait: apres("ecran", ["musique"]) }] : []),
      ...(sonAPoser(e.reglages) ? [{ poids: POIDS.montage / 2, fait: apres("musique", []) }] : []),
    ]),
    etape: !ecrit ? "animation-texte" : e.detail === "demarrage" ? "animation-charge" : e.etape === "clips" ? (e.reprise ? "animation-refait" : "animation-clip") : e.etape === "controle" ? "animation-controle" : e.etape === "corrections" ? "animation-zone" : e.etape === "ecran" ? "animation-ecran" : e.etape === "musique" ? "animation-musique" : "animation-bouche",
    enFile: Boolean(e.enFile),
  };
}

const sonAPoser = (g: Reglages) => Boolean(g.musique || (g.source && !g.voix));

// « Annuler » : le calcul en cours s'arrête aussi
export async function arreterAnimation(controle: unknown) {
  const e = etatAnimation(controle);
  if (!e || e.etape === "pret") return;
  const enCours = [
    ...e.clips.flatMap((c) => (c.verif ? [[c.verif, SERVEURS_LOCAUX.video] as const] : [])),
    ...e.clips.map((c) => [c, e.reglages.gestes ? SERVEURS_LOCAUX.vace : SERVEURS_LOCAUX.video] as const),
    ...e.corrections.map((c) => [c, SERVEURS_LOCAUX.vace] as const),
    [e.bouche, SERVEURS_LOCAUX.latentsync] as const,
    ...(e.ecran ? [[e.ecran, SERVEURS_LOCAUX.video] as const] : []),
    ...(e.musique ? [[e.musique, SERVEURS_LOCAUX.video] as const] : []),
  ];
  await Promise.all(enCours.flatMap(([t, serveur]) => (t.job && !t.ok ? [annulerJob("photo", t.job, serveur)] : [])));
}
