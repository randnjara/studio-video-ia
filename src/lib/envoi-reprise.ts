// Connexion coupée une seconde pendant l'envoi d'une photo ou d'une voix : le fichier repart tout seul au lieu de faire échouer
// toute la création (13 images, la dernière perdue : essai du 01/01/2027). Seulement les fichiers ; les autres requêtes ne changent pas.
const ATTENTES = [1000, 3000, 6000, 12000, 20000];
const ENVOI = /\/storage\/v1\/object\/(?!sign\/|list\/|upload\/sign\/|copy|move)/;
export const COUPURE = "la connexion Internet est coupée ou trop faible. Vos images et vos textes sont toujours là : réessayez dans une minute";

export const envoiAvecReprise = (
  lancer: typeof fetch = (...a) => fetch(...a),
  attentes = ATTENTES,
  dort = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
): typeof fetch => async (adresse, options) => {
  const url = typeof adresse === "string" ? adresse : adresse instanceof URL ? adresse.href : adresse.url;
  if (!["POST", "PUT"].includes(options?.method ?? "") || !ENVOI.test(url)) return lancer(adresse, options);
  for (let essai = 0; ; essai++) {
    let reponse: Response | null = null;
    try {
      reponse = await lancer(adresse, options);
    } catch (e) {
      if (options?.signal?.aborted) throw e;
    }
    if (reponse && reponse.status < 500) {
      // Le premier envoi était bien arrivé, seule sa réponse s'est perdue (chaque fichier a un nom unique)
      if (essai && !reponse.ok && /duplicate|already exists/i.test(await reponse.clone().text())) return Response.json({ Id: "", Key: "" });
      return reponse;
    }
    if (essai >= attentes.length) {
      if (reponse) return reponse;
      throw new Error(COUPURE);
    }
    await dort(attentes[essai]);
  }
};
