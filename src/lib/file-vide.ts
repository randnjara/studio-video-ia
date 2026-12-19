import { jetonServeur, modeLocal } from "./gpu-local.ts";

// Comparaison sans fuite de temps
export function memeJeton(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type Env = Record<string, string | undefined>;

// La passerelle demande des nouvelles toutes les 15 s, presque toujours pour rien : la réponse « aucune vidéo en cours » est
// donnée ici, sans démarrer le serveur Next (temps de calcul limité, voir open-next.config.ts). Dans tous les autres cas
// (quelque chose en cours, jeton refusé, doute) : null, et la route /api/file-locale fait son travail habituel.
export async function fileVide(request: Request, env: Env = process.env, lire: typeof fetch = fetch): Promise<Response | null> {
  const cle = env.SUPABASE_SERVICE_ROLE_KEY;
  const base = env.NEXT_PUBLIC_SUPABASE_URL;
  if (request.method !== "POST" || !modeLocal(env) || !cle || !base) return null;
  const recu = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!recu || !memeJeton(recu, jetonServeur(env) ?? "")) return null;
  try {
    const vides = await Promise.all(
      ["takes", "photos"].map(async (table) => {
        const r = await lire(`${base}/rest/v1/${table}?select=id&status=eq.en_cours&limit=1`, {
          headers: { apikey: cle, authorization: `Bearer ${cle}` },
          cache: "no-store",
        });
        return r.ok && (await r.text()).trim() === "[]";
      }),
    );
    return vides.every(Boolean) ? Response.json({ projets: 0, enCours: 0, restants: 0 }) : null;
  } catch {
    return null;
  }
}
