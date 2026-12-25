"use client";

import { Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { envoyerParMorceaux } from "@/lib/envoi-gros-fichier";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { Depot } from "../animation-voix/depot";
import { type Bibliotheque, ajouterPersonnage, ouvrirBibliotheque, retirerDeLaBibliotheque } from "./actions";
import { BoutonAction } from "./champs";

const nomDeFichier = (nom: string) => nom.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "gestes";

// Personnages (photo, nom, description) et vidéos de gestes, réutilisables dans chaque vidéo
export function GestionBibliotheque({ bibliotheque }: { bibliotheque: Bibliotheque }) {
  const router = useRouter();
  const [photo, setPhoto] = useState<File | null>(null);
  const [nom, setNom] = useState("");
  const [description, setDescription] = useState("");
  const [geste, setGeste] = useState<File | null>(null);
  const [nomGeste, setNomGeste] = useState("");
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const faire = async (travail: (id: string) => Promise<void>) => {
    setErreur(null);
    setEtape("Envoi…");
    try {
      const b = await ouvrirBibliotheque();
      if ("erreur" in b) throw new Error(b.erreur);
      await travail(b.id);
      router.refresh();
    } catch (x) {
      setErreur(x instanceof Error ? x.message : "Erreur inattendue.");
    }
    setEtape(null);
  };
  const personnage = () =>
    faire(async (id) => {
      const r = await ajouterPersonnage({ photo: await envoyerPhoto(id, photo!), nom, description });
      if ("erreur" in r) throw new Error(r.erreur);
      setPhoto(null);
      setNom("");
      setDescription("");
    });
  const gestes = () =>
    faire(async (id) => {
      const ext = (geste!.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
      await envoyerParMorceaux(`${id}/mouvements/${crypto.randomUUID().slice(0, 8)}-${nomDeFichier(nomGeste || geste!.name.replace(/\.\w+$/, ""))}.${ext}`, geste!, (p) => setEtape(`Envoi : ${p} %`));
      setGeste(null);
      setNomGeste("");
    });

  return (
    <div className="flex flex-col gap-6">
      {erreur ? <p className="message-erreur">{erreur}</p> : null}
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Personnages</h2>
        <div className="carte grid gap-3 p-3 sm:grid-cols-[14rem_1fr]">
          <Depot genre="image" titre="Photo" aide="Corps entier si possible" fichier={photo} choisir={setPhoto} />
          <div className="flex min-w-0 flex-col gap-3">
            <label>
              <span className="etiquette">Nom</span>
              <input className="champ" value={nom} maxLength={80} onChange={(e) => setNom(e.target.value)} />
            </label>
            <label>
              <span className="etiquette">Description (vêtements, allure)</span>
              <input className="champ" value={description} maxLength={500} placeholder="Ex. : homme en kimono noir, ceinture rouge" onChange={(e) => setDescription(e.target.value)} />
            </label>
            <button type="button" className="bouton self-end" disabled={!photo || !nom.trim() || Boolean(etape)} onClick={personnage}>
              {etape ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {etape ?? "Ajouter le personnage"}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {bibliotheque.personnages.map((p) => (
            <div key={p.id} className="carte flex min-w-0 flex-col gap-1 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.url ? <img src={p.url} alt={p.nom} className="aspect-[3/4] w-full rounded-lg object-cover" /> : null}
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate text-sm font-medium" title={p.description}>
                  {p.nom}
                </span>
                <BoutonAction action={() => retirerDeLaBibliotheque({ personnage: p.id })} question={`Supprimer « ${p.nom} » de la bibliothèque ?`} className="bouton-discret px-1.5 py-1 text-alerte" titre={`Supprimer ${p.nom}`}>
                  <Trash2 className="size-4" aria-hidden />
                </BoutonAction>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Vidéos de gestes</h2>
        <div className="carte grid gap-3 p-3 sm:grid-cols-[14rem_1fr]">
          <Depot genre="video" titre="Vidéo" aide="Personnes bien visibles, en entier" fichier={geste} choisir={setGeste} />
          <div className="flex min-w-0 flex-col gap-3">
            <label>
              <span className="etiquette">Nom du mouvement</span>
              <input className="champ" value={nomGeste} maxLength={60} placeholder={geste?.name.replace(/\.\w+$/, "") ?? "Ex. : enchaînement coup de pied"} onChange={(e) => setNomGeste(e.target.value)} />
            </label>
            <button type="button" className="bouton self-end" disabled={!geste || Boolean(etape)} onClick={gestes}>
              {etape ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {etape ?? "Ajouter la vidéo"}
            </button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {bibliotheque.gestes.map((v) => (
            <div key={v.chemin} className="carte flex min-w-0 flex-col gap-1 p-2">
              {v.url ? <video src={v.url} controls muted playsInline preload="metadata" className="aspect-video w-full rounded-lg bg-black" /> : null}
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{v.nom}</span>
                <BoutonAction action={() => retirerDeLaBibliotheque({ geste: v.chemin })} question={`Supprimer « ${v.nom} » de la bibliothèque ?`} className="bouton-discret px-1.5 py-1 text-alerte" titre={`Supprimer ${v.nom}`}>
                  <Trash2 className="size-4" aria-hidden />
                </BoutonAction>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
