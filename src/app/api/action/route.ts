import { NextResponse } from "next/server";
import { jetonServeur, urlLocale } from "@/lib/gpu-local";
import { requireProfile } from "@/lib/session";

// Menu « Action & Combat Studio » : modèles installés, carte graphique, mémoire et disque du PC (passerelle/action_modeles.py)
export const dynamic = "force-dynamic";

async function versLePc(chemin: string, corps?: unknown) {
  const r = await fetch(`${urlLocale()}${chemin}`, {
    method: corps === undefined ? "GET" : "POST", cache: "no-store", signal: AbortSignal.timeout(60_000),
    headers: { Authorization: `Bearer ${jetonServeur()}`, "Content-Type": "application/json" }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
  });
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(typeof d.detail === "string" ? d.detail : `Le PC a répondu ${r.status}.`);
  return d;
}
const erreur = (x: unknown) => NextResponse.json({ erreur: x instanceof Error && !/fetch|abort|timeout/i.test(x.message) ? x.message : "Le PC du studio ne répond pas." }, { status: 502 });

export async function GET() {
  await requireProfile();
  if (!urlLocale()) return NextResponse.json({ erreur: "Le PC du studio n'est pas relié au site." }, { status: 503 });
  try {
    const [action, carte] = await Promise.all([versLePc("/action"), versLePc("/carte")]);
    const moteurs = (carte.moteurs ?? []) as { nom: string; etat: string }[];
    return NextResponse.json({ ...action, gpu: carte.gpu, moteurs: moteurs.filter((m) => m.etat !== "arrete").map((m) => ({ nom: m.nom, etat: m.etat })) });
  } catch (x) {
    return erreur(x);
  }
}

export async function POST(requete: Request) {
  const { profile } = await requireProfile();
  if (profile.role !== "responsable" && !profile.super_admin) return NextResponse.json({ erreur: "Réservé aux responsables." }, { status: 403 });
  if (!urlLocale()) return NextResponse.json({ erreur: "Le PC du studio n'est pas relié au site." }, { status: 503 });
  const p = (await requete.json().catch(() => ({}))) as { ordre?: string; modele?: string };
  if (p.ordre !== "installer" && p.ordre !== "arreter") return NextResponse.json({ erreur: "Action inconnue." }, { status: 400 });
  try {
    return NextResponse.json(await versLePc(`/action/${p.ordre}`, p.modele ? { modeles: [p.modele] } : {}));
  } catch (x) {
    return erreur(x);
  }
}
