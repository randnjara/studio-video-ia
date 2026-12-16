"use server";

import { createClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { compteDepuisIdentifiant, FORMAT_NOM_UTILISATEUR, LONGUEUR_MOT_DE_PASSE } from "@/lib/identifiant";
import { noterConnexion } from "@/lib/journal-connexion";
import { siteUrl } from "@/lib/site-url";
import { createClient as createServerClient } from "@/lib/supabase/server";

// Connexion habituelle : nom d'utilisateur (ou e-mail, ou téléphone) et mot de passe. Aucun e-mail envoyé.
export async function seConnecter(formData: FormData) {
  const identifiant = String(formData.get("identifiant") ?? "").trim();
  const motDePasse = String(formData.get("mot_de_passe") ?? "");
  if (!identifiant || !motDePasse) redirect("/connexion?erreur=champs-vides");

  const compte = await compteDepuisIdentifiant(identifiant);
  if (!compte) {
    await noterConnexion(null, "mot-de-passe-refuse", `identifiant inconnu : ${identifiant}`);
    redirect("/connexion?erreur=identifiants");
  }
  const { error } = await (await createServerClient()).auth.signInWithPassword({ email: compte.email, password: motDePasse });
  if (error) {
    await noterConnexion(compte.email, "mot-de-passe-refuse", `${error.status ?? ""} ${error.code ?? ""}`.trim());
    if (error.status === 429) redirect("/connexion?erreur=trop-d-essais");
    redirect("/connexion?erreur=identifiants");
  }
  await noterConnexion(compte.email, "connexion-reussie", "mot de passe");
  redirect("/rapide");
}

// Mot de passe oublié : lien par e-mail si la limite le permet, et dans tous les cas le responsable est prévenu
// (page Équipe) pour donner un nouveau mot de passe par téléphone.
export async function demanderReinitialisation(formData: FormData) {
  const identifiant = String(formData.get("identifiant") ?? "").trim();
  const telephone = String(formData.get("telephone") ?? "").trim().slice(0, 30);
  if (!identifiant) redirect("/connexion/oubli?erreur=vide");

  const compte = await compteDepuisIdentifiant(identifiant);
  let email = "non";
  if (compte) {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { flowType: "implicit", autoRefreshToken: false, persistSession: false },
    });
    const { error } = await supabase.auth.resetPasswordForEmail(compte.email, {
      redirectTo: `${await siteUrl()}/connexion`,
    });
    email = error ? "non" : "oui";
  }
  await noterConnexion(
    compte?.email ?? null,
    "reinitialisation-demandee",
    [`identifiant : ${identifiant}`, telephone && `téléphone : ${telephone}`, `e-mail envoyé : ${email}`]
      .filter(Boolean)
      .join(", "),
  );
  redirect(`/connexion/oubli?envoye=${email}`);
}

export async function envoyerLien(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) redirect("/connexion?erreur=email-vide");

  // Lien « implicite » : la session revient dans l'adresse de la page de connexion, si bien que le lien fonctionne
  // aussi ouvert dans un autre navigateur ou sur un autre appareil (application Gmail, téléphone…).
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: "implicit", autoRefreshToken: false, persistSession: false },
  });
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      // Accès sur invitation uniquement : une adresse inconnue ne crée pas de compte.
      shouldCreateUser: false,
      emailRedirectTo: `${await siteUrl()}/connexion`,
    },
  });

  if (error) {
    await noterConnexion(email, "erreur-envoi-lien", `${error.status ?? ""} ${error.code ?? ""} ${error.message}`.trim());
    if (error.status === 429 || error.code === "over_email_send_rate_limit") redirect("/connexion?erreur=trop-de-liens");
    if (/signups? not allowed|user not found/i.test(error.message) || error.code === "otp_disabled")
      redirect("/connexion?erreur=non-invite");
    redirect(`/connexion?erreur=envoi&detail=${encodeURIComponent(error.message)}`);
  }
  await noterConnexion(email, "lien-demande");
  redirect(`/connexion?envoye=${encodeURIComponent(email)}`);
}

// Erreur rapportée par le navigateur (lien expiré ou déjà utilisé)
export async function noterErreurLien(detail: string) {
  await noterConnexion(null, "lien-refuse", detail);
}

// Connexion réussie depuis un lien (la session vient d'être enregistrée par le navigateur)
export async function noterConnexionReussie() {
  const { data } = await (await createServerClient()).auth.getUser();
  if (data.user) await noterConnexion(data.user.email ?? null, "connexion-reussie", "lien");
}

// Inscription libre par e-mail : Supabase envoie un lien de confirmation. Le compte reste en attente (inactif) tant
// que le responsable ne l'a pas activé sur la page Équipe : personne ne peut lancer de calcul sans son accord.
export async function creerCompte(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const nom = String(formData.get("display_name") ?? "").trim().slice(0, 80);
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const telephone = String(formData.get("telephone") ?? "").trim().slice(0, 30);
  const motDePasse = String(formData.get("mot_de_passe") ?? "");
  const retour = (erreur: string) => redirect(`/connexion/inscription?erreur=${erreur}`);
  if (!email || !nom) retour("champs-vides");
  if (username && !FORMAT_NOM_UTILISATEUR.test(username)) retour("format");
  if (motDePasse.length < LONGUEUR_MOT_DE_PASSE) retour("court");
  if (motDePasse !== String(formData.get("confirmation") ?? "")) retour("different");
  if (username && (await compteDepuisIdentifiant(username))) retour("pris");

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: "implicit", autoRefreshToken: false, persistSession: false },
  });
  const { error } = await supabase.auth.signUp({
    email,
    password: motDePasse,
    options: {
      emailRedirectTo: `${await siteUrl()}/connexion`,
      data: { display_name: nom, telephone, ...(username && { username }) },
    },
  });
  if (error) {
    await noterConnexion(email, "erreur-inscription", `${error.status ?? ""} ${error.code ?? ""} ${error.message}`.trim());
    if (error.status === 429 || error.code === "over_email_send_rate_limit") retour("trop-de-liens");
    if (error.code === "weak_password") retour("court");
    redirect(`/connexion/inscription?erreur=envoi&detail=${encodeURIComponent(error.message)}`);
  }
  await noterConnexion(email, "inscription-demandee", [nom, username, telephone].filter(Boolean).join(", "));
  redirect(`/connexion/inscription?envoye=${encodeURIComponent(email)}`);
}
