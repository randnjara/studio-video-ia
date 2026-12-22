"use client";

import { Check, ChevronDown, ChevronLeft, ChevronRight, Download, ImagePlus, Mic, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Roue } from "@/components/bouton-envoi";
import { decoderVoix, deposer, morceauWav, photoSerree } from "@/lib/decoupe-audio";
import { AUDIO_MAX_MO, envoyerVoix, lireDureeVoix } from "@/lib/envoi-audio";
import { envoyerPhoto } from "@/lib/envoi-photo";
import * as I from "@/lib/interview";
import type { Interview } from "@/lib/interview";
import { ROLES, TYPES } from "@/lib/interview-types";
import { enregistrerVoixImportee } from "../../projets/[id]/plans/voix-off-actions";
import { type Avancement, analyser, arreterInterview, ecouterVoix, ecrireScript, preparer, produire, realiser, sauverInterview, suivre, suivreEcoute, trouverVisage } from "../actions";
import { EtapePersonnes, EtapeDecor, EtapeProduction, EtapeMontage, EtapePrompts, EtapeRealisation, EtapeScript, EtapeSequences, EtapeStoryboard, EtapeSujet, EtapeType } from "./etapes";

export type VoixStudio = { id: string; nom: string; langue: string; genre: string };
const attendre = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export function Atelier({ id, titre: titreDepart, depart, voix, liens: liensDepart, avancementDepart }: { id: string; titre: string; depart: Interview; voix: VoixStudio[]; liens: Record<string, string>; avancementDepart: Avancement }) {
  const [i, setI] = useState(depart);
  const [titre, setTitre] = useState(titreDepart);
  const [liens, setLiens] = useState(liensDepart);
  const [av, setAv] = useState(avancementDepart);
  const [travail, setTravail] = useState<string | null>(null);
  const [erreur, setErreur] = useState("");
  const [note, setNote] = useState("");
  // Les onze étapes restent cachées : photos, voix off et un bouton suffisent
  const [avance, setAvance] = useState(false);
  const [garde, setGarde] = useState<"ok" | "attente" | "echec">("ok");
  const etat = useRef(depart);
  const nom = useRef(titreDepart);
  const occupe = useRef(false);
  const minuterie = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Enregistrement : une seconde après la dernière frappe
  const enregistrer = useCallback(async () => {
    clearTimeout(minuterie.current);
    minuterie.current = undefined;
    const r = await sauverInterview(id, etat.current, nom.current).catch(() => ({ erreur: "réseau" }));
    setGarde("erreur" in r ? "echec" : "ok");
    return !("erreur" in r);
  }, [id]);
  const poser = useCallback(
    (e: Interview) => {
      etat.current = e;
      setI(e);
      setGarde("attente");
      clearTimeout(minuterie.current);
      minuterie.current = setTimeout(() => void enregistrer(), 1000);
    },
    [enregistrer],
  );
  const changer = useCallback((f: (x: Interview) => Interview) => poser(f(etat.current)), [poser]);
  useEffect(() => {
    const partir = (e: BeforeUnloadEvent) => {
      if (minuterie.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", partir);
    return () => {
      window.removeEventListener("beforeunload", partir);
      if (minuterie.current) void enregistrer();
    };
  }, [enregistrer]);

  // Avancement des images et des vidéos : le PC avance seul, même page fermée ; ici on regarde seulement
  const actif = Object.values(av.images).some((x) => x.etat === "en_cours") || Object.values(av.videos).some((x) => x.etat === "en_cours");
  useEffect(() => {
    if (!actif) return;
    const t = setInterval(() => {
      if (!document.hidden) void suivre(id).then(setAv).catch(() => undefined);
    }, 12_000);
    return () => clearInterval(t);
  }, [actif, id]);

  // Une seule tâche de l'IA à la fois ; ses messages restent à l'écran
  const faire = useCallback(async (quoi: string, f: () => Promise<void>) => {
    if (occupe.current) return;
    occupe.current = true;
    setErreur("");
    setNote("");
    setTravail(quoi);
    try {
      await f();
    } catch (e) {
      changer((x) => ({ ...x, enRoute: false }));
      setErreur(e instanceof Error && e.message ? e.message : "Le travail s'est arrêté. Relancez-le.");
    } finally {
      occupe.current = false;
      setTravail(null);
    }
  }, [changer]);
  const ou = <T,>(r: T | { erreur: string }): T => {
    if (r && typeof r === "object" && "erreur" in r && r.erreur) throw new Error(r.erreur);
    return r as T;
  };

  // ---------- Les étapes de la chaîne ----------
  const obtenirScript = async () => {
    const e = etat.current;
    if (e.source === "texte") {
      setTravail("L'IA écrit le script…");
      poser(ou(await ecrireScript(id, e)).etat);
      return;
    }
    if (!e.audio) throw new Error("Ajoutez la voix off.");
    setTravail("Écoute de la voix off…");
    const { jobId } = ou(await ecouterVoix(id, e.audio.creationId, e.langue));
    for (let k = 0; k < 400; k++) {
      await attendre(3000);
      const r = ou(await suivreEcoute(id, e.audio.creationId, jobId, e.personnes[0].id));
      if ("script" in r && r.script)
        return changer((x) => {
          const entendu = { ...x, script: r.script, sequences: [] };
          return x.texteVoix.trim() ? { ...entendu, script: I.poserTexte(entendu, x.texteVoix) } : entendu;
        });
    }
    throw new Error("L'écoute de la voix off est trop longue. Relancez-la.");
  };
  const resserrer = async () => {
    for (const p of etat.current.personnes) {
      if (!etat.current.decorPhoto || !I.visible(p) || !p.photo || p.serre) continue;
      setTravail(`Deuxième cadrage pour ${p.nom}…`);
      // Sans ce deuxième cadrage, l'interview se fait simplement sur la photo entière
      try {
        const { boite } = await trouverVisage(id, p.photo, p.cote);
        const url = liensRef.current[p.photo];
        const image = boite && url ? await photoSerree(url, boite, etat.current.format) : null;
        if (!image) continue;
        const chemin = await deposer(`${id}/photos/serre-${crypto.randomUUID()}.jpg`, image);
        ajouterLien(chemin, URL.createObjectURL(image));
        changer((x) => ({ ...x, personnes: x.personnes.map((q) => (q.id === p.id && q.photo === p.photo ? { ...q, serre: chemin } : q)) }));
      } catch {
        continue;
      }
    }
  };
  const comprendre = async () => {
    setTravail("L'IA regarde les photos et prépare le tournage…");
    const r = ou(await analyser(id, etat.current));
    poser(r.etat);
    if (!r.ia) setNote("L'IA du PC n'a pas répondu : les réglages professionnels de ce type sont utilisés, et toute la voix est donnée à la première personne. Vérifiez qui parle.");
  };
  const mettreEnScene = async (tout = false) => {
    const total = etat.current.sequences.length;
    const reste = etat.current.sequences.flatMap((s, k) => (tout || !(s.gestes || s.image) ? [k] : []));
    let secours = 0;
    for (let k = 0; k < reste.length; k += I.LOT) {
      const lot = reste.slice(k, k + I.LOT);
      setTravail(`Mise en scène : séquences ${lot[0] + 1} à ${lot.at(-1)! + 1} sur ${total}…`);
      const r = ou(await realiser(id, etat.current, lot));
      poser(r.etat);
      if (!r.ia) secours++;
    }
    if (secours) setNote("L'IA n'a pas répondu pour certaines séquences : elles ont une mise en scène simple, que vous pouvez refaire une par une.");
  };
  const decoupage = async () => {
    changer((x) => ({ ...x, sequences: I.decouper(x) }));
    if (!etat.current.sequences.length) throw new Error("Le script est vide.");
    await mettreEnScene();
  };
  const couperVoix = async () => {
    const e = etat.current;
    if (e.source !== "audio" || !e.audio) return;
    const manquants = e.sequences.filter((s) => s.debut !== undefined && (!s.son || s.son.debut !== s.debut || s.son.fin !== s.fin));
    if (!manquants.length) return;
    setTravail("Découpage de la voix off…");
    const son = await decoderVoix(liensRef.current[e.audio.chemin] ?? "");
    for (const s of manquants) {
      const chemin = await deposer(`${id}/voix/seq-${crypto.randomUUID()}.wav`, morceauWav(son, s.debut!, s.fin!));
      changer((x) => ({ ...x, sequences: x.sequences.map((q) => (q.id === s.id ? { ...q, son: { chemin, debut: s.debut!, fin: s.fin! } } : q)) }));
    }
  };
  const preparerTout = async () => {
    const manque = I.manques(etat.current);
    if (manque.length) throw new Error(manque.join(" "));
    await couperVoix();
    setTravail("Préparation des images…");
    let r = ou(await preparer(id, etat.current));
    if ("aPerdre" in r) {
      if (!window.confirm(`${r.aPerdre} vidéo(s) de séquences retirées seront supprimées. Continuer ?`)) throw new Error("Rien n'a été supprimé ni lancé.");
      r = ou(await preparer(id, etat.current, true));
    }
    if ("etat" in r) poser(r.etat);
    setAv(await suivre(id));
  };
  const filmer = async () => {
    await preparerTout();
    const liste = etat.current.sequences;
    for (const [k, s] of liste.entries()) {
      setTravail(`Envoi des vidéos au PC : ${k + 1} sur ${liste.length}…`);
      ou(await produire(id, s.id));
    }
    changer((x) => ({ ...x, enRoute: false, etape: 10 }));
    await enregistrer();
    setAv(await suivre(id));
    setNote(`Tout est parti : environ ${duree(I.minutesDeCalcul(liste))} de calcul. Vous pouvez fermer la page, le PC continue et assemble le film à la fin.`);
  };

  const toutGenerer = (confirme = false) =>
    faire("Préparation…", async () => {
      changer((x) => ({ ...x, enRoute: true }));
      if (!etat.current.sequences.length) {
        const neuf = !etat.current.script.length;
        if (neuf) await obtenirScript();
        if (neuf || !confirme) {
          await comprendre();
          if (etat.current.verifier) {
            changer((x) => ({ ...x, enRoute: false, etape: 5 }));
            return;
          }
        }
      }
      await resserrer();
      if (!etat.current.sequences.length) await decoupage();
      else await mettreEnScene();
      await filmer();
    });
  // Page fermée pendant la préparation : elle reprend là où elle en était
  const reprise = useRef(false);
  const generer = useRef(toutGenerer);
  useEffect(() => {
    // Seulement à l'ouverture : la page se rafraîchit pendant le travail et relancerait la chaîne une deuxième fois
    if (reprise.current) return;
    reprise.current = true;
    if (depart.enRoute) void generer.current(depart.sequences.length > 0);
  }, [depart]);

  // ---------- Fichiers ----------
  const liensRef = useRef(liens);
  const ajouterLien = (chemin: string, url: string) => {
    liensRef.current = { ...liensRef.current, [chemin]: url };
    setLiens(liensRef.current);
  };
  const deposerPhoto = (f: File | undefined, ranger: (x: Interview, chemin: string) => Interview) =>
    f &&
    faire("Envoi de la photo…", async () => {
      const chemin = await envoyerPhoto(id, f);
      ajouterLien(chemin, URL.createObjectURL(f));
      changer((x) => ranger(x, chemin));
    });
  const photoPersonne = (qui: string, f?: File) =>
    deposerPhoto(f, (x, chemin) => ({ ...x, personnes: x.personnes.map((p) => (p.id === qui ? { ...p, photo: chemin, serre: "", apparence: "", cote: "" } : p)) }));
  const deposerVoix = (f?: File) =>
    f &&
    faire("Envoi de la voix off…", async () => {
      const d = await lireDureeVoix(f);
      const chemin = await envoyerVoix(id, f);
      const r = ou(await enregistrerVoixImportee(id, { chemin, nom: f.name, duree: d })) as { id: string };
      ajouterLien(chemin, URL.createObjectURL(f));
      changer((x) => ({ ...x, source: "audio", audio: { chemin, nom: f.name.slice(0, 160), duree: d, creationId: r.id }, script: [], sequences: [] }));
    });

  const d = TYPES[i.type];
  const visibles = I.visibles(i);
  const pretes = i.sequences.filter((s) => av.videos[s.id]?.etat === "terminee").length;
  const ratees = i.sequences.flatMap((s, k) => (av.videos[s.id]?.etat === "echouee" ? [{ id: s.id, rang: k + 1, erreur: av.videos[s.id]?.erreur }] : []));
  const lances = i.sequences.some((s) => av.videos[s.id]) || Object.keys(av.images).length > 0;
  const toutLance = i.sequences.length > 0 && i.sequences.every((s) => ["terminee", "en_cours"].includes(av.videos[s.id]?.etat ?? ""));
  const aVerifier = !avance && i.verifier && i.script.length > 0 && !i.sequences.length && !travail;
  const complet = visibles.every((p) => p.photo) && (i.source === "audio" ? i.audio : i.sujet || i.script.length);
  const aller = (etape: number) => changer((x) => ({ ...x, etape }));
  const outils = { id, i, changer, liens, av, voix, travail: travail !== null, faire, setAv, setErreur, photoPersonne, deposerPhoto, obtenirScript, comprendre, decoupage, mettreEnScene, preparerTout, filmer, enregistrer, poser };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/interview" className="bouton-discret px-3!" aria-label="Retour aux interviews"><ChevronLeft aria-hidden className="size-5" /></Link>
        <div className="min-w-0 flex-1">
          <input
            aria-label="Nom de l'interview" value={titre} maxLength={80}
            onChange={(e) => { setTitre(e.target.value); nom.current = e.target.value; poser(etat.current); }}
            className="w-full truncate bg-transparent text-2xl font-bold outline-none"
          />
          <p className="text-sm text-sourdine">{d.libelle}</p>
        </div>
        <span role="status" className={`text-sm ${garde === "echec" ? "text-alerte" : "text-sourdine"}`}>
          {garde === "ok" ? "Enregistré" : garde === "attente" ? "Enregistrement…" : "Non enregistré : vérifiez la connexion"}
        </span>
      </header>

      <section className="carte flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Photos et voix off</h2>
          <div className="flex rounded-lg border border-ligne p-1 text-sm">
            {(["audio", "texte"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={i.source === s} disabled={travail !== null} onClick={() => i.source !== s && changer((x) => ({ ...x, source: s, script: [], sequences: [] }))} className={`rounded-md px-3 py-1 ${i.source === s ? "bg-accent text-accent-texte" : "text-sourdine"}`}>
                {s === "audio" ? "Ma voix off" : "Sans voix off"}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {visibles.map((p) => (
            <label key={p.id} className="group relative flex h-44 cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-dashed border-ligne bg-surface-2/40 text-center text-sm hover:border-accent">
              {liens[p.photo] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={liens[p.photo]} alt={`Photo de ${p.nom}`} className="absolute inset-0 size-full object-contain" />
              ) : (
                <ImagePlus aria-hidden className="size-7 text-accent" />
              )}
              <span className={liens[p.photo] ? "absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 text-white" : ""}>
                {liens[p.photo] ? p.nom : <>Photo : <b>{p.nom}</b><br /><span className="text-sourdine">{ROLES[p.role].fr}</span></>}
              </span>
              <input type="file" accept="image/*" className="sr-only" disabled={travail !== null} onChange={(e) => void photoPersonne(p.id, e.target.files?.[0])} />
            </label>
          ))}
          {i.source === "audio" ? (
            <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ligne bg-surface-2/40 p-3 text-center text-sm">
              <Mic aria-hidden className="size-7 text-accent" />
              {i.audio ? (
                <>
                  <span className="w-full truncate font-semibold">{i.audio.nom}</span>
                  <audio controls src={liens[i.audio.chemin]} className="h-8 w-full" />
                </>
              ) : <span>Voix off (MP3, WAV, M4A)<br /><span className="text-sourdine">{AUDIO_MAX_MO} Mo au plus</span></span>}
              <label className="lien cursor-pointer">
                {i.audio ? "Changer" : "Choisir le fichier"}
                <input type="file" accept="audio/*" className="sr-only" disabled={travail !== null} onChange={(e) => void deposerVoix(e.target.files?.[0])} />
              </label>
            </div>
          ) : (
            <textarea aria-label="Sujet de l'interview" className="champ h-44 sm:col-span-2" placeholder="De quoi parle l'interview ? L'IA écrit le script, et les voix du studio le disent." value={i.sujet} onChange={(e) => changer((x) => ({ ...x, sujet: e.target.value }))} />
          )}
        </div>
        {i.source === "audio" && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Texte de la voix off (conseillé en malgache)</summary>
            <p className="mt-1 text-sm text-sourdine">Le PC comprend mal le malgache parlé. Avec le vrai texte, les gestes et les images suivent le sens des mots.{i.personnes.length > 1 && ` À plusieurs, commencez chaque prise de parole par le nom : « ${i.personnes[0].nom} : … ».`}</p>
            <textarea aria-label="Texte de la voix off" className="champ mt-2" rows={4} value={i.texteVoix} placeholder={i.personnes.length > 1 ? i.personnes.map((p) => `${p.nom} : …`).join("\n") : "Collez ici le texte lu dans la voix off"} onChange={(e) => changer((x) => ({ ...x, texteVoix: e.target.value }))} />
            {i.script.length > 0 && i.texteVoix.trim() && <button type="button" className="bouton-discret mt-2" disabled={travail !== null} onClick={() => { changer((x) => ({ ...x, script: I.poserTexte(x, x.texteVoix), etape: 5 })); setAvance(true); }}>Poser ce texte sur la voix</button>}
          </details>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="degrade inline-flex items-center gap-2 rounded-xl px-5 py-3 font-semibold disabled:opacity-50" disabled={travail !== null || !complet || toutLance} onClick={() => void toutGenerer(i.script.length > 0)}>
            {travail ? <Roue /> : <Sparkles aria-hidden className="size-5" />} {toutLance ? (actif ? "Le PC travaille" : "Terminé") : i.script.length ? "Continuer" : "Tout générer"}
          </button>
          {actif && !travail && (
            <button type="button" className="bouton-danger" onClick={() => window.confirm("Arrêter les images et vidéos en cours ?") && void faire("Arrêt…", async () => { await arreterInterview(id); setAv(await suivre(id)); })}>Arrêter</button>
          )}
          <span role="status" aria-live="polite" className="text-sm text-sourdine">
            {travail ?? (i.sequences.length && (pretes || actif) ? `${pretes} vidéo(s) prêtes sur ${i.sequences.length}` : complet ? "" : "Ajoutez les photos et la voix off pour commencer.")}
          </span>
        </div>
        {erreur && <p role="alert" className="message-erreur flex items-start justify-between gap-3">{erreur}<button type="button" aria-label="Fermer" onClick={() => setErreur("")}><X className="size-4" /></button></p>}
        {note && <p className="message-ok">{note}</p>}
      </section>

      {aVerifier && (
        <section className="carte flex flex-col gap-5" aria-label="Qui parle ?">
          <p className="font-semibold">Vérifiez qui parle, puis cliquez sur « Continuer ».</p>
          <EtapeScript {...outils} />
        </section>
      )}

      {lances && i.sequences.length > 0 && (
        <section className="carte flex flex-col gap-4" aria-label="Votre vidéo">
          <h2 className="text-lg font-semibold">Votre vidéo</h2>
          {av.film ? (
            <>
              <video controls src={av.film} className="max-h-[70vh] w-full rounded-xl bg-black" />
              <a href={av.film} download="interview.mp4" className="bouton self-start"><Download aria-hidden className="size-4" /> Télécharger</a>
            </>
          ) : (
            <>
              <div role="progressbar" aria-label="Vidéos prêtes" aria-valuenow={pretes} aria-valuemin={0} aria-valuemax={i.sequences.length} className="h-2 overflow-hidden rounded-full bg-surface-2">
                <div className="degrade h-full" style={{ width: `${(100 * pretes) / i.sequences.length}%` }} />
              </div>
              <p className="text-sm text-sourdine">{pretes} sur {i.sequences.length} prêtes. Le film s&apos;assemble tout seul à la fin ; vous pouvez fermer la page.</p>
            </>
          )}
          {ratees.map((x) => <p key={x.id} className="message-erreur">Séquence {x.rang} : {x.erreur || "la vidéo a échoué."} Cliquez sur « Continuer » pour la relancer.</p>)}
        </section>
      )}

      <button type="button" className="bouton-discret self-start" aria-expanded={avance} onClick={() => setAvance(!avance)}>
        <ChevronDown aria-hidden className={`size-4 ${avance ? "rotate-180" : ""}`} /> Réglages avancés
      </button>

      {avance && (
      <>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={!i.decorPhoto} disabled={travail !== null} onChange={(e) => changer((x) => ({ ...x, decorPhoto: !e.target.checked, sequences: [] }))} /> Créer un nouveau décor (sinon le décor de la photo est gardé)</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={i.verifier} onChange={(e) => changer((x) => ({ ...x, verifier: e.target.checked }))} /> Me laisser vérifier qui parle avant de filmer</label>
        </div>
      <nav aria-label="Étapes" className="flex gap-1 overflow-x-auto pb-1">
        {I.ETAPES.map((t, k) => {
          const fait = [true, Boolean(i.sujet), visibles.every((p) => p.photo), true, i.script.length > 0, i.sequences.length > 0, i.sequences.length > 0, i.sequences.length > 0, i.sequences.length > 0, i.sequences.length > 0 && pretes === i.sequences.length, Boolean(av.film)][k];
          return (
            <button key={t} type="button" aria-current={i.etape === k + 1 ? "step" : undefined} onClick={() => aller(k + 1)} className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${i.etape === k + 1 ? "bg-accent text-accent-texte" : "bg-surface-2/60 text-encre/80 hover:text-encre"}`}>
              {fait && i.etape !== k + 1 ? <Check aria-hidden className="size-3.5 text-succes" /> : <span className="text-xs opacity-70">{k + 1}</span>} {t}
            </button>
          );
        })}
      </nav>

      <section className="carte flex flex-col gap-5" aria-label={I.ETAPES[i.etape - 1]}>
        {i.etape === 1 && <EtapeType {...outils} />}
        {i.etape === 2 && <EtapeSujet {...outils} />}
        {i.etape === 3 && <EtapePersonnes {...outils} />}
        {i.etape === 4 && <EtapeDecor {...outils} />}
        {i.etape === 5 && <EtapeScript {...outils} />}
        {i.etape === 6 && <EtapeRealisation {...outils} />}
        {i.etape === 7 && <EtapeStoryboard {...outils} />}
        {i.etape === 8 && <EtapeSequences {...outils} />}
        {i.etape === 9 && <EtapePrompts {...outils} />}
        {i.etape === 10 && <EtapeProduction {...outils} />}
        {i.etape === 11 && <EtapeMontage {...outils} />}
        <div className="flex justify-between border-t border-ligne pt-4">
          <button type="button" className="bouton-discret" disabled={i.etape === 1} onClick={() => aller(i.etape - 1)}><ChevronLeft aria-hidden className="size-4" /> Précédent</button>
          <button type="button" className="bouton-discret" disabled={i.etape === I.ETAPES.length} onClick={() => aller(i.etape + 1)}>Suivant <ChevronRight aria-hidden className="size-4" /></button>
        </div>
      </section>
      </>
      )}
    </div>
  );
}

export const duree = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`);
