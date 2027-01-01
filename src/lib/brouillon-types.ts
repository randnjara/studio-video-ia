// Brouillon d'un formulaire : un texte JSON, où chaque fichier (photo, voix, vidéo) est remplacé par son numéro.
const numeros = new WeakMap<Blob, string>();
export function numeroDe(f: Blob) {
  const n = numeros.get(f) ?? crypto.randomUUID();
  numeros.set(f, n);
  return n;
}

export function ecrireBrouillon(valeurs: Record<string, unknown>) {
  const fichiers = new Map<string, Blob>();
  const texte = JSON.stringify(valeurs, (_, v) => {
    if (!(v instanceof Blob)) return v;
    const n = numeroDe(v);
    fichiers.set(n, v);
    return { __fichier: n };
  });
  return { texte, fichiers };
}

// Un fichier qui n'a pas pu être gardé (disque plein) disparaît de sa liste ; le reste du formulaire revient quand même
export function lireBrouillon(texte: string, fichiers: Map<string, Blob>): Record<string, unknown> {
  for (const [n, f] of fichiers) numeros.set(f, n);
  return JSON.parse(texte, (_, v) => {
    if (Array.isArray(v)) return v.filter((x) => x !== null);
    return v && typeof v === "object" && "__fichier" in v ? (fichiers.get(v.__fichier) ?? null) : v;
  });
}
