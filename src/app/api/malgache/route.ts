import { NextResponse } from "next/server";
import { jetonServeur, urlLocale } from "@/lib/gpu-local";
import { requireProfile } from "@/lib/session";

// Page « Teny malagasy » : la couche malgache est dans la passerelle du PC (passerelle/malgache.py)
export const dynamic = "force-dynamic";

const ACTIONS = ["corriger", "oublier", "oublier-note", "importer", "moteur", "mesurer", "essayer"];

async function versLePc(chemin: string, corps?: unknown) {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) return NextResponse.json({ erreur: "Réservé aux responsables." }, { status: 403 });
  const url = urlLocale();
  if (!url) return NextResponse.json({ erreur: "Le PC du studio n'est pas relié au site." }, { status: 503 });
  try {
    const r = await fetch(`${url}${chemin}`, {
      method: corps === undefined ? "GET" : "POST", cache: "no-store", signal: AbortSignal.timeout(95_000),
      headers: { Authorization: `Bearer ${jetonServeur()}`, "Content-Type": "application/json" }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    });
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return r.ok ? NextResponse.json(d) : NextResponse.json({ erreur: typeof d.detail === "string" ? d.detail : `Le PC a répondu ${r.status}.` }, { status: r.status });
  } catch {
    return NextResponse.json({ erreur: "Le PC du studio est injoignable. Réessayez dans un instant." }, { status: 503 });
  }
}

export const GET = () => versLePc("/malgache");

export async function POST(requete: Request) {
  const { action, ...corps } = (await requete.json().catch(() => ({}))) as { action?: string };
  if (!action || !ACTIONS.includes(action)) return NextResponse.json({ erreur: "Action inconnue." }, { status: 400 });
  return versLePc(`/malgache/${action}`, corps);
}
