import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/session";
import { Atelier } from "./atelier";

export const metadata = { title: "Teny malagasy" };

export default async function PageTenyMalagasy() {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) redirect("/rapide");
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold">Teny malagasy</h1>
        <p className="text-sourdine">Ny fahazoan&apos;ny AI rehetra ny teny malagasy soratanao. Ny teny ahitsinao eto dia ampiasain&apos;ny studio rehetra.</p>
      </header>
      <Atelier />
    </div>
  );
}
