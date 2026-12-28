import { KeyRound } from "lucide-react";
import { redirect } from "next/navigation";
import { EnTete } from "@/components/en-tete";
import { requireProfile } from "@/lib/session";
import { Cles } from "./cles";

export const metadata = { title: "Accès API" };

export default async function PageAccesApi() {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) redirect("/rapide");
  return (
    <div className="flex flex-col gap-4">
      <EnTete Icone={KeyRound} titre="Accès" dore="API">
        Vos autres programmes peuvent demander des vidéos au studio. Chaque programme a sa clé, que vous pouvez couper à tout moment.
      </EnTete>
      <div className="mx-auto w-full max-w-5xl">
        <Cles />
      </div>
    </div>
  );
}
