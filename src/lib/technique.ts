import { cookies } from "next/headers";
import type { Profile } from "@/lib/session";

// « Réglages techniques » : gardés dans un cookie, et lus seulement pour un responsable
export const COOKIE_TECHNIQUE = "reglages-techniques";
export const estAdmin = (p: Pick<Profile, "role" | "super_admin">) => p.role === "responsable" || Boolean(p.super_admin);
export const modeTechnique = async (p: Pick<Profile, "role" | "super_admin">) => estAdmin(p) && (await cookies()).get(COOKIE_TECHNIQUE)?.value === "1";
