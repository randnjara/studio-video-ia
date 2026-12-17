import { BoutonEnvoi } from "@/components/bouton-envoi";
import { type Onglet, arreterLot, arreterServeur, mettreEnPause, redemarrerServeur, reprendre, reprendreLot } from "./file-actions";

const MESSAGES: Record<string, string> = {
  pause:
    "Pause : plus rien ne part au serveur. Ce qui est déjà en calcul se termine, vous pouvez le regarder et le tester. Cliquez sur « Reprendre » pour continuer.",
  reprise: "C'est reparti : la suite du lot part au serveur.",
  "serveur-arrete":
    "Serveur local arrêté : plus rien ne part vers le PC. Ce qui attendait reste dans la file et repartira au redémarrage.",
  "serveur-redemarre": "Serveur local redémarré : la file repart toute seule.",
  "sans-serveur": "Il n'y a pas encore de serveur local à arrêter.",
  "pause-plan": "Pause : cette vidéo attend. Les autres plans continuent. « Reprendre » la relance.",
  "reprise-plan": "C'est reparti pour cette vidéo.",
  "annule-plan": "Vidéo annulée (non facturée). « Regénérer » la relance quand vous voulez.",
};

// Boutons du bandeau de génération : pause / reprise et arrêt du lot pour le projet,
// arrêt / redémarrage de nos serveurs RunPod pour toute l'équipe (responsable seulement).
export function ControleFile({
  projectId,
  onglet,
  enCours,
  enPause,
  serveurArrete,
  arretAuto,
  serveurExiste,
  responsable,
  sp,
  arretes = 0,
  parPlan = false,
}: {
  projectId: string;
  onglet: Onglet;
  enCours: number;
  enPause: boolean;
  serveurArrete: boolean;
  // Raison quand le studio a coupé le serveur tout seul (rien n'avançait chez RunPod)
  arretAuto?: string | null;
  serveurExiste: boolean;
  responsable: boolean;
  sp: Record<string, string | undefined>;
  // Vidéos arrêtées par « Arrêter le lot » et pas relancées (onglet Clips)
  arretes?: number;
  // Onglet Clips : pause et annulation sont sur chaque vidéo ; ici, seulement les messages
  parPlan?: boolean;
}) {
  const chemin = `/projets/${projectId}/${onglet}`;
  const message =
    sp.file === "arret"
      ? `${Number(sp.arretes) > 1 ? `${sp.arretes} générations arrêtées` : `${sp.arretes ?? 0} génération arrêtée`} (non facturé).${
          Number(sp.restants) > 0 ? ` Il en reste ${sp.restants} : cliquez encore sur « Arrêter le lot ».` : ""
        }`
      : sp.file
        ? MESSAGES[sp.file]
        : undefined;
  const visible = enCours > 0 || enPause || serveurArrete;
  // Après « Arrêter le lot » : les vidéos arrêtées peuvent repartir d'un clic
  const aReprendre = enCours === 0 && arretes > 0;

  if (parPlan) return message ? <p className="message-ok">{message}</p> : null;
  return (
    <>
      {message && <p className="message-ok">{message}</p>}
      {sp.file === "serveur-erreur" && (
        <p className="message-erreur">Le serveur local n'a pas accepté la demande. {sp.detail ?? ""}</p>
      )}
      {aReprendre && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-ligne px-4 py-3 text-sm">
          <span className="flex-1 text-sourdine">
            {arretes > 1 ? `${arretes} vidéos arrêtées` : "1 vidéo arrêtée"} par « Arrêter le lot ». Elles peuvent repartir
            telles quelles, dans l&apos;ordre du film.
          </span>
          <form action={reprendreLot.bind(null, projectId, onglet)}>
            <BoutonEnvoi className="bouton px-3 py-1.5" enCours="Reprise…">
              ▶ Reprendre le lot
            </BoutonEnvoi>
          </form>
        </div>
      )}
      {visible && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-ligne px-4 py-3 text-sm">
          <span className="flex-1 text-sourdine">
            {serveurArrete && arretAuto
              ? `${arretAuto} Rien n'est plus facturé. Ce qui attendait reste dans la file : redémarrez le serveur pour réessayer.`
              : serveurArrete
              ? "Serveur local arrêté : rien ne part vers le PC."
              : enPause
                ? "En pause : la suite du lot attend, sans rien coûter."
                : "Envie de tester ce qui est fait avant de continuer ? Mettez en pause."}
          </span>
          {enPause ? (
            <form action={reprendre.bind(null, projectId, onglet)}>
              <BoutonEnvoi className="bouton px-3 py-1.5" enCours="…">
                ▶ Reprendre
              </BoutonEnvoi>
            </form>
          ) : (
            enCours > 0 && (
              <form action={mettreEnPause.bind(null, projectId, onglet)}>
                <BoutonEnvoi className="bouton-discret px-3 py-1.5" enCours="…">
                  ⏸ Pause
                </BoutonEnvoi>
              </form>
            )
          )}
          {enCours > 0 && (
            <form action={arreterLot.bind(null, projectId, onglet)}>
              <BoutonEnvoi
                className="bouton-danger px-3 py-1.5"
                enCours="Arrêt…"
                confirmer="Arrêter le lot ? Les photos et vidéos pas encore terminées de ce projet sont annulées (non facturées). Celles déjà réussies restent. Les vidéos arrêtées pourront repartir avec « Reprendre le lot » (pour une simple attente, préférez « Pause »)."
              >
                ⏹ Arrêter le lot
              </BoutonEnvoi>
            </form>
          )}
          {responsable &&
            serveurExiste &&
            (serveurArrete ? (
              <form action={redemarrerServeur.bind(null, chemin)}>
                <BoutonEnvoi className="bouton px-3 py-1.5" enCours="Redémarrage…">
                  Redémarrer le serveur
                </BoutonEnvoi>
              </form>
            ) : (
              <form action={arreterServeur.bind(null, chemin)}>
                <BoutonEnvoi
                  className="bouton-danger px-3 py-1.5"
                  enCours="Arrêt du serveur local…"
                  confirmer="Arrêter le serveur local pour toute l'équipe ? Les calculs en cours sont coupés et remis dans la file. Tout repartira quand vous le redémarrerez."
                >
                  Arrêter le serveur
                </BoutonEnvoi>
              </form>
            ))}
        </div>
      )}
    </>
  );
}
