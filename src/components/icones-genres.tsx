import { Clapperboard, Drama, Gem, GraduationCap, type LucideIcon, Megaphone, MessageSquareQuote, Music, Smartphone, Swords } from "lucide-react";
import type { Genre } from "@/lib/genres";

// Icônes des styles de vidéo dans l'interface (menu, cartes, titres) : même trait que le reste du menu, pas d'emoji
export const ICONES_GENRES: Record<Genre, LucideIcon> = {
  drame: Drama,
  action: Swords,
  publicite: Megaphone,
  mariage: Gem,
  temoignage: MessageSquareQuote,
  clip: Music,
  vlog: Smartphone,
  explication: GraduationCap,
  histoire: Clapperboard,
};
