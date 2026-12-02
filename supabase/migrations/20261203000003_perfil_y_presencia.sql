-- =============================================================================
-- Vaivén · Perfil completo, estado en línea y búsqueda exacta
--   * Portada (banner), pasatiempos, géneros musicales y música favorita.
--   * Originales de las fotos en un bucket privado para volver a recortarlas.
--   * "En línea" con Realtime Presence en un canal privado y "última vez".
--   * Buscar personas solo por @usuario exacto.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Perfil: nuevas columnas
-- Los pasatiempos y géneros salen de una lista fija (la misma que muestra la app).
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column banner_path    text check (banner_path is null or split_part(banner_path, '/', 1) = id::text),
  add column hobbies        text[] not null default '{}' check (
    cardinality(hobbies) <= 8 and hobbies <@ array[
      'videojuegos', 'lectura', 'cine', 'series', 'anime', 'futbol', 'gimnasio', 'correr',
      'viajes', 'cocina', 'fotografia', 'dibujo', 'programacion', 'baile', 'mascotas',
      'naturaleza', 'juegos_mesa', 'escribir', 'cantar', 'tocar_instrumento'
    ]::text[]),
  add column music_genres   text[] not null default '{}' check (
    cardinality(music_genres) <= 8 and music_genres <@ array[
      'pop', 'rock', 'reggaeton', 'salsa', 'cumbia', 'bachata', 'electronica', 'hiphop',
      'trap', 'baladas', 'kpop', 'indie', 'metal', 'jazz', 'clasica', 'criolla',
      'andina', 'rnb', 'merengue', 'rock_espanol'
    ]::text[]),
  add column favorite_music text not null default '' check (char_length(favorite_music) <= 60),
  add column show_presence  boolean not null default true,
  add column last_seen_at   timestamptz;

-- Limpia los datos antes de guardar: sin repetidos, sin espacios sobrantes y,
-- si la persona oculta su estado, se borra también su "última vez".
create function vaiven_private.tidy_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.hobbies := array(select h from unnest(new.hobbies) with ordinality as t(h, n) group by h order by min(n));
  new.music_genres := array(select g from unnest(new.music_genres) with ordinality as t(g, n) group by g order by min(n));
  new.favorite_music := btrim(new.favorite_music);
  new.bio := btrim(new.bio);
  if not new.show_presence then new.last_seen_at := null; end if;
  return new;
end $$;

create trigger profiles_tidy before insert or update on public.profiles
  for each row execute function vaiven_private.tidy_profile();

-- Cada persona puede editar estos campos de su propio perfil; "última vez" solo
-- la cambia el servidor.
grant update (banner_path, hobbies, music_genres, favorite_music, show_presence) on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- Última vez en línea: la app avisa cada cierto tiempo mientras está abierta.
-- Como máximo una escritura cada 20 segundos por persona.
-- -----------------------------------------------------------------------------
create function public.touch_presence() returns void
language sql security definer set search_path = '' as $$
  update public.profiles
     set last_seen_at = now()
   where id = auth.uid() and show_presence
     and (last_seen_at is null or last_seen_at < now() - interval '20 seconds')
$$;

-- -----------------------------------------------------------------------------
-- Búsqueda: solo por @usuario exacto (con o sin @, sin importar mayúsculas).
-- Devuelve el perfil público completo para mostrarlo antes de abrir el chat.
-- -----------------------------------------------------------------------------
drop function public.search_profiles(text);
create function public.search_profiles(p_query text)
returns table (
  id uuid, username text, display_name text, bio text, avatar_path text, banner_path text,
  hobbies text[], music_genres text[], favorite_music text, show_presence boolean,
  last_seen_at timestamptz, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  q text := vaiven_private.normal_username(ltrim(btrim(coalesce(p_query, '')), '@'));
begin
  if q !~ '^[a-z0-9_]{3,20}$' then return; end if;
  return query
    select p.id, p.username, p.display_name, p.bio, p.avatar_path, p.banner_path,
           p.hobbies, p.music_genres, p.favorite_music, p.show_presence,
           case when p.show_presence then p.last_seen_at end, p.created_at
    from public.profiles p
    where p.username = q and p.id <> me;
end $$;

-- La lista de chats también trae el estado de la otra persona.
drop function public.list_conversations();
create function public.list_conversations()
returns table (
  id uuid, peer_id uuid, peer_username text, peer_display_name text, peer_avatar_path text,
  peer_show_presence boolean, peer_last_seen_at timestamptz,
  last_message_at timestamptz, last_message_preview text, last_sender_id uuid, unread integer
)
language sql stable security definer set search_path = '' as $$
  select c.id, p.id, p.username, p.display_name, p.avatar_path,
         p.show_presence, case when p.show_presence then p.last_seen_at end,
         c.last_message_at, c.last_message_preview, c.last_sender_id,
         (select count(*)::integer from public.messages m
           where m.conversation_id = c.id and m.sender_id <> auth.uid()
             and m.id > coalesce((select r.last_read_id from public.conversation_reads r
                                  where r.conversation_id = c.id and r.user_id = auth.uid()), 0))
  from public.conversations c
  join public.profiles p on p.id = case when c.user_low = auth.uid() then c.user_high else c.user_low end
  where auth.uid() in (c.user_low, c.user_high)
  order by coalesce(c.last_message_at, c.created_at) desc
$$;

revoke execute on function public.search_profiles(text), public.list_conversations(), public.touch_presence()
  from public, anon;
grant execute on function public.search_profiles(text), public.list_conversations(), public.touch_presence()
  to authenticated;

-- -----------------------------------------------------------------------------
-- En línea: canal privado de Realtime "vaiven:online". Solo personas con sesión
-- pueden unirse y anunciarse; quien no inició sesión no ve quién está conectado.
-- -----------------------------------------------------------------------------
-- Para unirse, Realtime comprueba lectura de "broadcast" y "presence"; escribir
-- solo se permite como presencia, así que nadie puede enviar mensajes por aquí.
create policy "vaiven: ver quién está en línea"
  on realtime.messages for select to authenticated
  using (realtime.topic() = 'vaiven:online' and extension in ('presence', 'broadcast'));
create policy "vaiven: anunciarse en línea"
  on realtime.messages for insert to authenticated
  with check (realtime.topic() = 'vaiven:online' and extension = 'presence');

-- -----------------------------------------------------------------------------
-- Fotos: portadas en el bucket público "avatars" (carpeta <uid>/, mismas reglas)
-- y originales en un bucket PRIVADO para poder volver a recortarlas: lo que se
-- recortó fuera de la foto nunca queda a la vista de otras personas.
-- -----------------------------------------------------------------------------
update storage.buckets set file_size_limit = 3145728 where id = 'avatars';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('originales', 'originales', false, 10485760, array['image/webp', 'image/jpeg', 'image/png']);

create policy "originales: ver los propios"
  on storage.objects for select to authenticated
  using (bucket_id = 'originales' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "originales: subir en carpeta propia"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'originales' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "originales: reemplazar los propios"
  on storage.objects for update to authenticated
  using (bucket_id = 'originales' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "originales: borrar los propios"
  on storage.objects for delete to authenticated
  using (bucket_id = 'originales' and (storage.foldername(name))[1] = (select auth.uid())::text);
