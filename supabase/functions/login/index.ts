// Vaivén · Función Edge "login": iniciar sesión con @usuario y contraseña.
//
// El navegador envía { identifier, password }. El servidor busca el correo con la
// clave secreta (que nunca sale de Supabase), pide la sesión a Supabase Auth y
// devuelve solo los tokens. Cualquier fallo responde igual y tarda al menos 1 s,
// para no revelar si un @usuario existe.
//
// Variables: SUPABASE_URL, claves (las inyecta Supabase) y ALLOWED_ORIGINS
// (orígenes permitidos separados por coma, p. ej. https://vaiven.tu-usuario.workers.dev).

function pickKey(dictionary: string | undefined, legacy: string | undefined): string {
  try {
    const keys = JSON.parse(dictionary || '{}');
    const key = keys?.default ?? Object.values(keys ?? {})[0];
    if (typeof key === 'string' && key) return key;
  } catch { /* se usa la clave antigua */ }
  return legacy ?? '';
}

/** Las claves nuevas (sb_…) no son JWT: van solo en "apikey". */
function keyHeaders(key: string): Record<string, string> {
  return key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

const url = Deno.env.get('SUPABASE_URL') ?? '';
const secretKey = pickKey(Deno.env.get('SUPABASE_SECRET_KEYS'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
const publicKey = pickKey(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS'), Deno.env.get('SUPABASE_ANON_KEY'));
const allowed = new Set((Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((o) => o.trim()).filter(Boolean));

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? '';
  const started = Date.now();
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (allowed.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  const reply = (body: unknown, status: number) => Response.json(body, { status, headers });
  const fail = async () => {
    await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - started))));
    return reply({ error: 'Usuario o contraseña incorrectos.' }, 401);
  };

  if (!allowed.has(origin)) return reply({ error: 'Solicitud no permitida.' }, 403);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply({ error: 'Método no permitido.' }, 405);
  if (!url || !secretKey || !publicKey) return fail();

  try {
    const text = await req.text();
    if (text.length > 2048) return fail();
    const { identifier, password } = JSON.parse(text);
    if (typeof identifier !== 'string' || typeof password !== 'string' || !identifier.trim() || identifier.length > 40 || !password || password.length > 128) {
      return fail();
    }

    const lookup = await fetch(`${url}/rest/v1/rpc/prepare_identifier_login`, {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      headers: { ...keyHeaders(secretKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_identifier: identifier.trim() }),
    });
    if (!lookup.ok) return fail();
    const email = await lookup.json();
    if (typeof email !== 'string') return fail(); // no existe o demasiados intentos

    const auth = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      headers: { apikey: publicKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!auth.ok) {
      const detail = await auth.json().catch(() => ({}));
      // Avisar de correo sin confirmar no revela nada: solo pasa con la contraseña correcta.
      if (/not confirmed/i.test(JSON.stringify(detail))) {
        return reply({ error: 'Confirma tu correo antes de entrar. Revisa tu bandeja de entrada.' }, 401);
      }
      return fail();
    }
    const session = await auth.json();
    if (!session.access_token || !session.refresh_token) return fail();
    return reply({ access_token: session.access_token, refresh_token: session.refresh_token }, 200);
  } catch {
    return fail();
  }
});
