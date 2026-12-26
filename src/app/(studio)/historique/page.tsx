import { History } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { ListeHistorique } from "./liste";

// 🧾 Historique : tous les travaux serveur de l'équipe (ceux des projets que l'on voit) et la vie des serveurs
export default async function PageHistorique({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <div className="flex flex-col gap-4">
      <EnTete Icone={History} titre="Historique">
        Tout ce qui passe par un serveur : voix, découpe, Whisper, photos, vidéos, lip-sync, avec chaque étape, sa durée,
          qui l&apos;a lancé et l&apos;erreur éventuelle. Les arrêts, redémarrages et nouvelles images des serveurs y sont aussi.
      </EnTete>
      <ListeHistorique filtres={sp} base="/historique" />
    </div>
  );
}
