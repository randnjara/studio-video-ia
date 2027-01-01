"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ecrireBrouillon, lireBrouillon } from "@/lib/brouillon-types";

// Les photos, les voix et les textes d'un formulaire restent là quand la page est actualisée ou quittée.
// Tout est gardé dans le navigateur (IndexedDB), sur l'ordinateur de la personne : rien n'est envoyé.
const attendre = <T>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => ko(r.error))));
let base: Promise<IDBDatabase> | null = null;
const ouvrir = () =>
  (base ??= new Promise<IDBDatabase>((ok, ko) => {
    const r = indexedDB.open("studio-brouillons", 1);
    r.onupgradeneeded = () => (r.result.createObjectStore("textes"), r.result.createObjectStore("fichiers"));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  }));
const DERNIER = "studio-brouillon:";
const tous = (cle: string) => IDBKeyRange.bound(`${cle}/`, `${cle}/\uffff`);

async function garder(cle: string, texte: string | null, fichiers: Map<string, Blob>, avecFichiers = true) {
  const t = (await ouvrir()).transaction(["textes", "fichiers"], "readwrite");
  const fin = new Promise<void>((ok, ko) => ((t.oncomplete = () => ok()), (t.onabort = () => ko(t.error))));
  fin.catch(() => {});
  const [textes, lot] = [t.objectStore("textes"), t.objectStore("fichiers")];
  if (texte === null) textes.delete(cle);
  else textes.put(texte, cle);
  const la = new Set((await attendre(lot.getAllKeys(tous(cle)))).map(String));
  for (const k of la) if (!fichiers.has(k.slice(cle.length + 1))) lot.delete(k);
  if (avecFichiers) for (const [n, f] of fichiers) if (!la.has(`${cle}/${n}`)) lot.put(f, `${cle}/${n}`);
  await fin;
}

async function reprendre(cle: string) {
  const t = (await ouvrir()).transaction(["textes", "fichiers"]);
  const lot = t.objectStore("fichiers");
  const [texte, cles, blobs] = await Promise.all([attendre<string | undefined>(t.objectStore("textes").get(cle)), attendre(lot.getAllKeys(tous(cle))), attendre<Blob[]>(lot.getAll(tous(cle)))]);
  // Les derniers mots, notés au moment exact où la page se fermait
  const dernier = localStorage.getItem(DERNIER + cle);
  const choisi = dernier ?? texte;
  return choisi ? lireBrouillon(choisi, new Map(cles.map((k, i) => [String(k).slice(cle.length + 1), blobs[i]]))) : null;
}

type Champs = Record<string, readonly [valeur: unknown, remettre: (v: never) => void]>;

export function useBrouillon(cle: string, champs: Champs) {
  const { texte, fichiers } = ecrireBrouillon(Object.fromEntries(Object.entries(champs).map(([k, [v]]) => [k, v])));
  const [vide] = useState(texte);
  const ici = useRef({ texte, fichiers, champs });
  const pret = useRef(false);
  const file = useRef(Promise.resolve());
  const remettre = useCallback((v: Record<string, unknown>) => {
    for (const [k, [, changer]] of Object.entries(ici.current.champs)) if (k in v) (changer as (x: unknown) => void)(v[k]);
  }, []);
  const sauver = useCallback(() => {
    if (!pret.current) return;
    const { texte: t, fichiers: f } = ici.current;
    file.current = file.current.then(() => garder(cle, t === vide ? null : t, f).catch(() => garder(cle, t, f, false)).catch(() => {}));
  }, [cle, vide]);

  useEffect(() => {
    ici.current = { texte, fichiers, champs };
  });
  useEffect(() => {
    let vif = true;
    reprendre(cle).catch(() => null).then((v) => {
      if (!vif) return;
      pret.current = true;
      localStorage.removeItem(DERNIER + cle);
      // Ce qui vient d'être écrit passe avant l'ancien brouillon
      if (v && ici.current.texte === vide) remettre(v);
      else sauver();
    });
    return () => {
      vif = false;
    };
  }, [cle, vide, remettre, sauver]);

  // Une photo ajoutée est gardée tout de suite ; un texte, dès que la frappe s'arrête
  const lot = [...fichiers.keys()].join();
  const avant = useRef(lot);
  useEffect(() => {
    if (avant.current !== lot) {
      avant.current = lot;
      return sauver();
    }
    const t = setTimeout(sauver, 300);
    return () => clearTimeout(t);
  }, [texte, lot, sauver]);
  useEffect(() => {
    const partir = () => document.visibilityState === "hidden" && sauver();
    document.addEventListener("visibilitychange", partir);
    // La page se ferme sans attendre la base : le texte est aussi écrit d'un coup
    const fermer = () => {
      if (!pret.current) return;
      try {
        localStorage.setItem(DERNIER + cle, ici.current.texte === vide ? "" : ici.current.texte);
      } catch {}
      sauver();
    };
    window.addEventListener("pagehide", fermer);
    return () => {
      document.removeEventListener("visibilitychange", partir);
      window.removeEventListener("pagehide", fermer);
      sauver();
    };
  }, [cle, vide, sauver]);

  return { rempli: texte !== vide, vider: useCallback(() => remettre(JSON.parse(vide)), [remettre, vide]) };
}
