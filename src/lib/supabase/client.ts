import { createBrowserClient } from "@supabase/ssr";
import { envoiAvecReprise } from "@/lib/envoi-reprise";

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: envoiAvecReprise() } },
  );
}
