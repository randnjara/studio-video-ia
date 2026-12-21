// Profils du changeur de voix (mêmes noms que worker-voix/age.py). Sans import serveur : utilisable par la page et le
// formulaire.
export const PROFILS_VOIX = [
  { id: "enfant", nom: "Enfant", emoji: "🧒" },
  { id: "jeune-homme", nom: "Jeune homme", emoji: "👦" },
  { id: "jeune-femme", nom: "Jeune femme", emoji: "👧" },
  { id: "homme", nom: "Homme adulte", emoji: "👨" },
  { id: "femme", nom: "Femme adulte", emoji: "👩" },
  { id: "vieil-homme", nom: "Homme âgé", emoji: "👴" },
  { id: "vieille-femme", nom: "Femme âgée", emoji: "👵" },
] as const;
export type ProfilVoix = (typeof PROFILS_VOIX)[number]["id"];
export const estProfilVoix = (x: string): x is ProfilVoix => PROFILS_VOIX.some((p) => p.id === x);
export const nomProfil = (x: string) => PROFILS_VOIX.find((p) => p.id === x)?.nom ?? x;
export const PREFIXE_CHANGEMENT = "Changeur de voix · ";
