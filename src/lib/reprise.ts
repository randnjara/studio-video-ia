// Coupure de courant ou d'internet : ce qui doit repartir tout seul au lieu de passer en échec. Sans import : testable
// seul (tests/reprise.test.ts).

// Liens de lecture d'un travail : valables un jour, pour qu'il survive à une coupure (les liens de dépôt durent 2 h)
export const LIEN_TRAVAIL_S = 24 * 60 * 60;

// Écrit par la passerelle (LIENS_EXPIRES) : liens morts pendant la coupure, il suffit de renvoyer le travail
export const aRenvoyer = (erreur: string) => /Liens expirés après une coupure/i.test(erreur);

// Le PC, le tunnel ou internet ne répond pas pour l'instant (PC éteint, en train de redémarrer)
export const pcInjoignable = (erreur: string) =>
  /a répondu 5\d\d\b|fetch failed|failed to fetch|network connection lost|connection (?:refused|reset|closed)|ECONN|ENOTFOUND|timed? ?out|aborted due to timeout/i.test(erreur);
