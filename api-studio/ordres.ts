// Les commandes de la passerelle (passerelle/api.py). Voir docs/api.md.
import { commanderFilm } from "../src/app/(studio)/films/actions";
import { CONDUITES, type Dire, type Phase, suiteCreation, voixDuStudio } from "./creer";
import type { Fichier } from "./fichiers";
import { ACTIONS, type Autre, Refus, TYPES, relire } from "./schema";
import { requireProfile } from "./session";
import { type Suivie, agir, arreter, jeter, lireEtat } from "./suivi";

type Base = { type: string; corps: Record<string, unknown>; fichiers: Record<string, Fichier>; autres: Record<string, Autre> };
type Ordre = (c: never, dire: Dire) => Promise<Record<string, unknown>>;

async function demande({ type, corps, fichiers, autres }: Base, verifier = true) {
  if (!Object.hasOwn(TYPES, type)) throw new Refus(`« type » : ${Object.keys(TYPES).join(", ")}`);
  const v = relire(TYPES[type].champs, corps, fichiers, autres);
  const suite = v.suite as Autre | undefined;
  if (suite && suite.type !== type) throw new Refus(`« suite » : le numéro d'une vidéo « ${type} » est attendu`);
  if (verifier) await CONDUITES[type].verifier?.(v as never);
  return v;
}

// Le studio passe d'abord : rien ne part tant qu'une de ses vidéos ou de ses images est en cours
async function occupe() {
  const { supabase } = await requireProfile();
  const compter = async (table: string) => {
    const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true }).eq("status", "en_cours");
    if (error) throw new Error(error.message);
    return count ?? 0;
  };
  const n = await Promise.all(["takes", "photos", "voix_creations"].map(compter));
  return n.some(Boolean);
}

export const ORDRES: Record<string, Ordre> = {
  options: async () => ({ types: TYPES, actions: ACTIONS }),
  voix: async () => ({
    voix: (await voixDuStudio()).map((v) => ({ id: v.id, nom: v.nom, langue: v.langue, sexe: v.genre, naturelle: Boolean(v.reglages?.naturelle), copiable: Boolean(v.reference_path) })),
  }),
  verifier: async (c: Base) => {
    await demande(c);
    return {};
  },
  verifier_action: async (c: Base & { action: string; phase: Phase }) => {
    const a = Object.hasOwn(ACTIONS, c.action) ? ACTIONS[c.action] : undefined;
    if (!a?.types.includes(c.type)) throw new Refus(`Cette action n'existe pas pour « ${c.type} » : ${Object.keys(ACTIONS).filter((k) => ACTIONS[k].types.includes(c.type)).join(", ") || "aucune"}`);
    relire(a.champs, c.corps, c.fichiers, c.autres);
    return {};
  },
  // ancien : projet d'un lancement coupé par une panne ; il est arrêté, mis à la corbeille, et la demande repart à neuf
  lancer: async (c: Base & { ancien?: string }, dire) => {
    if (c.ancien) await jeter(c.ancien, c.type);
    if (await occupe()) return { occupe: true };
    return { phase: await CONDUITES[c.type].lancer((await demande(c, false)) as never, dire) };
  },
  // L'étape d'après : images acceptées, ou découpage du film accepté
  suite: async (c: Base & { projet: string; phase: Phase }, dire) => {
    if (c.type === "creation") return { phase: await suiteCreation(c.projet, (await demande(c, false)) as never, c.phase, dire) };
    const r = await commanderFilm(c.projet, "generer");
    if ("erreur" in r) throw new Error(r.erreur);
    return { phase: { ...c.phase, realisateur: true } };
  },
  agir: async (c: Suivie & Base & { action: string; valeurs: Record<string, unknown> }) =>
    (await occupe()) ? { occupe: true } : { ...(await agir({ ...c, valeurs: relire(ACTIONS[c.action].champs, c.valeurs, c.fichiers, c.autres) })) },
  etat: async (c: Suivie) => lireEtat(c),
  arreter: async (c: { projet: string; type: string }) => {
    await arreter(c.projet, c.type);
    return {};
  },
  jeter: async (c: { projet: string; type: string }) => {
    await jeter(c.projet, c.type);
    return {};
  },
  lien: async (c: { chemin: string }) => {
    const { supabase } = await requireProfile();
    const { data } = await supabase.storage.from("medias").createSignedUrl(c.chemin, 3 * 3600);
    if (!data?.signedUrl) throw new Error("Fichier introuvable dans le studio.");
    const locale = process.env.SUPABASE_LOCAL;
    return { url: locale ? data.signedUrl.replace(process.env.NEXT_PUBLIC_SUPABASE_URL!, locale) : data.signedUrl };
  },
};
