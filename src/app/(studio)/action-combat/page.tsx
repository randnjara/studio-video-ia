import { Swords } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { requireProfile } from "@/lib/session";
import { lireBibliotheque } from "./actions";
import { ContenuCombat } from "./contenu";

export const metadata = { title: "Action & Combat Studio" };

// Scènes d'action de fiction, calculées sur le PC : Wan 2.2 (T2V, I2V, Animate, VACE), LTX-2.3 en secours, ComfyUI
export default async function PageActionCombat() {
  const [{ profile }, bibliotheque] = await Promise.all([requireProfile(), lireBibliotheque()]);
  return (
    <div className="flex flex-col gap-6">
      <EnTete Icone={Swords} titre="Action &amp; Combat" dore="Studio">
        Tout scénario : publicité, histoire, sport, nature, combats et cascades de fiction, à partir d&apos;un texte, d&apos;une image ou d&apos;une vidéo. Tout est calculé sur le PC du
          studio. Écrivez en malgache, en français ou en anglais.
      </EnTete>
      <ContenuCombat bibliotheque={bibliotheque} responsable={profile.role === "responsable" || Boolean(profile.super_admin)} />
    </div>
  );
}
