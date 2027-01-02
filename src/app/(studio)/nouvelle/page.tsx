import { Sparkles } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { BESOINS, type Besoin } from "@/lib/orchestre-types";
import { NouvelleVideo } from "./formulaire";

export const metadata = { title: "Nouvelle vidéo" };

// Une seule porte d'entrée : la personne dit ce qu'elle veut, le studio choisit comment le faire
export default async function PageNouvelle({ searchParams }: { searchParams: Promise<{ besoin?: string }> }) {
  const { besoin } = await searchParams;
  return (
    <div className="flex flex-col gap-4">
      <EnTete Icone={Sparkles} titre="Nouvelle" dore="vidéo">
        Dites ce que vous voulez voir, en malgache, en français ou en anglais. Le studio regarde vos images, choisit comment faire et lance la création.
      </EnTete>
      <NouvelleVideo depart={besoin && Object.hasOwn(BESOINS, besoin) ? (besoin as Besoin) : "auto"} />
    </div>
  );
}
