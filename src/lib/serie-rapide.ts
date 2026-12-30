import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { journaliser } from "@/lib/journal";
import { demanderEssais, demanderParoles, marquerEnProduction } from "@/lib/production";
import { mettreAJourServeur } from "@/lib/runpod-admin";
import { MOTEURS, endpointDuMoteur, moteursDisponibles } from "@/lib/runpod";
import { parleEnUnePasse } from "@/lib/gpu-local";
import { lireEtatFile } from "@/lib/file-attente";
import { mouvementFort, promptRapide } from "@/lib/risques";
import { lancerCreation } from "@/lib/voix-serveur";
import { HISTOIRE_MAX, NOUVELLE_SCENE, REF_PERSONNES, type Longueur, type Parole, ajouterDetails, decrireApparence, decrireDetails, decrireLieu, planifier } from "@/lib/serie";
import { type Reference, demanderPhotos } from "@/lib/photos";
import { type Personnage, PLAN_PARLE, actionPlanParle } from "@/lib/scenario";
import { langueParlee } from "@/lib/voix-auto";
import { type ChoixGenre, GENRES, METHODE_PRO, PAROLE_PRO, genreChoisi } from "@/lib/genres";

// Lancement d'une série de vidéos et de leurs paroles : le même chemin pour la création rapide (site) et pour le film
// long (réalisateur, sur le PC).

export type ParoleClip = { texte: string; voixId: string; repliques?: RepliqueRapide[] };

// Paroles d'un ou plusieurs plans : la voix part tout de suite (serveur voix), puis un morceau de voix par plan
// (rempli quand la voix est prête) et un clip lip-sync qui attend le clip d'action. Un seul chemin pour la vidéo
// unique et pour les vidéos enchaînées.
export async function poserParoles(
  supabase: SupabaseClient,
  auteurId: string,
  projectId: string,
  sceneIds: string[],
  parole: ParoleClip,
  qualite: "480" | "720" | "1080",
  duree?: number,
  action = false,
): Promise<string | null> {
  const texte = parole.texte.trim().slice(0, 300);
  const repliques = (parole.repliques ?? [])
    .map((r) => ({ texte: r.texte.trim().slice(0, 300), voixId: r.voixId, personne: r.personne === "droite" ? "droite" : "gauche" }))
    .filter((r) => r.texte && r.voixId)
    .slice(0, 12);
  const v = await lancerCreation(supabase, auteurId, projectId, {
    voixId: repliques[0]?.voixId ?? parole.voixId,
    texte,
    emotion: 0.5,
    nom: repliques.length ? "Création · dialogue" : "Création · paroles",
    ...(repliques.length ? { repliques } : {}),
  });
  if (v.erreur || !v.id) return `Voix : ${v.erreur ?? "création impossible."}`;
  const { data: morceaux, error } = await supabase
    .from("voice_clips")
    .insert(sceneIds.map((id) => ({ scene_id: id, source: "ia", voix_creation_id: v.id, audio_path: "", texte })))
    .select("id, scene_id");
  if (error || !morceaux?.length) return "La vidéo est partie, mais les paroles n'ont pas pu être ajoutées.";
  // Action parlée : un clip LTX qui attend sa voix, puis la mêle au son de l'action (voir envoyerEssais)
  if (action) {
    const { error: errClip } = await supabase.from("takes").insert(
      morceaux.map((m) => ({
        scene_id: m.scene_id,
        status: "en_cours",
        seed: Math.floor(Math.random() * 2_000_000_000),
        cost_usd: (MOTEURS["ltx-720"].prix5s * (duree ?? 5)) / 5,
        moteur: "ltx-720",
        resolution: "1080p",
        created_by: auteurId,
        voice_clip_id: m.id,
        video_muette: false,
        ...(duree ? { controle: { duree } } : {}),
      })),
    );
    if (!errClip) await supabase.from("scenes").update({ status: "en_generation" }).in("id", sceneIds);
    return errClip ? "La vidéo d'action avec paroles n'a pas pu partir." : null;
  }
  const echec = await demanderParoles(
    supabase,
    auteurId,
    morceaux.map((m) => ({ sceneId: m.scene_id, voiceClipId: m.id })),
    // 720p / 1080p : seule la bouche est posée, la vidéo garde sa résolution (sinon le lip-sync la ramenait en 480p)
    {
      ...(qualite === "480" ? {} : { resolution: qualite === "1080" ? ("1080p" as const) : ("720p" as const) }),
      // Vidéo qui parle en une passe (LongCat) : elle dure au moins la durée choisie, même si la voix est plus courte
      ...(duree ? { duree } : {}),
    },
  );
  return echec ? "La vidéo est partie, mais les paroles n'ont pas pu être ajoutées." : null;
}

// Voix du studio pour un homme ou une femme qui parle cette langue : les voix naturelles d'abord. Chaque personne
// (son nom) garde sa voix d'une vidéo à l'autre, et deux personnes du même genre ont des voix différentes tant que
// le studio en a assez.
async function voixPour(supabase: SupabaseClient, nommees: Record<string, string> = {}) {
  const { data } = await supabase.from("voix").select("id, langue, genre, reglages").order("par_defaut", { ascending: false });
  const liste = (data ?? []) as { id: string; langue: string; genre: string; reglages: { naturelle?: boolean } | null }[];
  const parPersonne = new Map<string, string>();
  return (qui: Parole["qui"], texte: string, nom?: string) => {
    const donnee = nom ? nommees[nom.trim().toLowerCase()] : undefined;
    if (donnee && liste.some((v) => v.id === donnee)) return donnee;
    const cle = `${qui}|${nom ?? ""}`;
    if (nom && parPersonne.has(cle)) return parPersonne.get(cle)!;
    const langue = langueParlee(texte);
    const meme = liste
      .filter((v) => v.langue === langue || v.langue.startsWith(`${langue}-`))
      .sort((a, b) => Number(Boolean(b.reglages?.naturelle)) - Number(Boolean(a.reglages?.naturelle)));
    const prises = new Set(parPersonne.values());
    const duGenre = meme.filter((v) => v.genre === qui);
    const id = (duGenre.find((v) => !prises.has(v.id)) ?? duGenre[0] ?? meme[0] ?? liste[0])?.id ?? "";
    if (nom) parPersonne.set(cle, id);
    return id;
  };
}

// Paroles d'un plan planifié par l'IA, pour une personne seule, deux ou un groupe : chaque personne qui parle a sa
// voix ; quand d'autres personnes sont à l'image, seule la bouche de celle qui parle bouge (son côté de l'image)
function paroleDuPlan(
  paroles: Parole[],
  voixDe: (qui: Parole["qui"], texte: string, nom?: string) => string,
  hommeA: "gauche" | "droite",
): ParoleClip | null {
  if (paroles.length === 0) return null;
  const texte = paroles.map((p) => p.texte).join("\n");
  const cle = (p: Parole) => p.nom || p.qui;
  const personnes = [...new Set(paroles.map(cle))];
  // Côté de chaque personne : celui donné par l'IA, sinon l'homme du côté choisi ; deux personnes du même côté :
  // la seconde passe de l'autre côté
  const coteDe = new Map<string, "gauche" | "droite">();
  for (const nom of personnes) {
    const p = paroles.find((x) => cle(x) === nom)!;
    let cote = p.cote ?? ((p.qui === "homme") === (hommeA === "gauche") ? "gauche" : "droite");
    if (personnes.length > 1 && [...coteDe.values()].includes(cote)) cote = cote === "gauche" ? "droite" : "gauche";
    coteDe.set(nom, cote);
  }
  const seule = personnes.length === 1 && !paroles[0].cote;
  if (seule) return { texte, voixId: voixDe(paroles[0].qui, texte, paroles[0].nom) };
  const repliques: RepliqueRapide[] = paroles.map((p) => ({
    texte: p.texte,
    voixId: voixDe(p.qui, texte, p.nom),
    personne: coteDe.get(cle(p))!,
  }));
  return { texte, voixId: repliques[0].voixId, repliques };
}

// Dialogue à deux dans le même plan : chaque réplique avec la voix et le côté de l'image de la personne qui la dit
export type RepliqueRapide = { texte: string; voixId: string; personne: "gauche" | "droite" };

export type DemandeSerie = { photo?: string; suiteDe?: string; histoire: string; suffixe: string; clips: Longueur; qualite: "480" | "720" | "1080";
    vitesse?: "auto" | "rapide" | "max" | "ltx"; duree?: number; hommeA?: "gauche" | "droite"; genre?: ChoixGenre;
    // Photos en plus de celle des personnes : le lieu (gardé tel quel) et un produit / objet à montrer
    lieu?: string; produit?: string;
    // Publicité : images déjà faites et validées, une par lieu ; les vidéos passent de l'une à l'autre
    departs?: string[];
    // Film long : voix donnée à chaque personnage (nom en minuscules → voix)
    voixDe?: Record<string, string>;
    // Film long : la personne qui dit cette réplique d'après le scénario (l'IA se trompe parfois de personne)
    quiDit?: (l: Parole) => Parole;
    // Film long, trois personnes ou plus : celle qui parle est montrée seule, de plus près (voir PLAN_PARLE)
    parleSeul?: (nom: string) => Personnage | null };

// Série : une histoire (un seul prompt) → plusieurs vidéos qui s'enchaînent. Chaque vidéo part de la dernière image de
// la précédente (prise unique, voir photoDeDepart) ; l'IA du PC écrit ce qui se passe dans chacune (voir serie.ts).
// « suiteDe » : épisode suivant d'une série déjà faite, il part de la dernière image de son dernier clip.
export async function creerSerie(
  supabase: SupabaseClient,
  auteurId: string,
  projectId: string,
  p: DemandeSerie,
): Promise<{ ok: true; parIA: boolean; clips: number; paroles: ParolesAPoser[] } | { erreur: string }> {
  const histoire = p.histoire.trim().slice(0, HISTOIRE_MAX);
  if (!histoire) return { erreur: "Racontez ce qui doit se passer dans la série." };
  const departs = (p.departs ?? []).slice(0, 12);
  if (departs.some((x) => !x.startsWith(`${projectId}/photos/`) || x.includes(".."))) return { erreur: "Photo invalide." };
  const plusieursLieux = departs.length > 1;
  const clips: Longueur = plusieursLieux ? Math.max(departs.length, Math.min(12, Math.round(Number(p.clips)) || 1)) : p.clips === "auto" ? "auto" : Math.max(1, Math.min(12, Math.round(Number(p.clips)) || 1));
  const dureeDemandee = [5, 8, 10].includes(Number(p.duree)) ? Number(p.duree) : 5;

  // Photo de départ : celle envoyée, ou la dernière image de l'épisode précédent (copiée dans ce projet)
  let photo = departs[0] ?? p.photo ?? "";
  let avant: string[] = [];
  if (p.suiteDe) {
    const { data: scenes } = await supabase
      .from("scenes")
      .select("position, motion_prompt, validated_take_id, takes!takes_scene_id_fkey(id, status, moteur, last_frame_path, created_at)")
      .eq("project_id", p.suiteDe)
      .order("position");
    type E = { id: string; status: string; moteur: string | null; last_frame_path: string | null; created_at: string };
    const liste = scenes ?? [];
    avant = liste.map((s) => String(s.motion_prompt ?? "")).filter(Boolean).slice(-12);
    let fin: string | null = null;
    for (const s of [...liste].reverse()) {
      const essais = ((s.takes ?? []) as E[])
        .filter((t) => t.status === "terminee" && t.last_frame_path && t.moteur !== "lipsync")
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      fin = (essais.find((t) => t.id === s.validated_take_id) ?? essais[0])?.last_frame_path ?? null;
      if (fin) break;
    }
    if (!fin) return { erreur: "L'épisode précédent n'a pas encore de vidéo terminée : sa dernière image manque." };
    photo = `${projectId}/photos/suite-${Date.now()}.jpg`;
    const { error } = await supabase.storage.from("medias").copy(fin, photo);
    if (error) return { erreur: `Dernière image de l'épisode précédent introuvable : ${error.message}` };
  }
  if (!photo.startsWith(`${projectId}/photos/`) || photo.includes("..")) return { erreur: "Photo invalide." };
  // Lieu et produit : seulement pour une nouvelle création (pas la suite d'un épisode, qui part de sa dernière image)
  const enPlus = (x?: string) => (x && !p.suiteDe && x.startsWith(`${projectId}/photos/`) && !x.includes("..") ? x : undefined);
  const photoLieu = enPlus(p.lieu);
  const photoProduit = enPlus(p.produit);

  const disponibles = await moteursDisponibles();
  const voulu = p.qualite === "480" ? "eco-480" : "eco-720";
  // Auto : LTX-2.3 (mouvement net et son) pour les vidéos sans paroles ; les vidéos qui parlent passent par LongCat,
  // une vidéo de gestes par VACE. Wan si on le choisit, ou s'il n'y a pas LTX (et en secours si LTX échoue).
  const moteur =
    (!p.vitesse || p.vitesse === "auto" || p.vitesse === "ltx") && disponibles.includes("ltx-720")
      ? "ltx-720"
      : disponibles.includes(voulu)
        ? voulu
        : (disponibles.find((m) => m.startsWith("eco")) ?? disponibles[0]);
  if (!moteur) return { erreur: "Aucun moteur vidéo disponible." };
  // LTX garde visages et lieu sur ~5-6 s ; au-delà il saute vers un autre lieu (essai du 15/12/2026). Avec LTX, chaque
  // vidéo dure 5 s : l'IA écrit l'action pour 5 s, et une histoire plus longue devient plusieurs vidéos enchaînées.
  const duree = moteur === "ltx-720" ? 5 : dureeDemandee;
  if ((await lireEtatFile(supabase, projectId)).serveurArrete) return { erreur: "Les générations sont en pause (page Clips)." };

  // Le texte de chaque vidéo, avant de lancer les vidéos (pendant une vidéo, l'IA texte du PC est en pause)
  // Méthode du genre (drame, publicité, mariage…) : accroche, rythme, jeu, caméra, image de fin
  const genre = GENRES[genreChoisi(p.genre, histoire)];
  const ltx = moteur === "ltx-720";
  // LTX : la photo est décrite avant, pour que l'IA nomme les bonnes personnes dans l'action (rien n'est ajouté derrière)
  const lienPhoto = ltx ? (await supabase.storage.from("medias").createSignedUrl(photo, 15 * 60)).data?.signedUrl : undefined;
  const vue = lienPhoto ? await decrireApparence(lienPhoto, process.env, !photoLieu && !plusieursLieux).catch(() => null) : null;
  // Pas à trois personnes ou plus : « the woman on the right has white shoes » redit après un déplacement faisait entrer une
  // inconnue à droite (film d'essai du 30/12/2026, même graine avec et sans la phrase)
  const details = lienPhoto && !photoProduit && !p.parleSeul ? await decrireDetails(lienPhoto).catch(() => null) : null;
  const { plans: parties, parIA } = await planifier(histoire, clips, duree, avant, process.env, {
    // Le minutage demandé par METHODE_PRO (« 0-2s: … ») fait sauter LTX d'une pose à l'autre
    // « almost no waiting, fast combinations » remplissait chaque vidéo de coups : pas pour LTX
    methode: ltx ? `${PAROLE_PRO}\n${genre.methode.split("\n").filter((l) => !/^- (?:Intensity:|Injuries)/.test(l)).join("\n").replace(/\bsmooth slow motions?\b/gi, "smooth natural motions")}` : `${METHODE_PRO}\n${PAROLE_PRO}\n${genre.methode}`,
    mouvement: genre.mouvement,
    ltx,
    ...(vue ? { photo: vue } : {}),
    ...(p.parleSeul ? { parleSeul: true } : {}),
  });
  // LTX sans le texte de Qwen : le prompt serait coupé en phrases, des vidéos entières sans aucun geste (18/12/2026 : 12
  // vidéos, la première figée). Rien n'est lancé ; le texte écrit reste à l'écran pour réessayer.
  if (ltx && !parIA) return { erreur: "L'IA qui écrit les vidéos n'a pas répondu : aucune vidéo n'a été lancée. Réessayez dans une ou deux minutes." };
  if (parties.length === 0) return { erreur: "L'histoire n'a pas pu être découpée en vidéos." };
  // Un lieu par image de départ : l'IA n'en ajoute pas d'autre. Chaque lieu garde ses vidéos à la suite.
  if (plusieursLieux) for (const x of parties) x.lieu = undefined;
  const rangLieu = (i: number) => (plusieursLieux ? Math.floor((i * departs.length) / parties.length) : 0);
  const ouvreLieu = (i: number) => i > 0 && rangLieu(i) !== rangLieu(i - 1);
  // Toutes les vidéos sauf LTX (Wan, lip-sync…) : la fiche des vêtements et du lieu vus sur la photo va dans chacune. Les
  // vêtements du début restent jusqu'à la fin, sauf si le texte demande une autre tenue ou une nouvelle scène.
  if (!ltx) {
    const { data: lien } = await supabase.storage.from("medias").createSignedUrl(photo, 15 * 60);
    const habits = lien?.signedUrl ? await decrireApparence(lien.signedUrl, process.env, !photoLieu && !plusieursLieux).catch(() => null) : null;
    // Lieu donné en photo : c'est lui qui est décrit (le fond de la photo des personnes ne compte plus)
    const { data: lienLieu } = photoLieu ? await supabase.storage.from("medias").createSignedUrl(photoLieu, 15 * 60) : { data: null };
    const decor = lienLieu?.signedUrl ? await decrireLieu(lienLieu.signedUrl).catch(() => null) : null;
    const fiche = [habits, decor ? `Place, unchanged in every frame: ${decor}` : ""].filter(Boolean).join(" ") || null;
    if (fiche) {
      const fin = parties.findIndex((x) => x.lieu || x.tenue);
      parties.forEach((x, i) => {
        if (fin < 0 || i < fin) x.action = `${x.action} Look, identical in every frame: ${fiche} The same number of people in every frame: nobody is duplicated, split in two or merged with another person.`;
      });
    }
  }
  // LTX : les petits détails de la photo dans chaque vidéo, jusqu'à une nouvelle scène ou une autre tenue demandée
  if (details) {
    const fin = parties.findIndex((x) => x.lieu || x.tenue);
    parties.forEach((x, i) => {
      if (fin < 0 || i < fin) x.action = ajouterDetails(x.action, details);
    });
  }
  if (p.quiDit) for (const x of parties) x.paroles = x.paroles.map(p.quiDit);
  // Une seule personne parle dans cette vidéo : elle y est seule, toute la voix est pour sa bouche
  const seulQuiParle = parties.map((x) => {
    const noms = [...new Set(x.paroles.map((l) => l.nom ?? ""))];
    const qui = p.parleSeul && noms.length === 1 && noms[0] ? p.parleSeul(noms[0]) : null;
    if (!qui) return "";
    x.action = actionPlanParle(qui);
    x.paroles = x.paroles.map((l) => ({ ...l, cote: undefined }));
    return `${PLAN_PARLE}:${qui.nom}`;
  });
  const avecParoles = parties.some((x) => x.paroles.length > 0);
  if (avecParoles && !disponibles.includes("lipsync")) return { erreur: "Le serveur lip-sync n'est pas prêt : les paroles ne peuvent pas être ajoutées." };
  const suffixe = p.suffixe.trim().slice(0, 300);

  const serveur = await endpointDuMoteur(moteur);
  if (serveur) await mettreAJourServeur(supabase, serveur, moteur).catch(() => undefined);
  const { data: plans, error } = await supabase
    .from("scenes")
    .insert(
      parties.map((x, i) => ({
        project_id: projectId,
        position: i + 1,
        motion_prompt: promptRapide([x.action, suffixe].filter(Boolean).join(", ")).slice(0, 2000),
        image_path: plusieursLieux ? departs[rangLieu(i)] : photo,
        duration_s: duree,
        consent_confirmed: true,
        // Toujours rempli (vide sans paroles) : dans un envoi groupé, une colonne absente d'une ligne vaut NULL, refusé ici
        voiceover_text: x.paroles.map((l) => l.texte).join("\n").slice(0, 2000),
        // Nouvelle scène demandée par le texte : son image de départ est faite avec les mêmes personnes (voir plus bas)
        // Colonnes NOT NULL (texte vide par défaut) : jamais null
        intention: seulQuiParle[i] || (ouvreLieu(i) || x.lieu || (i === 0 && (photoLieu || photoProduit)) ? NOUVELLE_SCENE : ""),
        // Plan large : les corps entiers, de la tête aux pieds (comme la photo de départ), sinon la vidéo les coupe
        image_description: x.lieu
          ? `The same ${REF_PERSONNES} as in the reference image. ${x.lieu} Wide shot: every person's whole body is visible from head to feet, with space around them.`
          : i === 0 && (photoLieu || photoProduit)
            ? imageDeDepart(Boolean(photoLieu), Boolean(photoProduit))
            : "",
      })),
    )
    .select("id, motion_prompt, image_path, consent_confirmed, duration_s, status, position, project_id, intention, image_description");
  if (error || !plans?.length) return { erreur: "Les plans de la série n'ont pas pu être créés." };
  // Images validées des autres lieux : rangées comme l'image de leur scène, la vidéo part d'elle (voir photoDeDepart)
  const ouvertes = plans.filter((pl) => ouvreLieu(Number(pl.position) - 1));
  if (ouvertes.length) {
    const { error: errImages } = await supabase.from("photos").insert(
      ouvertes.map((pl) => ({ scene_id: pl.id, status: "terminee", image_path: pl.image_path, cost_usd: 0, created_by: auteurId, finished_at: new Date().toISOString() })),
    );
    if (errImages) return { erreur: "Les images des lieux n'ont pas pu être rangées." };
  }
  // Nouvelles scènes : la photo de l'utilisateur devient la référence des personnes, et chaque scène reçoit son image
  // (mêmes visages, mêmes vêtements, nouveau lieu). Les vidéos de ces scènes attendent leur image (voir photoDeDepart).
  const scenesNeuves = plans.filter((pl) => pl.intention === NOUVELLE_SCENE && pl.image_description);
  const ordreNeuf = [...plans].sort((a, b) => Number(a.position) - Number(b.position));
  if (scenesNeuves.length) {
    const { data: refs } = await supabase
      .from("film_refs")
      .insert([
        { project_id: projectId, nom: REF_PERSONNES, genre: "personnage", description: "", image_path: photo, created_by: auteurId },
        ...(photoLieu ? [{ project_id: projectId, nom: REF_LIEU, genre: "lieu", description: "", image_path: photoLieu, created_by: auteurId }] : []),
        ...(photoProduit ? [{ project_id: projectId, nom: REF_PRODUIT, genre: "produit", description: "", image_path: photoProduit, created_by: auteurId }] : []),
      ])
      .select("id, nom, genre, description, image_path");
    const ref = refs?.length ? (refs as Reference[]) : null;
    // Vêtements : ceux de la photo, sauf si le texte en demande d'autres (ils passent alors avant la règle de la tenue)
    if (ref)
      for (const pl of scenesNeuves) {
        const tenue = parties[ordreNeuf.findIndex((o) => o.id === pl.id)]?.tenue;
        await demanderPhotos(
          supabase,
          auteurId,
          [{ id: pl.id, image_description: String(pl.image_description) }],
          ref,
          tenue ? { voulu: `The people now wear these clothes instead of the reference clothes (same faces): ${tenue}` } : {},
        );
      }
  }
  // Vidéos qui parlent avec LongCat : faites en une passe depuis la photo (ou la fin de la vidéo d'avant). Les autres
  // vidéos de la série gardent le clip d'action.
  const ordre = [...plans].sort((a, b) => Number(a.position) - Number(b.position));
  const unePasse = avecParoles && parleEnUnePasse(await endpointDuMoteur("lipsync"));
  // Action avec paroles (crier en se battant…) et LTX présent : LTX fait l'action et son son, la voix du studio y est
  // mêlée (LongCat ne sait faire que parler debout). Ces clips partent avec leur voix, depuis poserParolesRapide.
  const actionParlee = new Set(
    moteur === "ltx-720" ? ordre.filter((_, i) => parties[i]?.paroles.length && mouvementFort(`${parties[i].action} ${genre.mouvement ?? ""}`)).map((pl) => pl.id) : [],
  );
  const parlants = new Set(
    unePasse ? ordre.filter((pl, i) => parties[i]?.paroles.length && !actionParlee.has(pl.id)).map((pl) => pl.id) : [],
  );
  const muets = plans.filter((pl) => !parlants.has(pl.id) && !actionParlee.has(pl.id));
  if (muets.length) {
    const { inscrits, erreur } = await demanderEssais(supabase, auteurId, projectId, muets, moteur, {
      mouvement: p.vitesse === "max" ? "fort" : "normal",
      ...(p.qualite === "1080" && moteur === "eco-720" ? { finale: "1080p" as const } : {}),
      duree,
    });
    if (!inscrits) return { erreur: erreur === "budget" ? "Plafond du mois atteint." : "La vidéo n'a pas pu partir." };
  }
  // Paroles de chaque vidéo : voix d'homme ou de femme choisie d'office, puis bouche posée sur le clip d'action
  // Elles sont posées ensuite par la page, une vidéo par appel (poserParolesRapide) : Cloudflare limite le nombre
  // d'appels d'une même requête, et six vidéos parlantes d'un coup le dépassaient (« Cette voix n'existe plus. »).
  const paroles: ParolesAPoser[] = [];
  if (avecParoles) {
    const voixDe = await voixPour(supabase, p.voixDe);
    for (const [i, x] of parties.entries()) {
      const parole = paroleDuPlan(x.paroles, voixDe, p.hommeA === "droite" ? "droite" : "gauche");
      if (parole && ordre[i])
        paroles.push({
          sceneId: ordre[i].id,
          parole,
          qualite: p.qualite,
          ...(duree ? { duree } : {}),
          ...(actionParlee.has(ordre[i].id) ? { action: true } : {}),
        });
    }
  }
  await journaliser(supabase, auteurId, "generation", "projet", projectId, { serie: parties.length, parIA, suite: p.suiteDe ?? null, scenes: scenesNeuves.length });
  await marquerEnProduction(supabase, projectId);
  return { ok: true, parIA, clips: parties.length, paroles };
}

// Noms des références « lieu » et « produit » : cités dans la description, ils font partir leur photo avec elle
export const REF_LIEU = "decor";
export const REF_PRODUIT = "produit";

// Image de départ faite avec les photos données : les personnes dans le lieu tel quel, le produit bien visible
function imageDeDepart(lieu: boolean, produit: boolean) {
  return [
    `The same ${REF_PERSONNES} as in their reference image (same faces, same hair, same clothes).`,
    lieu
      ? `They are in the ${REF_LIEU} exactly as shown in its reference image: the same place, background, furniture, objects, colours and light. Do not change, add or remove anything in the ${REF_LIEU}.`
      : "They are in the same place as in their reference image.",
    produit ? `The ${REF_PRODUIT} from its reference image is clearly visible in the scene, identical to its reference image (same shape, colours, logo and labels).` : "",
    "Wide shot: every person's whole body is visible from head to feet, with space around them.",
  ]
    .filter(Boolean)
    .join(" ");
}

// action : clip LTX qui sort avec la voix mêlée à son son (pas de vidéo qui parle LongCat)
export type ParolesAPoser = { sceneId: string; parole: ParoleClip; qualite: "480" | "720" | "1080"; duree?: number; action?: boolean };

