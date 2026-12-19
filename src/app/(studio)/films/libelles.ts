// États d'un film et de ses parties, tels qu'ils sont montrés
export const LIBELLE_ETAT: Record<string, string> = {
  analyse: "Lecture du scénario",
  pret: "Prêt à générer",
  en_cours: "En production",
  pause: "En pause",
  assemblage: "Assemblage",
  termine: "Terminé",
  erreur: "À reprendre",
};

export const LIBELLE_PARTIE: Record<string, string> = {
  prevue: "Prévue",
  ecriture: "Écriture",
  videos: "Vidéos en cours",
  faite: "Faite",
  a_revoir: "À revoir",
};
