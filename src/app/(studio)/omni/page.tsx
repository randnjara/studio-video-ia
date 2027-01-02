import { Images } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { ContenuOmni } from "./contenu";

export const metadata = { title: "Histoire avec vos images" };

// Plusieurs images de référence + une histoire = une vidéo en plusieurs scènes, avec les mêmes personnes, objets et lieux
export default function PageOmni() {
  return (
    <div className="flex flex-col gap-6">
      <EnTete Icone={Images} titre="Histoire avec" dore="vos images">
        Donnez vos images (personnes, lieux, produits, vêtements…) et écrivez l&apos;histoire. Le studio reconnaît chaque image, partage l&apos;histoire en
        scènes, garde les mêmes personnes et laisse les objets là où ils ont été posés, puis assemble la vidéo.
      </EnTete>
      <ContenuOmni />
    </div>
  );
}
