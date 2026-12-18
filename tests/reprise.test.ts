// Reprise après une coupure : npm run test:lipsync
import { aRenvoyer, pcInjoignable } from "../src/lib/reprise.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};
vrai(aRenvoyer("Liens expirés après une coupure : à renvoyer"), "liens expirés");
vrai(!aRenvoyer("Annulée sur le serveur local."), "annulation : pas renvoyée");
for (const e of ["Le serveur local a répondu 530 : error code: 1033", "Le serveur local a répondu 502 : ", "fetch failed", "Network connection lost."]) vrai(pcInjoignable(e), e);
for (const e of ["Le serveur local a répondu 401 : Jeton", "Photo introuvable dans le stockage.", "CUDA out of memory"]) vrai(!pcInjoignable(e), e);
console.log("reprise : OK");
