// Texte d'une voix off ou d'un dialogue → répliques à dire, avec la personne qui parle. Sans import : testable seul.
//
// « Narrateur : Tsy ny haben'ny hozatra… » ou « Rova : Bonjour ! » : le nom avant les deux-points est la personne qui
// parle (jamais lu à voix haute). Les lignes sans nom continuent la réplique de la personne d'avant. Les titres, minutages
// et indications de mise en scène ne sont pas dits : « **02:00 – 02:20 | LE COMBAT FINAL** », « # Scène 2 »,
// « [musique] », « (elle sourit) », « 00:12 ».

export type Replique = { locuteur: string | null; texte: string };

// Plus de 4 mots ou un chiffre avant les deux-points : ce n'est pas un nom (« Il a dit : … », « 02:00 : … »)
const NOM = /^([^\d:]{1,40}?)\s*:\s*(.*)$/u;
const MOTS_NOM_MAX = 4;

// Un nom : 4 mots au plus, chacun avec une majuscule (sauf de, du, la, le, ny, i…) : « Rova », « Ramatoa Soa », « NARRATEUR »,
// mais pas « Il a dit »
function estUnNom(brut: string) {
  const mots = brut.trim().split(/\s+/);
  if (mots.length > MOTS_NOM_MAX || /[.!?…«»"]/.test(brut)) return false;
  return /^\p{Lu}/u.test(mots[0]) && mots.every((m) => /^\p{Lu}/u.test(m) || /^(de|du|des|la|le|ny|i|d'|l'|van|von|el)$/i.test(m));
}

function sansMarkdown(ligne: string) {
  return ligne
    .replace(/\*\*|__/g, "")
    .replace(/^\s*[-*•>]\s+/, "")
    .trim();
}

// Ligne qui ne se dit pas : titre, minutage seul, indication entre crochets ou parenthèses
function horsTexte(brute: string, propre: string) {
  if (!propre) return true;
  if (/^\s*#/.test(brute)) return true;
  if (/^\s*\*\*[^*]+\*\*\s*$/.test(brute)) return true; // ligne entièrement en gras : un titre
  if (/^[[(].*[\])]$/.test(propre)) return true;
  if (/^\d{1,2}[:h.]\d{2}/.test(propre)) return true; // commence par un minutage
  if (/^[\s\d:.,|–—-]+$/.test(propre)) return true;
  return false;
}

export function lireRepliques(texte: string): Replique[] {
  const repliques: Replique[] = [];
  let courant: string | null = null;
  for (const brute of String(texte ?? "").replace(/\r/g, "").split("\n")) {
    const propre = sansMarkdown(brute);
    if (horsTexte(brute, propre)) continue;
    let dit = propre;
    const m = NOM.exec(propre);
    if (m && estUnNom(m[1])) {
      courant = m[1].trim();
      dit = m[2].trim();
    }
    // Indications de jeu au milieu d'une réplique : « (en riant) », « [pause] »
    dit = dit.replace(/\s*[([][^)\]]{0,60}[)\]]\s*/g, " ").replace(/\s+/g, " ").trim();
    if (!dit) continue;
    const derniere = repliques[repliques.length - 1];
    if (derniere && derniere.locuteur === courant) derniere.texte += `\n${dit}`;
    else repliques.push({ locuteur: courant, texte: dit });
  }
  return repliques;
}

// Personnes qui parlent, dans l'ordre d'apparition (null : texte sans nom, la voix principale)
export function locuteurs(repliques: Replique[]): (string | null)[] {
  const vus: (string | null)[] = [];
  for (const r of repliques) if (!vus.includes(r.locuteur)) vus.push(r.locuteur);
  return vus;
}

// Ce qui est vraiment dit, sans noms ni titres : c'est ce texte que Whisper retrouvera dans l'audio
export const texteDit = (repliques: Replique[]) => repliques.map((r) => r.texte).join("\n");

// Genre deviné d'après le nom, pour proposer une voix : « narratrice », « femme », « mère »… ; sinon inconnu
export function genreDuNom(nom: string | null): "femme" | "homme" | null {
  if (!nom) return null;
  const n = nom.toLowerCase();
  if (/(narratrice|femme|fille|mère|mere|maman|madame|mme|reine|dame|vehivavy|neny|ramatoa|zazavavy|she|woman|girl|mother|lady)/.test(n)) return "femme";
  if (/(narrateur|homme|garçon|garcon|père|pere|papa|monsieur|roi|lehilahy|dada|rangahy|zazalahy|he|man|boy|father)\b/.test(n)) return "homme";
  return null;
}
