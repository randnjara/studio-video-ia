import { SERVEURS_LOCAUX } from "@/lib/gpu-local";
import {
  type Apres, CONSIGNE_APRES, CONSIGNE_SENS, CONSIGNE_USAGE, CONSIGNE_VERIF, type Sens, type Usage, demandeApres, demandeSens, demandeUsage, demandeVerif, aLaSouris, dirigerPage, lireApres, lireSens, lireUsage, lireVerif, promptApres, sensDeSecours, surTelephone, verifsDe,
} from "@/lib/interactions-types";
import { pcInjoignable } from "@/lib/reprise";

// « Intelligent Interaction Engine », côté serveur : préparation d'un clip avant son calcul, commune aux menus. Le menu prête sa
// façon de questionner l'IA du PC et de suivre un calcul ; ici se décide ce qui est nécessaire à ce clip, et rien d'autre.
// Un échec ici n'arrête jamais la vidéo : le clip est alors fait comme avant, et la raison est gardée.

const ESSAIS = 2; // images « après » faites au plus
type Travail = { job?: string; ok?: boolean; ratees?: number };
export type Interaction = {
  pour?: string; // le texte du clip analysé : un texte refait est réanalysé
  fini?: boolean;
  sens?: Sens; // ce que la demande veut dire (interactions-types.ts)
  usage?: Usage | "aucun";
  apres?: Apres | "rien";
  image?: string; // image « après », vérifiée : le clip arrive sur elle
  essai?: Travail & { n: number; chemin: string };
  defauts?: string[][]; // ce que la vérification a refusé, essai par essai
  raison?: string;
};

export type Outils = {
  // null : pas encore de réponse. « secours » quand elle reste illisible
  questionner: <T>(systeme: string, demande: string, image: string, lire: (t?: string) => T | null, secours: () => T) => Promise<T | null>;
  faire: (t: Travail, serveur: string, entree: () => Promise<Record<string, unknown>>) => Promise<boolean>;
  lien: (chemin: string) => Promise<string>;
  depot: (chemin: string) => Promise<string>;
};

export type DemandeClip = {
  texte: string;
  image: string; // l'image d'où part le clip
  format: string;
  seed: number;
  base: string; // début du chemin des images faites
  arrivee: boolean; // le clip peut recevoir une image d'arrivée (il n'en a pas déjà une, et son moteur le permet)
  demande?: string; // ce que la personne a écrit, dans sa langue
  capture?: boolean; // la personne a donné la vidéo de ce que montre l'écran
  etat?: string[]; // où est chaque chose à la fin du clip (memoire.ts)
  provisoire?: boolean; // l'image n'est pas encore la vraie : l'écran n'y est pas cherché
};

// Ce que le serveur vidéo doit savoir de l'écran de ce clip (worker/interface.py) ; rien quand aucun écran n'est touché
export const entreeEcran = (i: Interaction | undefined, tactile: boolean) => (i?.usage && i.usage !== "aucun" ? { interface: { ...i.usage, tactile: toucheDuDoigt(i, tactile) } } : {});
export const toucheDuDoigt = (i: Interaction | undefined, secours: boolean) => (i?.sens && !i.sens.secours ? i.sens.tactile : secours);
export { surTelephone };

export const aPreparer = (i: Interaction | undefined, texte: string) => !(i?.fini && i.pour === texte);

// Un pas de plus. Rend l'état mis à jour ; « fini » quand le clip peut partir.
export async function preparer(avant: Interaction | undefined, c: DemandeClip, o: Outils): Promise<Interaction> {
  const i: Interaction = avant?.pour === c.texte ? avant : { pour: c.texte };
  try {
    if (!i.sens) {
      const r = await o.questionner(CONSIGNE_SENS, demandeSens(c.texte, c.demande), c.image, lireSens, () => sensDeSecours(c.texte));
      if (!r) return i;
      i.sens = r;
    }
    if (!i.usage) {
      if (!c.capture && !i.sens.ecran) i.usage = "aucun";
      else if (c.provisoire) return i;
      else {
        const souris = i.sens.ecran && !toucheDuDoigt(i, surTelephone(`${c.demande ?? ""} ${c.texte}`));
        const r = await o.questionner(CONSIGNE_USAGE, demandeUsage(c.texte, Boolean(c.capture), c.demande, souris), c.image, lireUsage, () => "aucun" as const);
        if (!r) return i;
        i.usage = r === "aucun" ? r : dirigerPage(souris ? aLaSouris(r) : r, i.sens);
      }
      if (i.usage !== "aucun" && !i.usage.touches.length && !c.capture) i.usage = "aucun";
    }
    if (!i.apres) {
      // Toucher un écran ne déplace rien : l'écran répond déjà par lui-même
      if (!c.arrivee || i.usage !== "aucun" || !i.sens.trace) i.apres = "rien";
      else {
        const r = await o.questionner(CONSIGNE_APRES, demandeApres(c.texte, c.etat), c.image, lireApres, () => "rien" as const);
        if (!r) return i;
        i.apres = r;
      }
    }
    if (i.apres === "rien") return { ...i, fini: true };
    const a = i.apres;
    i.essai ??= { n: 0, chemin: `${c.base}-apres0.jpg` };
    const e = i.essai;
    if (!e.ok) {
      const fini = await o.faire(e, SERVEURS_LOCAUX.photo, async () => ({
        mode: "image", garder: true, prompt: promptApres(a), reference_urls: [await o.lien(c.image)], format: c.format, seed: (c.seed + 7919 * e.n) % 2_147_483_647, image_path: e.chemin, upload_url: await o.depot(e.chemin),
      }));
      if (!fini) return i;
    }
    const v = verifsDe(a);
    const defauts = await o.questionner(CONSIGNE_VERIF, demandeVerif(v), e.chemin, (t) => lireVerif(t, v), () => ["réponse illisible"]);
    if (!defauts) return i;
    if (!defauts.length) return { ...i, image: e.chemin, fini: true };
    i.defauts = [...(i.defauts ?? []), defauts];
    if (e.n + 1 >= ESSAIS) return { ...i, fini: true, raison: "aucune image d'arrivée n'a passé la vérification" };
    i.essai = { n: e.n + 1, chemin: `${c.base}-apres${e.n + 1}.jpg` };
    return i;
  } catch (x) {
    const raison = x instanceof Error ? x.message : String(x);
    if (pcInjoignable(raison)) throw x;
    return { ...i, fini: true, raison: raison.slice(0, 200) };
  }
}
