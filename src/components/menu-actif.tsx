"use client";

import { useEffect, useSyncExternalStore } from "react";

// Entrée du menu à mettre en avant quand l'adresse ne suffit pas : une page de projet est sous « Nouveau projet »
// tant que le projet est en cours, sous « Projets » quand il a des vidéos faites.
let actif: string | null = null;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());

export function useMenuActif() {
  return useSyncExternalStore(
    (f) => (abonnes.add(f), () => abonnes.delete(f)),
    () => actif,
    () => null,
  );
}

export function MenuActif({ href }: { href: string }) {
  useEffect(() => {
    actif = href;
    prevenir();
    return () => {
      actif = null;
      prevenir();
    };
  }, [href]);
  return null;
}
