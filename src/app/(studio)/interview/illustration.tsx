import { Briefcase, Camera, Clapperboard, Footprints, MessagesSquare, Podcast, Scale, SlidersHorizontal, UserRound, type LucideIcon } from "lucide-react";
import type { TypeInterview } from "@/lib/interview-types";

export const ICONES: Record<TypeInterview, LucideIcon> = {
  temoignage: UserRound,
  classique: MessagesSquare,
  trottoir: Footprints,
  podcast: Podcast,
  corporate: Briefcase,
  documentaire: Clapperboard,
  debat: Scale,
  vlog: Camera,
  personnalisee: SlidersHorizontal,
};

// Petite scène dessinée : personnes (x, taille), et ce qui distingue le type (table, micros, ville, montagne…)
const GENS: Record<TypeInterview, [number, number][]> = {
  temoignage: [[100, 1.3]],
  classique: [[62, 1], [138, 1]],
  trottoir: [[70, 1.05], [118, 1.05]],
  podcast: [[60, 1], [140, 1]],
  corporate: [[80, 1.2]],
  documentaire: [[132, 1.1]],
  debat: [[40, 0.8], [100, 0.9], [160, 0.8]],
  vlog: [[92, 1.45]],
  personnalisee: [[72, 1], [128, 1]],
};

export function Illustration({ type }: { type: TypeInterview }) {
  const trait = { stroke: "#fff", strokeOpacity: 0.55, strokeWidth: 2, fill: "none" } as const;
  return (
    <svg viewBox="0 0 200 100" aria-hidden className="degrade block h-28 w-full" preserveAspectRatio="xMidYMax meet">
      {type === "trottoir" && [0, 34, 70, 112, 150, 180].map((x, k) => <rect key={x} x={x} y={18 + ((k * 13) % 26)} width={30} height={90} fill="#fff" opacity={0.12} />)}
      {type === "corporate" && [120, 145, 170].map((x) => <rect key={x} x={x} y={14} width={20} height={60} {...trait} opacity={0.6} />)}
      {type === "documentaire" && <path d="M-5 80 L35 35 L60 62 L85 30 L125 80 Z" fill="#fff" opacity={0.18} />}
      {type === "vlog" && <><circle cx={165} cy={26} r={10} fill="#fff" opacity={0.35} /><path d="M0 78 Q50 58 100 78 T200 76 V100 H0 Z" fill="#fff" opacity={0.15} /></>}
      {type === "temoignage" && <rect x={52} y={6} width={96} height={88} rx={6} {...trait} strokeDasharray="14 60" />}
      {type === "personnalisee" && [24, 40, 56].map((y, k) => <g key={y}><line x1={12} x2={188} y1={y - 12} y2={y - 12} {...trait} strokeOpacity={0.25} /><circle cx={50 + k * 45} cy={y - 12} r={4} fill="#fff" opacity={0.6} /></g>)}
      {GENS[type].map(([x, t]) => (
        <g key={x} transform={`translate(${x} 100) scale(${t})`} fill="#fff" opacity={0.9}>
          <circle cx={0} cy={-46} r={11} />
          <path d="M-22 0 C-22 -24 -13 -31 0 -31 C13 -31 22 -24 22 0 Z" />
        </g>
      ))}
      {(type === "podcast" || type === "debat") && <rect x={type === "debat" ? 10 : 34} y={86} width={type === "debat" ? 180 : 132} height={14} rx={4} fill="#1b1333" opacity={0.55} />}
      {type === "podcast" && [84, 116].map((x) => <g key={x}><rect x={x - 4} y={52} width={8} height={15} rx={4} fill="#1b1333" opacity={0.7} /><line x1={x} x2={x} y1={67} y2={88} stroke="#1b1333" strokeOpacity={0.7} strokeWidth={2} /></g>)}
      {type === "trottoir" && <g transform="rotate(38 98 74)"><rect x={95} y={66} width={5} height={22} fill="#1b1333" opacity={0.7} /><circle cx={97.5} cy={64} r={6} fill="#1b1333" opacity={0.75} /></g>}
    </svg>
  );
}
