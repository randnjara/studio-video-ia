import { requireProfile } from "@/lib/session";
import { CHAMPS_VOIX, type Voix } from "@/lib/voix";
import { AjoutModele } from "./ajout-modele";
import { AjoutPersonne } from "./ajout-personne";
import { Catalogue } from "./catalogue";

// Les voix de l'équipe (catalogue, ajout d'une personne, ajout d'un modèle) : affiché dans la page « Voix » et ouvert sur
// place depuis l'accueil (bouton micro à gauche du formulaire)
export async function ContenuVoix() {
  const { supabase, profile } = await requireProfile();
  const { data, error } = await supabase.from("voix").select(CHAMPS_VOIX).order("par_defaut", { ascending: false }).order("nom");
  if (error)
    return (
      <p className="message-erreur">
        La base n&apos;est pas encore prête pour les voix : appliquez la migration <code>0014_voix.sql</code> dans Supabase (SQL
        Editor).
      </p>
    );
  return (
    <>
      <Catalogue voix={(data ?? []) as Voix[]} moi={profile.id} responsable={profile.role === "responsable"} />
      <AjoutPersonne />
      <AjoutModele />
    </>
  );
}
