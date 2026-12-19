import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import pagesPreparees from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Pages préparées au moment de la mise en ligne (connexion…) : servies telles quelles, sans démarrer le serveur Next.
// Son démarrage (environ 100 ms de calcul) dépassait la limite gratuite de Cloudflare (10 ms) : erreurs 503.
export default defineCloudflareConfig({ incrementalCache: pagesPreparees, enableCacheInterception: true });
