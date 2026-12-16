import { redirect } from "next/navigation";

// À l'ouverture du studio, on arrive sur l'Accueil ; les productions sont dans /projets
export default function Ouverture() {
  redirect("/rapide");
}
