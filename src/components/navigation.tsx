"use client";

import { Clapperboard, Folder, History, House, type LucideIcon, Mic, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useMenuActif } from "./menu-actif";

export type Entree = { href: string; libelle: string; icone: keyof typeof ICONES };

const ICONES = {
  accueil: House,
  creer: Clapperboard,
  projets: Folder,
  voix: Mic,
  historique: History,
  equipe: Users,
  compte: UserRound,
} satisfies Record<string, LucideIcon>;

// Menu principal : met en avant la page ouverte.
export function Navigation({ entrees }: { entrees: Entree[] }) {
  const chemin = usePathname();
  const parametres = useSearchParams();
  const modeProjet = parametres.get("mode") === "projet";
  const force = useMenuActif();
  const estActif = (href: string) => {
    // Page d'un projet : « Nouveau projet » s'il est en cours, « Projets » s'il a des vidéos faites (connu au chargement)
    if (chemin.startsWith("/projets")) return href === force;
    if (href === "/rapide") return chemin === "/rapide" && !modeProjet;
    if (href === "/rapide?mode=projet") return chemin === "/rapide" && modeProjet;
    if (href === "/") return chemin === "/";
    return chemin.startsWith(href);
  };
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col md:gap-1.5 md:overflow-visible">
      {entrees.map((e) => {
        const actif = estActif(e.href);
        const Icone = ICONES[e.icone];
        return (
          <Link
            key={e.href}
            href={e.href}
            className={`flex shrink-0 items-center gap-3 rounded-2xl px-4 py-3 text-[15px] font-medium whitespace-nowrap transition ${
              actif ? "degrade font-semibold shadow-[0_6px_24px_-6px_var(--accent)]" : "text-encre/85 hover:bg-surface-2 hover:text-encre"
            }`}
          >
            <Icone aria-hidden className="size-5 shrink-0" strokeWidth={actif ? 2.4 : 2} />
            {e.libelle}
          </Link>
        );
      })}
    </nav>
  );
}
