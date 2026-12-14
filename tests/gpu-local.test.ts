// Mode serveur local (GPU_LOCAL_URL) : adresses, jeton, serveurs lus dans reglages, prix à la seconde.
// Lancer : npm run test:lipsync
import {
  PRIX_SECONDE_LOCAL_DEFAUT,
  SERVEURS_LOCAUX,
  baseServeur,
  jetonServeur,
  modeLocal,
  prixSeconde,
  prixSecondeLocal,
  serveurDeReglage,
  serveurLocalOccupe,
  travailRunPodOublie,
} from "../src/lib/gpu-local.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};
const lance = (f: () => unknown) => {
  try {
    f();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

const runpod = { RUNPOD_API_KEY: "cle-runpod" };
const local = { GPU_LOCAL_URL: "https://gpu.exemple.org/", GPU_LOCAL_TOKEN: "jeton-local" };

// Sans GPU_LOCAL_URL : tout reste chez RunPod, comme avant
vrai(!modeLocal(runpod), "pas de mode local sans GPU_LOCAL_URL");
vrai(!modeLocal({ GPU_LOCAL_URL: "  " }), "adresse vide = RunPod");
vrai(baseServeur("abc123", runpod) === "https://api.runpod.ai/v2/abc123", baseServeur("abc123", runpod));
vrai(jetonServeur(runpod) === "cle-runpod", "clé RunPod");
vrai(serveurDeReglage("runpod_endpoint_id", "abc123", runpod) === "abc123", "identifiant RunPod gardé");
vrai(serveurDeReglage("runpod_endpoint_vace", "", runpod) === null, "réglage vide");
vrai(prixSeconde(0.00116, runpod) === 0.00116, "tarif RunPod");
vrai(/RUNPOD_API_KEY/.test(lance(() => jetonServeur({})) ?? ""), "clé RunPod manquante signalée");

// Avec GPU_LOCAL_URL : passerelle du PC, son jeton, ses serveurs
vrai(modeLocal(local), "mode local");
vrai(baseServeur("local-video", local) === "https://gpu.exemple.org/v2/local-video", baseServeur("local-video", local));
vrai(jetonServeur(local) === "jeton-local", "jeton local à la place de la clé RunPod");
vrai(jetonServeur({ ...local, RUNPOD_API_KEY: "cle-runpod" }) === "jeton-local", "le jeton local passe avant la clé RunPod");
vrai(/GPU_LOCAL_TOKEN/.test(lance(() => jetonServeur({ GPU_LOCAL_URL: "https://gpu.exemple.org" })) ?? ""), "jeton local manquant signalé");
vrai(lance(() => jetonServeur(local)) === null, "RUNPOD_API_KEY n'est plus obligatoire");
// Les identifiants RunPod enregistrés sont remplacés par ceux de la passerelle (et restent en base pour le retour)
vrai(serveurDeReglage("runpod_endpoint_id", "abc123", local) === SERVEURS_LOCAUX.video, "vidéo");
vrai(serveurDeReglage("runpod_endpoint_photo", null, local) === "local-photo", "photo");
vrai(serveurDeReglage("runpod_endpoint_vace", "x", local) === "local-vace", "vace");
vrai(serveurDeReglage("runpod_endpoint_lipsync", "x", local) === "local-longcat", "lipsync : LongCat en une passe");
vrai(serveurDeReglage("runpod_endpoint_voix", "x", local) === "local-voix", "voix");
vrai(serveurDeReglage("runpod_arret", '{"arrete":true}', local) === '{"arrete":true}', "autres réglages inchangés");
// Prix : électricité, réglable, 0 accepté
vrai(prixSeconde(0.00116, local) === PRIX_SECONDE_LOCAL_DEFAUT, "électricité par défaut");
vrai(prixSecondeLocal({ ...local, GPU_LOCAL_PRIX_SECONDE: "0" }) === 0, "0 = rien compté");
vrai(prixSecondeLocal({ ...local, GPU_LOCAL_PRIX_SECONDE: "0.00005" }) === 0.00005, "prix réglé");
vrai(prixSecondeLocal({ ...local, GPU_LOCAL_PRIX_SECONDE: "abc" }) === PRIX_SECONDE_LOCAL_DEFAUT, "valeur illisible ignorée");
vrai(prixSecondeLocal({ ...local, GPU_LOCAL_PRIX_SECONDE: "-1" }) === PRIX_SECONDE_LOCAL_DEFAUT, "prix négatif ignoré");

// Travaux lancés chez RunPod avant le passage au PC : classés en échec en mode local seulement
vrai(travailRunPodOublie("abc-123-u1", local), "ancien travail RunPod oublié en mode local");
vrai(!travailRunPodOublie("local-5c910135", local), "travail de la passerelle suivi");
vrai(!travailRunPodOublie("abc-123-u1", runpod), "chez RunPod, le travail est suivi normalement");

// Arrêt automatique : jamais tant que le PC calcule, a une file ou ne répond pas
const sante = (inQueue: number, inProgress: number, running = 0, initializing = 0) => ({
  jobs: { inQueue, inProgress },
  workers: { running, initializing },
});
vrai(serveurLocalOccupe(sante(3, 0)), "file non vide : occupé");
vrai(serveurLocalOccupe(sante(0, 1)), "calcul en cours : occupé");
vrai(serveurLocalOccupe(sante(0, 0, 0, 1)), "modèle en chargement : occupé");
vrai(serveurLocalOccupe(null), "PC injoignable : on ne coupe pas");
vrai(!serveurLocalOccupe(sante(0, 0)), "rien sur le PC : l'arrêt automatique peut jouer");

console.log("serveur local : adresses, jeton, serveurs et prix · OK");
