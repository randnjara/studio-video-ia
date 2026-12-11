import { requireProfile } from "@/lib/session";
import { CreationRapide } from "./creation-rapide";

export default async function PageRapide() {
  await requireProfile();
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight">Que voulez-vous créer ?</h1>
        <p className="mt-1 text-sourdine">Une photo, une phrase : le studio fait la vidéo. Gratuit, sur votre PC.</p>
      </div>
      <CreationRapide />
    </div>
  );
}
