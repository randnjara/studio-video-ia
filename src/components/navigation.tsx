"use client";

import { AudioLines, Clapperboard, Folder, History, House, type LucideIcon, Megaphone, Mic, Swords, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { ICONES_GENRES } from "@/components/icones-genres";
import type { Genre } from "@/lib/genres";
import { usePathname, useSearchParams } from "next/navigation";

// style : icône du style de vidéo à la place de l'icône ; groupe : titre affiché avant la première entrée du groupe
export type Entree = { href: string; libelle: string; icone: keyof typeof ICONES; style?: Genre; groupe?: string };

const ICONES = {
  accueil: House,
  creer: Clapperboard,
  projets: Folder,
  voix: Mic,
  lipsync: AudioLines,
  publicite: Megaphone,
  film: Swords,
  historique: History,
  equipe: Users,
  compte: UserRound,
} satisfies Record<string, LucideIcon>;

// Menu principal : met en avant la page ouverte.
export function Navigation({ entrees }: { entrees: Entree[] }) {
  const chemin = usePathname();
  const parametres = useSearchParams();
  const modeProjet = parametres.get("mode") === "projet";
  const estActif = (href: string) => {
    if (href === "/rapide") return chemin === "/rapide" && !modeProjet;
    if (href === "/rapide?mode=projet") return chemin === "/rapide" && modeProjet;
    if (href === "/") return chemin === "/" || chemin.startsWith("/projets");
    return chemin.startsWith(href);
  };
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col md:gap-1.5 md:overflow-visible">
      {entrees.map((e, i) => {
        const actif = estActif(e.href);
        const Icone = e.style ? ICONES_GENRES[e.style] : ICONES[e.icone];
        const titre = e.groupe && entrees[i - 1]?.groupe !== e.groupe ? e.groupe : null;
        return (
          <div key={e.href} className="contents">
            {titre && <p className="hidden px-4 pt-2 text-xs font-semibold tracking-wide text-sourdine uppercase md:block">{titre}</p>}
            <Link
              href={e.href}
              className={`flex shrink-0 items-center gap-3 rounded-2xl whitespace-nowrap transition ${
                e.groupe ? "px-4 py-1.5 text-sm md:pl-6" : "px-4 py-3 text-[15px]"
              } font-medium ${
                actif ? "degrade font-semibold shadow-[0_6px_24px_-6px_var(--accent)]" : "text-encre/85 hover:bg-surface-2 hover:text-encre"
              }`}
            >
              <Icone aria-hidden className={`${e.groupe ? "size-[18px]" : "size-5"} shrink-0`} strokeWidth={actif ? 2.4 : 2} />
              {e.libelle}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}
