// Lien qui ENREGISTRE la vidéo sur l'ordinateur au lieu de l'ouvrir dans le navigateur.
// L'attribut « download » d'un lien est ignoré quand le fichier vient d'un autre site (le stockage n'est pas à la même
// adresse que le studio) : le lien signé demande donc lui-même au stockage d'envoyer le fichier en pièce jointe.
// Aucun appel réseau ici : ce fichier sert au navigateur comme au serveur.

export function nomDeFichier(titre: string | null | undefined, extension = "mp4") {
  const propre = (titre ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${propre || "video"}.${extension}`;
}

export function lienTelechargement(url: string | null | undefined, titre?: string | null) {
  if (!url) return undefined;
  return `${url}${url.includes("?") ? "&" : "?"}download=${encodeURIComponent(nomDeFichier(titre))}`;
}
