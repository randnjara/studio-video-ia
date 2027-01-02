"use client";

import { AudioLines, Clapperboard, Loader2, Megaphone, Music, PersonStanding, Plus, Sparkles, Swords, WandSparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTechnique } from "@/components/technique";
import { ViderFormulaire } from "@/components/vider-formulaire";
import { useBrouillon } from "@/lib/brouillon";
import { envoyerVoix, lireDureeVoix } from "@/lib/envoi-audio";
import { envoyerParMorceaux } from "@/lib/envoi-gros-fichier";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { ATELIERS, BESOINS, type Besoin, type Decision, type Demande, manque } from "@/lib/orchestre-types";
import { photoEntiere } from "@/lib/photo-entiere";
import { avecReprise } from "@/lib/renvoi-site";
import { Choix, Nombre } from "../action-combat/champs";
import { Depot } from "../animation-voix/depot";
import { creerProjetRapide } from "../rapide/actions";
import { analyserDemande, confierDemande } from "./actions";

const ICONES = { auto: WandSparkles, animation: PersonStanding, publicite: Megaphone, histoire: Clapperboard, action: Swords, dialogue: AudioLines, musique: Music } satisfies Record<Besoin, unknown>;
const PAUSE_MS = 4000;
const PATIENCE_MS = 180_000; // au-delà, le studio décide sans l'IA du PC
const attendre = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function formatDe(f: File): Promise<"16:9" | "9:16" | "1:1"> {
  const i = await createImageBitmap(f);
  const r = i.width / i.height;
  i.close();
  return r > 1.2 ? "16:9" : r < 0.83 ? "9:16" : "1:1";
}

export function NouvelleVideo({ depart }: { depart: Besoin }) {
  const router = useRouter();
  const technique = useTechnique();
  const [besoin, setBesoin] = useState<Besoin>(depart);
  const [texte, setTexte] = useState("");
  const [images, setImages] = useState<File[]>([]);
  const [voix, setVoix] = useState<File | null>(null);
  const [dureeVoix, setDureeVoix] = useState(0);
  const [musique, setMusique] = useState<File | null>(null);
  const [gestes, setGestes] = useState<File | null>(null);
  const [ecran, setEcran] = useState<File | null>(null);
  const [duree, setDuree] = useState("5");
  const [format, setFormat] = useState("auto");
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // Plusieurs scènes : la personne règle les secondes de chacune avant le lancement
  const [choix, setChoix] = useState<{ projet: string; demande: Partial<Demande>; decision: Decision } | null>(null);
  const brouillon = useBrouillon("nouvelle", {
    besoin: [besoin, setBesoin], texte: [texte, setTexte], images: [images, setImages], voix: [voix, setVoix], dureeVoix: [dureeVoix, setDureeVoix], musique: [musique, setMusique], gestes: [gestes, setGestes], ecran: [ecran, setEcran], duree: [duree, setDuree], format: [format, setFormat],
  });
  const raison = manque({ besoin, texte: texte.trim(), images, voix: voix ? "v" : undefined, musique: musique ? "m" : undefined, gestes: gestes ? "g" : undefined, ecran: ecran ? "e" : undefined })
    ?? (voix && !dureeVoix ? "Lecture de la voix…" : null) ?? (!voix && !(Number(duree) >= 1) ? "Choisissez la durée, 1 seconde au moins." : null);

  function choisirVoix(f: File | null) {
    setVoix(f);
    setDureeVoix(0);
    setErreur(null);
    if (f) lireDureeVoix(f).then(setDureeVoix, (x: Error) => setErreur(x.message));
  }

  async function lancer(projet: string, demande: Partial<Demande>, decision: Decision) {
    setEtape("Lancement…");
    const r = await avecReprise(() => confierDemande(projet, demande, decision));
    if ("erreur" in r) throw new Error(r.erreur);
    router.push(r.page);
  }

  async function creer() {
    if (raison || etape) return;
    setErreur(null);
    setChoix(null);
    try {
      setEtape("Envoi de vos fichiers…");
      const cadre = format !== "auto" ? (format as Demande["format"]) : images[0] ? await formatDe(images[0]) : "16:9";
      const projet = await creerProjetRapide(texte.trim().slice(0, 50) || "Nouvelle vidéo", cadre);
      if ("erreur" in projet) throw new Error(projet.erreur);
      const video = async (f: File) => {
        const chemin = `${projet.id}/mouvements/${crypto.randomUUID()}.${/\.(\w{2,4})$/.exec(f.name)?.[1]?.toLowerCase() ?? "mp4"}`;
        await envoyerParMorceaux(chemin, f, (p) => setEtape(`Envoi de la vidéo : ${p} %`));
        return chemin;
      };
      const demande: Partial<Demande> = { besoin, texte, duree: Number(duree), format: cadre, images: [] };
      for (const f of images) demande.images!.push(await envoyerPhoto(projet.id, f));
      if (voix) Object.assign(demande, { voix: await envoyerVoix(projet.id, voix), dureeVoix });
      if (musique) demande.musique = await envoyerVoix(projet.id, musique);
      if (gestes) demande.gestes = await video(gestes);
      if (ecran) demande.ecran = await video(ecran);
      setEtape("Le studio lit votre demande…");
      const debut = Date.now();
      let vue: string | undefined;
      let decision: Decision | null = null;
      while (!decision) {
        const suite: { vue?: string; secours?: boolean } = { vue, secours: Date.now() - debut > PATIENCE_MS };
        const r: Awaited<ReturnType<typeof analyserDemande>> = await avecReprise(() => analyserDemande(projet.id, demande, suite));
        if ("erreur" in r) throw new Error(r.erreur);
        if ("decision" in r) decision = r.decision;
        else {
          vue = r.vue;
          await attendre(PAUSE_MS);
        }
      }
      // Rien de la photo n'est coupé : les bords manquants sont remplis par un décor flou, comme dans « Animer une image »
      if (decision.atelier === "animation") demande.images![0] = await envoyerPhoto(projet.id, await photoEntiere(images[0], cadre));
      if (decision.scenes.length > 1) setChoix({ projet: projet.id, demande, decision });
      else return void (await lancer(projet.id, demande, decision));
    } catch (x) {
      setErreur(x instanceof Error ? x.message : "Erreur inattendue.");
    }
    setEtape(null);
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div role="radiogroup" aria-label="Que voulez-vous créer ?" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {(Object.keys(BESOINS) as Besoin[]).map((b) => {
          const Icone = ICONES[b];
          return (
            <button key={b} type="button" role="radio" aria-checked={besoin === b} onClick={() => setBesoin(b)} title={BESOINS[b].aide} className={`flex flex-col items-center gap-1 rounded-xl border-[1.5px] px-2 py-3 text-center text-sm font-semibold transition ${besoin === b ? "border-accent bg-accent/15" : "border-ligne hover:border-accent/60"}`}>
              <Icone className="size-6 text-accent" aria-hidden />
              {BESOINS[b].nom}
            </button>
          );
        })}
      </div>
      <div className="panneau flex flex-col gap-4 p-3 md:p-4">
        <label className="block">
          <span className="etiquette">Que voit-on dans la vidéo ?</span>
          <textarea rows={4} className="champ max-h-96 min-h-28 resize-y [field-sizing:content]" value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Ex. : Mitsiky ilay tovovavy, maka ny tavoahangy eo ambony latabatra, dia mampiseho azy amin'ny camera." />
        </label>
        <Images images={images} changer={setImages} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Depot genre="audio" titre="Voix de la personne (facultatif)" aide="MP3, WAV ou M4A" fichier={voix} choisir={choisirVoix} />
          <Depot genre="audio" titre={besoin === "musique" ? "Chanson" : "Musique (facultatif)"} aide="MP3, WAV ou M4A" fichier={musique} choisir={setMusique} />
          <Depot genre="video" titre="Gestes à recopier (facultatif)" aide="Vidéo d'une personne qui bouge" fichier={gestes} choisir={setGestes} />
          <Depot genre="video" titre="Ce que montre l'écran (facultatif)" aide="Vidéo d'une application ou d'un site" fichier={ecran} choisir={setEcran} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <Nombre titre="Durée (secondes)" inactif={Boolean(voix) || besoin === "musique"} valeur={voix && dureeVoix ? dureeVoix.toFixed(1) : duree} changer={setDuree} />
          <Choix titre="Format" valeur={format} changer={setFormat} options={[["auto", "Comme l'image"], ["9:16", "9:16 vertical"], ["16:9", "16:9 paysage"], ["1:1", "1:1 carré"]]} />
        </div>
        {choix ? (
          <section className="flex flex-col gap-2 rounded-xl border border-accent/60 bg-surface-2/40 p-3" aria-label="Scènes">
            <p className="font-semibold">Votre vidéo aura {choix.decision.scenes.length} scènes. Choisissez les secondes de chacune (1 à 10) :</p>
            <div className="flex flex-wrap gap-2">
              {choix.decision.scenes.map((s, k) => (
                <div key={k} className="w-24">
                  <Nombre titre={`Scène ${k + 1}`} valeur={String(s)} changer={(v) => setChoix({ ...choix, decision: { ...choix.decision, scenes: choix.decision.scenes.map((x, i) => (i === k ? (v as unknown as number) : x)) } })} />
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="bouton-creer" disabled={Boolean(etape)} onClick={() => lancer(choix.projet, choix.demande, choix.decision).catch((x: Error) => { setErreur(x.message); setEtape(null); })}>
                <Sparkles className="size-5" aria-hidden /> Lancer la création
              </button>
              <button type="button" className="bouton-discret" disabled={Boolean(etape)} onClick={() => setChoix({ ...choix, decision: { ...choix.decision, scenes: [...choix.decision.scenes, 5] } })}>
                <Plus className="size-4" aria-hidden /> Scène
              </button>
              <button type="button" className="bouton-discret" disabled={Boolean(etape) || choix.decision.scenes.length < 2} onClick={() => setChoix({ ...choix, decision: { ...choix.decision, scenes: choix.decision.scenes.slice(0, -1) } })}>
                Retirer une scène
              </button>
            </div>
          </section>
        ) : null}
        {technique && choix ? <p className="text-xs text-sourdine">Atelier : {ATELIERS[choix.decision.atelier].nom}, {choix.decision.raison}.</p> : null}
        {erreur ? <p className="message-erreur" role="alert">{erreur}</p> : null}
        <button type="button" className="bouton-creer w-full" disabled={Boolean(raison || etape)} onClick={creer}>
          {etape ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Sparkles className="size-5" aria-hidden />} {etape ?? (choix ? "Relire ma demande" : "Créer la vidéo")}
        </button>
        {raison && !etape ? <p className="-mt-2 text-center text-sm text-sourdine" role="status">{raison}</p> : null}
        <ViderFormulaire brouillon={brouillon} inactif={Boolean(etape)} />
      </div>
    </div>
  );
}

function Images({ images, changer }: { images: File[]; changer: (l: File[]) => void }) {
  const entree = useRef<HTMLInputElement>(null);
  const vues = useMemo(() => images.map((f) => URL.createObjectURL(f)), [images]);
  useEffect(() => () => vues.forEach((u) => URL.revokeObjectURL(u)), [vues]);
  const ajouter = (l: FileList | null) => changer([...images, ...[...(l ?? [])].filter((f) => f.type.startsWith("image/"))]);
  return (
    <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); ajouter(e.dataTransfer.files); }}>
      <span className="etiquette">Images (personnes, produits, lieux)</span>
      <div className="flex flex-wrap gap-3">
        {vues.map((u, i) => (
          <div key={u} className="relative h-28 w-28 overflow-hidden rounded-lg border border-accent/70 bg-black/30">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt={`Image ${i + 1}`} className="size-full object-contain" />
            <button type="button" className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white hover:bg-alerte" title="Retirer" aria-label={`Retirer l'image ${i + 1}`} onClick={() => changer(images.filter((_, k) => k !== i))}>
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
        <button type="button" className="flex h-28 w-28 flex-col items-center justify-center gap-1 rounded-lg border-[1.5px] border-dashed border-[#7a58e6] bg-surface-2/30 text-sm hover:border-accent" onClick={() => entree.current?.click()}>
          <Plus className="size-5" aria-hidden /> Ajouter
        </button>
      </div>
      <input ref={entree} type="file" hidden multiple accept="image/*" onChange={(e) => { ajouter(e.target.files); e.target.value = ""; }} />
    </div>
  );
}
