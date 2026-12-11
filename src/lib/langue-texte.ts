// Langue d'un texte de voix off (malgache, français ou anglais), devinée par ses petits mots les plus courants.
// Sert de choix par défaut (calage, voix du studio) : la colonne « voice_language » des projets n'est jamais remplie.

const MOTS: Record<"mg" | "fr" | "en", string[]> = {
  mg: ["ny", "sy", "dia", "izay", "amin", "ary", "fa", "tsy", "ho", "no", "an", "ireo", "izao", "aho", "isika", "ianao", "azy", "ka", "koa", "mba", "ao", "eo", "tena", "rehetra", "ilay"],
  fr: ["le", "la", "les", "de", "des", "du", "et", "est", "un", "une", "pour", "vous", "nous", "dans", "que", "qui", "avec", "sur", "pas", "plus", "votre", "cette", "ce", "à", "en"],
  en: ["the", "and", "is", "you", "to", "of", "for", "with", "this", "that", "your", "it", "are", "we", "in", "on", "our", "be", "not", "can"],
};

export type LangueTexte = keyof typeof MOTS;

export function langueDuTexte(texte: string, defaut: LangueTexte = "mg"): LangueTexte {
  const mots = texte
    .toLowerCase()
    .split(/[^a-zàâäçéèêëîïôöùûüÿœæ]+/)
    .filter(Boolean);
  if (mots.length === 0) return defaut;
  let meilleure: LangueTexte = defaut;
  let score = 0;
  for (const langue of Object.keys(MOTS) as LangueTexte[]) {
    const liste = new Set(MOTS[langue]);
    const n = mots.filter((m) => liste.has(m)).length;
    if (n > score) [meilleure, score] = [langue, n];
  }
  // Trop peu d'indices : on garde le choix par défaut
  return score >= 2 ? meilleure : defaut;
}
