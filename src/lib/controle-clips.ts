// Étape « contrôle » commune aux menus : chaque clip calculé est mesuré puis regardé par l'IA du PC. Ce qui est nettement raté est
// refait une seule fois, le reste n'est pas touché ; si la nouvelle prise n'est pas meilleure, l'ancienne revient.
// Un contrôle impossible ne bloque jamais une vidéo.
import { type Bilan, CONSIGNE_CONTROLE_CLIP, DEFAUTS, type Mesures, bilan, demandeControleClip, gravite, lireControleClip } from "./controle-types.ts";

type Travail = { job?: string; ok?: boolean; ratees?: number };
export type Verif = Travail & { facultatif: true; pour: string; planche: string; mesures?: Partial<Mesures>; bilan?: Bilan };
export type ClipControle = Travail & { texte?: string; fin?: string; seed?: number; video?: string; image?: string; garde?: boolean; depart?: string; coupe?: boolean; verif?: Verif; aide?: string; inter?: { usage?: unknown } };
export type Reprise<C> = { avant: C[]; refaites: number[]; gardee?: "nouvelle" | "ancienne" };
type Outils = {
  mesurer: (t: Verif, entree: () => Promise<Record<string, unknown>>) => Promise<boolean>; // true : fini (réussi ou non)
  questionner: (systeme: string, demande: string, image: string, lire: (t?: string) => Bilan | null, secours: () => Bilan) => Promise<Bilan | null>;
  lien: (chemin: string) => Promise<string>;
  depot: (chemin: string) => Promise<string>;
};

const verifDe = (c: ClipControle) => (c.verif?.pour === c.video ? c.verif : undefined);
const note = (c: ClipControle) => (verifDe(c)?.bilan ? gravite(verifDe(c)!.bilan!) : 0);
const AIDE_DOIGT = "The free hand clearly comes in front of the device, its index finger touches the glass, then it moves away.";
const neutreDe = (c: ClipControle) => (c.inter?.usage as { neutre?: string } | undefined)?.neutre;
const RATE: Bilan = { defauts: [], illisible: true };

// « attendre » : pas fini ; « refaire » : des clips sont à recalculer ; « fini » : la vidéo continue
export async function controlerClips<C extends ClipControle>(s: { clips: C[]; reprise?: Reprise<C> }, base: string, seed: number, o: Outils, peutViser: (c: C) => boolean = () => true, sansDoigt: (c: C) => boolean = () => false): Promise<"attendre" | "refaire" | "fini"> {
  const vus = s.clips.filter((c) => !c.garde && c.ok && c.video && c.texte);
  for (const c of vus) {
    if (!verifDe(c)) c.verif = { facultatif: true, pour: c.video!, planche: `${base}-planche${s.clips.indexOf(c)}${s.reprise ? "-r" : ""}.jpg` };
    const v = c.verif!;
    if (!v.ok && !v.bilan && !(await o.mesurer(v, async () => ({ mode: "controle", video_url: await o.lien(c.video!), planche_path: v.planche, upload_url: await o.depot(v.planche) })))) return "attendre";
  }
  for (const c of vus) {
    const v = c.verif!;
    if (v.bilan) continue;
    if (!v.mesures) v.bilan = RATE;
    else {
      const vu = await o.questionner(CONSIGNE_CONTROLE_CLIP, demandeControleClip(c.texte!), v.planche, lireControleClip, () => RATE);
      if (!vu) return "attendre";
      // Un toucher sur un écran est petit et rapide, et c'est le studio qui fait répondre l'écran : il n'est pas jugé sur six images
      if (c.inter?.usage && c.inter.usage !== "aucun") vu.defauts = vu.defauts.filter((d) => d !== "action");
      v.bilan = bilan(v.mesures, vu.illisible ? null : vu);
      // Mesuré sur toute la vidéo, pas sur six images
      if (sansDoigt(c)) v.bilan = { ...v.bilan, defauts: [...v.bilan.defauts, "doigt"], aide: AIDE_DOIGT };
    }
  }
  if (s.reprise) {
    if (!s.reprise.gardee) {
      const somme = (l: C[]) => s.reprise!.refaites.reduce((t, k) => t + note(l[k]), 0);
      // Une nouvelle prise que l'IA n'a pas pu regarder ne remplace pas l'ancienne
      const mieux = somme(s.clips) < somme(s.reprise.avant) && s.reprise.refaites.every((k) => !verifDe(s.clips[k])?.bilan?.illisible);
      s.reprise.gardee = mieux ? "nouvelle" : "ancienne";
      if (!mieux) s.clips = s.reprise.avant;
    }
    return "fini";
  }
  const mauvais = s.clips.flatMap((c, k) => (!c.garde && note(c) > 0 ? [k] : []));
  if (!mauvais.length) return "fini";
  aRefaire(s, mauvais, base, seed, peutViser);
  return "refaire";
}

// Le clip suivant part de la dernière image : si elle est bonne, la nouvelle prise y arrive aussi et rien d'autre ne bouge ;
// si c'est elle qui montre le défaut, ce qui en est parti est refait avec.
export function aRefaire<C extends ClipControle>(s: { clips: C[]; reprise?: Reprise<C> }, mauvais: number[], base: string, seed: number, peutViser: (c: C) => boolean = () => true) {
  const avant = structuredClone(s.clips);
  const refaites = new Set(mauvais);
  for (let k = 0; k < s.clips.length; k++) {
    if (!refaites.has(k)) continue;
    const [c, suivant] = [s.clips[k], s.clips[k + 1]];
    const enchaine = Boolean(suivant && !suivant.depart && !suivant.coupe);
    const saine = !c.verif?.bilan?.defauts.some((d) => d !== "action" && d !== "fige" && d !== "doigt");
    const vise = enchaine && saine && mauvais.includes(k) && peutViser(c) && Boolean(c.image);
    if (enchaine && !vise) refaites.add(k + 1);
    s.clips[k] = {
      ...c, job: undefined, ok: false, ratees: undefined, garde: false, verif: undefined, ecranVivant: undefined, echecs: undefined, calcul: undefined, seed: ((c.seed ?? seed + k) + (mauvais.includes(k) ? 50_021 : 0)) % 2_147_483_647,
      video: `${base}-sequence${k}-r.mp4`, image: `${base}-sequence${k}-r.jpg`, ...(vise && !c.fin ? { fin: c.image } : {}), ...(c.verif?.bilan?.aide ? { aide: c.verif.bilan.aide } : {}),
      // Écran uni : le moteur lit ce texte-là (interactions-types.ts)
      ...(c.verif?.bilan?.aide && neutreDe(c) ? { inter: { ...c.inter, usage: { ...(c.inter!.usage as object), neutre: `${neutreDe(c)} ${c.verif.bilan.aide}` } } } : {}),
    };
  }
  s.reprise = { avant, refaites: [...refaites].sort((a, b) => a - b) };
}

// La nouvelle prise n'a pas pu être calculée : la vidéo sort avec ce qui était déjà fait
export function revenir<C extends ClipControle>(s: { clips: C[]; reprise?: Reprise<C> }): boolean {
  if (!s.reprise || s.reprise.gardee) return false;
  s.clips = s.reprise.avant;
  s.reprise.gardee = "ancienne";
  return true;
}

// Ce que la page dit du contrôle, en phrases courtes. Rien tant que la vidéo n'a pas été contrôlée.
export function phrasesControle(s: { clips: ClipControle[]; reprise?: Reprise<ClipControle> }): string[] {
  const nom = (k: number) => (s.clips.length > 1 ? `la séquence ${k + 1}` : "la vidéo");
  const quoi = (c?: ClipControle) => [...new Set(c?.verif?.bilan?.defauts ?? [])].map((d) => DEFAUTS[d]).join(", ");
  const r = s.reprise;
  const phrases = r?.gardee === "nouvelle" ? r.refaites.flatMap((k) => (quoi(r.avant[k]) ? [`Contrôle : ${nom(k)} a été refaite (${quoi(r.avant[k])}).`] : [])) : [];
  const reste = s.clips.flatMap((c, k) => (quoi(c) ? [`À vérifier dans ${nom(k)} : ${quoi(c)}${r?.gardee === "ancienne" ? " (une nouvelle prise n'était pas meilleure)" : ""}.`] : []));
  return [...phrases, ...reste];
}
