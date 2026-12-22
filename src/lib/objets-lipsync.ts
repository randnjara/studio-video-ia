import type { SupabaseClient } from "@supabase/supabase-js";
import { SERVEURS_LOCAUX } from "@/lib/gpu-local";
import { gestesEcrits } from "@/lib/gestes";
import { type Boite, CONSIGNE_OBJETS, lireObjets, motsMalgaches, nommer } from "@/lib/objets-photo";
import { decouperPrises, promptPrise } from "@/lib/prises-objets";
import { LIEN_TRAVAIL_S } from "@/lib/reprise";
import { annulerJob, lancerPhotoRunPod, lancerPriseObjets, lireStatut } from "@/lib/runpod";

// Menu « Lip-sync », gestes qui demandent de prendre un objet de la photo (« raiso ilay fahatelo », « prends la bleue ») :
// 1. l'IA du PC lit la photo et trouve les objets demandés ; 2. une image par objet : dans la main, sa place vide ;
// 3. LTX fait le geste entre ces images ; 4. LongCat (la bouche habituelle) parle sur ce clip.
// Aucun objet demandé : null, et la vidéo part exactement comme avant. L'état est gardé dans takes.controle.objets.

type Travail = { job?: string; chemin: string; ok?: boolean };
type Etat = {
  v: number;
  etape: "lecture" | "images" | "clips" | "pret" | "aucun";
  occupe?: number;
  debut: number;
  photoUrl?: string;
  ratees?: number;
  scene?: string;
  cibles?: { nom: string; rang: number; boite: Boite }[];
  images?: Record<string, { vide: Travail; tient: Travail }>;
  clips?: (Travail & { fin: string })[];
};
export type Prises = { chemins: string[]; duree: number };

const BUCKET = "medias";
const OCCUPE_MS = 2 * 60_000;
const LECTURE_MAX_MS = 40 * 60_000;

const etatDe = (controle: unknown) => ((controle ?? {}) as { objets?: Etat }).objets;

// Demande de lecture, sans rester bloqué : la passerelle garde le texte en préparation, le passage suivant le retrouve
async function lirePhoto(photoUrl: string, gestes: string): Promise<string | null | "attendre"> {
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  if (!url) return null;
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GPU_LOCAL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ systeme: CONSIGNE_OBJETS, demande: `Request: ${motsMalgaches(gestes)}`, max_tokens: 6000, limite: 20000, delai: 300, attendre: true, image_url: photoUrl }),
      signal: AbortSignal.timeout(25_000),
    });
    if (r.ok) return ((await r.json()) as { texte?: string }).texte ?? null;
    return r.status >= 500 ? "attendre" : null;
  } catch {
    return "attendre";
  }
}

export async function avancerObjets(
  supabase: SupabaseClient,
  projectId: string,
  p: { takeId: string; controle: unknown; gestes: string; photo: string; format: string; dureeVoix: number; seed: number },
): Promise<Prises | "attendre" | { erreur: string } | null> {
  let controle = { ...((p.controle ?? {}) as Record<string, unknown>) };
  let e = etatDe(controle);
  if (e?.etape === "aucun") return null;
  if (!e && !gestesEcrits(p.gestes)) return null;
  const decoupe = () => decouperPrises(e?.cibles?.length ?? 0, p.dureeVoix);
  if (e?.etape === "pret") return { chemins: e.clips!.map((c) => c.chemin), duree: decoupe().reduce((t, c) => t + c.duree, 0) };
  if (e?.occupe && Date.now() - e.occupe < OCCUPE_MS) return "attendre";

  // Un seul passage à la fois : la version change à chaque écriture, le second passage ne trouve plus la sienne
  const ecrire = async (suivant: Etat) => {
    const v = e?.v;
    const neuf = { ...controle, objets: { ...suivant, v: (v ?? 0) + 1 } };
    const requete = supabase.from("takes").update({ controle: neuf }).eq("id", p.takeId).eq("status", "en_cours");
    const { data } = await (v === undefined ? requete.is("controle->objets", null) : requete.eq("controle->objets->>v", String(v))).select("id");
    if (!data?.length) return false;
    controle = neuf;
    e = neuf.objets;
    return true;
  };
  const lien = async (chemin: string) => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(chemin, LIEN_TRAVAIL_S);
    if (!data?.signedUrl) throw new Error("Image introuvable dans le stockage.");
    return data.signedUrl;
  };
  const depot = async (chemin: string) => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUploadUrl(chemin, { upsert: true });
    if (!data?.signedUrl) throw new Error("Impossible de préparer l'envoi.");
    return data.signedUrl;
  };
  const dossier = `${projectId}/essais/${p.takeId}`;

  if (!(await ecrire({ ...(e ?? { v: 0, etape: "lecture", debut: Date.now(), photoUrl: await lien(p.photo) }), occupe: Date.now() }))) return "attendre";
  const s: Etat = structuredClone(e!);
  s.occupe = undefined;

  // Résultat d'un travail parti : true fini, false en cours, texte = échec
  const suivre = async (t: Travail, moteur: "photo" | "ltx-720", serveur: string) => {
    if (t.ok) return true;
    const r = await lireStatut(moteur, t.job!, serveur).catch(() => null);
    if (!r || r.etat === "en_cours") return false;
    if (r.etat === "echouee") return r.erreur || "échec";
    t.ok = true;
    return true;
  };

  try {
    if (s.etape === "lecture") {
      const r = await lirePhoto(s.photoUrl!, p.gestes);
      if (r === "attendre" && Date.now() - s.debut < LECTURE_MAX_MS) {
        await ecrire(s);
        return "attendre";
      }
      const lu = r === "attendre" ? null : lireObjets(r);
      const sansBoite = lu?.cibles.some((c) => c.prendre && !c.boite);
      if ((!lu || sansBoite) && r !== "attendre" && (s.ratees ?? 0) < 1) {
        // Réponse illisible : une seconde lecture (lien neuf, donc demande neuve)
        await ecrire({ ...s, ratees: 1, photoUrl: await lien(p.photo) });
        return "attendre";
      }
      const cibles = (lu?.cibles ?? []).filter((c) => c.prendre && c.boite).filter((c, i, l) => l[i - 1]?.rang !== c.rang);
      if (!lu || !cibles.length) {
        await ecrire({ ...s, etape: "aucun" });
        return null;
      }
      s.scene = lu.scene;
      s.cibles = cibles.map((c) => ({ nom: nommer(c, lu.objets.length), rang: c.rang, boite: c.boite! }));
      s.images = {};
      for (const c of s.cibles)
        s.images[c.rang] ??= { vide: { chemin: `${dossier}-vide${c.rang}.jpg` }, tient: { chemin: `${dossier}-tient${c.rang}.jpg` } };
      s.etape = "images";
    }

    if (s.etape === "images") {
      const image = async (t: Travail, prompt: string, refs: string[], coupes?: (Boite | null)[]) => {
        t.job = await lancerPhotoRunPod({ prompt, referenceUrls: refs, coupes, format: p.format, seed: p.seed, imagePath: t.chemin, uploadUrl: await depot(t.chemin), serveur: SERVEURS_LOCAUX.photo });
      };
      const photo = await lien(p.photo);
      let finies = true;
      for (const [rang, im] of Object.entries(s.images!)) {
        const { nom, boite } = s.cibles!.find((c) => String(c.rang) === rang)!;
        if (!im.vide.job) await image(im.vide, `Remove ${nom}. Where it stood there is only the bare surface and an empty gap. Do not move or change anything else: all the other objects keep their exact places, the person, the hands, the place and the framing stay identical.`, [photo]);
        const vide = await suivre(im.vide, "photo", SERVEURS_LOCAUX.photo);
        if (typeof vide === "string") throw new Error(vide);
        if (vide && !im.tient.job)
          await image(im.tient, `In the first image, the person now holds in the right hand the object shown in the second image, raised at chest height in front of the shoulder, below the chin, front label facing the camera, fingers around its sides, small like the objects standing in the first image. The face stays fully visible. The other arm hangs relaxed. The objects of the first image stay exactly where they are, with the empty gap; nothing is added next to them. Same person, face, hair, clothes, place, framing and light.`, [await lien(im.vide.chemin), photo], [null, boite]);
        const tient = im.tient.job ? await suivre(im.tient, "photo", SERVEURS_LOCAUX.photo) : false;
        if (typeof tient === "string") throw new Error(tient);
        finies &&= tient;
      }
      if (finies) {
        s.etape = "clips";
        s.clips = decoupe().map((_, k) => ({ chemin: `${dossier}-geste${k}.mp4`, fin: `${dossier}-geste${k}.jpg` }));
      }
    }

    if (s.etape === "clips") {
      const plan = decoupe();
      for (const [k, clip] of s.clips!.entries()) {
        if (!clip.job) {
          const noms = plan[k].cibles.map((i) => s.cibles![i].nom);
          clip.job = await lancerPriseObjets({
            prompt: promptPrise(s.scene ?? "", noms, k > 0 ? s.cibles![plan[k].cibles[0] - 1].nom : null),
            imageUrl: await lien(k ? s.clips![k - 1].fin : p.photo),
            moments: await Promise.all(plan[k].cibles.map(async (i, j) => ({ url: await lien(s.images![s.cibles![i].rang].tient.chemin), seconde: plan[k].moments[j] }))),
            format: p.format,
            duree: plan[k].duree,
            seed: p.seed + k,
            videoPath: clip.chemin,
            uploadUrl: await depot(clip.chemin),
            fin: { chemin: clip.fin, uploadUrl: await depot(clip.fin) },
            serveur: SERVEURS_LOCAUX.ltx,
          });
        }
        const r = await suivre(clip, "ltx-720", SERVEURS_LOCAUX.ltx);
        if (typeof r === "string") throw new Error(r);
        if (!r) break;
      }
      if (s.clips!.every((c) => c.ok)) s.etape = "pret";
    }
    await ecrire(s);
    return "attendre";
  } catch (x) {
    const erreur = x instanceof Error ? x.message : String(x);
    // PC injoignable un instant : on garde ce qui est fait, le passage suivant continue
    if (/fetch failed|network|timeout|a répondu 5\d\d/i.test(erreur) && Date.now() - s.debut < 6 * 60 * 60_000) {
      await ecrire(s);
      return "attendre";
    }
    return { erreur: `Prise de l'objet : ${erreur}`.slice(0, 480) };
  }
}

// « Annuler » : les images et les gestes en calcul s'arrêtent aussi
export async function arreterObjets(controle: unknown) {
  const e = etatDe(controle);
  if (!e || e.etape === "aucun" || e.etape === "pret") return;
  const images = Object.values(e.images ?? {}).flatMap((i) => [i.vide, i.tient]);
  await Promise.all([
    ...images.filter((t) => t.job && !t.ok).map((t) => annulerJob("photo", t.job!, SERVEURS_LOCAUX.photo)),
    ...(e.clips ?? []).filter((t) => t.job && !t.ok).map((t) => annulerJob("ltx-720", t.job!, SERVEURS_LOCAUX.ltx)),
  ]);
}
