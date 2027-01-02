import { Check, CircleCheck, Power } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { BarreHaut, Navigation } from "@/components/navigation";
import { ChoixTheme } from "@/components/theme";
import { requireProfile } from "@/lib/session";
import { ModeTechnique } from "@/components/technique";
import { estAdmin, modeTechnique } from "@/lib/technique";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireProfile();

  const role = profile.super_admin ? "Super-admin" : profile.role === "responsable" ? "Responsable" : "Membre";
  const navigation = (
    <Suspense fallback={null}>
      <Navigation equipe={estAdmin(profile)} />
    </Suspense>
  );

  const nom = profile.display_name || profile.username || "";
  const technique = await modeTechnique(profile);
  return (
    <div className="min-h-screen md:flex">
      {/* Menu toujours sur fond nuit, comme le logo, même en thème clair */}
      <aside data-theme="dark" className="menu sticky top-0 z-20 flex flex-col gap-2 px-4 py-2 text-encre md:h-screen md:w-64 md:shrink-0 md:overflow-x-hidden md:overflow-y-auto md:px-2.5 md:pt-1 md:pb-0">
        <Link prefetch={false} href="/rapide" className="flex items-center gap-3 md:flex-col md:gap-0" title="Accueil du studio">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/logo-neon.png" alt="" aria-hidden className="h-12 w-auto md:h-[74px]" />
          <span className="text-center leading-none">
            <span className="titre block text-2xl font-black md:text-[2rem] md:leading-8">STUDIO</span>
            <span className="hidden text-[15px] leading-[1.1] md:block">
              Production
              <br />
              audiovisuelle
            </span>
          </span>
        </Link>
        {navigation}
        <div className="relative -mx-2.5 mt-auto hidden px-4 pb-4 md:block">
          <div className="rounded-xl border-[1.5px] border-[#1fae95] bg-linear-to-br from-[#04403f] to-[#04143a] px-4 py-1.5 shadow-[0_0_16px_rgb(30_200_160/0.3)]">
            <p className="flex items-center gap-2 text-base font-bold whitespace-nowrap">
              <CircleCheck className="size-6 fill-succes text-[#04303a]" aria-hidden /> 100% Gratuit à vie
            </p>
            {["Sans abonnement", "Sans limite", "Sur votre PC"].map((t) => (
              <p key={t} className="flex items-center gap-2.5 pl-0.5 text-[15px] leading-[1.4]">
                <Check className="size-5 text-succes" strokeWidth={3.5} aria-hidden />
                {t}
              </p>
            ))}
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/ruban-neon.png" alt="" aria-hidden className="pointer-events-none absolute bottom-0 left-0 w-full" />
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
      <main className="relative min-w-0 flex-1 px-4 pb-6">
        <Suspense fallback={null}>
          <BarreHaut initiale={(nom || "?").slice(0, 1).toUpperCase()} nom={nom} role={role}>
            <ChoixTheme petit />
            <form action="/auth/deconnexion" method="post">
              <BoutonEnvoi className="rounded-lg bg-[#0b0536]/70 p-2 text-alerte transition hover:bg-surface-2" enCours="…" titre="Se déconnecter">
                <Power className="size-5" aria-hidden />
              </BoutonEnvoi>
            </form>
          </BarreHaut>
        </Suspense>
        <ModeTechnique actif={technique}>{children}</ModeTechnique>
      </main>
    </div>
  );
}
