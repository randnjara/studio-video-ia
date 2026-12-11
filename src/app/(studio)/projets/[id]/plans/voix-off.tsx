"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { avertissementsDuree } from "@/lib/voix-off-import";
import { FriseTravail } from "@/components/frise-travail";
import { ImportVoixOff } from "./import-voix-off";

// Durée d'un plan calé qui trahit un calage raté (cette nuit : un plan de 76 s, puis des plans de 0,5 s)
const DUREE_SUSPECTE_MAX = 20;
const DUREE_SUSPECTE_MIN = 0.6;
const estSuspect = (p: { apres: number; statut: string }) =>
  p.apres > DUREE_SUSPECTE_MAX || (p.apres < DUREE_SUSPECTE_MIN && p.statut !== "sans_parole");
import { creerVoixDuScript, etatVoixDuScript, lancerCalage, lancerDecoupage, suivreCalage, suivreDecoupage } from "./voix-off-actions";

type Creation = { id: string; nom: string; duree: number | null };
// La page ouverte avant une mise à jour du studio ne peut plus parler au serveur : il faut la recharger
export const PAGE_PERIMEE =
  "La page n'arrive plus à joindre le studio (connexion coupée, ou studio mis à jour pendant que la page était ouverte). Rechargez la page (F5) : ce qui est lancé continue sur le serveur.";
export const duree = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`);

// Suit une voix en création toutes les 4 s : temps écoulé et numéro du travail serveur à chaque tour.
// Renvoie true quand elle est prête, sinon le message d'erreur (échec, arrêt, ou page qui ne joint plus le studio).
export async function suivreVoix(
  lire: () => Promise<{ etat: "en_cours"; jobId?: string | null } | { etat: "terminee" } | { etat: "echouee"; erreur: string }>,
  tour: (secondes: number, jobId: string | null) => void,
  arrete: () => boolean,
): Promise<true | string> {
  const debut = Date.now();
  let ratés = 0;
  for (;;) {
    tour(Math.round((Date.now() - debut) / 1000), null);
    await new Promise((ok) => setTimeout(ok, 4000));
    if (arrete()) return "Suivi arrêté : la voix continue sur le serveur (voyez le studio voix).";
    try {
      const s = await lire();
      ratés = 0;
      if (s.etat === "echouee") return s.erreur;
      if (s.etat === "terminee") return true;
      tour(Math.round((Date.now() - debut) / 1000), s.jobId ?? null);
    } catch {
      // Trois échecs de suite : la page ne joint plus le studio, inutile d'attendre en silence
      if (++ratés >= 3) return PAGE_PERIMEE;
    }
  }
}

// Suivi d'un travail : une erreur passagère est tolérée, trois de suite veulent dire que la page ne joint plus le studio
export function compteurRates() {
  let n = 0;
  return { ok: () => void (n = 0), rate: () => ++n >= 3 };
}

// Voix du catalogue, pour créer la voix off depuis le script
export type VoixScript = { id: string; nom: string; langue: string; commercial: boolean; genre?: string };

// Voix off → lip-sync : découpe la voix off du studio voix en un morceau par plan, puis envoie les plans au moteur
// « Lip-sync (voix off) ». La bouche suit le morceau ; la vidéo sort muette et la voix d'origine va sur sa piste au montage.
export function VoixOffLipsync({
  projectId,
  creations,
  nbPlans,
  nbDecoupes,
  nbMinutes,
  minutage,
  calePour,
  dejaCales,
  langueParDefaut,
  lipsync,
  auto,
  generer,
  revenir,
  voixScript = [],
  texteScript = [],
}: {
  projectId: string;
  creations: Creation[];
  nbPlans: number;
  nbDecoupes: number; // plans qui ont déjà leur morceau découpé
  nbMinutes: number; // plans dont le tableau donne le minutage (debut / fin)
  minutage: { debut: number; fin: number }[]; // plans bout à bout (ou minutage du tableau), pour comparer à la voix
  calePour: string | null; // voix off sur laquelle les plans sont calés (la seule source de minutage)
  dejaCales: string[]; // voix off déjà calées une fois (pas de nouveau calage automatique, par exemple après un retour arrière)
  langueParDefaut: string;
  lipsync: boolean; // le serveur lip-sync existe
  auto: boolean; // tableau tout juste importé : la découpe part toute seule
  generer: (formData: FormData) => Promise<void>;
  // Dernier tableau gardé avant un calage : un clic y revient (durées et prompts d'avant)
  revenir?: { action: () => Promise<void>; nom: string };
  // Catalogue de voix (celles de la langue du script d'abord) et texte de voix off de chaque plan, dans l'ordre
  voixScript?: VoixScript[];
  texteScript?: string[];
}) {
  const router = useRouter();
  const [creation, setCreation] = useState(calePour ?? creations[0]?.id ?? "");
  // Durée de la voix choisie comparée à celle des plans (voix importée ou créée dans le studio voix)
  // Une fois calés sur l'audio, les plans ont la durée de la voix : plus d'avertissement de durée
  const avertissements = calePour === creation ? [] : avertissementsDuree(creations.find((c) => c.id === creation)?.duree ?? null, minutage);
  const [langue, setLangue] = useState(langueParDefaut);
  const [resultat, setResultat] = useState<Extract<Awaited<ReturnType<typeof suivreCalage>>, { etat: "terminee" }> | null>(null);
  const suspects = resultat ? resultat.plans.filter(estSuspect) : [];
  const calages = useRef(new Set<string>(dejaCales));
  // Travail serveur suivi en direct (frise), gardé visible après la fin
  const [suivi, setSuivi] = useState<{ job: string; relancer: () => void } | null>(null);
  // Décoché par défaut : sans recalage, les plans sont pris bout à bout depuis 0, sans aucune mise à l'échelle
  const [recaler, setRecaler] = useState(false);
  const [etat, setEtat] = useState<{ enCours: boolean; message: string; erreur?: boolean }>({ enCours: false, message: "" });
  const arret = useRef(false);
  const lance = useRef(false);
  const [voixChoisie, setVoixChoisie] = useState(voixScript[0]?.id ?? "");
  // Texte à faire dire : une ligne par plan, modifiable (la ligne remplace la réplique du plan)
  const [texte, setTexte] = useState(texteScript.join("\n"));
  const lignes = texte.replace(/\r/g, "").split("\n");
  const nbLignes = texte.trim() ? lignes.length : 0;

  // Script seulement : le serveur voix dit le texte des plans, puis la voix est choisie ici (calage et découpe suivent)
  async function creerDepuisScript() {
    if (!voixChoisie || etat.enCours) return;
    arret.current = false;
    setEtat({ enCours: true, message: "🗣 Création de la voix off à partir du script (le serveur voix peut mettre une minute à démarrer)…" });
    if (lignes.length !== nbPlans)
      return setEtat({ enCours: false, message: `Il faut une ligne par plan : ${nbPlans} plans, ${lignes.length} ligne(s). Laissez une ligne vide pour un plan muet.`, erreur: true });
    const r = await creerVoixDuScript(projectId, voixChoisie, lignes).catch(() => ({ erreur: PAGE_PERIMEE, id: undefined }));
    if (r.erreur || !r.id) return setEtat({ enCours: false, message: r.erreur ?? "La voix n'a pas pu partir.", erreur: true });
    const id = r.id;
    const fini = await suivreVoix(
      () => etatVoixDuScript(projectId, id),
      (secondes, jobId) => {
        if (jobId) setSuivi((s) => (s?.job === jobId ? s : { job: jobId, relancer: () => void creerDepuisScript() }));
        setEtat({ enCours: true, message: `🗣 La voix dit le texte… ${duree(secondes)} (le serveur voix met souvent 1 à 3 min)` });
      },
      () => arret.current,
    );
    if (fini !== true) return setEtat({ enCours: false, message: fini, erreur: true });
    // Voix prête : la choisir lance le calage des plans dessus, puis la découpe (voir l'effet plus bas)
    setEtat({ enCours: false, message: "Voix off créée : calage des plans dessus…" });
    setCreation(r.id);
    router.refresh();
  }

  // Cale les plans sur la voix off audio (Whisper), réécrit le tableau, puis découpe la voix aux temps réels
  async function caler(id: string) {
    if (!id || etat.enCours) return;
    calages.current.add(id);
    arret.current = false;
    setResultat(null);
    setEtat({ enCours: true, message: "🎧 Calage des plans sur la voix off…" });
    const r: Awaited<ReturnType<typeof lancerCalage>> = await lancerCalage(projectId, id, langue).catch(() => ({ erreur: PAGE_PERIMEE }));
    if ("erreur" in r) return setEtat({ enCours: false, message: r.erreur, erreur: true });
    setSuivi({ job: r.jobId, relancer: () => ((arret.current = true), setEtat({ enCours: false, message: "" }), void caler(id)) });
    const rates = compteurRates();
    for (;;) {
      await new Promise((ok) => setTimeout(ok, 4000));
      if (arret.current) return setEtat({ enCours: false, message: "Calage arrêté." });
      const s: Awaited<ReturnType<typeof suivreCalage>> | null = await suivreCalage(projectId, id, r.jobId).catch(() => null);
      if (!s) {
        if (rates.rate()) return setEtat({ enCours: false, message: PAGE_PERIMEE, erreur: true });
        continue;
      }
      rates.ok();
      if ("erreur" in s) return setEtat({ enCours: false, message: s.erreur, erreur: true });
      if (s.etat === "terminee") {
        setResultat(s);
        break;
      }
    }
    // La découpe et le lip-sync utilisent ensuite ces durées réelles
    await decouper(id, false);
  }

  async function decouper(id = creation, seul = true) {
    if (!id || (seul && etat.enCours)) return;
    const creation = id;
    arret.current = false;
    let depuis: number | null = 0;
    let faits = 0;
    let sansVoix = 0;
    let recale = false;
    const avertissements = new Set<string>();
    setEtat({ enCours: true, message: "Envoi au serveur voix…" });
    const rates = compteurRates();
    while (depuis !== null && !arret.current) {
      const r: Awaited<ReturnType<typeof lancerDecoupage>> = await lancerDecoupage(projectId, creation, recaler, depuis).catch(() => ({
        erreur: PAGE_PERIMEE,
      }));
      if ("erreur" in r) return setEtat({ enCours: false, message: r.erreur, erreur: true });
      setSuivi({ job: r.jobId, relancer: () => ((arret.current = true), setEtat({ enCours: false, message: "" }), void decouper(creation)) });
      // Plans après la fin de la voix off : comptés une fois (au premier lot)
      if (depuis === 0) sansVoix += r.sansVoix;
      setEtat({ enCours: true, message: `Découpe des plans ${depuis + 1} à ${Math.min(r.total, depuis + 20)} sur ${r.total}…` });
      // Le serveur voix peut mettre une minute à démarrer ; ensuite chaque lot prend quelques secondes
      for (;;) {
        await new Promise((ok) => setTimeout(ok, 3000));
        if (arret.current) return setEtat({ enCours: false, message: "Découpe arrêtée." });
        const s: Awaited<ReturnType<typeof suivreDecoupage>> | null = await suivreDecoupage(projectId, creation, r.jobId).catch(() => null);
        if (!s) {
          if (rates.rate()) return setEtat({ enCours: false, message: PAGE_PERIMEE, erreur: true });
          continue;
        }
        rates.ok();
        if ("erreur" in s) return setEtat({ enCours: false, message: s.erreur, erreur: true });
        if (s.etat === "terminee") {
          faits += s.morceaux;
          sansVoix += s.ignores;
          recale ||= s.recale;
          if (s.avertissement) avertissements.add(s.avertissement);
          break;
        }
      }
      depuis = r.suivant;
    }
    setEtat({
      enCours: false,
      message: [
        `${faits} morceau${faits > 1 ? "x" : ""} de voix off prêt${faits > 1 ? "s" : ""}${recale ? " (coupures recalées sur les silences)" : ""}.`,
        sansVoix > 0
          ? `${sansVoix} plan${sansVoix > 1 ? "s" : ""} sans voix : ${sansVoix > 1 ? "ils tombent" : "il tombe"} après la fin de cette voix off (pas de lip-sync pour ${sansVoix > 1 ? "eux" : "lui"}).`
          : "",
        ...avertissements,
      ]
        .filter(Boolean)
        .join(" "),
    });
    router.refresh();
  }

  // La voix off audio est la seule source de minutage : dès qu'elle est importée ou choisie, les plans sont calés dessus
  // (une seule fois par voix ; « 🎧 Caler » relance). Déjà calés mais pas encore découpés (tableau tout juste importé) :
  // la découpe part toute seule.
  useEffect(() => {
    if (!creation || etat.enCours) return;
    if (creation !== calePour && !calages.current.has(creation)) void caler(creation);
    else if (auto && !lance.current && creation === calePour && nbDecoupes < nbPlans) {
      lance.current = true;
      void decouper();
    }
  }, [creation]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => {
      arret.current = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section id="voix-off" className="carte flex scroll-mt-24 flex-col gap-3">
      <div>
        <h2 className="text-lg font-bold">🎙 Voix off et lip-sync</h2>
        <p className="text-sm text-sourdine">
          Chaque plan reçoit son morceau de la voix off ; le moteur « Lip-sync » fait bouger la bouche exactement dessus. La vidéo
          sort muette : au montage, la voix off d&apos;origine est posée sur sa propre piste (volume, fondus, musique réglables
          sans rien regénérer).
        </p>
      </div>
      {/* Pas d'audio, seulement le script : la voix off est créée à partir du texte des plans, puis calée et découpée */}
      {voixScript.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-ligne p-3">
          <p className="text-sm font-semibold">📝 Pas de voix off audio ? Écrivez le texte, la voix le dit</p>
          <p className="text-xs text-sourdine">
            Écrivez ou collez ce que la personne doit dire : <strong>une ligne par plan</strong>, dans l&apos;ordre (ligne vide = plan
            muet). Le texte des plans est déjà mis ; ce que vous changez remplace la réplique du plan. La voix choisie dit le texte, puis
            les plans sont calés dessus et la voix est découpée : le lip-sync fait parler la personne avec ces mots.
          </p>
          <textarea
            className="champ min-h-40 font-mono text-sm"
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            disabled={etat.enCours}
            placeholder={"Ligne du plan 1\nLigne du plan 2\n…"}
            spellCheck
          />
          <p className={`text-xs ${nbLignes === nbPlans ? "text-sourdine" : "text-alerte"}`}>
            {nbLignes} ligne{nbLignes > 1 ? "s" : ""} pour {nbPlans} plan{nbPlans > 1 ? "s" : ""}
            {nbLignes === nbPlans ? " ✓" : " : il faut exactement une ligne par plan"}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-48 flex-1 flex-col gap-1">
              <span className="etiquette mb-0">Voix</span>
              <select className="champ" value={voixChoisie} onChange={(e) => setVoixChoisie(e.target.value)} disabled={etat.enCours}>
                {voixScript.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nom}
                    {v.commercial ? "" : " (usage non commercial)"}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={creations.length === 0 ? "bouton" : "bouton-discret"} disabled={etat.enCours || !voixChoisie || !texte.trim() || nbLignes !== nbPlans} onClick={() => void creerDepuisScript()}>
              🗣 Faire dire ce texte
            </button>
          </div>
          {!voixScript.find((v) => v.id === voixChoisie)?.commercial && (
            <p className="text-xs text-alerte">⚠ Cette voix est sous licence non commerciale : à éviter pour une publicité ou un film vendu.</p>
          )}
        </div>
      )}
      {/* Toujours visible : une voix off déjà finie (ElevenLabs, micro…) s'importe telle quelle et est choisie aussitôt */}
      <ImportVoixOff
        projectId={projectId}
        onImportee={(id) => {
          setCreation(id);
          router.refresh();
        }}
      />
      {creations.length === 0 && !creation ? (
        <p className="text-sm text-sourdine">
          {etat.message && <span className={etat.erreur ? "message-erreur block" : "block"}>{etat.message}</span>}
          {suivi && (
            <span className="my-2 block rounded-lg border border-ligne p-2">
              <FriseTravail jobId={suivi.job} onRelancer={suivi.relancer} />
            </span>
          )}
          Importez la voix off ci-dessus, créez-la depuis le script, ou dans le{" "}
          <a href={`/projets/${projectId}/voix`} className="lien">
            studio voix
          </a>
          .
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-48 flex-1 flex-col gap-1">
              <span className="etiquette mb-0">Voix off</span>
              <select className="champ" value={creation} onChange={(e) => setCreation(e.target.value)} disabled={etat.enCours}>
                {!creations.some((c) => c.id === creation) && <option value={creation}>Voix importée…</option>}
                {creations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nom || "Voix"}
                    {c.duree ? ` · ${c.duree.toFixed(1)} s` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="etiquette mb-0">Langue parlée</span>
              <select className="champ" value={langue} onChange={(e) => setLangue(e.target.value)} disabled={etat.enCours}>
                <option value="mg">Malgache</option>
                <option value="fr">Français</option>
                <option value="en">Anglais</option>
                <option value="">Détection automatique</option>
              </select>
            </label>
            {calePour !== creation && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={recaler} onChange={(e) => setRecaler(e.target.checked)} className="accent-[var(--accent)]" />
                Recaler sur les silences (sans calage)
              </label>
            )}
            {etat.enCours ? (
              <button type="button" className="bouton-discret" onClick={() => (arret.current = true)}>
                Arrêter
              </button>
            ) : (
              <>
                <button type="button" className="bouton" onClick={() => void caler(creation)}>
                  🎧 Caler les plans sur la voix off
                </button>
                <button type="button" className="bouton-discret" onClick={() => void decouper()}>
                  ✂ Découper la voix off
                </button>
              </>
            )}
          </div>
          <p className="text-xs text-sourdine">
            {nbDecoupes}/{nbPlans} plan{nbPlans > 1 ? "s" : ""} découpé{nbDecoupes > 1 ? "s" : ""} ·{" "}
            {nbMinutes > 0
              ? `minutage du tableau (debut / fin) pour ${nbMinutes} plan${nbMinutes > 1 ? "s" : ""}`
              : "pas de minutage dans le tableau : les durées des plans sont mises bout à bout"}
          </p>
          <p className="text-xs">
            {calePour === creation
              ? "🎧 Plans calés sur cette voix off : chaque plan dure exactement sa réplique prononcée (avec la pause qui suit), la durée du film est celle de l'audio."
              : "La voix off audio est la seule source de minutage : choisir ou importer une voix cale automatiquement les plans dessus (les durées du tableau ne sont que des estimations)."}
          </p>
          {revenir && (
            <form action={revenir.action} className="text-xs">
              <BoutonEnvoi
                className="lien"
                enCours="Retour au tableau…"
                confirmer={`Revenir au tableau d'avant le calage sur « ${revenir.nom} » (durées et prompts d'avant) ? Le minutage calé est retiré ; refaites ensuite le calage ou la découpe.`}
              >
                ↩ Revenir au tableau d&apos;avant le calage
              </BoutonEnvoi>
            </form>
          )}
          {resultat && suspects.length > 0 && (
            <p className="message-erreur" role="alert">
              ⚠ Calage douteux pour {suspects.length > 1 ? `les plans ${suspects.map((p) => p.numero).join(", ")}` : `le plan ${suspects[0].numero}`} :
              durée de plus de {DUREE_SUSPECTE_MAX} s ou de moins de {DUREE_SUSPECTE_MIN} s. Vérifiez leur texte de voix off avant le
              lip-sync (un plan trop long dépasse le temps permis et bloque les suivants).
            </p>
          )}
          {resultat && (
            <details className="rounded-lg border border-ligne p-3 text-sm" open>
              <summary className="cursor-pointer font-semibold">
                {resultat.resume.plans} plans calés sur {resultat.resume.duree.toFixed(1)} s de voix (estimés à {resultat.resume.estimee.toFixed(1)} s)
                {resultat.resume.scindes ? ` · ${resultat.resume.scindes} réplique(s) de plus de 5 s scindée(s)` : ""}
                {resultat.resume.nonTrouves ? ` · ${resultat.resume.nonTrouves} plan(s) non trouvé(s)` : " · 0 plan sans voix"}
                {resultat.resume.manquants ? ` · ${resultat.resume.manquants} mot(s) non trouvé(s)` : ""}
                {resultat.resume.aRefaire ? ` · ${resultat.resume.aRefaire} prompt(s) à refaire` : ""}
                {resultat.resume.estimes ? ` · ${resultat.resume.estimes} plan(s) au minutage estimé` : ""}
              </summary>
              {resultat.resume.estimes > 0 && (
                <p className="mt-2 text-xs">
                  ℹ La reconnaissance de la voix a mal compris {resultat.resume.estimes} plan(s) (fréquent en malgache) : au lieu de
                  durées absurdes, leur minutage est estimé d&apos;après le tableau, entre les plans bien reconnus. Écoutez un ou deux
                  morceaux avant de lancer tout le film.
                </p>
              )}
              <ol className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                {resultat.plans.map((p) => (
                  <li key={p.numero} className={p.statut === "non_trouve" || p.statut === "hors_voix" || estSuspect(p) ? "text-alerte" : ""}>
                    Plan {p.numero} : {p.avant ? `${p.avant.toFixed(1)} s → ` : "nouveau · "}
                    {p.apres.toFixed(2)} s{p.scinde ? " · scindé" : ""}
                    {p.aRefaire ? " · ✏ prompt à refaire" : ""}
                    {p.statut === "non_trouve" ? " · réplique non trouvée dans l'audio" : p.statut === "sans_parole" ? " · plan muet" : ""}
                    {p.estime ? " · minutage estimé" : ""}
                    {estSuspect(p) ? " · ⚠ durée douteuse" : ""}
                    {p.manquants.length ? ` · mots non trouvés : ${p.manquants.join(", ")}` : ""}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {avertissements.length > 0 && <p className="rounded-lg bg-alerte/10 px-3 py-2 text-sm text-alerte">⚠ {avertissements.join(" ")}</p>}
          {etat.message && <p className={etat.erreur ? "message-erreur" : etat.enCours ? "text-sm" : "message-ok"}>{etat.message}</p>}
          {suivi && (
            <div className="rounded-lg border border-ligne p-2">
              <FriseTravail jobId={suivi.job} onRelancer={suivi.relancer} />
            </div>
          )}
        </>
      )}
      {lipsync ? (
        nbDecoupes > 0 && (
          <form action={generer} className="flex flex-wrap items-center gap-3 border-t border-ligne pt-3">
            <input type="hidden" name="tous" value="1" />
            <input type="hidden" name="moteur" value="lipsync" />
            <BoutonEnvoi
              enCours="Envoi…"
              confirmer={`Générer en lip-sync les ${nbDecoupes} plan(s) qui ont leur voix off (sauf ceux déjà faits en lip-sync) ?`}
            >
              🗣 Générer toutes les scènes en lip-sync
            </BoutonEnvoi>
            <span className="text-xs text-sourdine">Les plans sans morceau de voix sont laissés de côté.</span>
          </form>
        )
      ) : null}
      {lipsync ? null : (
        <p className="text-xs text-sourdine">Le serveur lip-sync n&apos;est pas encore créé : le responsable le crée dans « Équipe ».</p>
      )}
    </section>
  );
}
