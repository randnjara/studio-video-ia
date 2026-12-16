import { notFound } from "next/navigation";
import { GENRES, type Genre } from "@/lib/genres";
import { PageSpecialite } from "../../rapide/specialite";

// Menu à part d'un style de vidéo (drame, mariage, clip…) : le formulaire de création, genre fixé
export default async function PageStyle({ params }: { params: Promise<{ genre: string }> }) {
  const { genre } = await params;
  if (!(genre in GENRES)) notFound();
  return <PageSpecialite specialite={genre as Genre} />;
}
