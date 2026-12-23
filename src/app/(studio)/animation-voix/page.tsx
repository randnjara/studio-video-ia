import { ContenuAnimation } from "./contenu";

// Menu « Animation & Voix » : une image s'anime (Wan 2.2), puis la bouche suit la voix (LatentSync). Tout se passe ici.
export default function PageAnimationVoix() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Animation & Voix</h1>
        <p className="text-sm text-sourdine">
          Une image + les mouvements décrits + une voix : Wan 2.2 crée les gestes, puis LatentSync fait suivre la voix à la bouche, sans
          toucher au reste de l&apos;image. Vous pouvez aussi importer une vidéo déjà faite, pour la bouche seulement.
        </p>
      </div>
      <ContenuAnimation />
    </div>
  );
}
