"use client";

import { Loader2, Plus, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ViderFormulaire } from "@/components/vider-formulaire";
import { useBrouillon } from "@/lib/brouillon";
import { DECORS, MELANGES, PREFIXE_CLIP, QUALITES, RYTHMES, type ReglagesClip, lireReglagesClip, minutesDeCalcul } from "@/lib/clip-types";
import { envoyerVoix, lireDureeVoix } from "@/lib/envoi-audio";
import { dureeVideo, envoyerParMorceaux } from "@/lib/envoi-gros-fichier";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { avecReprise } from "@/lib/renvoi-site";
import { Choix, Nombre } from "../action-combat/champs";
import { Depot } from "../animation-voix/depot";
import { horloge } from "../animation-voix/onde";
import { creerProjetRapide } from "../rapide/actions";
import { lancerClip } from "./actions";

const options = (l: Record<string, string>) => Object.entries(l);
const heures = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(Math.round((m % 60) / 5) * 5).padStart(2, "0")}`.replace("h 60", "h 55"));

export function FormulaireClip() {
  const router = useRouter();
  const [chanson, setChanson] = useState<File | null>(null);
  const [longueur, setLongueur] = useState(0);
  const [debut, setDebut] = useState("");
  const [fin, setFin] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [gestes, setGestes] = useState<File | null>(null);
  const [demande, setDemande] = useState("");
  const [paroles, setParoles] = useState("");
  const [r, setR] = useState<Pick<ReglagesClip, "melange" | "rythme" | "decors" | "qualite" | "danse" | "format">>({ melange: "equilibre", rythme: "normal", decors: "varies", qualite: "haute", danse: true, format: "16:9" });
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const brouillon = useBrouillon("clip-musical", { chanson: [chanson, setChanson], longueur: [longueur, setLongueur], debut: [debut, setDebut], fin: [fin, setFin], photos: [photos, setPhotos], gestes: [gestes, setGestes], demande: [demande, setDemande], paroles: [paroles, setParoles], r: [r, setR] });
  const change = (p: Partial<typeof r>) => setR((x) => ({ ...x, ...p }));

  function choisirChanson(f: File | null) {
    setChanson(f);
    setLongueur(0);
    setErreur(null);
    if (f) lireDureeVoix(f).then(setLongueur, (x) => setErreur(x.message));
  }
  const reglages = { ...r, demande, paroles, debut, fin };
  // Mêmes règles que le serveur, avec des chemins provisoires : ce qui ne va pas est dit avant l'envoi
  const essai = lireReglagesClip({ ...reglages, chanson: chanson ? "x/voix/0" : undefined, photos: photos.map((_, i) => `x/photos/${i}`), gestes: gestes ? "x/mouvements/0" : undefined }, "x");
  const manque = typeof essai === "string" ? essai : longueur && essai.debut > longueur - 2 ? "Le début de l'extrait est après la fin de la chanson." : null;
  const duree = typeof essai === "string" || !longueur ? 0 : Math.max(0, Math.min(essai.fin ?? longueur, longueur) - essai.debut);

  async function creer() {
    if (manque || etape || !chanson) return;
    setErreur(null);
    try {
      setEtape("Création…");
      const projet = await creerProjetRapide(`${PREFIXE_CLIP}${chanson.name.replace(/\.[^.]+$/, "")}`, r.format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      let danse: string | undefined;
      if (gestes) {
        danse = `${projet.id}/mouvements/${crypto.randomUUID()}.${(gestes.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4"}`;
        await envoyerParMorceaux(danse, gestes, (p) => setEtape(`Envoi de la vidéo de danse : ${p} %`));
      }
      setEtape("Envoi de la chanson et des photos…");
      const fichiers = {
        chanson: await envoyerVoix(projet.id, chanson), photos: await Promise.all(photos.map((f) => envoyerPhoto(projet.id, f))),
        gestes: danse, dureeGestes: gestes ? await dureeVideo(gestes) : undefined,
      };
      setEtape("Lancement…");
      const x = await avecReprise(() => lancerClip(projet.id, { ...reglages, ...fichiers }));
      if ("erreur" in x) throw new Error(x.erreur);
      router.refresh();
    } catch (x) {
      setErreur(x instanceof Error ? x.message : "Erreur inattendue.");
    }
    setEtape(null);
  }

  return (
    <div className="panneau grid gap-5 p-3 md:p-4 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <Depot genre="audio" titre="Chanson" aide="MP3, WAV ou M4A" fichier={chanson} choisir={choisirChanson} />
        <div className="grid grid-cols-2 gap-3">
          <Nombre titre="Début de l'extrait (s)" vide="0" valeur={debut} changer={setDebut} />
          <Nombre titre="Fin de l'extrait (s)" vide={longueur ? `${longueur.toFixed(0)} (toute la chanson)` : "toute la chanson"} valeur={fin} changer={setFin} />
        </div>
        <Photos photos={photos} changer={setPhotos} />
        <Depot genre="video" titre="Vidéo de danse à recopier (facultatif)" aide="Une personne bien visible, en entier" fichier={gestes} choisir={setGestes} />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <label className="block">
          <span className="etiquette">Histoire, lieux, ambiance (facultatif)</span>
          <textarea rows={3} className="champ resize-y text-sm" placeholder="Ex. : Mihira eny amoron-dranomasina izy rehefa hariva, avy eo mandihy eny an-tanàna miaraka amin'ny jiro miloko." value={demande} onChange={(e) => setDemande(e.target.value)} />
        </label>
        <label className="block">
          <span className="etiquette">Paroles (facultatif : elles aident à choisir les images)</span>
          <textarea rows={2} className="champ resize-y text-sm" value={paroles} onChange={(e) => setParoles(e.target.value)} />
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Choix titre="Répartition" valeur={r.melange} changer={(v) => change({ melange: v as typeof r.melange })} options={options(MELANGES)} />
          <Choix titre="Rythme du montage" valeur={r.rythme} changer={(v) => change({ rythme: v as typeof r.rythme })} options={options(RYTHMES)} />
          <Choix titre="Lieux" valeur={r.decors} changer={(v) => change({ decors: v as typeof r.decors })} options={options(DECORS)} />
          <Choix titre="Qualité" valeur={r.qualite} changer={(v) => change({ qualite: v as typeof r.qualite })} options={options(QUALITES)} />
          <Choix titre="Format" valeur={r.format} changer={(v) => change({ format: v as typeof r.format })} options={[["16:9", "16:9 paysage"], ["9:16", "9:16 vertical"], ["1:1", "1:1 carré"]]} />
          <label className="flex items-center gap-2 self-end pb-2.5 text-sm">
            <input type="checkbox" className="size-4" checked={r.danse || Boolean(gestes)} disabled={Boolean(gestes)} onChange={(e) => change({ danse: e.target.checked })} /> La personne danse aussi
          </label>
        </div>
        {duree ? (
          <p className="text-sm text-sourdine" role="status">
            Clip de {horloge(duree)}, en 1080p et 30 images/s. Calcul sur le PC : environ {heures(minutesDeCalcul(duree, r))}.
            {duree > 40 ? " Pour juger du résultat, essayez d'abord 20 secondes avec le début et la fin de l'extrait." : ""}
          </p>
        ) : null}
        {erreur ? <p className="message-erreur" role="alert">{erreur}</p> : null}
        <button type="button" className="bouton bouton-creer mt-auto" disabled={Boolean(manque || etape)} onClick={creer}>
          {etape ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Sparkles className="size-5" aria-hidden />} {etape ?? "Créer le clip"}
        </button>
        {manque && !etape ? <p className="-mt-2 text-center text-xs text-sourdine">{manque}</p> : null}
        <ViderFormulaire brouillon={brouillon} inactif={Boolean(etape)} />
      </div>
    </div>
  );
}

function Photos({ photos, changer }: { photos: File[]; changer: (f: File[]) => void }) {
  const entree = useRef<HTMLInputElement>(null);
  const urls = useMemo(() => photos.map((f) => URL.createObjectURL(f)), [photos]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const ajouter = (l: FileList | null) => changer([...photos, ...[...(l ?? [])].filter((f) => f.type.startsWith("image/"))]);
  return (
    <div
      className="flex flex-col gap-1"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        ajouter(e.dataTransfer.files);
      }}
    >
      <span className="text-[15px] leading-tight font-semibold">Photos de la personne qui chante</span>
      <div className="flex flex-wrap gap-2">
        {urls.map((u, i) => (
          <div key={u} className="relative size-24 overflow-hidden rounded-lg border border-accent/70">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt={`Photo ${i + 1}`} className="size-full object-cover object-top" />
            <button type="button" className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white hover:bg-alerte" title="Retirer" aria-label={`Retirer la photo ${i + 1}`} onClick={() => changer(photos.filter((_, k) => k !== i))}>
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        ))}
        <button type="button" className="flex size-24 flex-col items-center justify-center gap-1 rounded-lg border-[1.5px] border-dashed border-[#7a58e6] bg-surface-2/30 text-center text-[13px] leading-tight hover:border-accent" onClick={() => entree.current?.click()}>
          <Plus className="size-5" aria-hidden /> Ajouter
        </button>
      </div>
      <span className="text-xs text-sourdine">Une seule suffit. Avec plusieurs photos, les plans les prennent tour à tour : visage net, une seule personne.</span>
      <input
        ref={entree}
        type="file"
        hidden
        multiple
        accept="image/*"
        onChange={(e) => {
          ajouter(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
