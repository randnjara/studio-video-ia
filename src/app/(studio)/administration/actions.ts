"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { requireProfile } from "@/lib/session";
import { COOKIE_TECHNIQUE, estAdmin } from "@/lib/technique";

export async function changerTechnique(donnees: FormData) {
  const { profile } = await requireProfile();
  if (!estAdmin(profile)) return;
  const boite = await cookies();
  if (donnees.get("actif") === "1") boite.set(COOKIE_TECHNIQUE, "1", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 24 * 3600 });
  else boite.delete(COOKIE_TECHNIQUE);
  revalidatePath("/", "layout");
}
