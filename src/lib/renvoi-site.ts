// Cloudflare refuse parfois une requête du site (503) : elle est renvoyée quelques secondes plus tard au lieu d'échouer.
// Seulement pour une action qui peut être rejouée sans rien créer en double. Une réponse « erreur » n'est pas rejouée.
export async function avecReprise<T>(action: () => Promise<T>, attentes = [2000, 5000, 10000, 20000], dort = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T> {
  for (const ms of attentes) {
    try {
      return await action();
    } catch {
      await dort(ms);
    }
  }
  return action().catch(() => {
    throw new Error("Le site est très occupé : la vidéo n'est pas partie. Votre photo, votre voix et vos gestes sont toujours là : réessayez dans une minute.");
  });
}
