import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** null cuando falta configurar .env.local: la app muestra un aviso en vez de fallar. */
export const supabase: SupabaseClient | null =
  url && key ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

export function avatarUrl(path: string | null | undefined): string | null {
  if (!path || !supabase) return null;
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

/**
 * Inicia sesión con @usuario (con o sin @) mediante la función Edge "login":
 * el servidor busca el correo y devuelve la sesión; el correo nunca llega aquí.
 */
export async function signInWithUsername(identifier: string, password: string): Promise<{ error: { message: string } | null }> {
  if (!supabase || !url || !key) return { error: { message: 'Falta configurar Supabase' } };
  try {
    const res = await fetch(`${url}/functions/v1/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key },
      body: JSON.stringify({ identifier, password }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) return { error: { message: body.error ?? 'Usuario o contraseña incorrectos.' } };
    const { error } = await supabase.auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
    return { error };
  } catch {
    return { error: { message: 'Failed to fetch' } };
  }
}
