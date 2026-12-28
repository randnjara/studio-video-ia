import { requireProfile } from "@/lib/session";

// Clés des programmes qui utilisent le studio par son API (page « Accès API », passerelle/api.py).
// Réservé aux responsables ; le jeton de la passerelle reste côté serveur. Une clé n'est montrée qu'à sa création.
export const dynamic = "force-dynamic";

async function versLePc(chemin: string, corps?: object) {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) return Response.json({ erreur: "Réservé aux responsables" }, { status: 403 });
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  const jeton = process.env.GPU_LOCAL_TOKEN;
  if (!url || !jeton) return Response.json({ erreur: "Le PC du studio n'est pas relié au site." }, { status: 503 });
  try {
    const r = await fetch(`${url}${chemin}`, {
      method: corps ? "POST" : "GET", headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" }, body: corps && JSON.stringify(corps),
      cache: "no-store", signal: AbortSignal.timeout(20_000),
    });
    const lu = (await r.json().catch(() => ({}))) as { detail?: string };
    if (r.status === 404 && lu.detail === "Not Found") return Response.json({ erreur: "L'API sera active au prochain redémarrage de la passerelle du PC." }, { status: 503 });
    if (!r.ok) return Response.json({ erreur: r.status < 500 && typeof lu.detail === "string" ? lu.detail : `Le PC a répondu ${r.status}` }, { status: 502 });
    return Response.json({ ...lu, adresse: `${url}/api/v1` }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ erreur: "Le PC ne répond pas (éteint, ou passerelle arrêtée)." }, { status: 504 });
  }
}

export const GET = () => versLePc("/cles-api");

export async function POST(requete: Request) {
  const p = (await requete.json().catch(() => ({}))) as { nom?: unknown; couper?: unknown };
  if (typeof p.couper === "string" && /^[0-9a-f]{32}$/.test(p.couper)) return versLePc(`/cles-api/${p.couper}/couper`, {});
  return versLePc("/cles-api", { nom: String(p.nom ?? "") });
}
