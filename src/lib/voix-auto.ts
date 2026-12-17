// Choix automatique de la voix d'après ce qu'on écrit : la langue du texte dit (toutes les langues qui ont une voix
// dans le studio) et la personne décrite dans le prompt (homme ou femme), sans liste de voix à choisir.
// Sans import : partagé par le navigateur, le serveur et les essais.

// Langues à écriture propre : reconnues à leurs caractères
const ECRITURES: [RegExp, string][] = [
  [/[぀-ヿ]/, "ja"],
  [/[가-힯]/, "ko"],
  [/[一-鿿]/, "zh"],
  [/[؀-ۿ]/, "ar"],
  [/[Ѐ-ӿ]/, "ru"],
  [/[ऀ-ॿ]/, "hi"],
];

// Langues en alphabet latin : leurs petits mots les plus courants
const MOTS: Record<string, string[]> = {
  mg: ["ny", "sy", "dia", "izay", "amin", "ary", "fa", "tsy", "ho", "no", "ireo", "izao", "aho", "isika", "ianao", "azy", "ka", "koa", "mba", "ao", "eo", "tena", "rehetra", "ilay", "misaotra", "manao", "inona", "aza", "efa"],
  fr: ["le", "la", "les", "de", "des", "du", "et", "est", "un", "une", "pour", "vous", "nous", "dans", "que", "qui", "avec", "sur", "pas", "plus", "votre", "cette", "ce", "je", "suis", "bonjour", "merci", "très", "aussi", "mais"],
  en: ["the", "and", "is", "you", "to", "of", "for", "with", "this", "that", "your", "it", "are", "we", "our", "be", "not", "can", "hello", "my", "i", "am", "have", "will", "thank"],
  es: ["el", "los", "las", "y", "es", "una", "por", "para", "con", "que", "del", "muy", "hola", "gracias", "yo", "tu", "usted", "pero", "como", "este", "esta", "estoy", "soy", "nuestro", "más"],
  pt: ["o", "os", "as", "e", "é", "um", "uma", "para", "com", "não", "do", "da", "dos", "você", "obrigado", "obrigada", "olá", "eu", "muito", "isso", "está", "nosso", "também", "mas", "são"],
  it: ["il", "lo", "gli", "e", "è", "un", "una", "per", "con", "non", "che", "della", "ciao", "grazie", "io", "sono", "molto", "questo", "questa", "anche", "ma", "come", "nostro", "voi", "siamo"],
  de: ["der", "die", "das", "und", "ist", "ein", "eine", "nicht", "mit", "für", "ich", "du", "sie", "wir", "auch", "aber", "danke", "hallo", "sehr", "zu", "auf", "dem", "den", "sind", "unser"],
  nl: ["de", "het", "een", "en", "is", "niet", "met", "voor", "ik", "jij", "wij", "ook", "maar", "dank", "hallo", "zeer", "van", "op", "zijn", "onze", "dat", "dit", "goed", "heel", "u"],
  tr: ["ve", "bir", "bu", "için", "ile", "çok", "ben", "sen", "biz", "merhaba", "teşekkür", "ederim", "değil", "da", "de", "ne", "var", "yok", "gibi", "ama", "şimdi", "evet", "hayır", "iyi", "güzel"],
  ms: ["dan", "yang", "ini", "itu", "saya", "anda", "kami", "kita", "tidak", "dengan", "untuk", "ada", "terima", "kasih", "selamat", "sangat", "juga", "tetapi", "di", "ke", "dari", "akan", "boleh", "apa", "baik"],
  sw: ["na", "ya", "wa", "ni", "kwa", "za", "katika", "hii", "huu", "mimi", "wewe", "sisi", "asante", "habari", "sana", "lakini", "pia", "hapana", "ndiyo", "nzuri", "jambo", "karibu", "kwamba", "kama", "yangu"],
};

export function langueParlee(texte: string, defaut = "mg"): string {
  for (const [motif, langue] of ECRITURES) if (motif.test(texte)) return langue;
  const mots = texte
    .toLowerCase()
    .split(/[^a-zàâäçéèêëîïôöùûüÿœæñãõáíóúışğ]+/)
    .filter(Boolean);
  let meilleure = defaut;
  let score = 0;
  for (const [langue, liste] of Object.entries(MOTS)) {
    const s = new Set(liste);
    const n = mots.filter((m) => s.has(m)).length;
    if (n > score) [meilleure, score] = [langue, n];
  }
  // Un seul indice suffit pour une phrase très courte, sinon deux
  return score >= (mots.length <= 4 ? 1 : 2) ? meilleure : defaut;
}

// Personne décrite dans le prompt : mots d'homme ou de femme, dans les langues courantes
const FEMME = /\b(vehivavy|zazavavy|ramatoa|renin|tovovavy|femme|fille|dame|madame|maman|woman|women|girl|lady|she|her|mother|mujer|chica|señora|madre|frau|mädchen|mutter|donna|ragazza|signora|mulher|menina|senhora|vrouw|meisje|kadın|kız|perempuan|wanita|gadis|mwanamke|msichana)\b/giu;
const HOMME = /\b(lehilahy|zazalahy|rangahy|dadatoa|tovolahy|rainy|homme|garçon|monsieur|papa|man|men|boy|guy|he|his|father|hombre|chico|señor|padre|mann|junge|vater|uomo|ragazzo|signore|homem|menino|senhor|jongen|vader|adam|erkek|oğlan|laki-laki|pria|lelaki|mwanaume|mvulana)\b/giu;

export function genreDecrit(...textes: string[]): "homme" | "femme" | null {
  const t = textes.join(" ");
  const f = t.match(FEMME)?.length ?? 0;
  const h = t.match(HOMME)?.length ?? 0;
  return f > h ? "femme" : h > f ? "homme" : null;
}

export type VoixChoix = { id: string; langue: string; genre: string; reglages?: { naturelle?: boolean } | null };

// Voix du studio pour cette langue et cette personne : les voix naturelles d'abord, puis celle du bon genre, puis une
// voix de la langue (« autre » : voix multilingue) ; aucune voix dans la langue : la première voix du studio
export function voixAuto<T extends VoixChoix>(voix: T[], langue: string, genre: "homme" | "femme" | null): T | undefined {
  const meme = voix
    .filter((v) => v.langue === langue || v.langue.startsWith(`${langue}-`))
    .sort((a, b) => Number(Boolean(b.reglages?.naturelle)) - Number(Boolean(a.reglages?.naturelle)));
  return (genre ? meme.find((v) => v.genre === genre) : undefined) ?? meme.find((v) => v.genre === "autre") ?? meme[0] ?? voix[0];
}
