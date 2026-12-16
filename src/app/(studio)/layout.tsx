import { GENRES, LISTE_GENRES } from "@/lib/genres";
import { CircleCheck, Power } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { Navigation, type Entree } from "@/components/navigation";
import { ChoixTheme } from "@/components/theme";
import { requireProfile } from "@/lib/session";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireProfile();

  // « Accueil » : la page de création rapide ; « Nouveau projet » : un projet fait plan par plan
  const entrees: Entree[] = [
    { href: "/rapide", libelle: "Accueil", icone: "accueil" },
    // Un menu par style de vidéo (publicité, action, drame…), regroupés sous « Créer »
    ...LISTE_GENRES.map((g): Entree => ({ href: `/creer/${g}`, libelle: GENRES[g].libelle, icone: "creer", emoji: GENRES[g].icone, groupe: "Créer une vidéo" })),
    { href: "/rapide?mode=projet", libelle: "Nouveau projet", icone: "creer" },
    { href: "/", libelle: "Projets", icone: "projets" },
    { href: "/voix", libelle: "Voix IA", icone: "voix" },
    { href: "/lipsync", libelle: "Lip-sync", icone: "lipsync" },
    { href: "/historique", libelle: "Historique", icone: "historique" },
    ...(profile.role === "responsable" ? [{ href: "/equipe", libelle: "Équipe", icone: "equipe" } as Entree] : []),
    { href: "/compte", libelle: "Mon compte", icone: "compte" },
  ];
  const role = profile.super_admin ? "Super-admin" : profile.role === "responsable" ? "Responsable" : "Membre";
  const navigation = (
    <Suspense fallback={null}>
      <Navigation entrees={entrees} />
    </Suspense>
  );

  return (
    <div className="min-h-screen md:flex">
      <aside className="sticky top-0 z-10 flex flex-col gap-3 border-b border-ligne bg-surface/80 px-4 py-3 backdrop-blur md:h-screen md:w-72 md:shrink-0 md:gap-6 md:overflow-y-auto md:border-r md:border-b-0 md:px-5 md:py-7">
        <Link href="/rapide" className="flex items-center gap-3 px-1">
          <span className="degrade flex size-12 shrink-0 items-center justify-center rounded-2xl shadow-[0_6px_24px_-6px_var(--accent)]">
            <svg viewBox="0 0 24 24" className="ml-0.5 size-6 fill-white" aria-hidden>
              <path d="M7 4.5v15l12.5-7.5z" />
            </svg>
          </span>
          <span className="leading-tight">
            <span className="block text-xl font-bold tracking-tight">Studio Vidéo IA</span>
            <span className="hidden text-xs text-sourdine md:block">Créez. Animez. Montez. Partagez.</span>
          </span>
        </Link>
        {navigation}
        <div className="hidden flex-col gap-4 md:mt-auto md:flex">
          <div className="border-t border-ligne" />
          <div className="rounded-2xl border border-succes/25 bg-succes-doux/60 px-4 py-3">
            <p className="flex items-center gap-2 font-semibold">
              <CircleCheck className="size-5 fill-succes text-surface" aria-hidden /> 100% Gratuit à vie
            </p>
            {["Sans abonnement", "Sans limite", "Sur votre PC"].map((t) => (
              <p key={t} className="mt-1.5 flex items-center gap-2 text-sm text-encre/85">
                <span className="text-succes" aria-hidden>
                  ✓
                </span>
                {t}
              </p>
            ))}
          </div>
          <ChoixTheme />
          <div className="flex items-center gap-3 rounded-2xl bg-surface-2/60 px-3 py-2.5">
            <span className="degrade flex size-11 shrink-0 items-center justify-center rounded-full text-lg font-bold">
              {(profile.display_name || profile.username || "?").slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{profile.display_name || profile.username}</span>
              <span className="block truncate text-sm text-sourdine">
                {role} · {profile.username}
              </span>
            </span>
          </div>
          <form action="/auth/deconnexion" method="post">
            <BoutonEnvoi className="bouton-danger w-full" enCours="Déconnexion…">
              <Power className="size-4" aria-hidden /> Se déconnecter
            </BoutonEnvoi>
          </form>
        </div>
        <div className="flex items-center gap-2 md:hidden">
          <div className="flex-1">
            <ChoixTheme />
          </div>
          <form action="/auth/deconnexion" method="post">
            <BoutonEnvoi className="bouton-danger" enCours="…">
              <Power className="size-4" aria-hidden />
            </BoutonEnvoi>
          </form>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-[1600px] min-w-0 px-4 py-6 md:px-8 md:py-8">{children}</main>
    </div>
  );
}
