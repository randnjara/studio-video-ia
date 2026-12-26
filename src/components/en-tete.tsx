import type { LucideIcon } from "lucide-react";

// Bandeau du haut d'une page : icône, titre (dernier mot doré) et une phrase, sur le décor du studio.
// « onglets » : garde la place des onglets que la page pose en bas du bandeau.
export function EnTete({ Icone, titre, dore, children, onglets }: { Icone: LucideIcon; titre: string; dore?: string; children?: React.ReactNode; onglets?: boolean }) {
  return (
    <header data-theme="dark" className={`entete -mx-4 px-4 pt-3 pb-3 md:min-h-[131px] md:pt-1 ${onglets ? "xl:pb-[52px]" : ""}`}>
      <div className="flex items-start gap-4 md:pr-56 xl:pr-[470px]">
        <span className="tuile mt-1.5 size-11 rounded-xl md:size-14" aria-hidden>
          <Icone className="size-6 md:size-8" />
        </span>
        <div className="min-w-0">
          <h1 className="titre text-2xl leading-tight font-black tracking-tight break-words md:text-[2.1rem]">
            {titre} {dore ? <span className="text-or">{dore}</span> : null}
          </h1>
          {children ? <div className="text-sm leading-[1.3] text-encre/90">{children}</div> : null}
        </div>
      </div>
    </header>
  );
}
