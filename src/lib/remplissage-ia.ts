import "server-only";

// « ✨ Remplir le tableau automatiquement » : la consigne du tableau est envoyée à l'IA du PC (Qwen dans LM Studio, par
// la passerelle), qui rend le fichier CSV. Gratuit : rien ne part vers un service payant. Le copier-coller dans
// ChatGPT ou Claude reste possible. Le CSV rendu passe ensuite par l'aperçu et les vérifications de l'import
// (minutage audio compris).
export const remplissageDisponible = () => Boolean(process.env.GPU_LOCAL_URL?.trim() && process.env.GPU_LOCAL_TOKEN);

const SYSTEME =
  "Tu remplis le tableau des plans d'un studio vidéo. Réponds uniquement avec le fichier CSV complet demandé (séparateur « ; », " +
  "chaque champ entre guillemets), dans un seul bloc ```csv, sans aucun autre texte avant ni après.";

export async function remplirParIA(consigne: string, fichier: string): Promise<{ csv: string } | { erreur: string }> {
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  const jeton = process.env.GPU_LOCAL_TOKEN;
  if (!url || !jeton) return { erreur: "Le PC du studio n'est pas relié au site." };
  const demande = `${consigne}\n\n=== FICHIER À REMPLIR (${fichier.split("\n").length - 1} lignes) ===\n${fichier}\n\nRends le fichier complet, toutes les lignes, dans un seul bloc \`\`\`csv (supprime la ligne EXEMPLE).`;
  try {
    const r = await fetch(`${url}/texte`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
      // Long tableau (souvent plus de 10 000 jetons) : jusqu'à 20 minutes sur le PC
      body: JSON.stringify({ systeme: SYSTEME, demande, max_tokens: 32000, limite: 60000, delai: 1200, temperature: 0.4 }),
      signal: AbortSignal.timeout(1_230_000),
    });
    if (r.status === 503)
      return { erreur: "L'IA du PC est occupée par une vidéo en cours de calcul : réessayez quand les vidéos sont finies, ou utilisez le copier-coller." };
    if (!r.ok) return { erreur: `Le PC a répondu ${r.status} : réessayez ou utilisez le copier-coller.` };
    const texte = ((await r.json()) as { texte?: string }).texte ?? "";
    const csv = (texte.match(/```(?:csv)?\s*\n([\s\S]*?)(?:```|$)/)?.[1] ?? texte).trim();
    if (!csv.includes(";")) return { erreur: "L'IA du PC n'a pas rendu de tableau lisible. Réessayez ou utilisez le copier-coller." };
    return { csv };
  } catch (e) {
    const temps = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return {
      erreur: temps
        ? "Le PC a mis trop longtemps à remplir le tableau : réessayez ou utilisez le copier-coller."
        : "Le PC du studio est injoignable (éteint ou hors connexion) : réessayez ou utilisez le copier-coller.",
    };
  }
}
