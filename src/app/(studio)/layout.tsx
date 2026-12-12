import Link from "next/link";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { Navigation, type Entree } from "@/components/navigation";
import { ChoixTheme } from "@/components/theme";
import { requireProfile } from "@/lib/session";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireProfile();

  const entrees: Entree[] = [
    { href: "/rapide", libelle: "Créer une vidéo", icone: "🏠" },
    { href: "/", libelle: "Projets", icone: "🎬" },
    { href: "/voix", libelle: "Voix", icone: "🎙" },
    { href: "/historique", libelle: "Historique", icone: "🧾" },
    ...(profile.role === "responsable" ? [{ href: "/equipe", libelle: "Équipe", icone: "👥" }] : []),
    { href: "/compte", libelle: "Mon compte", icone: "🔑" },
  ];

  return (
    <div className="min-h-screen md:flex">
      <aside className="sticky top-0 z-10 flex flex-col gap-3 border-b border-ligne bg-surface px-4 py-3 md:h-screen md:w-64 md:shrink-0 md:gap-6 md:border-r md:border-b-0 md:py-6">
        <div className="flex items-center justify-between">
          <Link href="/rapide" className="flex items-center gap-3">
            <span className="degrade flex size-10 items-center justify-center rounded-xl text-lg shadow-md">▶</span>
            <span className="leading-tight">
              <span className="block text-lg font-bold tracking-tight">Studio Vidéo IA</span>
              <span className="hidden text-xs text-sourdine md:block">Créez. Montez. Partagez.</span>
            </span>
          </Link>
        </div>
        <Navigation entrees={entrees} />
        <div className="hidden flex-col gap-1 md:mt-auto md:flex">
          <ChoixTheme />
          <div className="mt-2 flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2">
            <span className="degrade flex size-10 shrink-0 items-center justify-center rounded-full font-bold">
              {(profile.display_name || profile.username || "?").slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0">
            <p className="truncate text-sm font-semibold">{profile.display_name}</p>
            <p className="truncate text-xs text-sourdine">
              {profile.super_admin ? "Super-admin" : profile.role === "responsable" ? "Responsable" : "Membre"} ·{" "}
              {profile.username}
            </p>
            </span>
          </div>
          <form action="/auth/deconnexion" method="post">
            <BoutonEnvoi className="bouton-danger w-full justify-start" enCours="Déconnexion…">
              Se déconnecter
            </BoutonEnvoi>
          </form>
        </div>
        <div className="flex items-center gap-2 md:hidden">
          <div className="flex-1">
            <ChoixTheme />
          </div>
          <form action="/auth/deconnexion" method="post">
            <BoutonEnvoi className="bouton-danger" enCours="…">
              Se déconnecter
            </BoutonEnvoi>
          </form>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-[1600px] min-w-0 px-4 py-6 md:px-8 md:py-10">{children}</main>
    </div>
  );
}
