"use client";

import { Loader2, Plus, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ViderFormulaire } from "@/components/vider-formulaire";
import { useBrouillon } from "@/lib/brouillon";
import { envoyerVoix, lireDureeVoix } from "@/lib/envoi-audio";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { DUREE_MAX, DUREE_MIN, FORMATS_OMNI, MOTEURS_OMNI, PREFIXE_OMNI, ROLES, dureeValable, lireMoteur, lireReglagesOmni, minutesOmni } from "@/lib/omni-types";
import { avecReprise } from "@/lib/renvoi-site";
import { Choix } from "../action-combat/champs";
import { Depot } from "../animation-voix/depot";
import { creerProjetRapide } from "../rapide/actions";
import { lancerOmni } from "./actions";
import { useTechnique } from "@/components/technique";

type Ref = { fichier: File; role: string };
const TOTAUX = [5, 15, 30, 60];
const heures = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`);

export function FormulaireOmni() {
  const router = useRouter();
  const [refs, setRefs] = useState<Ref[]>([]);
  const [script, setScript] = useState("");
  const [durees, setDurees] = useState<string[]>(["5"]);
  const [format, setFormat] = useState<string>("16:9");
  const technique = useTechnique();
  const [moteurVoulu, setMoteur] = useState<string>("auto");
  const moteur = technique ? moteurVoulu : "auto";
  const [son, setSon] = useState<File | null>(null);
  const [dureeSon, setDureeSon] = useState(0);
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const brouillon = useBrouillon("omni", {
    refs: [refs, (l: Ref[]) => setRefs(l.filter((r) => r.fichier))], script: [script, setScript], durees: [durees, setDurees], format: [format, setFormat], moteur: [moteurVoulu, setMoteur], son: [son, setSon], dureeSon: [dureeSon, setDureeSon],
  });
  const zone = useRef<HTMLTextAreaElement>(null);

  const total = durees.reduce((s, d) => s + (dureeValable(d) ?? 0), 0);
  // Mêmes règles que le serveur, avec des chemins provisoires : ce qui ne va pas est dit avant l'envoi
  const essai = lireReglagesOmni({ refs: refs.map((r, i) => ({ chemin: `x/photos/${i}`, role: r.role })), script, durees, format, moteur }, "x");
  const manque = typeof essai === "string" ? essai : null;

  function choisirSon(f: File | null) {
    setSon(f);
    setDureeSon(0);
    setErreur(null);
    if (f) lireDureeVoix(f).then(setDureeSon, (x) => setErreur(x.message));
  }
  // « @Image2 » est écrit là où se trouve le curseur
  function citer(i: number) {
    const [a, b] = [zone.current?.selectionStart ?? script.length, zone.current?.selectionEnd ?? script.length];
    const mot = `@Image${i + 1} `;
    setScript(script.slice(0, a) + mot + script.slice(b));
    requestAnimationFrame(() => {
      zone.current?.focus();
      zone.current?.setSelectionRange(a + mot.length, a + mot.length);
    });
  }

  async function creer() {
    if (manque || etape) return;
    setErreur(null);
    try {
      setEtape("Création…");
      const projet = await creerProjetRapide(`${PREFIXE_OMNI}${script.replace(/\s+/g, " ").slice(0, 50)}`, format);
      if ("erreur" in projet) throw new Error(projet.erreur);
      setEtape("Envoi des images…");
      const envoyees = await Promise.all(refs.map(async (r) => ({ chemin: await envoyerPhoto(projet.id, r.fichier), role: r.role })));
      const voix = son ? await envoyerVoix(projet.id, son) : undefined;
      setEtape("Lancement…");
      const x = await avecReprise(() => lancerOmni(projet.id, { refs: envoyees, script, durees, format, moteur, son: voix }));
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
        <References refs={refs} changer={setRefs} citer={citer} />
        <Depot genre="audio" titre="Voix off (facultatif)" aide="MP3, WAV ou M4A" fichier={son} choisir={choisirSon} />
        {dureeSon ? (
          <p className="-mt-2 text-xs text-sourdine">
            La voix dure {dureeSon.toFixed(1)} s, les scènes {total.toFixed(1)} s{dureeSon > total + 0.2 ? " : la fin de la voix sera coupée, ajoutez des secondes ou une scène" : ""}. Elle est posée sur la vidéo ; les lèvres ne bougent pas.
          </p>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <label className="block">
          <span className="etiquette">Histoire ou script (malgache, français ou anglais)</span>
          <textarea
            ref={zone} rows={6} className="champ resize-y text-sm" value={script} onChange={(e) => setScript(e.target.value)}
            placeholder="Ex. : Miditra ao an-dakozia i @Image1, maka ny harona @Image3 eo ambony latabatra ary mametraka azy amin'ny tany. Avy eo mipetraka izy ary mitsiky."
          />
        </label>
        <Scenes durees={durees} changer={setDurees} total={total} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Choix titre="Format" valeur={format} changer={setFormat} options={FORMATS_OMNI.map((f) => [f, { "16:9": "16:9 paysage", "9:16": "9:16 vertical", "1:1": "1:1 carré" }[f]] as const)} />
          {technique ? <Choix titre="Moteur" valeur={moteur} changer={setMoteur} options={Object.entries(MOTEURS_OMNI)} /> : null}
        </div>
        {erreur ? <p className="message-erreur" role="alert">{erreur}</p> : null}
        <button type="button" className="bouton bouton-creer mt-auto" disabled={Boolean(manque || etape)} onClick={creer}>
          {etape ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Sparkles className="size-5" aria-hidden />} {etape ?? "Créer la vidéo"}
        </button>
        <p className="-mt-2 text-center text-xs text-sourdine">
          {manque ?? `Vidéo de ${total.toFixed(1).replace(".0", "")} s en ${durees.length} scène${durees.length > 1 ? "s" : ""}, 1080p et 30 images/s. Calcul sur le PC : environ ${heures(minutesOmni(durees.map((d) => dureeValable(d) ?? 0), lireMoteur(moteur)))}.`}
        </p>
        <ViderFormulaire brouillon={brouillon} inactif={Boolean(etape)} />
      </div>
    </div>
  );
}

// Les secondes de chaque scène sont choisies une par une ; les boutons ne font que remplir la liste
function Scenes({ durees, changer, total }: { durees: string[]; changer: (d: string[]) => void; total: number }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="etiquette mb-0! mr-auto">Scènes : {total.toFixed(1).replace(".0", "")} s en tout</span>
        {TOTAUX.map((t) => (
          <button key={t} type="button" className="bouton-discret px-2 py-1 text-xs" onClick={() => changer(Array.from({ length: t / 5 }, () => "5"))}>
            {t} s
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {durees.map((d, k) => (
          <label key={k} className="flex items-center gap-1 rounded-lg border border-ligne px-2 py-1 text-sm">
            <span className="text-sourdine">{k + 1}</span>
            <input
              className={`w-10 bg-transparent text-center outline-none ${dureeValable(d) === undefined ? "text-alerte" : ""}`} inputMode="decimal" aria-label={`Secondes de la scène ${k + 1}`} value={d}
              onChange={(e) => changer(durees.map((x, i) => (i === k ? e.target.value.replace(",", ".").replace(/[^0-9.]/g, "") : x)))}
            />
            s
            {durees.length > 1 ? (
              <button type="button" title="Retirer cette scène" aria-label={`Retirer la scène ${k + 1}`} onClick={() => changer(durees.filter((_, i) => i !== k))}>
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </label>
        ))}
        <button type="button" className="bouton-discret px-2 py-1 text-sm" onClick={() => changer([...durees, durees.at(-1) ?? "5"])}>
          <Plus className="size-4" aria-hidden /> Scène
        </button>
      </div>
      <span className="text-xs text-sourdine">Vous choisissez les secondes de chaque scène, de {DUREE_MIN} à {DUREE_MAX}. Le réalisateur IA y répartit l&apos;histoire : une seule action par scène, deux à partir de 8 secondes. Pour en montrer plus, ajoutez des scènes.</span>
    </div>
  );
}

function References({ refs, changer, citer }: { refs: Ref[]; changer: (r: Ref[]) => void; citer: (i: number) => void }) {
  const entree = useRef<HTMLInputElement>(null);
  const urls = useMemo(() => refs.map((r) => r.fichier), [refs]);
  const cles = urls.map((f) => `${f.name}${f.size}${f.lastModified}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const vues = useMemo(() => urls.map((f) => URL.createObjectURL(f)), [cles]);
  useEffect(() => () => vues.forEach((u) => URL.revokeObjectURL(u)), [vues]);
  const ajouter = (l: FileList | null) => changer([...refs, ...[...(l ?? [])].filter((f) => f.type.startsWith("image/")).map((fichier) => ({ fichier, role: "" }))]);
  return (
    <div
      className="flex flex-col gap-2"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        ajouter(e.dataTransfer.files);
      }}
    >
      <span className="text-[15px] leading-tight font-semibold">Images de référence</span>
      <div className="flex flex-wrap gap-3">
        {vues.map((u, i) => (
          <div key={u} className="flex w-32 flex-col gap-1">
            <div className="relative h-28 overflow-hidden rounded-lg border border-accent/70 bg-black/30">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt={`Image ${i + 1}`} className="size-full object-contain" />
              <button type="button" className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white hover:bg-alerte" title="Retirer" aria-label={`Retirer l'image ${i + 1}`} onClick={() => changer(refs.filter((_, k) => k !== i))}>
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
            <button type="button" className="bouton-discret px-1! py-0.5! text-xs" title="Écrire ce nom dans l'histoire" onClick={() => citer(i)}>
              @Image{i + 1}
            </button>
            <select className="champ px-1! py-1! text-xs" aria-label={`Rôle de l'image ${i + 1}`} value={refs[i]?.role ?? ""} onChange={(e) => changer(refs.map((r, k) => (k === i ? { ...r, role: e.target.value } : r)))}>
              <option value="">Automatique</option>
              {Object.entries(ROLES).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </div>
        ))}
        <button type="button" className="flex h-28 w-32 flex-col items-center justify-center gap-1 rounded-lg border-[1.5px] border-dashed border-[#7a58e6] bg-surface-2/30 text-center text-[13px] leading-tight hover:border-accent" onClick={() => entree.current?.click()}>
          <Plus className="size-5" aria-hidden /> Ajouter des images
        </button>
      </div>
      <span className="text-xs text-sourdine">Une personne, un lieu ou un objet par image, bien net. Le rôle est trouvé tout seul ; ce qui manque à l&apos;histoire est créé par le studio.</span>
      <input
        ref={entree} type="file" hidden multiple accept="image/*"
        onChange={(e) => {
          ajouter(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
