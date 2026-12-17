import { requireProfile } from "@/lib/session";

// État de la carte graphique du PC (page « Carte graphique ») : la passerelle dit qui l'utilise maintenant.
// Réservé aux responsables ; le jeton de la passerelle reste côté serveur.
export const dynamic = "force-dynamic";

export async function GET() {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) return Response.json({ erreur: "Réservé aux responsables" }, { status: 403 });
  const url = process.env.GPU_LOCAL_URL?.trim().replace(/\/+$/, "");
  const jeton = process.env.GPU_LOCAL_TOKEN;
  if (!url || !jeton) return Response.json({ erreur: "Le PC du studio n'est pas relié au site." }, { status: 503 });
  try {
    const r = await fetch(`${url}/carte`, { headers: { Authorization: `Bearer ${jeton}` }, cache: "no-store", signal: AbortSignal.timeout(25_000) });
    if (!r.ok) return Response.json({ erreur: `Le PC a répondu ${r.status}` }, { status: 502 });
    return Response.json(await r.json(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ erreur: "Le PC ne répond pas (éteint, ou passerelle arrêtée)." }, { status: 504 });
  }
}
