"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

type Parametres = Partial<Record<"envoye" | "erreur" | "detail", string>>;

function Lire({ suivre }: { suivre: (p: Parametres) => void }) {
  const params = useSearchParams();
  useEffect(() => suivre(Object.fromEntries(params) as Parametres), [params, suivre]);
  return null;
}

// Messages de l'adresse (?erreur=…, ?envoye=…) lus par le navigateur : les pages de connexion sont ainsi préparées une fois
// pour toutes, et non recalculées à chaque visite. Le calcul dépassait la limite gratuite de Cloudflare (erreur 503,
// 19/12/2026). Le formulaire, lui, est déjà dans la page reçue.
export function useParametres(): [Parametres, React.ReactNode] {
  const [params, setParams] = useState<Parametres>({});
  return [
    params,
    <Suspense key="parametres" fallback={null}>
      <Lire suivre={setParams} />
    </Suspense>,
  ];
}
