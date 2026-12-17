import { ContenuLipsync } from "./contenu";

// Menu « Lip-sync » : faire parler une personne d'une photo ou d'une vidéo (tout se passe ici).
export default function PageLipsync() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">👄 Lip-sync</h1>
        <p className="text-sm text-sourdine">
          Une photo ou une vidéo d&apos;une personne + une voix (texte, fichier audio ou micro) : la personne dit cette voix, bouche
          synchronisée. Écrivez les gestes voulus, ou laissez vide : elle fait d&apos;elle-même des gestes naturels. La vidéo finie
          s&apos;affiche ici.
        </p>
      </div>
      <ContenuLipsync />
    </div>
  );
}
