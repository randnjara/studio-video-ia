import { PageSpecialite } from "../rapide/specialite";

// Menu « Film / Action » : combats, poursuites, scènes de film (LTX, plans enchaînés)
export default function PageFilm() {
  return (
    <PageSpecialite
      specialite="action"
      titre="⚔️ Film / Action"
      sousTitre="Une photo des personnages et l'histoire : combats, poursuites, scènes de film."
    />
  );
}
