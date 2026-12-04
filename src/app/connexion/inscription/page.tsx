import Link from "next/link";
import { BoutonEnvoi } from "@/components/bouton-envoi";
import { creerCompte } from "../actions";

const MESSAGES: Record<string, string> = {
  "champs-vides": "Saisissez votre nom et votre adresse e-mail.",
  format: "Nom d'utilisateur : 3 à 30 caractères, lettres minuscules sans accent, chiffres, point, tiret ou _.",
  pris: "Ce nom d'utilisateur est déjà pris.",
  court: "Le mot de passe doit faire au moins 8 caractères.",
  different: "Les deux mots de passe ne sont pas identiques.",
  "trop-de-liens": "Trop d'e-mails envoyés pour l'instant. Réessayez dans quelques minutes.",
  envoi: "Le compte n'a pas pu être créé.",
};

export default async function Inscription({
  searchParams,
}: {
  searchParams: Promise<{ envoye?: string; erreur?: string; detail?: string }>;
}) {
  const { envoye, erreur, detail } = await searchParams;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div>
        <p className="text-sm font-semibold tracking-wide text-accent uppercase">Studio Vidéo IA</p>
        <h1 className="mt-1 text-3xl font-bold">Créer un compte</h1>
      </div>

      {envoye ? (
        <div className="carte flex flex-col gap-2">
          <p className="font-semibold">Presque fini : un e-mail a été envoyé à {envoye}.</p>
          <p className="text-sourdine">
            Cliquez sur le lien de l'e-mail pour confirmer votre adresse (pensez aux spams). Votre compte sera ensuite
            ouvert dès que le responsable de l'équipe l'aura validé.
          </p>
          <Link href="/connexion" className="lien mt-2">
            Retour à la connexion
          </Link>
        </div>
      ) : (
        <form action={creerCompte} className="carte flex flex-col gap-4">
          <div>
            <label htmlFor="display_name" className="etiquette">
              Votre nom
            </label>
            <input id="display_name" name="display_name" required autoComplete="name" className="champ" />
          </div>
          <div>
            <label htmlFor="email" className="etiquette">
              Adresse e-mail
            </label>
            <input id="email" name="email" type="email" required autoComplete="email" className="champ" />
          </div>
          <div>
            <label htmlFor="username" className="etiquette">
              Nom d'utilisateur (facultatif)
            </label>
            <input id="username" name="username" autoCapitalize="none" spellCheck={false} placeholder="ex. julia" className="champ" />
            <p className="mt-1 text-xs text-sourdine">Pour vous connecter sans taper votre e-mail.</p>
          </div>
          <div>
            <label htmlFor="telephone" className="etiquette">
              Téléphone (facultatif)
            </label>
            <input id="telephone" name="telephone" type="tel" autoComplete="tel" className="champ" />
          </div>
          <div>
            <label htmlFor="mot_de_passe" className="etiquette">
              Mot de passe (8 caractères au moins)
            </label>
            <input id="mot_de_passe" name="mot_de_passe" type="password" required minLength={8} autoComplete="new-password" className="champ" />
          </div>
          <div>
            <label htmlFor="confirmation" className="etiquette">
              Mot de passe, encore une fois
            </label>
            <input id="confirmation" name="confirmation" type="password" required minLength={8} autoComplete="new-password" className="champ" />
          </div>
          {erreur && MESSAGES[erreur] && (
            <p className="text-sm text-alerte">
              {MESSAGES[erreur]} {detail}
            </p>
          )}
          <BoutonEnvoi enCours="Création…">Créer mon compte</BoutonEnvoi>
          <p className="text-xs text-sourdine">
            Le responsable de l'équipe valide chaque nouveau compte avant qu'il puisse utiliser le studio.
          </p>
          <Link href="/connexion" className="lien text-center text-sm">
            J'ai déjà un compte
          </Link>
        </form>
      )}
    </main>
  );
}
