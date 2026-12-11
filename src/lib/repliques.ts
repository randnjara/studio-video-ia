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

// Étiquettes de script qui ne sont pas des personnes : « Style : … », « Scène 2 : … », « Action : … » (jamais dites)
const ETIQUETTES =
  /^(style|r[ée]sum[ée]|but|synopsis|titre|th[èe]me|le[çc]on|message|morale|sc[èe]ne|s[ée]quence|plan|partie|acte|chapitre|action|description|d[ée]cor|lieu|ambiance|musique|son|bruitage|effets?|cam[ée]ra|cadrage|lumi[èe]re|personnages?|costumes?|dur[ée]e|format|note|remarque|transition|fin|g[ée]n[ée]rique|intro(duction)?|conclusion)\b/i;

// Un script « tout en un » mêle titres, descriptions d'action et répliques. S'il contient au moins une réplique avec un
// nom (« Rova : … »), seules les répliques sont dites : une ligne sans nom n'est dite que si elle suit directement une
// réplique (suite de la même phrase) ; après un titre ou une ligne vide, c'est une description (« La femme révèle
// sa maîtrise du Kung Fu… »), qui guide les images mais n'est jamais lue. Sans aucun nom : tout est voix off.
export function lireRepliques(texte: string): Replique[] {
  const repliques: Replique[] = [];
  const lignes = String(texte ?? "").replace(/\r/g, "").split("\n");
  const nomDe = (propre: string) => {
    const m = NOM.exec(propre);
    return m && estUnNom(m[1]) && !ETIQUETTES.test(m[1].trim()) ? m : null;
  };
  const avecNoms = lignes.some((l) => nomDe(sansMarkdown(l)));
  let courant: string | null = null;
  let suite = false; // la ligne précédente était une réplique dite
  for (const brute of lignes) {
    const propre = sansMarkdown(brute);
    if (horsTexte(brute, propre)) {
      suite = false;
      continue;
    }
    const etiquette = NOM.exec(propre);
    if (etiquette && ETIQUETTES.test(etiquette[1].trim())) {
      suite = false;
      continue;
    }
    let dit = propre;
    const m = nomDe(propre);
    if (m) {
      courant = m[1].trim();
      dit = m[2].trim();
    } else if (avecNoms && !suite) {
      continue; // description d'action entre deux répliques
    }
    // Indications de jeu au milieu d'une réplique : « (en riant) », « [pause] »
    dit = dit.replace(/\s*[([][^)\]]{0,60}[)\]]\s*/g, " ").replace(/\s+/g, " ").trim();
    suite = Boolean(dit);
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

// Genre deviné d'après un nom ou une description (« Narratrice », « Vehivavy », « jeune femme en kimono rouge »…)
const FEMME =
  /\b(narratrice|femmes?|filles?|m[èe]re|maman|madame|mme|mademoiselle|reine|dame|princesse|s[œo]eur|tante|grand-m[èe]re|elle|vehivavy|neny|reny|reniny|renibe|nenibe|bebe|ramatoa|rafozam-bavy|zazavavy|vavy|anabavy|zokibe vavy|she|her|woman|women|girl|mother|lady|sister|queen|princess|actress|heroine|hero[iï]ne)\b/i;
const HOMME =
  /\b(narrateur|hommes?|gar[çc]ons?|p[èe]re|papa|monsieur|m\.|roi|prince|fr[èe]re|oncle|grand-p[èe]re|il|lehilahy|dada|dadabe|raibe|rainy|ray|rangahy|andriamatoa|zazalahy|lahy|rahalahy|he|his|man|men|boy|father|king|brother|actor|hero|ma[îi]tre|moine|guerrier)\b/i;
export function genreDuNom(nom: string | null | undefined): "femme" | "homme" | null {
  if (!nom) return null;
  const f = FEMME.exec(nom);
  const h = HOMME.exec(nom);
  // Les deux : celui qui vient en premier (« une femme et son père » → femme)
  if (f && h) return f.index <= h.index ? "femme" : "homme";
  return f ? "femme" : h ? "homme" : null;
}

// Genre d'une personne qui parle : son nom, sinon la description de sa photo de référence du même nom, sinon la
// description qui la présente dans le script (« Rova, une jeune femme calme… »)
export function genreDePersonne(nom: string, refs: { nom: string; description?: string | null }[] = [], script = ""): "femme" | "homme" | null {
  const direct = genreDuNom(nom);
  if (direct) return direct;
  const n = nom.trim().toLowerCase();
  const ref = refs.find((r) => r.nom.trim().toLowerCase() === n) ?? refs.find((r) => r.nom.toLowerCase().includes(n) || n.includes(r.nom.toLowerCase()));
  const parRef = genreDuNom(ref?.description) ?? genreDuNom(ref?.nom);
  if (parRef) return parRef;
  // Phrase du script qui nomme la personne (hors de ses propres répliques)
  for (const ligne of script.split("\n")) {
    const l = ligne.toLowerCase();
    if (!l.includes(n) || l.trimStart().startsWith(`${n} :`) || l.trimStart().startsWith(`${n}:`)) continue;
    const autour = l.slice(Math.max(0, l.indexOf(n) - 40), l.indexOf(n) + n.length + 60);
    const g = genreDuNom(autour);
    if (g) return g;
  }
  return null;
}
