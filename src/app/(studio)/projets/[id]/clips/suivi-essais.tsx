"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { EtatServeur } from "@/lib/surveillance";
import { useJournalServeur } from "../etat-serveur";
import { actualiserEssais } from "./actions";
import { annoncerAvancements } from "./anneau-plan";

// Tant qu'un essai tourne, demande des nouvelles à RunPod toutes les 10 secondes et rafraîchit la page.
// Prévient avec une notification du navigateur quand une vidéo est prête.
// En pause, la page continue de demander des nouvelles : les vidéos déjà en calcul se terminent et sont rangées.
export function SuiviEssais({ projectId, enCours, enPause }: { projectId: string; enCours: number; enPause: boolean }) {
  const router = useRouter();
  const [secondes, setSecondes] = useState(0);
  const [permission, setPermission] = useState<NotificationPermission | "absent">("absent");
  const precedent = useRef(enCours);
  const [serveur, setServeur] = useState<EtatServeur | null>(null);
  const { journal, noter } = useJournalServeur(`journal-videos:${projectId}`);

  useEffect(() => {
    setPermission("Notification" in window ? Notification.permission : "absent");
  }, []);

  // Une ou plusieurs vidéos viennent de finir
  useEffect(() => {
    const finies = precedent.current - enCours;
    precedent.current = enCours;
    if (finies <= 0) return;
    const texte = finies === 1 ? "Une vidéo est prête à valider." : `${finies} vidéos sont prêtes à valider.`;
    noter(texte);
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("Studio Vidéo IA", { body: texte });
      }
    } catch {}
  }, [enCours, noter]);

  useEffect(() => {
    if (enCours === 0) return;
    let actif = true;
    const debut = Date.now();
    const compteur = setInterval(() => setSecondes(Math.round((Date.now() - debut) / 1000)), 1000);
    noter(enCours === 1 ? "1 vidéo en cours" : `${enCours} vidéos en cours`);
    const tour = async () => {
      const r = await actualiserEssais(projectId).catch(() => null);
      if (!actif) return;
      if (!r) {
        noter("Le studio ne répond pas (connexion internet ?)", "alerte");
        return;
      }
      setServeur(r.serveur);
      annoncerAvancements(r.avancements ?? {});
      if (r.serveur) noter(r.serveur.arret ?? r.serveur.texte, r.serveur.arret ? "alerte" : r.serveur.ton);
      if (r.restants !== enCours || r.serveur?.arret) router.refresh();
    };
    tour();
    const boucle = setInterval(tour, 10_000);
    return () => {
      actif = false;
      clearInterval(compteur);
      clearInterval(boucle);
    };
  }, [projectId, enCours, router, noter]);

  // Rien d'affiché : la page continue seulement de suivre les vidéos en calcul et de les ranger ici dès qu'elles sont
  // finies (les vidéos et leur anneau d'avancement suffisent ; le journal du serveur reste dans « Carte graphique »)
  void enPause;
  void secondes;
  void permission;
  void serveur;
  void journal;
  return null;
}
