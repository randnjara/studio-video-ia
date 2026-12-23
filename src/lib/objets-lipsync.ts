import type { SupabaseClient } from "@supabase/supabase-js";
import { SERVEURS_LOCAUX } from "@/lib/gpu-local";
import { type Boite, CONSIGNE_OBJETS, finitParReposer, lireObjets, motsMalgaches, nommer, objetAPrendre } from "@/lib/objets-photo";
import { IPS, type Mot, type Part, consigneDuGeste, coteDe, partagerVoix } from "@/lib/prises-objets";
import { LIEN_TRAVAIL_S } from "@/lib/reprise";
import { annulerJob, lancerClipObjet, lancerMotsDeLaVoix, lancerTravailPhoto, lireSortie } from "@/lib/runpod";

// Menu « Lip-sync », gestes qui demandent de prendre un objet de la photo (« raiso ilay fahatelo », « prends la bleue »).
// LongCat fait tout, sans autre moteur : il lui suffit de partir d'une image où la main est déjà posée sur l'objet.
// 1. Whisper donne le moment de chaque mot, l'IA du PC lit la photo (texte, couleur, rang) et trouve les objets et leur moment ;
// 2. la voix est coupée entre deux mots, un morceau par objet ; 3. par morceau : l'image de la main sur l'objet, le clip
// LongCat, puis un contrôle (le bon objet, lui seul), refait s'il est raté, et l'objet reposé exactement à sa place ; 4. les clips sont mis bout à bout
// sous la voix d'origine, entière et posée une seule fois.
// Rien à prendre, ou impossible : la vidéo Lip-sync ordinaire est faite. L'état est gardé dans takes.controle.objets.

type Travail = { job?: string; ok?: boolean; ratees?: number };
type Clip = { video: Travail & { chemin: string }; controle: Travail & { image: string; video: string }; note?: number; fautes?: string[] };
type Morceau = Part & { voix: string; main?: Travail & { chemin: string }; depart?: string; boite?: number[]; clips: Clip[]; choisi?: number };
type Etat = {
  v: number;
  etape: "voix" | "lecture" | "coupe" | "tournage" | "montage" | "pret" | "aucun" | "rate";
  occupe?: number;
  debut: number;
  ecoute?: Travail;
  mots?: Mot[];
  photoUrl?: string;
  ratees?: number;
  pronom?: "her" | "his" | "their";
  cibles?: { nom: string; court: string; boite: Boite; prise: number | null; ecrite: boolean; reposer: boolean; repose: number | null }[];
  tour?: number;
  sansAttente?: boolean;
  morceaux?: Morceau[];
  coupe?: Travail;
  montage?: Travail;
  vide?: Travail & { chemin: string };
  erreur?: string;
};

const BUCKET = "medias";
const OCCUPE_MS = 2 * 60_000;
const LECTURE_MAX_MS = 40 * 60_000;
const TOTAL_MAX_MS = 24 * 60 * 60_000;
// Clips refaits au plus quand le geste est raté (~3 min chacun)
const ESSAIS = { prise: 4, attente: 2 };
const GRAINES = [1588161890, 7, 424242, 90210];
const FENETRE_S = 3.72;

const etatDe = (controle: unknown) => ((controle ?? {}) as { objets?: Etat }).objets;

// Éteint le 23/12/2026 à la demande du responsable : LongCat fait seul toute la vidéo, en une fois, comme avant.
const PRISE_OBJETS: boolean = false;

// Cette vidéo Lip-sync commence-t-elle par la prise d'objets ? (non si elle a déjà été tentée)
export const prendObjets = (gestes: string, controle: unknown) => PRISE_OBJETS && !["aucun", "rate"].includes(etatDe(controle)?.etape ?? "") && objetAPrendre(gestes);

// Demande de lecture, sans rester bloqué : la passerelle garde le texte en préparation, le passage suivant le retrouve
async function lirePhoto(photoUrl: string, gestes: string, mots: Mot[], duree: number): Promise<string | null | "attendre"> {
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  if (!url) return null;
  const voix = mots.length ? mots.map((m) => `${m.debut.toFixed(2)} ${m.mot}`).join(" | ") : "unknown";
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GPU_LOCAL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ systeme: CONSIGNE_OBJETS, demande: `Request: ${motsMalgaches(gestes)}\nVoice (${duree.toFixed(1)} s), start time and word: ${voix}`, max_tokens: 6000, limite: 20000, delai: 300, attendre: true, image_url: photoUrl }),
      signal: AbortSignal.timeout(25_000),
    });
    if (r.ok) return ((await r.json()) as { texte?: string }).texte ?? null;
    return r.status >= 500 ? "attendre" : null;
  } catch {
    return "attendre";
  }
}

// La même image sans personne : ce qu'il y a derrière la tête quand l'objet est reposé (le décor reste alors immobile)
const SANS_PERSONNE =
  "Remove the person completely. Keep the exact same place, camera, framing, light and every object unchanged; show what was behind the person: the rest of the background and the table, natural and continuous, with the same blur. Nobody in the picture.";

const imagesDe = (m: Part) => Math.round(m.fin * IPS) - Math.round(m.debut * IPS);

// Un pas de plus. null : rien à prendre (ou étape ratée), la vidéo ordinaire doit être faite.
export async function avancerObjets(
  supabase: SupabaseClient,
  projectId: string,
  p: { takeId: string; controle: unknown; gestes: string; photo: string; voix: string; langue: string; format: string; duree: number; seed: number; video: string },
): Promise<"pret" | "attendre" | null> {
  let controle = { ...((p.controle ?? {}) as Record<string, unknown>) };
  let e = etatDe(controle);
  if (e?.etape === "aucun" || e?.etape === "rate") return null;
  if (e?.etape === "pret") return "pret";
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
    if (!data?.signedUrl) throw new Error("Fichier introuvable dans le stockage.");
    return data.signedUrl;
  };
  const depot = async (chemin: string) => {
    const { data } = await supabase.storage.from(BUCKET).createSignedUploadUrl(chemin, { upsert: true });
    if (!data?.signedUrl) throw new Error("Impossible de préparer l'envoi.");
    return data.signedUrl;
  };
  const dossier = `${projectId}/essais/${p.takeId}`;

  if (!(await ecrire({ ...(e ?? { v: 0, etape: "voix", debut: Date.now() }), occupe: Date.now() }))) return "attendre";
  const s: Etat = structuredClone(e!);
  s.occupe = undefined;

  // Le travail est lancé s'il ne l'est pas, puis suivi ; raté une fois, il est refait. null : pas encore fini
  const faire = async (t: Travail, cible: "photo" | "voix" | "lipsync", lancer: () => Promise<string>) => {
    if (!t.job) t.job = await lancer();
    const r = await lireSortie(cible, t.job, SERVEURS_LOCAUX[cible]);
    if (r.etat === "en_cours") return null;
    if (r.etat === "terminee") {
      t.ok = true;
      return r.sortie;
    }
    if ((t.ratees ?? 0) >= 1) throw new Error(r.erreur || "échec");
    t.ratees = 1;
    t.job = undefined;
    return null;
  };
  const finir = async (etape: "aucun" | "rate", erreur?: string) => {
    await ecrire({ ...s, etape, ...(erreur ? { erreur: erreur.slice(0, 400) } : {}) });
    return null;
  };

  try {
    if (Date.now() - s.debut > TOTAL_MAX_MS) return await finir("rate", "le calcul a duré trop longtemps.");

    if (s.etape === "voix") {
      s.ecoute ??= {};
      // Sans le moment des mots, la voix est partagée à parts égales
      const r = await faire(s.ecoute, "voix", async () => lancerMotsDeLaVoix({ projetId: projectId, sourceUrl: await lien(p.voix), langue: p.langue })).catch((x) => {
        if (passager(x)) throw x;
        return {} as Record<string, unknown>;
      });
      if (r) {
        s.mots = (Array.isArray(r.mots) ? (r.mots as Mot[]) : []).slice(0, 600).map((m) => ({ mot: String(m.mot).slice(0, 40), debut: Number(m.debut), fin: Number(m.fin) }));
        s.photoUrl = await lien(p.photo);
        s.etape = "lecture";
      }
    }

    if (s.etape === "lecture") {
      const r = await lirePhoto(s.photoUrl!, p.gestes, s.mots!, p.duree);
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
      if (!lu) return await finir("rate", "la photo n'a pas pu être lue.");
      const cibles = lu.cibles.filter((c) => c.prendre && c.boite).filter((c, i, l) => l[i - 1]?.rang !== c.rang);
      if (!cibles.length) return await finir("aucun");
      // Dans l'ordre des moments, quand ils sont tous connus
      if (cibles.every((c) => c.prise !== null)) cibles.sort((a, b) => a.prise! - b.prise!);
      if (finitParReposer(p.gestes)) cibles[cibles.length - 1].reposer = true;
      s.pronom = lu.pronom;
      s.cibles = cibles.map((c) => ({
        nom: nommer(c, lu.objets.length),
        court: [c.couleur.toLowerCase(), c.forme.toLowerCase()].filter(Boolean).join(" "),
        boite: c.boite!,
        prise: c.prise,
        ecrite: c.ecrite,
        reposer: c.reposer,
        repose: c.repose,
      }));
      s.etape = "coupe";
    }

    if (s.etape === "coupe") {
      if (!s.morceaux) {
        const parts = partagerVoix(s.cibles!, p.duree, s.mots!, !s.sansAttente);
        if (!parts) return await finir("rate", `la voix dure ${p.duree.toFixed(1)} s, c'est trop court pour prendre ${s.cibles!.length} objets : il faut environ 2,5 s par objet.`);
        s.tour = (s.tour ?? 0) + 1;
        s.morceaux = parts.map((m, i) => ({ ...m, voix: `${dossier}-voix${s.tour}-${i}.wav`, clips: [] }));
        s.coupe = {};
      }
      const r = await faire(s.coupe!, "photo", async () =>
        lancerTravailPhoto({
          mode: "prise", action: "couper", projet_id: projectId, audio_url: await lien(p.voix),
          morceaux: await Promise.all(s.morceaux!.map(async (m) => ({ debut: m.debut, fin: m.fin, upload_url: await depot(m.voix) }))),
        }),
      );
      if (r) s.etape = "tournage";
    }

    if (s.etape === "tournage") {
      for (const [k, m] of s.morceaux!.entries()) {
        if (m.choisi !== undefined) continue;
        const cible = s.cibles![m.objet];
        const avant = k ? s.morceaux![k - 1] : null;
        const imageAvant = avant ? avant.clips[avant.choisi!].controle.image : null;
        if (!m.depart && avant?.objet === m.objet) [m.depart, m.boite] = [imageAvant!, avant.boite];
        if (!m.depart) {
          m.main ??= { chemin: `${dossier}-main${s.tour}-${k}.jpg` };
          const r = await faire(m.main, "photo", async () =>
            lancerTravailPhoto({
              mode: "image", choisir: "main", prompt: "main sur l'objet", reference_urls: [await lien(imageAvant ?? p.photo)], photo_url: await lien(p.photo),
              boite: cible.boite, cote: coteDe(cible.boite), nom: cible.nom, format: p.format, seed: p.seed, image_path: m.main!.chemin, upload_url: await depot(m.main!.chemin),
            }),
          );
          if (!r) break;
          m.depart = m.main.chemin;
          m.boite = Array.isArray(r.boite) ? (r.boite as number[]) : cible.boite;
        }
        if (m.repose && !s.vide?.ok) {
          s.vide ??= { chemin: `${dossier}-vide.jpg` };
          const r = await faire(s.vide, "photo", async () =>
            lancerTravailPhoto({ mode: "image", prompt: SANS_PERSONNE, reference_urls: [await lien(m.depart!)], format: p.format, seed: p.seed, image_path: s.vide!.chemin, upload_url: await depot(s.vide!.chemin) }),
          );
          if (!r) break;
        }
        const nouveau = () => {
          const base = `${dossier}-geste${s.tour}-${k}-${m.clips.length}`;
          m.clips.push({ video: { chemin: `${base}.mp4` }, controle: { image: `${base}.jpg`, video: `${base}-repose.mp4` } });
        };
        if (!m.clips.length) nouveau();
        const i = m.clips.length - 1;
        const clip = m.clips[i];
        if (!clip.video.ok) {
          const r = await faire(clip.video, "lipsync", async () =>
            lancerClipObjet({
              prompt: consigneDuGeste(m.genre, cible.nom, cible.court, s.pronom ?? "their"),
              imageUrl: await lien(m.depart!), audioUrl: await lien(m.voix), format: p.format, duree: Math.max(FENETRE_S, m.fin - m.debut), seed: GRAINES[i % GRAINES.length],
              videoPath: clip.video.chemin, uploadUrl: await depot(clip.video.chemin), serveur: SERVEURS_LOCAUX.lipsync,
            }),
          );
          if (!r) break;
        }
        const r = await faire(clip.controle, "photo", async () =>
          lancerTravailPhoto({
            mode: "prise", action: "controler", projet_id: projectId, video_url: await lien(clip.video.chemin), boite: m.boite, images: imagesDe(m), repose: m.repose, attente: m.genre === "attente",
            image_path: clip.controle.image, upload_url: await depot(clip.controle.image), ...(m.repose ? { vide_url: await lien(s.vide!.chemin), video_upload_url: await depot(clip.controle.video) } : {}),
          }),
        );
        if (!r) break;
        clip.note = Number(r.note);
        clip.fautes = Array.isArray(r.fautes) ? (r.fautes as unknown[]).map(String) : [];
        if (!clip.fautes.length) m.choisi = i;
        else if (m.clips.length < ESSAIS[m.genre]) {
          nouveau();
          break;
        } else if (m.genre === "attente") {
          // Elle le prend quand même trop tôt : pas d'attente, l'objet est pris dès le début
          s.sansAttente = true;
          s.morceaux = undefined;
          s.etape = "coupe";
          break;
        } else {
          // Un voisin qui bouge aussi se pardonne ; un objet pas pris, non
          const possibles = m.clips.map((c, j) => ({ c, j })).filter(({ c }) => !c.fautes!.some((f) => !f.startsWith("un autre")));
          if (!possibles.length) return await finir("rate", `${cible.nom.replace(/^the /, "")} : ${clip.fautes[0]}, après ${m.clips.length} essais.`);
          m.choisi = possibles.sort((a, b) => a.c.note! - b.c.note!)[0].j;
        }
      }
      if (s.morceaux?.every((m) => m.choisi !== undefined)) {
        s.etape = "montage";
        s.montage = {};
      }
    }

    if (s.etape === "montage") {
      const r = await faire(s.montage!, "photo", async () =>
        lancerTravailPhoto({
          mode: "prise", action: "monter", total: Math.round(p.duree * IPS), voix_url: await lien(p.voix),
          clips: await Promise.all(s.morceaux!.map(async (m) => ({ url: await lien(m.repose ? m.clips[m.choisi!].controle.video : m.clips[m.choisi!].video.chemin), place: Math.round(m.debut * IPS) }))),
          video_path: p.video, upload_url: await depot(p.video),
        }),
      );
      if (r) s.etape = "pret";
    }
    return (await ecrire(s)) && s.etape === "pret" ? "pret" : "attendre";
  } catch (x) {
    // PC injoignable un instant : on garde ce qui est fait, le passage suivant continue
    if (passager(x)) {
      await ecrire(s);
      return "attendre";
    }
    const erreur = x instanceof Error ? x.message : String(x);
    console.error(`Prise de l'objet (${p.takeId}) : ${erreur}`);
    return await finir("rate", erreur);
  }
}

const passager = (x: unknown) => /fetch failed|network|timeout|timed out|aborted|a répondu 5\d\d/i.test(x instanceof Error ? x.message : String(x));

// Pourquoi l'objet n'a pas été pris, quand la vidéo ordinaire a été faite à la place
export const erreurObjets = (controle: unknown) => etatDe(controle)?.erreur ?? null;

// Où en est la vidéo, pour la carte du menu « Lip-sync » (part des étapes déjà faites)
export function avancementObjets(controle: unknown): { pct: number | null; etape: string } {
  const e = etatDe(controle);
  if (!e || ["voix", "lecture", "coupe"].includes(e.etape)) return { pct: null, etape: "objet-lecture" };
  if (e.etape !== "tournage" || !e.morceaux) return { pct: null, etape: "objet-montage" };
  const faits = e.morceaux.reduce((t, m) => t + (m.choisi !== undefined ? 3 : (m.depart ? 1 : 0) + (m.clips.at(-1)?.video.ok ? 1 : 0)), 0);
  return { pct: Math.round((90 * faits) / (3 * e.morceaux.length)), etape: "objet" };
}

// « Annuler » : tout ce qui est en calcul s'arrête aussi
export async function arreterObjets(controle: unknown) {
  const e = etatDe(controle);
  if (!e || ["aucun", "pret", "rate"].includes(e.etape)) return;
  const arreter = (t: Travail | undefined, cible: "photo" | "voix" | "lipsync") => (t?.job && !t.ok ? [annulerJob(cible, t.job, SERVEURS_LOCAUX[cible])] : []);
  await Promise.all([
    ...arreter(e.ecoute, "voix"),
    ...arreter(e.coupe, "photo"),
    ...arreter(e.montage, "photo"),
    ...(e.morceaux ?? []).flatMap((m) => [...arreter(m.main, "photo"), ...m.clips.flatMap((c) => [...arreter(c.video, "lipsync"), ...arreter(c.controle, "photo")])]),
  ]);
}
