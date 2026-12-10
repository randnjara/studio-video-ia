"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { FORMAT_NOM_UTILISATEUR, LONGUEUR_MOT_DE_PASSE } from "@/lib/identifiant";
import { journaliser } from "@/lib/journal";
import { noterConnexion } from "@/lib/journal-connexion";
import { requireProfile } from "@/lib/session";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";

async function requireResponsable() {
  const ctx = await requireProfile();
  if (ctx.profile.role !== "responsable") redirect("/");
  return ctx;
}

// Le compte de secours (super-admin) ne peut être touché que par lui-même
async function refuserSiSecours(userId: string, moi: string) {
  if (userId === moi) return;
  const { data } = await createAdminClient().from("profiles").select("super_admin").eq("id", userId).maybeSingle();
  if (data?.super_admin) redirect("/equipe?erreur=secours");
}

// Un compte créé par le responsable est actif tout de suite (la base crée inactifs les comptes, pour l'inscription libre)
async function activer(userId: string) {
  await createAdminClient().from("profiles").update({ active: true }).eq("id", userId);
}

export async function inviterMembre(formData: FormData) {
  const { supabase, profile } = await requireResponsable();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const nom = String(formData.get("display_name") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const telephone = String(formData.get("telephone") ?? "").trim().slice(0, 30);
  const motDePasse = String(formData.get("mot_de_passe") ?? "");
  if (!email) redirect("/equipe?erreur=email-vide");
  if (username && !FORMAT_NOM_UTILISATEUR.test(username)) redirect("/equipe?erreur=format-identifiant");

  const admin = createAdminClient();
  if (username) {
    const { data: pris } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
    if (pris) redirect("/equipe?erreur=identifiant-pris");
  }
  const data = { display_name: nom || email.split("@")[0], ...(username && { username }), telephone };

  // Avec un mot de passe : compte prêt tout de suite, aucun e-mail (donc aucune limite d'envoi).
  // Le responsable transmet le nom d'utilisateur et le mot de passe à la personne (WhatsApp, SMS…).
  if (motDePasse) {
    if (motDePasse.length < LONGUEUR_MOT_DE_PASSE) redirect("/equipe?erreur=mot-de-passe-court");
    const cree = await admin.auth.admin.createUser({ email, password: motDePasse, email_confirm: true, user_metadata: data });
    if (cree.error || !cree.data.user)
      redirect(`/equipe?erreur=invitation&detail=${encodeURIComponent(cree.error?.message ?? "")}`);
    await activer(cree.data.user.id);
    await noterConnexion(email, "compte-cree-avec-mot-de-passe", profile.display_name);
    await journaliser(supabase, profile.id, "invitation", "membre", cree.data.user.id, { email });
    revalidatePath("/equipe");
    redirect(`/equipe?cree=${encodeURIComponent(email)}&membre=${cree.data.user.id}#membre-${cree.data.user.id}`);
  }

  const { data: invite, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data,
    redirectTo: `${await siteUrl()}/connexion`,
  });
  if (invite?.user) await activer(invite.user.id);
  if (error && (error.status === 429 || error.code === "over_email_send_rate_limit")) {
    // Limite d'e-mails atteinte : le compte est créé sans e-mail, le responsable envoie lui-même le lien de connexion
    const cree = await admin.auth.admin.generateLink({ type: "invite", email, options: { data } });
    if (cree.error || !cree.data.user)
      redirect(`/equipe?erreur=invitation&detail=${encodeURIComponent(cree.error?.message ?? "")}`);
    await activer(cree.data.user.id);
    await noterConnexion(email, "compte-cree-sans-email", profile.display_name);
    await journaliser(supabase, profile.id, "invitation", "membre", cree.data.user.id, { email });
    revalidatePath("/equipe");
    redirect(`/equipe?sans-email=${encodeURIComponent(email)}&membre=${cree.data.user.id}#membre-${cree.data.user.id}`);
  }
  if (error) redirect(`/equipe?erreur=invitation&detail=${encodeURIComponent(error.message)}`);

  await journaliser(supabase, profile.id, "invitation", "membre", null, { email });
  revalidatePath("/equipe");
  redirect(`/equipe?invite=${encodeURIComponent(email)}`);
}

export async function changerAcces(userId: string, actif: boolean) {
  const { supabase, profile } = await requireResponsable();
  await refuserSiSecours(userId, profile.id);
  if (userId === profile.id) redirect("/equipe?erreur=soi-meme");

  await supabase.from("profiles").update({ active: actif }).eq("id", userId);
  await journaliser(supabase, profile.id, actif ? "reactivation" : "desactivation", "membre", userId);
  revalidatePath("/equipe");
}

export async function fixerBudget(formData: FormData) {
  const { supabase, profile } = await requireResponsable();
  const montant = Number(String(formData.get("limit_usd") ?? "").replace(",", "."));
  if (!Number.isFinite(montant) || montant < 0) redirect("/equipe?erreur=budget");

  const now = new Date();
  const mois = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  await supabase.from("monthly_budgets").upsert({ month: mois, limit_usd: montant });
  await journaliser(supabase, profile.id, "budget", "budget", null, { mois, montant });
  revalidatePath("/equipe");
  redirect("/equipe?budget=1");
}

// Le nombre de responsables n'est pas limité : l'équipe peut grandir et se réorganiser
export async function changerRole(userId: string, role: "responsable" | "membre") {
  const { supabase, profile } = await requireResponsable();
  await refuserSiSecours(userId, profile.id);
  if (userId === profile.id) redirect("/equipe?erreur=soi-meme");

  await supabase.from("profiles").update({ role }).eq("id", userId);
  await journaliser(supabase, profile.id, "role", "membre", userId, { role });
  revalidatePath("/equipe");
}

async function emailDe(userId: string) {
  const { data, error } = await createAdminClient().auth.admin.getUserById(userId);
  if (error || !data.user?.email) redirect(`/equipe?erreur=membre&detail=${encodeURIComponent(error?.message ?? "")}`);
  return data.user;
}

// Lien de connexion à copier et envoyer soi-même (WhatsApp, Messenger…) : aucun e-mail, donc pas de limite d'envoi.
// Valable une heure et une seule fois ; il fonctionne sur n'importe quel appareil.
export async function creerLienConnexion(userId: string): Promise<{ lien?: string; erreur?: string }> {
  const { supabase, profile } = await requireResponsable();
  const { data: cible } = await createAdminClient().from("profiles").select("super_admin").eq("id", userId).maybeSingle();
  if (cible?.super_admin && userId !== profile.id) return { erreur: "Le compte de secours ne peut pas être modifié." };
  const admin = createAdminClient();
  const { data: u } = await admin.auth.admin.getUserById(userId);
  if (!u.user?.email) return { erreur: "Membre introuvable." };
  // Compte jamais ouvert : lien d'invitation ; sinon lien de connexion
  const type = u.user.email_confirmed_at ? "magiclink" : "invite";
  const { data, error } = await admin.auth.admin.generateLink({ type, email: u.user.email });
  if (error || !data.properties?.hashed_token) return { erreur: error?.message ?? "Lien non créé." };
  await journaliser(supabase, profile.id, "lien-connexion", "membre", userId, { email: u.user.email });
  await noterConnexion(u.user.email, "lien-cree-par-responsable", profile.display_name);
  return { lien: `${await siteUrl()}/connexion/lien?token_hash=${data.properties.hashed_token}&type=${type}` };
}

// Renvoie par e-mail l'invitation (compte jamais ouvert) ou un lien de connexion
export async function renvoyerLien(userId: string) {
  const { supabase, profile } = await requireResponsable();
  await refuserSiSecours(userId, profile.id);
  const user = await emailDe(userId);
  const email = user.email!;
  const admin = createAdminClient();
  const { error } = user.email_confirmed_at
    ? await admin.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: `${await siteUrl()}/connexion` },
      })
    : await admin.auth.admin.inviteUserByEmail(email, { redirectTo: `${await siteUrl()}/connexion` });
  await noterConnexion(
    email,
    error ? "erreur-envoi-lien" : "lien-envoye-par-responsable",
    error ? `${error.status ?? ""} ${error.code ?? ""} ${error.message}`.trim() : profile.display_name,
  );
  if (error) {
    const quota = error.status === 429 || error.code === "over_email_send_rate_limit";
    redirect(`/equipe?erreur=${quota ? "quota" : "renvoi"}&detail=${encodeURIComponent(quota ? "" : error.message)}`);
  }
  await journaliser(supabase, profile.id, "renvoi-lien", "membre", userId, { email });
  redirect(`/equipe?renvoye=${encodeURIComponent(email)}`);
}

// Nom d'utilisateur, téléphone et, si rempli, nouveau mot de passe d'un membre (à lui transmettre soi-même)
export async function enregistrerAcces(userId: string, formData: FormData) {
  const { supabase, profile } = await requireResponsable();
  await refuserSiSecours(userId, profile.id);
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const telephone = String(formData.get("telephone") ?? "").trim().slice(0, 30);
  const motDePasse = String(formData.get("mot_de_passe") ?? "");
  const ancre = `&membre=${userId}#membre-${userId}`;
  if (!FORMAT_NOM_UTILISATEUR.test(username)) redirect(`/equipe?erreur=format-identifiant${ancre}`);
  if (motDePasse && motDePasse.length < LONGUEUR_MOT_DE_PASSE) redirect(`/equipe?erreur=mot-de-passe-court${ancre}`);

  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ username, telephone }).eq("id", userId);
  if (error) redirect(`/equipe?erreur=${error.code === "23505" ? "identifiant-pris" : "acces"}${ancre}`);
  if (motDePasse) {
    const { error: e } = await admin.auth.admin.updateUserById(userId, { password: motDePasse });
    if (e) redirect(`/equipe?erreur=acces&detail=${encodeURIComponent(e.message)}${ancre}`);
    await journaliser(supabase, profile.id, "mot-de-passe", "membre", userId);
  }
  revalidatePath("/equipe");
  redirect(`/equipe?acces=${motDePasse ? "mot-de-passe" : "1"}&membre=${userId}#membre-${userId}`);
}

// Déconnecte le membre de tous ses appareils : il repart de zéro avec un nouveau lien
export async function reinitialiserConnexion(userId: string) {
  const { supabase, profile } = await requireResponsable();
  await refuserSiSecours(userId, profile.id);
  const { error } = await supabase.rpc("reinitialiser_sessions", { uid: userId });
  if (error) redirect(`/equipe?erreur=reinitialisation&detail=${encodeURIComponent(error.message)}`);
  await journaliser(supabase, profile.id, "reinitialisation", "membre", userId);
  redirect("/equipe?reinitialise=1");
}

// Supprime le compte. Ses projets, plans et vidéos restent dans le studio.
export async function supprimerMembre(userId: string, formData: FormData) {
  const { supabase, profile } = await requireResponsable();
  await refuserSiSecours(userId, profile.id);
  if (userId === profile.id) redirect("/equipe?erreur=soi-meme");
  if (formData.get("confirmer") !== "oui") redirect("/equipe?erreur=confirmer");
  const user = await emailDe(userId);
  const { error } = await createAdminClient().auth.admin.deleteUser(userId);
  if (error) redirect(`/equipe?erreur=suppression&detail=${encodeURIComponent(error.message)}`);
  await journaliser(supabase, profile.id, "suppression", "membre", null, { email: user.email });
  revalidatePath("/equipe");
  redirect(`/equipe?supprime=${encodeURIComponent(user.email ?? "")}`);
}

