"use client";

import {
  ChevronDown,
  Clapperboard,
  Folder,
  History,
  House,
  ListOrdered,
  Mic,
  type LucideIcon,
  Megaphone,
  Music,
  PersonStanding,
  Plus,
  Settings,
  Swords,
  VenetianMask,
  Video,
  Wrench,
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
      { href: "/rapide", libelle: "Accueil", Icone: House },
      { href: "/projets", libelle: "Mes productions", Icone: Folder },
    ],
  },
  {
    titre: "Que voulez-vous créer ?",
    entrees: [
      { href: "/animation-voix", libelle: "Animer une image", Icone: PersonStanding },
      {
        href: "/creer/publicite",
        libelle: "Publicité & Produits",
        Icone: Megaphone,
        sous: [
          { href: "/creer/publicite", libelle: "Publicité" },
          { href: "/creer/explication", libelle: "Explication & Formation" },
          { href: "/creer/mariage", libelle: "Événement & Mariage" },
        ],
      },
      {
        href: "/creer/drame",
        libelle: "Film & Histoire",
        Icone: Clapperboard,
        sous: [
          { href: "/creer/drame", libelle: "Film & Série" },
          { href: "/creer/histoire", libelle: "Histoire & Court métrage" },
          { href: "/omni", libelle: "Histoire avec vos images" },
        ],
      },
      {
        href: "/action-combat",
        libelle: "Action & Effets",
        Icone: Swords,
        sous: [
          { href: "/action-combat", libelle: "Action & Combat" },
          { href: "/creer/action", libelle: "Cascades rapides" },
        ],
      },
      {
        href: "/interview",
        libelle: "Dialogue & Interview",
        Icone: Video,
        sous: [
          { href: "/lipsync", libelle: "Faire parler une photo" },
          { href: "/interview", libelle: "Interview & Reportage" },
          { href: "/creer/temoignage", libelle: "Témoignage rapide" },
          { href: "/creer/vlog", libelle: "Vlog rapide" },
        ],
      },
      {
        href: "/clip-musical",
        libelle: "Musique & Clip",
        Icone: Music,
        sous: [
          { href: "/clip-musical", libelle: "Clip musical" },
          { href: "/creer/clip", libelle: "Performance rapide" },
        ],
      },
    ],
  },
  {
    titre: "Outils",
    entrees: [
      { href: "/voix", libelle: "Studio d'enregistrement", Icone: Mic },
      { href: "/changer-voix", libelle: "Changeur de voix", Icone: VenetianMask },
      { href: "/rapide?mode=projet", libelle: "Projet étape par étape", Icone: ListOrdered },
    ],
  },
  {
    entrees: [
      { href: "/historique", libelle: "Historique", Icone: History },
      ...(equipe ? [{ href: "/administration", libelle: "Administration", Icone: Wrench }] : []),
      { href: "/compte", libelle: "Préférences", Icone: Settings },
    ],
  },
];

function useActif() {
  const chemin = usePathname();
  const modeProjet = useSearchParams().get("mode") === "projet";
  return (href: string) => {
    if (href === "/rapide") return chemin === "/rapide" && !modeProjet;
    if (href === "/administration") return ["/administration", "/carte", "/equipe", "/teny-malagasy", "/acces-api"].some((p) => chemin.startsWith(p));
    if (href === "/rapide?mode=projet") return chemin === "/rapide" && modeProjet;
    if (href === "/projets") return chemin.startsWith("/projets");
    return chemin === href || chemin.startsWith(`${href}/`);
  };
}

const LIGNE = "flex shrink-0 items-center gap-3.5 rounded-xl border-[1.5px] px-3 py-2 text-[15px] font-medium whitespace-nowrap transition md:gap-3 md:py-0.5 md:pr-1 md:text-[14.5px] md:leading-5 md:tracking-tight";
const ACTIF = "degrade border-[#e58bff] font-bold shadow-[0_0_18px_rgb(190_60_255/0.65)] md:py-[5px]";
const REPOS = "border-transparent text-encre/95 hover:bg-surface-2 hover:text-encre";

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
            <Link prefetch={false}
              key={s.href}
              href={s.href}
              className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-[15px] transition md:py-0.5 md:text-sm ${actif(s.href) ? "font-semibold text-encre" : "text-encre/80 hover:text-encre"}`}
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

// prefetch={false} : sinon chaque affichage demande aussi les pages du menu à Cloudflare, dont le calcul gratuit est
// limité (erreurs 503 / 1102). La page est demandée au clic.
export function Navigation({ equipe }: { equipe: boolean }) {
  const actif = useActif();
  const liste = sections(equipe);
  return (
    <>
      {/* Ordinateur : sections et groupes */}
      <nav className="hidden flex-col gap-1 md:flex">
        <Link prefetch={false} href="/rapide#creation" className="degrade mx-1 mb-1 flex items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#e58bff] px-4 py-1.5 text-lg font-bold shadow-[0_0_20px_rgb(190_60_255/0.6)]">
          <Plus aria-hidden className="size-5" /> Nouvelle vidéo
        </Link>
        {liste.map((s, i) => (
          <div key={s.titre ?? i} className={`flex flex-col gap-0.5 ${s.titre ? "" : "border-t border-ligne pt-1.5"}`}>
            {s.titre && <p className="titre mb-0.5 rounded-lg bg-linear-to-r from-[#5a1fc0]/80 to-[#5a1fc0]/10 px-2.5 py-px text-[15px] leading-6 tracking-tight whitespace-nowrap text-[#eeb0ff] uppercase">{s.titre}</p>}
            {s.entrees.map((e) =>
              e.sous ? (
                <Groupe key={e.libelle} e={e} actif={actif} />
              ) : (
                <Link prefetch={false} key={e.href} href={e.href} className={`${LIGNE} ${actif(e.href) ? ACTIF : REPOS}`}>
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
        <Link prefetch={false} href="/rapide#creation" className={`${LIGNE} degrade`}>
          <Plus aria-hidden className="size-5" /> Nouveau
        </Link>
        {liste.flatMap((s) => s.entrees.flatMap((e) => (e.sous ? e.sous.map((x) => ({ ...x, Icone: e.Icone })) : [e]))).map((e) => (
          <Link prefetch={false} key={e.href + e.libelle} href={e.href} className={`${LIGNE} ${actif(e.href) ? ACTIF : REPOS}`}>
            <e.Icone aria-hidden className="size-5 shrink-0" />
            {e.libelle}
          </Link>
        ))}
      </nav>
    </>
  );
}

// En haut à droite, sur le bandeau : le compte, le thème et la déconnexion (les pages sont dans le menu de gauche)
export function BarreHaut({ initiale, nom, role, children }: { initiale: string; nom: string; role: string; children?: React.ReactNode }) {
  return (
    <div data-theme="dark" className="absolute top-1.5 right-4 z-10 hidden items-center gap-1 text-encre md:flex">
      <Link prefetch={false} href="/compte" className="flex items-center gap-3 rounded-full bg-[#0b0536]/70 py-0.5 pr-0.5 pl-3 text-[15px] font-semibold hover:bg-surface-2" title={`Préférences · ${nom}`}>
        {role}
        <span className="flex size-9 items-center justify-center rounded-full border border-[#d79bff] bg-linear-to-br from-[#c62be8] to-[#5d1fe0] text-base font-bold shadow-[0_0_14px_rgb(190_60_255/0.7)]">{initiale}</span>
      </Link>
      {children}
    </div>
  );
}
