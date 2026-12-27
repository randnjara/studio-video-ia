import { Disc3 } from "lucide-react";
import { EnTete } from "@/components/en-tete";
import { ContenuClip } from "./contenu";

export const metadata = { title: "Clip musical" };

// Une chanson + des photos = un clip monté sur la musique : plans chantés, danse, décors
export default function PageClipMusical() {
  return (
    <div className="flex flex-col gap-6">
      <EnTete Icone={Disc3} titre="Clip" dore="musical">
        Ajoutez la chanson et une photo de la personne qui chante. Le studio partage la chanson en plans (chant, danse, histoire), coupe sur la musique et
        monte le clip. La chanson n&apos;est pas modifiée.
      </EnTete>
      <ContenuClip />
    </div>
  );
}
