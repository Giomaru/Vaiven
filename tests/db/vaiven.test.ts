// @vitest-environment node
// Pruebas de integración contra un Supabase local real (npx supabase start).
// Verifican registro, privacidad, seguridad (RLS), mensajería y tiempo real
// con tres personas distintas: Ana, Beto y Caro (que no debe ver nada ajeno).
import { beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { HOBBIES, MUSIC_GENRES } from '../../src/lib/catalog';

const URL = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const run = Date.now().toString(36);

function client() {
  return createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

function registration(username: string, birth = '2000-05-10', extra: Record<string, unknown> = {}) {
  return { vaiven_registration: { version: '2026-12.1', username, display_name: `Persona ${username}`, birth_date: birth, accepted_terms: true, ...extra } };
}

const MAILPIT = 'http://127.0.0.1:54324';

/** Abre el correo de confirmación en Mailpit (bandeja local) y sigue su enlace. */
async function confirmEmail(email: string): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    if (list.messages?.length) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json();
      const link = /href="([^"]+verify[^"]+)"/.exec(msg.HTML)![1].replace(/&amp;/g, '&');
      const res = await fetch(link, { redirect: 'manual' });
      if (res.status >= 400) throw new Error(`Confirmación falló: ${res.status}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No llegó el correo de confirmación a ${email}`);
}

async function signUp(username: string): Promise<{ db: SupabaseClient; id: string }> {
  const db = client();
  const email = `${username}@vaiven.test`;
  const { data, error } = await db.auth.signUp({ email, password: 'vaiven2026', options: { data: registration(username) } });
  if (error || !data.user) throw new Error(`No se pudo registrar ${username}: ${error?.message}`);
  // Sin confirmar el correo no hay sesión.
  expect(data.session).toBeNull();
  await confirmEmail(email);
  const login = await db.auth.signInWithPassword({ email, password: 'vaiven2026' });
  if (login.error) throw new Error(`No pudo entrar ${username}: ${login.error.message}`);
  return { db, id: data.user.id };
}

let ana: { db: SupabaseClient; id: string };
let beto: { db: SupabaseClient; id: string };
let caro: { db: SupabaseClient; id: string };
let room: string;

beforeAll(async () => {
  ana = await signUp(`ana_${run}`);
  beto = await signUp(`beto_${run}`);
  caro = await signUp(`caro_${run}`);
}, 60_000);

describe('registro', () => {
  it('rechaza el alta sin los datos de registro', async () => {
    const { error } = await client().auth.signUp({ email: `sin_${run}@vaiven.test`, password: 'vaiven2026' });
    expect(error).not.toBeNull();
  });

  it('rechaza a menores de 14 años aunque se salten el formulario', async () => {
    const thirteen = new Date();
    thirteen.setFullYear(thirteen.getFullYear() - 13);
    const { error } = await client().auth.signUp({
      email: `nino_${run}@vaiven.test`, password: 'vaiven2026',
      options: { data: registration(`nino_${run}`, thirteen.toISOString().slice(0, 10)) },
    });
    expect(error).not.toBeNull();
  });

  it('rechaza un @usuario repetido y uno inválido', async () => {
    const repeated = await client().auth.signUp({ email: `otra_${run}@vaiven.test`, password: 'vaiven2026', options: { data: registration(`ana_${run}`) } });
    expect(repeated.error).not.toBeNull();
    const invalid = await client().auth.signUp({ email: `inv_${run}@vaiven.test`, password: 'vaiven2026', options: { data: registration('Con Espacios') } });
    expect(invalid.error).not.toBeNull();
  });

  it('exige aceptar las condiciones', async () => {
    const { error } = await client().auth.signUp({
      email: `terms_${run}@vaiven.test`, password: 'vaiven2026',
      options: { data: registration(`terms_${run}`, '2000-01-01', { accepted_terms: false }) },
    });
    expect(error).not.toBeNull();
  });

  it('informa si un @usuario está libre', async () => {
    const anon = client();
    expect((await anon.rpc('username_available', { p_username: `ana_${run}` })).data).toBe(false);
    expect((await anon.rpc('username_available', { p_username: `libre_${run}` })).data).toBe(true);
    expect((await anon.rpc('username_available', { p_username: 'no' })).data).toBe(false);
  });

  it('no deja la fecha de nacimiento en los metadatos ni el token', async () => {
    const { data } = await ana.db.auth.getUser();
    expect(data.user?.user_metadata.vaiven_registration).toBeUndefined();
    expect(JSON.stringify(data.user?.user_metadata)).not.toContain('2000-05-10');
  });

  it('la fecha de nacimiento solo la ve su dueña', async () => {
    const mine = await ana.db.rpc('my_account');
    expect(mine.data?.[0]?.birth_date).toBe('2000-05-10');
    const others = await beto.db.from('account_details').select('*');
    expect(others.error).not.toBeNull();
  });
});

describe('perfiles', () => {
  it('cada quien edita su nombre, pero no el perfil ajeno ni su @usuario', async () => {
    const own = await ana.db.from('profiles').update({ bio: 'Hola, soy Ana' }).eq('id', ana.id).select().single();
    expect(own.data?.bio).toBe('Hola, soy Ana');
    const foreign = await beto.db.from('profiles').update({ bio: 'hackeado' }).eq('id', ana.id).select();
    expect(foreign.data ?? []).toHaveLength(0);
    const username = await ana.db.from('profiles').update({ username: 'otro_nombre' }).eq('id', ana.id);
    expect(username.error).not.toBeNull();
  });

  it('busca solo por @usuario exacto, sin incluirse a sí misma', async () => {
    for (const q of [`@beto_${run}`, `beto_${run}`, ` BETO_${run} `.toUpperCase()]) {
      const { data } = await ana.db.rpc('search_profiles', { p_query: q });
      expect(data?.map((p: { id: string }) => p.id)).toEqual([beto.id]);
    }
    // Un pedazo del @usuario o del nombre ya no muestra a nadie.
    for (const q of ['beto', `beto_${run.slice(0, -1)}`, 'Persona']) {
      const { data } = await ana.db.rpc('search_profiles', { p_query: q });
      expect(data ?? []).toHaveLength(0);
    }
    const self = await ana.db.rpc('search_profiles', { p_query: `ana_${run}` });
    expect(self.data ?? []).toHaveLength(0);
  });
});

describe('perfil completo', () => {
  it('acepta todas las opciones de la app y quita repetidos', async () => {
    const hobbies = HOBBIES.slice(0, 7).map((h) => h.key);
    const music = MUSIC_GENRES.slice(-8).map((g) => g.key);
    const { data, error } = await ana.db.from('profiles')
      .update({ hobbies: [...hobbies, hobbies[0]], music_genres: music, favorite_music: '  Soda Stereo  ' })
      .eq('id', ana.id).select('hobbies, music_genres, favorite_music').single();
    expect(error).toBeNull();
    expect(data?.hobbies).toEqual(hobbies);
    expect(data?.music_genres).toEqual(music);
    expect(data?.favorite_music).toBe('Soda Stereo');
    // Todas las claves del catálogo de la app existen en la base.
    for (const [column, list] of [['hobbies', HOBBIES], ['music_genres', MUSIC_GENRES]] as const) {
      for (let i = 0; i < list.length; i += 8) {
        const r = await beto.db.from('profiles').update({ [column]: list.slice(i, i + 8).map((c) => c.key) }).eq('id', beto.id);
        expect(r.error).toBeNull();
      }
    }
  });

  it('rechaza opciones inventadas, más de 8 o textos largos', async () => {
    const invented = await ana.db.from('profiles').update({ hobbies: ['hackear'] }).eq('id', ana.id);
    expect(invented.error).not.toBeNull();
    const many = await ana.db.from('profiles').update({ music_genres: MUSIC_GENRES.slice(0, 9).map((g) => g.key) }).eq('id', ana.id);
    expect(many.error).not.toBeNull();
    const long = await ana.db.from('profiles').update({ favorite_music: 'x'.repeat(61) }).eq('id', ana.id);
    expect(long.error).not.toBeNull();
  });

  it('la portada solo puede ser de la carpeta propia', async () => {
    const bad = await ana.db.from('profiles').update({ banner_path: `${beto.id}/b.webp` }).eq('id', ana.id);
    expect(bad.error).not.toBeNull();
    const good = await ana.db.from('profiles').update({ banner_path: `${ana.id}/b.webp` }).eq('id', ana.id);
    expect(good.error).toBeNull();
  });

  it('la búsqueda devuelve el perfil completo', async () => {
    const { data } = await beto.db.rpc('search_profiles', { p_query: `ana_${run}` });
    expect(data?.[0]?.favorite_music).toBe('Soda Stereo');
    expect(data?.[0]?.banner_path).toBe(`${ana.id}/b.webp`);
  });
});

describe('en línea y última vez', () => {
  it('la última vez solo la cambia el servidor', async () => {
    const direct = await ana.db.from('profiles').update({ last_seen_at: '2001-01-01T00:00:00Z' }).eq('id', ana.id);
    expect(direct.error).not.toBeNull();
    expect((await ana.db.rpc('touch_presence')).error).toBeNull();
    const { data } = await beto.db.from('profiles').select('last_seen_at').eq('id', ana.id).single();
    expect(Date.now() - new Date(data!.last_seen_at).getTime()).toBeLessThan(60_000);
  });

  it('si oculta su estado, nadie ve su última vez', async () => {
    await caro.db.rpc('touch_presence');
    await caro.db.from('profiles').update({ show_presence: false }).eq('id', caro.id);
    await caro.db.rpc('touch_presence');
    const { data } = await ana.db.from('profiles').select('last_seen_at, show_presence').eq('id', caro.id).single();
    expect(data).toEqual({ last_seen_at: null, show_presence: false });
    await caro.db.from('profiles').update({ show_presence: true }).eq('id', caro.id);
  });

  it('quien no inició sesión no puede marcar presencia', async () => {
    const { error } = await client().rpc('touch_presence');
    expect(error).not.toBeNull();
  });

  it('el canal privado muestra quién está en línea', async () => {
    await ana.db.realtime.setAuth();
    await beto.db.realtime.setAuth();
    const anaChannel = ana.db.channel('vaiven:online', { config: { private: true, presence: { key: ana.id } } });
    await new Promise<void>((resolve) => anaChannel.subscribe(async (s) => {
      if (s === 'SUBSCRIBED') { await anaChannel.track({ at: Date.now() }); resolve(); }
    }));
    const seen = await new Promise<string[]>((resolve) => {
      const betoChannel = beto.db.channel('vaiven:online', { config: { private: true, presence: { key: beto.id } } });
      betoChannel.on('presence', { event: 'sync' }, () => {
        const ids = Object.keys(betoChannel.presenceState());
        if (ids.includes(ana.id)) resolve(ids);
      }).subscribe((s) => { if (s === 'SUBSCRIBED') betoChannel.track({ at: Date.now() }); });
    });
    expect(seen).toContain(ana.id);
    await ana.db.removeAllChannels();
    await beto.db.removeAllChannels();
  }, 20_000);

  it('sin sesión no se puede entrar al canal privado', async () => {
    const anon = client();
    const status = await new Promise<string>((resolve) => {
      anon.channel('vaiven:online', { config: { private: true } }).subscribe((s) => resolve(s));
    });
    expect(status).not.toBe('SUBSCRIBED');
    await anon.removeAllChannels();
  }, 20_000);
});

describe('conversaciones y mensajes', () => {
  it('abre una sola conversación por pareja', async () => {
    const first = await ana.db.rpc('open_conversation', { p_peer: beto.id });
    const again = await beto.db.rpc('open_conversation', { p_peer: ana.id });
    expect(first.error).toBeNull();
    expect(again.data).toBe(first.data);
    room = first.data as string;
    const self = await ana.db.rpc('open_conversation', { p_peer: ana.id });
    expect(self.error?.message).toMatch(/PEER_INVALID/);
  });

  it('entrega el mensaje a la otra persona y a nadie más', async () => {
    const sent = await ana.db.rpc('send_message', { p_conversation: room, p_body: '¡Hola Beto! 👋', p_nonce: randomUUID() });
    expect(sent.error).toBeNull();
    const forBeto = await beto.db.from('messages').select('body').eq('conversation_id', room);
    expect(forBeto.data?.map((m) => m.body)).toContain('¡Hola Beto! 👋');
    const forCaro = await caro.db.from('messages').select('*').eq('conversation_id', room);
    expect(forCaro.data ?? []).toHaveLength(0);
    const caroConversation = await caro.db.from('conversations').select('*').eq('id', room);
    expect(caroConversation.data ?? []).toHaveLength(0);
  });

  it('una tercera persona no puede escribir en un chat ajeno', async () => {
    const { error } = await caro.db.rpc('send_message', { p_conversation: room, p_body: 'intruso', p_nonce: randomUUID() });
    expect(error?.message).toMatch(/CONVERSATION_NOT_FOUND/);
  });

  it('no permite insertar mensajes saltándose la función', async () => {
    const { error } = await ana.db.from('messages').insert({ conversation_id: room, sender_id: ana.id, body: 'directo', client_nonce: randomUUID() });
    expect(error).not.toBeNull();
  });

  it('reenviar con el mismo nonce no duplica el mensaje', async () => {
    const nonce = randomUUID();
    const a = await beto.db.rpc('send_message', { p_conversation: room, p_body: 'Hola Ana', p_nonce: nonce });
    const b = await beto.db.rpc('send_message', { p_conversation: room, p_body: 'Hola Ana', p_nonce: nonce });
    expect(b.data.id).toBe(a.data.id);
    const conflict = await beto.db.rpc('send_message', { p_conversation: room, p_body: 'Otro texto', p_nonce: nonce });
    expect(conflict.error?.message).toMatch(/NONCE_CONFLICT/);
  });

  it('valida mensajes vacíos y respuestas a mensajes de otra conversación', async () => {
    const empty = await ana.db.rpc('send_message', { p_conversation: room, p_body: '   ', p_nonce: randomUUID() });
    expect(empty.error?.message).toMatch(/MESSAGE_INVALID/);
    const other = (await ana.db.rpc('open_conversation', { p_peer: caro.id })).data as string;
    const elsewhere = await caro.db.rpc('send_message', { p_conversation: other, p_body: 'Hola Ana', p_nonce: randomUUID() });
    const reply = await ana.db.rpc('send_message', { p_conversation: room, p_body: 'respuesta', p_nonce: randomUUID(), p_reply_to: elsewhere.data.id });
    expect(reply.error?.message).toMatch(/REPLY_INVALID/);
  });

  it('responde citando un mensaje de la misma conversación', async () => {
    const original = await ana.db.rpc('send_message', { p_conversation: room, p_body: '¿Vamos al cine?', p_nonce: randomUUID() });
    const reply = await beto.db.rpc('send_message', { p_conversation: room, p_body: '¡Sí! 🎬', p_nonce: randomUUID(), p_reply_to: original.data.id });
    expect(reply.data.reply_to).toBe(original.data.id);
  });

  it('cuenta los no leídos y los limpia al leer', async () => {
    // El último mensaje lo envió Beto ("¡Sí! 🎬"): Ana tiene no leídos; Beto no.
    const forBeto = await beto.db.rpc('list_conversations');
    expect(forBeto.data.find((c: { id: string }) => c.id === room).unread).toBe(0);
    const before = await ana.db.rpc('list_conversations');
    const chat = before.data.find((c: { id: string }) => c.id === room);
    expect(chat.unread).toBe(1);
    expect(chat.peer_id).toBe(beto.id);
    const last = await ana.db.from('messages').select('id').eq('conversation_id', room).order('id', { ascending: false }).limit(1).single();
    await ana.db.rpc('mark_read', { p_conversation: room, p_last_id: last.data!.id });
    const after = await ana.db.rpc('list_conversations');
    expect(after.data.find((c: { id: string }) => c.id === room).unread).toBe(0);
  });

  it('limita el envío masivo (30 mensajes por minuto)', async () => {
    const spam = (await caro.db.rpc('open_conversation', { p_peer: beto.id })).data as string;
    let blocked = false;
    for (let i = 0; i < 32 && !blocked; i++) {
      const { error } = await caro.db.rpc('send_message', { p_conversation: spam, p_body: `spam ${i}`, p_nonce: randomUUID() });
      if (error) { expect(error.message).toMatch(/RATE_LIMIT/); blocked = true; }
    }
    expect(blocked).toBe(true);
  }, 30_000);
});

describe('tiempo real', () => {
  it('Beto recibe al instante el mensaje de Ana', async () => {
    const received = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No llegó el mensaje en tiempo real')), 10_000);
      const channel = beto.db
        .channel(`test-${run}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${room}` }, (p) => {
          // Tras reiniciar la base pueden llegar mensajes anteriores: se espera el propio.
          const body = (p.new as { body: string }).body;
          if (body !== 'en tiempo real ⚡') return;
          clearTimeout(timer);
          beto.db.removeChannel(channel);
          resolve(body);
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            // La primera suscripción arranca la replicación: se le da margen.
            await new Promise((r) => setTimeout(r, 2000));
            await ana.db.rpc('send_message', { p_conversation: room, p_body: 'en tiempo real ⚡', p_nonce: randomUUID() });
          }
        });
    });
    expect(await received).toBe('en tiempo real ⚡');
  }, 20_000);
});

describe('originales privados para volver a recortar', () => {
  const webp = new Blob([Uint8Array.from([82, 73, 70, 70])], { type: 'image/webp' });

  it('solo su dueña puede ver el original', async () => {
    const up = await ana.db.storage.from('originales').upload(`${ana.id}/foto.webp`, webp, { contentType: 'image/webp', upsert: true });
    expect(up.error).toBeNull();
    expect((await ana.db.storage.from('originales').download(`${ana.id}/foto.webp`)).error).toBeNull();
    expect((await beto.db.storage.from('originales').download(`${ana.id}/foto.webp`)).error).not.toBeNull();
    const foreign = await beto.db.storage.from('originales').upload(`${ana.id}/otra.webp`, webp, { contentType: 'image/webp' });
    expect(foreign.error).not.toBeNull();
  });
});

describe('fotos de perfil', () => {
  const png = new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' });

  it('cada quien sube fotos solo a su carpeta', async () => {
    const own = await ana.db.storage.from('avatars').upload(`${ana.id}/test.png`, png, { contentType: 'image/png' });
    expect(own.error).toBeNull();
    const foreign = await ana.db.storage.from('avatars').upload(`${beto.id}/test.png`, png, { contentType: 'image/png' });
    expect(foreign.error).not.toBeNull();
  });

  it('el perfil solo acepta fotos de la carpeta propia', async () => {
    const bad = await ana.db.from('profiles').update({ avatar_path: `${beto.id}/x.png` }).eq('id', ana.id);
    expect(bad.error).not.toBeNull();
    const good = await ana.db.from('profiles').update({ avatar_path: `${ana.id}/test.png` }).eq('id', ana.id);
    expect(good.error).toBeNull();
  });
});

describe('inicio de sesión con @usuario', () => {
  const login = (identifier: string, password: string) =>
    fetch(`${URL}/functions/v1/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY, Origin: 'http://127.0.0.1:5190' },
      body: JSON.stringify({ identifier, password }),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

  it('entra con @usuario, sin @ y en mayúsculas', async () => {
    for (const id of [`@ana_${run}`, `ana_${run}`, `ANA_${run}`.toUpperCase()]) {
      const r = await login(id, 'vaiven2026');
      expect(r.status).toBe(200);
      expect(r.body.access_token).toBeTruthy();
      expect(JSON.stringify(r.body)).not.toContain('@vaiven.test'); // nunca devuelve el correo
    }
  });

  it('responde igual si la contraseña es incorrecta o el usuario no existe', async () => {
    const wrong = await login(`ana_${run}`, 'incorrecta1');
    const missing = await login(`nadie_${run}`, 'vaiven2026');
    expect(wrong.status).toBe(401);
    expect(missing.body).toEqual(wrong.body);
  });

  it('rechaza orígenes no permitidos', async () => {
    const r = await fetch(`${URL}/functions/v1/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY, Origin: 'https://sitio-ajeno.com' },
      body: JSON.stringify({ identifier: `ana_${run}`, password: 'vaiven2026' }),
    });
    expect(r.status).toBe(403);
  });

  it('el navegador no puede pedir el correo de nadie', async () => {
    const { error } = await ana.db.rpc('prepare_identifier_login', { p_identifier: `beto_${run}` });
    expect(error).not.toBeNull();
  });
});
