"use client";

import {
  AudioLines,
  CalendarHeart,
  ChevronDown,
  Clapperboard,
  Folder,
  GraduationCap,
  History,
  LayoutGrid,
  type LucideIcon,
  Megaphone,
  Mic,
  Music,
  Plus,
  Settings,
  Users,
  Video,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";

// Menu du studio : sections (espace de travail, atelier de création, outils), groupes dépliables pour les styles proches.
// Chaque icône n'est utilisée qu'une fois ; les sous-entrées n'ont qu'une puce.

type Lien = { href: string; libelle: string };
type Entree = Lien & { Icone: LucideIcon; sous?: Lien[] };
type Section = { titre?: string; entrees: Entree[] };

const sections = (equipe: boolean): Section[] => [
  {
    titre: "Espace de travail",
    entrees: [
      { href: "/rapide", libelle: "Vue d'ensemble", Icone: LayoutGrid },
      { href: "/", libelle: "Mes productions", Icone: Folder },
    ],
  },
  {
    titre: "Atelier de création",
    entrees: [
      {
        href: "/creer/drame",
        libelle: "Cinéma & Fiction",
        Icone: Clapperboard,
        sous: [
          { href: "/creer/drame", libelle: "Film & Série" },
          { href: "/creer/action", libelle: "Action & Cascades" },
          { href: "/creer/histoire", libelle: "Histoire & Court métrage" },
        ],
      },
      { href: "/creer/publicite", libelle: "Communication & Publicité", Icone: Megaphone },
      { href: "/creer/mariage", libelle: "Événementiel", Icone: CalendarHeart },
      { href: "/creer/clip", libelle: "Musique & Performance", Icone: Music },
      {
        href: "/creer/temoignage",
        libelle: "Interview & Reportage",
        Icone: Video,
        sous: [
          { href: "/creer/temoignage", libelle: "Témoignage face caméra" },
          { href: "/creer/vlog", libelle: "Vlog & Souvenirs" },
        ],
      },
      { href: "/creer/explication", libelle: "Éducation & Formation", Icone: GraduationCap },
    ],
  },
  {
    titre: "Outils de production",
    entrees: [
      { href: "/voix", libelle: "Studio d'enregistrement", Icone: Mic },
      { href: "/lipsync", libelle: "Doublage & Synchronisation", Icone: AudioLines },
    ],
  },
  {
    entrees: [
      { href: "/historique", libelle: "Historique", Icone: History },
      ...(equipe ? [{ href: "/equipe", libelle: "Collaborateurs", Icone: Users }] : []),
      { href: "/compte", libelle: "Préférences", Icone: Settings },
    ],
  },
];

function useActif() {
  const chemin = usePathname();
  const modeProjet = useSearchParams().get("mode") === "projet";
  return (href: string) => {
    if (href === "/rapide") return chemin === "/rapide" && !modeProjet;
    if (href === "/rapide?mode=projet") return chemin === "/rapide" && modeProjet;
    if (href === "/") return chemin === "/" || chemin.startsWith("/projets");
    return chemin === href || chemin.startsWith(`${href}/`);
  };
}

const LIGNE = "flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium whitespace-nowrap transition";
const ACTIF = "bg-accent/20 text-encre ring-1 ring-accent/40";
const REPOS = "text-encre/85 hover:bg-surface-2 hover:text-encre";

function Groupe({ e, actif }: { e: Entree; actif: (href: string) => boolean }) {
  const dedans = (e.sous ?? []).some((s) => actif(s.href));
  const [ouvert, setOuvert] = useState(dedans);
  return (
    <div className={`rounded-xl ${ouvert ? "bg-surface-2/40" : ""}`}>
      <button type="button" onClick={() => setOuvert(!ouvert)} className={`${LIGNE} w-full ${dedans ? ACTIF : REPOS}`} aria-expanded={ouvert}>
        <e.Icone aria-hidden className="size-5 shrink-0" />
        <span className="flex-1 text-left">{e.libelle}</span>
        <ChevronDown aria-hidden className={`size-4 shrink-0 transition ${ouvert ? "rotate-180" : ""}`} />
      </button>
      {ouvert && (
        <div className="flex flex-col py-1 pl-11">
          {e.sous!.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-[15px] transition ${actif(s.href) ? "font-semibold text-encre" : "text-encre/80 hover:text-encre"}`}
            >
              <span aria-hidden className={`size-1.5 rounded-full ${actif(s.href) ? "bg-accent" : "bg-accent/60"}`} />
              {s.libelle}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function Navigation({ equipe }: { equipe: boolean }) {
  const actif = useActif();
  const liste = sections(equipe);
  return (
    <>
      {/* Ordinateur : sections et groupes */}
      <nav className="hidden flex-col gap-4 md:flex">
        <Link href="/rapide?mode=projet" className="degrade flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-semibold shadow-[0_6px_24px_-6px_var(--accent)]">
          <Plus aria-hidden className="size-5" /> Nouveau projet
        </Link>
        {liste.map((s, i) => (
          <div key={s.titre ?? i} className={`flex flex-col gap-0.5 ${s.titre ? "" : "border-t border-ligne pt-3"}`}>
            {s.titre && <p className="px-3 pb-1.5 text-xs font-semibold tracking-wider text-accent uppercase">{s.titre}</p>}
            {s.entrees.map((e) =>
              e.sous ? (
                <Groupe key={e.libelle} e={e} actif={actif} />
              ) : (
                <Link key={e.href} href={e.href} className={`${LIGNE} ${actif(e.href) ? ACTIF : REPOS}`}>
                  <e.Icone aria-hidden className="size-5 shrink-0" />
                  {e.libelle}
                </Link>
              ),
            )}
          </div>
        ))}
      </nav>
      {/* Téléphone : une seule ligne qui défile */}
      <nav className="flex gap-1 overflow-x-auto md:hidden">
        <Link href="/rapide?mode=projet" className={`${LIGNE} degrade`}>
          <Plus aria-hidden className="size-5" /> Nouveau
        </Link>
        {liste.flatMap((s) => s.entrees.flatMap((e) => (e.sous ? e.sous.map((x) => ({ ...x, Icone: e.Icone })) : [e]))).map((e) => (
          <Link key={e.href + e.libelle} href={e.href} className={`${LIGNE} ${actif(e.href) ? ACTIF : REPOS}`}>
            <e.Icone aria-hidden className="size-5 shrink-0" />
            {e.libelle}
          </Link>
        ))}
      </nav>
    </>
  );
}

// Barre du haut : accès rapides et compte
export function BarreHaut({ initiale, nom }: { initiale: string; nom: string }) {
  const actif = useActif();
  const onglets = [
    { href: "/rapide", libelle: "Accueil", Icone: LayoutGrid },
    { href: "/", libelle: "Projets", Icone: Folder },
    { href: "/historique", libelle: "Historique", Icone: History },
  ];
  return (
    <div className="mb-6 hidden items-center justify-between gap-4 border-b border-ligne pb-4 md:flex">
      <div className="flex items-center gap-2">
        {onglets.map((o) => (
          <Link key={o.href} href={o.href} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-[15px] font-medium transition ${actif(o.href) ? ACTIF : REPOS}`}>
            <o.Icone aria-hidden className="size-5" /> {o.libelle}
          </Link>
        ))}
      </div>
      <Link href="/compte" className="flex items-center gap-3 rounded-full py-1 pr-1 pl-3 text-[15px] font-medium text-encre/85 hover:bg-surface-2" title="Préférences">
        {nom}
        <span className="degrade flex size-10 items-center justify-center rounded-full text-base font-bold">{initiale}</span>
      </Link>
    </div>
  );
}
