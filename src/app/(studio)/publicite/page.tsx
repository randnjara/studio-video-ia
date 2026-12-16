import { PageSpecialite } from "../rapide/specialite";

// Menu « Publicité » : vendre un produit (photo de la personne, du produit, du lieu ; prix et message de fin)
export default function PagePublicite() {
  return (
    <PageSpecialite
      specialite="publicite"
      titre="📦 Publicité / Produit"
      sousTitre="Une photo de la personne, la photo du produit, et le studio fait la publicité."
    />
  );
}
