import { PersonStanding } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { ContenuAnimation } from "./contenu";

// Menu « Animation & Voix » : une image s'anime (Wan 2.2), puis la bouche suit la voix (LatentSync). Tout se passe ici.
export default function PageAnimationVoix() {
  return (
    <div className="flex flex-col gap-3">
      <EnTete Icone={PersonStanding} titre="Animation &amp;" dore="Voix" onglets>
        Une image + les mouvements décrits + une voix : Wan 2.2 crée les gestes, puis LatentSync fait suivre la voix à la bouche, sans
          toucher au reste de l&apos;image. Vous pouvez aussi importer une vidéo déjà faite, pour la bouche seulement.
      </EnTete>
      <ContenuAnimation />
    </div>
  );
}
