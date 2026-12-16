import { CalendarHeart, Clapperboard, Film, GraduationCap, type LucideIcon, Megaphone, MessageSquareQuote, Music, Smartphone, Swords } from "lucide-react";
import type { Genre } from "@/lib/genres";

// Icônes des styles de vidéo dans l'interface (modèles de projet, titres) : même trait que le menu, pas d'emoji
export const ICONES_GENRES: Record<Genre, LucideIcon> = {
  drame: Film,
  action: Swords,
  publicite: Megaphone,
  mariage: CalendarHeart,
  temoignage: MessageSquareQuote,
  clip: Music,
  vlog: Smartphone,
  explication: GraduationCap,
  histoire: Clapperboard,
};

// Nom des modèles de projet (accueil)
export const MODELES: { genre: Genre; libelle: string }[] = [
  { genre: "drame", libelle: "Film & Série" },
  { genre: "action", libelle: "Action & Cascades" },
  { genre: "publicite", libelle: "Publicité" },
  { genre: "mariage", libelle: "Événementiel" },
  { genre: "clip", libelle: "Musique & Clip" },
  { genre: "explication", libelle: "Formation & Tutoriel" },
  { genre: "temoignage", libelle: "Interview & Témoignage" },
  { genre: "vlog", libelle: "Vlog & Souvenirs" },
  { genre: "histoire", libelle: "Histoire & Court métrage" },
];
