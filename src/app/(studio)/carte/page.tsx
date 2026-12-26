import { Cpu } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/session";
import { SuiviCarte } from "./suivi";

export const metadata = { title: "Carte graphique" };

export default async function PageCarte() {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) redirect("/rapide");
  return (
    <div className="flex flex-col gap-4">
      <EnTete Icone={Cpu} titre="Carte" dore="graphique">
        Qui utilise la carte du PC en ce moment. Mis à jour toutes les 5 secondes.
      </EnTete>
      <div className="mx-auto w-full max-w-5xl">
        <SuiviCarte />
      </div>
    </div>
  );
}
