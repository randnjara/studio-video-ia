"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FriseTravail } from "@/components/frise-travail";
import { ImportVoixOff } from "../plans/import-voix-off";
import { creerVoixDuTexte, etatVoixDuScript, lancerTranscription, suivreTranscription } from "../plans/voix-off-actions";
import { PAGE_PERIMEE, compteurRates, duree, suivreVoix, type VoixScript } from "../plans/voix-off";
import { langueDuTexte } from "@/lib/langue-texte";
import { genreDePersonne, lireRepliques, locuteurs, texteDit } from "@/lib/repliques";

type Creation = { id: string; nom: string; duree: number | null };

// Nouveau projet sans tableau : la voix off audio est transcrite (Whisper) en répliques horodatées de 5 s au plus, avec le
// ton lu dans l'audio. La transcription entre dans la consigne de l'assistant : le tableau importé aura déjà le bon
// minutage, et l'intention et les gestes suivront l'émotion réelle de la voix. Whisper n'écrit aucun prompt.
export function TranscriptionAudio({
  projectId,
  creations,
  transcrite,
  voixScript = [],
  texteInitial = "",
  refs = [],
}: {
  projectId: string;
  creations: Creation[];
  transcrite: { nom: string; repliques: number } | null;
  // Pas d'audio : voix du catalogue (celles de la langue du texte d'abord) et texte du script de l'étape 1
  voixScript?: VoixScript[];
  texteInitial?: string;
  // Photos de référence (nom, description) : le genre de chaque personne qui parle en est tiré
  refs?: { nom: string; description?: string | null }[];
}) {
  const router = useRouter();
  const [creation, setCreation] = useState(creations[0]?.id ?? "");
  const [langue, setLangue] = useState<string>(langueDuTexte(texteDit(lireRepliques(texteInitial)) || texteInitial));
  // Deux façons de partir : la voix off déjà en audio, ou seulement le texte (dit par une voix du studio)
  const [source, setSource] = useState<"audio" | "texte">("audio");
  const [texte, setTexte] = useState(texteInitial);
  const [voixChoisie, setVoixChoisie] = useState(voixScript[0]?.id ?? "");
  // Dialogue (« Narrateur : … », « Rova : … ») : une voix par personne qui parle, proposée d'après le nom
  const [voixPersonnes, setVoixPersonnes] = useState<Record<string, string>>({});
  const personnes = locuteurs(lireRepliques(texte)).filter((l): l is string => Boolean(l));
  // Femme → voix de femme, homme → voix d'homme, dans la langue des répliques ; deux personnes du même genre ont deux
  // voix différentes
  const genres = Object.fromEntries(personnes.map((p) => [p, genreDePersonne(p, refs, texte)]));
  const voixProposee = (nom: string) => {
    const genre = genres[nom];
    const rang = personnes.filter((p) => genres[p] === genre).indexOf(nom);
    const langueOk = (v: VoixScript) => !langue || v.langue.slice(0, 2) === langue;
    const candidates = genre
      ? [voixScript.filter((v) => langueOk(v) && v.genre === genre), voixScript.filter((v) => v.genre === genre)].find((l) => l.length)
      : voixScript.filter(langueOk);
    const liste = candidates?.length ? candidates : voixScript;
    return liste[rang % liste.length]?.id ?? "";
  };
  const voixDe = (nom: string, _rang?: number) => voixPersonnes[nom] ?? voixProposee(nom);
  const [etat, setEtat] = useState<{ enCours: boolean; message: string; erreur?: boolean }>({ enCours: false, message: "" });
  const [job, setJob] = useState<string | null>(null);

  async function transcrire(id = creation) {
    if (!id || etat.enCours) return;
    setEtat({ enCours: true, message: "" });
    const r: Awaited<ReturnType<typeof lancerTranscription>> = await lancerTranscription(projectId, id, langue).catch(() => ({
      erreur: PAGE_PERIMEE,
    }));
    if ("erreur" in r) return setEtat({ enCours: false, message: r.erreur, erreur: true });
    setJob(r.jobId);
    const rates = compteurRates();
    for (;;) {
      await new Promise((ok) => setTimeout(ok, 4000));
      const s: Awaited<ReturnType<typeof suivreTranscription>> | null = await suivreTranscription(projectId, id, r.jobId).catch(() => null);
      if (!s) {
        if (rates.rate()) return setEtat({ enCours: false, message: PAGE_PERIMEE, erreur: true });
        continue;
      }
      rates.ok();
      if ("erreur" in s) return setEtat({ enCours: false, message: s.erreur ?? "Échec.", erreur: true });
      if (s.etat === "terminee") {
        setEtat({ enCours: false, message: `${s.repliques} répliques horodatées avec leur ton : elles sont dans la consigne ci-dessous.` });
        router.refresh();
        return;
      }
    }
  }

  // Texte seulement : la voix choisie le dit, puis la voix obtenue est transcrite comme une voix off importée
  async function direLeTexte() {
    if (!voixChoisie || !texte.trim() || etat.enCours) return;
    setEtat({ enCours: true, message: "🗣 La voix dit le texte (le serveur voix peut mettre une minute à démarrer)…" });
    const parPersonne = Object.fromEntries(personnes.map((p, i) => [p, voixDe(p, i)]));
    const r = await creerVoixDuTexte(projectId, voixChoisie, texte, 0.5, parPersonne).catch(() => ({ erreur: PAGE_PERIMEE, id: undefined }));
    if (r.erreur || !r.id) return setEtat({ enCours: false, message: r.erreur ?? "La voix n'a pas pu partir.", erreur: true });
    const id = r.id;
    const fini = await suivreVoix(
      () => etatVoixDuScript(projectId, id),
      (secondes, jobId) => {
        if (jobId) setJob(jobId);
        setEtat({ enCours: true, message: `🗣 La voix dit le texte… ${duree(secondes)} (le serveur voix met souvent 1 à 3 min)` });
      },
      () => false,
    );
    if (fini !== true) return setEtat({ enCours: false, message: fini, erreur: true });
    setEtat({ enCours: false, message: "" });
    setCreation(r.id);
    router.refresh();
    void transcrire(r.id);
  }

  const voixActuelle = voixScript.find((v) => v.id === voixChoisie);

  return (
    <section className="carte flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-bold">🎧 Préparer le tableau depuis la voix off</h2>
        <p className="text-sm text-sourdine">
          Vous avez déjà la voix off en audio (ElevenLabs, micro…) ? Elle devient la référence : Whisper la transcrit en répliques
          de 5 s au plus, coupées aux pauses et aux fins de phrases, avec le ton entendu (calme, joyeux, ému, rieur, interrogatif).
          La consigne de l&apos;assistant les reprend : le tableau importé aura déjà le bon minutage, et les intentions et gestes
          suivront l&apos;émotion réelle de la voix.
        </p>
      </div>
      {/* Deux choix : la voix off en audio, ou seulement le texte */}
      <div className="flex flex-wrap gap-2" role="tablist">
        {(
          [
            ["audio", "🎙 J'ai la voix off en audio"],
            ["texte", "📝 J'ai seulement le texte"],
          ] as const
        ).map(([cle, libelle]) => (
          <button
            key={cle}
            type="button"
            role="tab"
            aria-selected={source === cle}
            disabled={etat.enCours}
            onClick={() => setSource(cle)}
            className={`rounded-full px-3 py-1 text-sm font-semibold ${source === cle ? "bg-accent text-accent-texte" : "bg-surface-2 text-sourdine hover:text-encre"}`}
          >
            {libelle}
          </button>
        ))}
      </div>
      {source === "audio" ? (
        <ImportVoixOff
          projectId={projectId}
          onImportee={(id) => {
            setCreation(id);
            void transcrire(id);
          }}
        />
      ) : voixScript.length === 0 ? (
        <p className="text-sm text-sourdine">Aucune voix dans le catalogue : ajoutez-en une dans le studio voix.</p>
      ) : (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-ligne p-3">
          <p className="text-xs text-sourdine">
            Écrivez ou collez le texte que la personne doit dire (le script de l&apos;étape 1 est déjà mis). Plusieurs personnages ?
            Mettez leur nom en début de ligne, « Rova : Bonjour ! », et chacun aura sa voix. La voix choisie le dit, puis
            l&apos;audio obtenu est transcrit en répliques horodatées, exactement comme une voix off importée. Le lip-sync fera parler la
            personne avec ces mots.
          </p>
          <textarea
            className="champ min-h-40 text-sm"
            value={texte}
            onChange={(e) => {
              setTexte(e.target.value);
              setLangue(langueDuTexte(texteDit(lireRepliques(e.target.value)) || e.target.value));
            }}
            disabled={etat.enCours}
            placeholder="Le texte de la voix off…"
            spellCheck
          />
          {personnes.length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg bg-surface-2 p-2">
              <p className="text-xs text-sourdine">
                {personnes.length} personne{personnes.length > 1 ? "s" : ""} qui parle{personnes.length > 1 ? "nt" : ""} (le nom avant « : »
                n&apos;est jamais lu, ni les titres et minutages). Choisissez la voix de chacune :
              </p>
              {personnes.some((p) => !genres[p]) && (
                <p className="text-xs text-alerte">
                  Genre inconnu : écrivez « femme » ou « homme » dans la description de sa photo de référence (étape 1), ou
                  choisissez la voix vous-même.
                </p>
              )}
              {personnes.map((nom, i) => (
                <label key={nom} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-32 font-semibold">
                    {nom}
                    <span className="ml-1 text-xs font-normal text-sourdine">
                      {genres[nom] === "femme" ? "· femme" : genres[nom] === "homme" ? "· homme" : "· genre inconnu"}
                    </span>
                  </span>
                  <select
                    className="champ min-w-48 flex-1"
                    value={voixDe(nom, i)}
                    onChange={(e) => setVoixPersonnes((v) => ({ ...v, [nom]: e.target.value }))}
                    disabled={etat.enCours}
                  >
                    {voixScript.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.nom}
                        {v.genre === "femme" ? " · femme" : v.genre === "homme" ? " · homme" : ""}
                        {v.commercial ? "" : " (usage non commercial)"}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-48 flex-1 flex-col gap-1">
              <span className="etiquette mb-0">{personnes.length > 0 ? "Voix du texte sans nom" : "Voix"}</span>
              <select className="champ" value={voixChoisie} onChange={(e) => setVoixChoisie(e.target.value)} disabled={etat.enCours}>
                {voixScript.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nom}
                    {v.commercial ? "" : " (usage non commercial)"}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="bouton" disabled={etat.enCours || !texte.trim() || !voixChoisie} onClick={() => void direLeTexte()}>
              🗣 Faire dire ce texte et préparer le tableau
            </button>
          </div>
          {voixActuelle && !voixActuelle.commercial && (
            <p className="text-xs text-alerte">⚠ Cette voix est sous licence non commerciale : à éviter pour une publicité ou un film vendu.</p>
          )}
        </div>
      )}
      {creations.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-48 flex-1 flex-col gap-1">
            <span className="etiquette mb-0">Voix off</span>
            <select className="champ" value={creation} onChange={(e) => setCreation(e.target.value)} disabled={etat.enCours}>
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
          <button type="button" className="bouton" disabled={etat.enCours} onClick={() => void transcrire()}>
            Préparer le tableau depuis l&apos;audio
          </button>
        </div>
      )}
      {transcrite && !etat.message && (
        <p className="message-ok">
          Transcription de « {transcrite.nom || "la voix off"} » prête ({transcrite.repliques} répliques) : elle est dans la consigne.
        </p>
      )}
      {etat.message && <p className={etat.erreur ? "message-erreur" : etat.enCours ? "text-sm" : "message-ok"}>{etat.message}</p>}
      {job && (
        <div className="rounded-lg border border-ligne p-2">
          <FriseTravail jobId={job} />
        </div>
      )}
    </section>
  );
}
