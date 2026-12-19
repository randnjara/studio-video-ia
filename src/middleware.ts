import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { fileVide } from "@/lib/file-vide";

// /api/file-locale : appelée par la passerelle du PC, protégée par son propre jeton (voir la route)
const PUBLIC_PATHS = ["/connexion", "/auth", "/api/file-locale"];

function versConnexion(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/connexion";
  url.search = "";
  return NextResponse.redirect(url);
}

// Rafraîchit la session à chaque visite et renvoie vers /connexion si personne n'est connecté.
export async function middleware(request: NextRequest) {
  // Rien à lire sans session : la bibliothèque de Supabase n'est pas mise en route (temps de calcul limité, voir
  // open-next.config.ts). Même réponse qu'avant.
  const chemin = request.nextUrl.pathname;
  if (chemin.startsWith("/api/file-locale")) return (await fileVide(request)) ?? NextResponse.next({ request });
  if (!request.cookies.getAll().some((c) => c.name.startsWith("sb-")))
    return PUBLIC_PATHS.some((p) => chemin.startsWith(p)) ? NextResponse.next({ request }) : versConnexion(request);

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Lecture locale de la session (pas d'appel réseau, sauf pour renouveler un jeton expiré).
  // La base vérifie elle-même la signature du jeton à chaque requête.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;

  const isPublic = PUBLIC_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));
  if (!user && !isPublic) {
    return versConnexion(request);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)"],
};
