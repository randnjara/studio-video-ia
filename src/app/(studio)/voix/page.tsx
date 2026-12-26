import { Mic } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { ContenuVoix } from "./contenu";

// Les voix de l'équipe : celles fournies par défaut, et celles qu'on ajoute au fur et à mesure
export default function PageVoix() {
  return (
    <div className="flex flex-col gap-6">
      <EnTete Icone={Mic} titre="Studio" dore="d&apos;enregistrement">
        Toutes les voix utilisables dans le studio voix des projets (onglet « Studio voix » d&apos;un projet). Les voix marquées
          « effet » sont une voix de base passée dans la table de mixage. Les voix marquées ⚠ ne doivent pas servir à un usage
          commercial.
      </EnTete>
      <ContenuVoix />
    </div>
  );
}
