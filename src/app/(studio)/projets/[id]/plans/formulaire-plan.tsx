"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { Roue } from "@/components/bouton-envoi";
import { envoyerPhoto } from "@/lib/envoi-photo";
import { ANGLES, CADRAGES } from "@/lib/libelles";
import { ajouterPlan, modifierPlan } from "./actions";

type PlanExistant = {
  id: string;
  motion_prompt: string;
  voiceover_text: string;
  image_description: string;
  consent_confirmed: boolean;
  cadrage: string;
  angle: string;
  lieu: string;
  intention: string;
  pose_debut: string;
  pose_fin: string;
  // Absent tant que la migration 0022 n'est pas passée
  qui_parle?: string | null;
};

// Modèle de consigne vidéo découpée seconde par seconde, en anglais (le modèle vidéo comprend surtout l'anglais)
const MODELE_MOUVEMENT =
  "Static camera. 0-1s: she smiles softly and blinks. 1-3s: [main gesture matching the line]. 3-4s: [emotional reaction]. 4-5s: [final pose, ready for the next shot].";

// Formulaire d'un plan : la photo part directement dans le stockage, puis le plan est enregistré.
export function FormulairePlan({
  projectId,
  plan,
  photoUrl,
  lieux = [],
}: {
  projectId: string;
  plan?: PlanExistant;
  photoUrl?: string;
  // Noms des références « lieu » du film, proposés dans la fiche
  lieux?: string[];
}) {
  const [apercu, setApercu] = useState<string | undefined>(photoUrl);
  const [erreur, setErreur] = useState<string | null>(null);
  const [etape, setEtape] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const suffixe = plan?.id ?? "nouveau";
  const [mouvement, setMouvement] = useState(plan?.motion_prompt ?? "");

  function envoyer(formData: FormData) {
    setErreur(null);
    demarrer(async () => {
      try {
        const fichier = formData.get("photo");
        formData.delete("photo");
        if (fichier instanceof File && fichier.size > 0) {
          setEtape("Envoi de la photo…");
          formData.set("image_path", await envoyerPhoto(projectId, fichier));
        }
        setEtape("Enregistrement…");
        if (plan) await modifierPlan(projectId, plan.id, formData);
        else await ajouterPlan(projectId, formData);
      } catch (e) {
        // La redirection de fin d'enregistrement passe aussi par ici : on la laisse continuer
        unstable_rethrow(e);
        setErreur(e instanceof Error ? e.message : String(e));
      } finally {
        setEtape(null);
      }
    });
  }

  return (
    <form action={envoyer} className="grid gap-4 sm:grid-cols-[220px_1fr]">
      <div className="flex flex-col gap-2">
        <label htmlFor={`photo-${suffixe}`} className="block cursor-pointer">
          {apercu ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={apercu} alt="Photo du plan" className="aspect-video w-full rounded-lg border border-ligne object-cover" />
          ) : (
            <span className="flex aspect-video items-center justify-center rounded-lg border-2 border-dashed border-ligne text-center text-sm text-sourdine hover:border-accent">
              📷 Choisir une photo
            </span>
          )}
        </label>
        <input
          id={`photo-${suffixe}`}
          name="photo"
          type="file"
          accept="image/*"
          className="text-xs text-sourdine file:mr-2 file:rounded-md file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-encre"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setApercu(URL.createObjectURL(f));
          }}
        />
      </div>
      <div className="flex flex-col gap-3">
        <div>
          <label className="etiquette" htmlFor={`desc-${suffixe}`}>
            Description de la photo de départ (sans photo, elle sera créée à partir des références du film)
          </label>
          <textarea
            id={`desc-${suffixe}`}
            name="image_description"
            rows={2}
            defaultValue={plan?.image_description}
            placeholder="Citez les noms des références. Ex. : plan large, Rova marche seule sur la Plage au coucher du soleil, vue de dos"
            className="champ text-sm"
          />
        </div>
        <details className="rounded-lg border border-ligne p-3" open={Boolean(plan?.cadrage || plan?.intention)}>
          <summary className="cursor-pointer text-sm font-semibold">Fiche de tournage (cadrage, angle, lieu, poses)</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="etiquette" htmlFor={`cadrage-${suffixe}`}>Cadrage</label>
              <input id={`cadrage-${suffixe}`} name="cadrage" list="liste-cadrages" defaultValue={plan?.cadrage} className="champ text-sm" />
            </div>
            <div>
              <label className="etiquette" htmlFor={`angle-${suffixe}`}>Angle</label>
              <input id={`angle-${suffixe}`} name="angle" list="liste-angles" defaultValue={plan?.angle} className="champ text-sm" />
            </div>
            <div>
              <label className="etiquette" htmlFor={`lieu-${suffixe}`}>Lieu (nom d'une référence)</label>
              <input id={`lieu-${suffixe}`} name="lieu" list={`lieux-${suffixe}`} defaultValue={plan?.lieu} className="champ text-sm" />
              <datalist id={`lieux-${suffixe}`}>
                {lieux.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="etiquette" htmlFor={`intention-${suffixe}`}>Intention, émotion</label>
              <input id={`intention-${suffixe}`} name="intention" defaultValue={plan?.intention} placeholder="Ex. : tendresse, fausse sévérité" className="champ text-sm" />
            </div>
            <div>
              <label className="etiquette" htmlFor={`debut-${suffixe}`}>Pose au début (0 s)</label>
              <input id={`debut-${suffixe}`} name="pose_debut" defaultValue={plan?.pose_debut} placeholder="Ex. : assise, mains sur les genoux, regard caméra" className="champ text-sm" />
            </div>
            <div>
              <label className="etiquette" htmlFor={`fin-${suffixe}`}>Pose à la fin (raccord avec le plan suivant)</label>
              <input id={`fin-${suffixe}`} name="pose_fin" defaultValue={plan?.pose_fin} placeholder="Ex. : main posée sur la poitrine, regard à droite" className="champ text-sm" />
            </div>
            {plan && "qui_parle" in plan && (
              <div className="sm:col-span-2">
                <label className="etiquette" htmlFor={`qui-parle-${suffixe}`}>Qui parle (photo avec plusieurs personnes)</label>
                <select id={`qui-parle-${suffixe}`} name="qui_parle" defaultValue={plan.qui_parle ?? ""} className="champ text-sm">
                  <option value="">Une seule personne à l&apos;image</option>
                  <option value="gauche">La personne à gauche de l&apos;image</option>
                  <option value="droite">La personne à droite de l&apos;image</option>
                </select>
                <p className="mt-1 text-xs text-sourdine">
                  Le lip-sync ne fait bouger que la bouche de cette personne ; l&apos;autre écoute. Choisissez « Visage fidèle puis
                  lip-sync » à l&apos;envoi.
                </p>
              </div>
            )}
          </div>
          <datalist id="liste-cadrages">
            {CADRAGES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <datalist id="liste-angles">
            {ANGLES.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </details>
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label className="etiquette" htmlFor={`motion-${suffixe}`}>
              Mouvement pendant le clip (en anglais)
            </label>
            {!mouvement.trim() && (
              <button type="button" className="lien text-xs" onClick={() => setMouvement(MODELE_MOUVEMENT)}>
                Utiliser le modèle seconde par seconde
              </button>
            )}
          </div>
          <textarea
            id={`motion-${suffixe}`}
            name="motion_prompt"
            rows={3}
            value={mouvement}
            onChange={(e) => setMouvement(e.target.value)}
            placeholder="Ex. : slow zoom in, the woman smiles and turns her head toward the camera, soft morning light"
            className="champ text-sm"
          />
        </div>
        <div>
          <label className="etiquette" htmlFor={`voix-${suffixe}`}>
            Texte de la voix off sur ce plan
          </label>
          <textarea
            id={`voix-${suffixe}`}
            name="voiceover_text"
            rows={2}
            defaultValue={plan?.voiceover_text}
            className="champ text-sm"
          />
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="consent_confirmed" defaultChecked={plan?.consent_confirmed ?? true} className="mt-1" />
          Les personnes visibles sur la photo sont d'accord pour être animées en vidéo.
        </label>
        {erreur && <p className="message-erreur">{erreur}</p>}
        <div>
          <button type="submit" className={plan ? "bouton-discret" : "bouton"} disabled={enCours}>
            {enCours && <Roue />}
            {enCours ? (etape ?? "Un instant…") : plan ? "Enregistrer le plan" : "Ajouter le plan"}
          </button>
        </div>
      </div>
    </form>
  );
}
