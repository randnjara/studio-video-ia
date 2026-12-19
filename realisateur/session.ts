// Remplace src/lib/session.ts sur le PC : pas de navigateur ici, la base est lue avec la clé du serveur.
import { createAdminClient } from "@/lib/supabase/admin";

const client = createAdminClient();
export const getClient = async () => client;
