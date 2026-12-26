import { Languages } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/session";
import { Atelier } from "./atelier";

export const metadata = { title: "Teny malagasy" };

export default async function PageTenyMalagasy() {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) redirect("/rapide");
  return (
    <div className="flex flex-col gap-4">
      <EnTete Icone={Languages} titre="Teny" dore="malagasy">
        Ny fahazoan&apos;ny AI rehetra ny teny malagasy soratanao. Ny teny ahitsinao eto dia ampiasain&apos;ny studio rehetra.
      </EnTete>
      <div className="mx-auto w-full max-w-5xl">
        <Atelier />
      </div>
    </div>
  );
}
