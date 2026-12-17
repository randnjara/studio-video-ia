import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/session";
import { SuiviCarte } from "./suivi";

export const metadata = { title: "Carte graphique" };

export default async function PageCarte() {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) redirect("/rapide");
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold">Carte graphique</h1>
        <p className="text-sourdine">Qui utilise la carte du PC en ce moment. Mis à jour toutes les 5 secondes.</p>
      </header>
      <SuiviCarte />
    </div>
  );
}
