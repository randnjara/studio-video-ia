import Link from "next/link";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { STATUTS_PLAN, couleurStatut } from "@/lib/libelles";
import { MOTEURS, estMoteur } from "@/lib/runpod";
import { regenerer, retirerValidation, supprimerClip, validerClip } from "../clips/actions";
import { FORMULAIRE } from "./constantes";
import { BarreSelection } from "./selection";
import { lienTelechargement } from "@/lib/telechargement";

export type EssaiGalerie = {
  id: string;
  status: string;
  moteur: string;
  error: string | null;
  video: string | null;
};

export type PlanGalerie = {
  id: string;
  numero: number;
  voix: string;
  statut: string;
  valide: string | null;
  aSaVoix: boolean;
  essais: EssaiGalerie[];
};

// Champ caché : après l'action, on revient dans la galerie au lieu de la page Clips
const Page = () => <input type="hidden" name="page" value="galerie" />;

// Galerie des vidéos : tous les clips de tous les plans, avec les mêmes actions que la page Clips
export function GalerieVideos({ projectId, plans, lipsync }: { projectId: string; plans: PlanGalerie[]; lipsync: boolean }) {
  const avecClips = plans.filter((p) => p.essais.length > 0);
  if (avecClips.length === 0)
    return <p className="text-sm text-sourdine">Aucune vidéo pour l&apos;instant : envoyez des plans à la génération depuis « Plans ».</p>;
  return (
    <div className="flex flex-col gap-5">
      <BarreSelection projectId={projectId} lipsync={lipsync} />
      {avecClips.map((plan) => {
        const tourne = plan.essais.some((e) => e.status === "en_cours");
        return (
          <section key={plan.id} id={`plan-${plan.id}`} className="flex scroll-mt-24 flex-col gap-2 border-t border-ligne pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold">Plan {plan.numero}</h3>
              <span className={`pastille ${couleurStatut(plan.statut)}`}>{STATUTS_PLAN[plan.statut] ?? plan.statut}</span>
              <p className="min-w-0 flex-1 truncate text-sm text-sourdine" title={plan.voix}>
                {plan.voix}
              </p>
              <form action={regenerer.bind(null, projectId, plan.id)}>
                <Page />
                <BoutonEnvoi className="bouton-discret px-3 py-1 text-sm" enCours="Lancement…" disabled={tourne} confirmer="Générer un nouveau clip pour ce plan ?">
                  ↻ Regénérer
                </BoutonEnvoi>
              </form>
              {lipsync && plan.aSaVoix && (
                <form action={regenerer.bind(null, projectId, plan.id)}>
                  <Page />
                  <input type="hidden" name="moteur" value="lipsync" />
                  <BoutonEnvoi className="bouton-discret px-3 py-1 text-sm" enCours="Lancement…" disabled={tourne} confirmer="Générer ce plan en lip-sync (la bouche suit la voix off) ?">
                    🗣 Lip-sync
                  </BoutonEnvoi>
                </form>
              )}
              <Link href={`/projets/${projectId}/clips?filtre=tous#plan-${plan.id}`} className="lien text-sm">
                Détails dans Clips
              </Link>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {plan.essais.map((e, k) => {
                const choisi = plan.valide === e.id;
                const moteur = estMoteur(e.moteur) ? MOTEURS[e.moteur].libelle : e.moteur;
                return (
                  <div key={e.id} className={`flex flex-col gap-2 rounded-lg border p-2 ${choisi ? "border-succes bg-succes-doux" : "border-ligne"}`}>
                    <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                      {/* Case rattachée au formulaire de la barre de sélection (attribut form) */}
                      <input
                        type="checkbox"
                        form={FORMULAIRE}
                        name="essai"
                        value={`${e.id}:${plan.id}`}
                        data-video={e.video ? "1" : "0"}
                        data-valide={choisi ? "1" : "0"}
                        disabled={e.status === "en_cours"}
                        aria-label={`Sélectionner l'essai ${plan.essais.length - k} du plan ${plan.numero}`}
                        className="h-4 w-4"
                      />
                      Essai {plan.essais.length - k}
                      <span className="font-normal text-sourdine">· {moteur}</span>
                      {choisi && <span className="pastille bg-succes text-surface">✓ Validé</span>}
                    </p>
                    {e.video ? (
                      <video src={e.video} controls loop playsInline preload="metadata" className="w-full rounded-md bg-black" />
                    ) : (
                      <p className="rounded-md bg-surface-2 p-3 text-xs text-sourdine">
                        {e.status === "en_cours"
                          ? "En génération…"
                          : e.status === "echouee"
                            ? `Échec : ${e.error ?? "erreur inconnue"}`
                            : e.status === "annulee"
                              ? "Arrêté"
                              : "En attente"}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      {e.video &&
                        (choisi ? (
                          <form action={retirerValidation.bind(null, projectId, plan.id)}>
                            <Page />
                            <BoutonEnvoi className="bouton-discret px-2 py-1 text-xs" enCours="…">
                              Retirer la validation
                            </BoutonEnvoi>
                          </form>
                        ) : (
                          <form action={validerClip.bind(null, projectId, plan.id, e.id)}>
                            <Page />
                            <BoutonEnvoi className="bouton px-2 py-1 text-xs" enCours="…">
                              ✓ Valider
                            </BoutonEnvoi>
                          </form>
                        ))}
                      {e.video && (
                        <a href={lienTelechargement(e.video, `plan-${plan.numero}`)} download className="lien text-xs">
                          Télécharger
                        </a>
                      )}
                      {e.status !== "en_cours" && (
                        <form action={supprimerClip.bind(null, projectId, plan.id, e.id)} className="ml-auto">
                          <Page />
                          <BoutonEnvoi className="bouton-danger px-2 py-1 text-xs" enCours="…" confirmer={`Supprimer l'essai ${plan.essais.length - k} du plan ${plan.numero} ? La vidéo sera effacée.`}>
                            Supprimer
                          </BoutonEnvoi>
                        </form>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
