// Prompt envoyé à LTX-2.3 : seulement l'action, en un court paragraphe (voir ECRITURE_LTX dans serie.ts). Sans import :
// testable seul (tests/prompt-ltx.test.ts).

// Règles que le studio ajoutait à chaque vidéo, encore écrites dans les plans déjà créés : elles figeaient LTX
const REGLES = [
  /Exactly the same people \(same faces[\s\S]*?no motion blur\./gi,
  /Look, identical in every frame:[\s\S]*?merged with another person\./gi,
  /dynamic martial arts fight choreography[\s\S]*?where strikes land\.?/gi,
];
// Titres de mise en page recopiés d'un autre outil (« **Prompt :** »)
const MISE_EN_PAGE = /\*\*|^#+\s*|\bPrompt(?: professionnel)?\s*[:–-]\s*/gim;

const CAMERA = "The camera stays wide and still, showing the whole bodies.";
export const LTX_MAX = 1200;

export function promptLtx(action: string, personnages = ""): string {
  let t = action;
  for (const r of REGLES) t = t.replace(r, " ");
  t = t.replace(MISE_EN_PAGE, " ").replace(/\s+/g, " ").replace(/\s+([.,;])/g, "$1").replace(/\.{2,}/g, ".").trim();
  if (t.length > LTX_MAX) {
    const coupe = t.slice(0, LTX_MAX);
    const fin = Math.max(coupe.lastIndexOf(". "), coupe.lastIndexOf("! "));
    t = fin > LTX_MAX / 2 ? coupe.slice(0, fin + 1) : coupe;
  }
  if (t && !/[.!?]$/.test(t)) t += ".";
  return [t, personnages.trim().slice(0, 300), /\bcamera\b/i.test(t) ? "" : CAMERA].filter(Boolean).join(" ");
}
