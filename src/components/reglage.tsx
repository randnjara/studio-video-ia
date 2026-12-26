import type { LucideIcon } from "lucide-react";

// Un réglage : son carré d'icône à gauche, son contenu à droite
export function Reglage({ Icone, children }: { Icone: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="tuile mt-0.5" aria-hidden>
        <Icone className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
