// Vérifie l'utilisateur d'une requête API (jeton Supabase envoyé par le web, le Mac ou l'iPad).
import { createClient, SupabaseClient } from '@supabase/supabase-js';

let admin: SupabaseClient | null = null;

/** Client Supabase serveur (clé de service : jamais exposée au navigateur). */
export function adminClient(): SupabaseClient {
  if (admin) return admin;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Configuration Supabase serveur manquante');
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

/** Identifiant de l'utilisateur connecté, ou null si le jeton est absent / invalide. */
export async function userIdFrom(req: Request): Promise<string | null> {
  const header = req.headers.get('authorization') ?? '';
  const jwt = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!jwt) return null;
  const { data, error } = await adminClient().auth.getUser(jwt);
  return error || !data.user ? null : data.user.id;
}
