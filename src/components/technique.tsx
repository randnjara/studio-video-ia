"use client";

import { createContext, useContext } from "react";

// Noms des moteurs et réglages de calcul : montrés seulement aux responsables qui les ont demandés dans « Administration »
const Technique = createContext(false);
export const useTechnique = () => useContext(Technique);
export function ModeTechnique({ actif, children }: { actif: boolean; children: React.ReactNode }) {
  return <Technique.Provider value={actif}>{children}</Technique.Provider>;
}
