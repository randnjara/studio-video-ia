import { Cpu, KeyRound, Languages, SlidersHorizontal, Users, Wrench } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { EnTete } from "@/components/en-tete";
import { requireProfile } from "@/lib/session";
import { estAdmin, modeTechnique } from "@/lib/technique";
import { changerTechnique } from "./actions";

export const metadata = { title: "Administration" };

const PAGES = [
  { href: "/carte", nom: "Carte graphique", aide: "Ce que le PC calcule en ce moment", Icone: Cpu },
  { href: "/equipe", nom: "Collaborateurs", aide: "Comptes et droits", Icone: Users },
  { href: "/teny-malagasy", nom: "Teny malagasy", aide: "Mots que le studio comprend", Icone: Languages },
  { href: "/acces-api", nom: "Accès API", aide: "Clés pour vos programmes", Icone: KeyRound },
];

// Espace administrateur : réservé aux responsables
export default async function PageAdministration() {
  const { profile } = await requireProfile();
  if (!estAdmin(profile)) redirect("/rapide");
  const actif = await modeTechnique(profile);
  return (
    <div className="flex flex-col gap-6">
      <EnTete Icone={Wrench} titre="Espace" dore="Administrateur">
        Réservé aux responsables : ce que les autres personnes n&apos;ont pas besoin de voir.
      </EnTete>
      <section className="carte mx-auto flex w-full max-w-4xl flex-wrap items-center gap-4">
        <SlidersHorizontal className="size-8 text-accent" aria-hidden />
        <div className="min-w-60 flex-1">
          <h2 className="text-lg font-bold">Réglages techniques : {actif ? "affichés" : "cachés"}</h2>
          <p className="text-sm text-sourdine">
            Affichés, vous retrouvez dans les menus le nom des moteurs, leur choix à la main, le nombre d&apos;étapes, le guidage et la graine. Cachés, le studio choisit tout seul. Ce
            choix ne vaut que pour vous, sur cet appareil.
          </p>
        </div>
        <form action={changerTechnique}>
          <input type="hidden" name="actif" value={actif ? "0" : "1"} />
          <BoutonEnvoi className={actif ? "bouton-discret" : "bouton-creer"} enCours="…">{actif ? "Cacher" : "Afficher"}</BoutonEnvoi>
        </form>
      </section>
      <div className="mx-auto grid w-full max-w-4xl gap-3 sm:grid-cols-2">
        {PAGES.map(({ href, nom, aide, Icone }) => (
          <Link key={href} prefetch={false} href={href} className="carte flex items-center gap-3 hover:border-accent">
            <Icone className="size-7 text-accent" aria-hidden />
            <span>
              <span className="block font-semibold">{nom}</span>
              <span className="text-sm text-sourdine">{aide}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
