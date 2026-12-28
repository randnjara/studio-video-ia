// Remplace src/lib/session.ts pour l'API : pas de navigateur ici. Les demandes des programmes sont faites au nom du
// propriétaire du studio et rangées dans son espace, comme s'il cliquait lui-même.
import type { Profile } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";

const client = createAdminClient();
export const getClient = async () => client;

let lu: Promise<{ supabase: typeof client; user: { id: string }; profile: Profile }> | undefined;
export const requireProfile = () =>
  (lu ??= (async () => {
    const { data, error } = await client
      .from("profiles")
      .select("id, display_name, role, active, username, telephone, super_admin")
      .eq("active", true)
      .eq("super_admin", true)
      .limit(1)
      .maybeSingle<Profile>();
    if (error || !data) throw new Error("Le compte du propriétaire du studio est introuvable.");
    return { supabase: client, user: { id: data.id }, profile: data };
  })());
