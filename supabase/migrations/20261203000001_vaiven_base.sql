-- =============================================================================
-- Vaivén · base de datos
-- Mensajería 1 a 1: perfiles públicos, registro con fecha de nacimiento (edad
-- mínima 14), conversaciones privadas, mensajes con respuestas y lecturas.
--
-- Principios:
--   * Los datos privados (fecha de nacimiento) viven en el esquema vaiven_private,
--     sin acceso desde la API.
--   * El navegador solo LEE tablas públicas protegidas por RLS. Toda escritura
--     sensible pasa por funciones SECURITY DEFINER que validan cada dato.
-- =============================================================================

create schema if not exists vaiven_private;
revoke all on schema vaiven_private from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Reglas de negocio reutilizables
-- -----------------------------------------------------------------------------

-- Edad mínima de 14 años (edad de consentimiento de datos en Perú), en hora de Lima.
-- Restar años a una fecha resuelve bien el 29 de febrero: quien nació ese día
-- cumple el 1 de marzo en años no bisiestos.
create function vaiven_private.validate_birth_date(value date) returns void
language plpgsql set search_path = '' as $$
declare today date := (now() at time zone 'America/Lima')::date;
begin
  if value is null then raise exception 'BIRTH_DATE_REQUIRED'; end if;
  if not isfinite(value) or value < date '1900-01-01' or value > today then
    raise exception 'BIRTH_DATE_INVALID';
  end if;
  if value > (today - interval '14 years')::date then raise exception 'MINIMUM_AGE'; end if;
end $$;

create function vaiven_private.normal_username(value text) returns text
language sql immutable set search_path = '' as $$ select lower(btrim(coalesce(value, ''))) $$;

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------

-- Perfil público: lo único que otras personas pueden ver de una cuenta.
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade deferrable initially deferred,
  username     text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  bio          text not null default '' check (char_length(bio) <= 160),
  avatar_path  text check (avatar_path is null or split_part(avatar_path, '/', 1) = id::text),
  created_at   timestamptz not null default now()
);

-- Datos privados del registro. Nunca se exponen por la API.
create table vaiven_private.account_details (
  user_id       uuid primary key references auth.users (id) on delete cascade deferrable initially deferred,
  birth_date    date not null check (isfinite(birth_date)),
  terms_version text not null,
  accepted_at   timestamptz not null default now()
);

-- Una conversación por pareja de personas (user_low < user_high evita duplicados).
create table public.conversations (
  id                   uuid primary key default gen_random_uuid(),
  user_low             uuid not null references public.profiles (id) on delete cascade,
  user_high            uuid not null references public.profiles (id) on delete cascade,
  created_at           timestamptz not null default now(),
  last_message_at      timestamptz,
  last_message_preview text,
  last_sender_id       uuid,
  constraint conversations_pair_order check (user_low < user_high),
  constraint conversations_pair_unique unique (user_low, user_high)
);
create index conversations_user_high_idx on public.conversations (user_high);

create table public.messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references public.profiles (id) on delete cascade,
  body            text not null check (char_length(body) between 1 and 2000 and body ~ '\S'),
  reply_to        bigint references public.messages (id) on delete set null,
  client_nonce    uuid not null,
  created_at      timestamptz not null default now(),
  -- Reenviar el mismo mensaje (doble clic, red lenta) no lo duplica.
  constraint messages_nonce_unique unique (conversation_id, sender_id, client_nonce)
);
create index messages_conversation_idx on public.messages (conversation_id, id desc);
create index messages_rate_idx on public.messages (sender_id, created_at desc);

-- Hasta qué mensaje leyó cada persona en cada conversación (para los no leídos).
create table public.conversation_reads (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  last_read_id    bigint not null default 0,
  primary key (conversation_id, user_id)
);

-- -----------------------------------------------------------------------------
-- Registro: valida los datos enviados en el alta y crea el perfil
-- -----------------------------------------------------------------------------
-- El formulario envía options.data.vaiven_registration = {version, username,
-- display_name, birth_date, accepted_terms}. El trigger lo valida, crea las filas
-- y lo BORRA de los metadatos para que la fecha de nacimiento no quede en el token.
-- Supabase Auth vuelve a escribir los metadatos con un UPDATE justo después del
-- alta, así que el trigger también limpia en cada UPDATE (y nunca re-procesa).
create function vaiven_private.handle_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  reg jsonb := new.raw_user_meta_data -> 'vaiven_registration';
  uname text;
  dname text;
  dob date;
begin
  if tg_op = 'UPDATE' then
    if new.raw_user_meta_data ? 'vaiven_registration' then
      new.raw_user_meta_data := new.raw_user_meta_data - 'vaiven_registration';
    end if;
    return new;
  end if;

  if reg is null or jsonb_typeof(reg) <> 'object' or reg ->> 'version' is distinct from '2026-12.1' then
    raise exception 'REGISTRATION_REQUIRED';
  end if;
  if coalesce(reg ->> 'birth_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'BIRTH_DATE_INVALID'; end if;
  dob := (reg ->> 'birth_date')::date;
  perform vaiven_private.validate_birth_date(dob);
  if (reg -> 'accepted_terms') is distinct from 'true'::jsonb then raise exception 'TERMS_REQUIRED'; end if;

  uname := vaiven_private.normal_username(reg ->> 'username');
  if uname !~ '^[a-z0-9_]{3,20}$' then raise exception 'USERNAME_INVALID'; end if;
  dname := btrim(coalesce(reg ->> 'display_name', ''));
  if char_length(dname) not between 1 and 40 then raise exception 'DISPLAY_NAME_INVALID'; end if;

  insert into public.profiles (id, username, display_name) values (new.id, uname, dname);
  insert into vaiven_private.account_details (user_id, birth_date, terms_version)
    values (new.id, dob, reg ->> 'version');

  new.raw_user_meta_data := (new.raw_user_meta_data - 'vaiven_registration')
    || jsonb_build_object('username', uname, 'display_name', dname);
  return new;
end $$;

create trigger vaiven_on_signup
  before insert or update of raw_user_meta_data on auth.users
  for each row execute function vaiven_private.handle_signup();

-- -----------------------------------------------------------------------------
-- Funciones de la API (RPC)
-- -----------------------------------------------------------------------------

create function vaiven_private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  return uid;
end $$;

create function vaiven_private.is_participant(conversation uuid, person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
    where c.id = conversation and person in (c.user_low, c.user_high)
  )
$$;

-- ¿Está libre este @usuario? (se usa en el formulario de registro)
create function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select vaiven_private.normal_username(p_username) ~ '^[a-z0-9_]{3,20}$'
     and not exists (
       select 1 from public.profiles p where p.username = vaiven_private.normal_username(p_username)
     )
$$;

-- Buscar personas por @usuario o nombre.
create function public.search_profiles(p_query text)
returns table (id uuid, username text, display_name text, avatar_path text)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  q text := btrim(coalesce(p_query, ''));
  pattern text;
begin
  q := ltrim(q, '@');
  if char_length(q) < 2 or char_length(q) > 40 then return; end if;
  pattern := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
    select p.id, p.username, p.display_name, p.avatar_path
    from public.profiles p
    where p.id <> me
      and (p.username like lower(pattern) || '%' or p.display_name ilike '%' || pattern || '%')
    order by (p.username = lower(q)) desc, p.username
    limit 20;
end $$;

-- Abre (o reutiliza) la conversación con otra persona.
create function public.open_conversation(p_peer uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  low uuid := least(me, p_peer);
  high uuid := greatest(me, p_peer);
  room uuid;
begin
  if p_peer is null or p_peer = me or not exists (select 1 from public.profiles where id = p_peer) then
    raise exception 'PEER_INVALID';
  end if;
  insert into public.conversations (user_low, user_high) values (low, high)
    on conflict (user_low, user_high) do nothing;
  select id into room from public.conversations where user_low = low and user_high = high;
  return room;
end $$;

-- Lista de chats con datos de la otra persona y contador de no leídos.
create function public.list_conversations()
returns table (
  id uuid, peer_id uuid, peer_username text, peer_display_name text, peer_avatar_path text,
  last_message_at timestamptz, last_message_preview text, last_sender_id uuid, unread integer
)
language sql stable security definer set search_path = '' as $$
  select c.id, p.id, p.username, p.display_name, p.avatar_path,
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

-- Enviar un mensaje. Idempotente por client_nonce y con límite anti-spam.
create function public.send_message(p_conversation uuid, p_body text, p_nonce uuid, p_reply_to bigint default null)
returns public.messages
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  body text := btrim(coalesce(p_body, ''));
  existing public.messages;
  created public.messages;
begin
  if not vaiven_private.is_participant(p_conversation, me) then
    raise exception 'CONVERSATION_NOT_FOUND' using errcode = '42501';
  end if;
  if p_nonce is null or char_length(body) not between 1 and 2000 then raise exception 'MESSAGE_INVALID'; end if;

  select * into existing from public.messages
    where conversation_id = p_conversation and sender_id = me and client_nonce = p_nonce;
  if found then
    if existing.body <> body then raise exception 'NONCE_CONFLICT'; end if;
    return existing;
  end if;

  if p_reply_to is not null and not exists (
    select 1 from public.messages where id = p_reply_to and conversation_id = p_conversation
  ) then
    raise exception 'REPLY_INVALID';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(me::text, 7));
  if (select count(*) from public.messages
      where sender_id = me and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'RATE_LIMIT';
  end if;

  insert into public.messages (conversation_id, sender_id, body, reply_to, client_nonce)
    values (p_conversation, me, body, p_reply_to, p_nonce)
    returning * into created;

  update public.conversations
     set last_message_at = created.created_at,
         last_message_preview = left(body, 120),
         last_sender_id = me
   where id = p_conversation;

  insert into public.conversation_reads (conversation_id, user_id, last_read_id)
    values (p_conversation, me, created.id)
    on conflict (conversation_id, user_id)
    do update set last_read_id = greatest(public.conversation_reads.last_read_id, excluded.last_read_id);

  return created;
end $$;

-- Marcar como leído hasta un mensaje.
create function public.mark_read(p_conversation uuid, p_last_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := vaiven_private.require_user();
begin
  if not vaiven_private.is_participant(p_conversation, me) then
    raise exception 'CONVERSATION_NOT_FOUND' using errcode = '42501';
  end if;
  insert into public.conversation_reads (conversation_id, user_id, last_read_id)
    values (p_conversation, me, greatest(coalesce(p_last_id, 0), 0))
    on conflict (conversation_id, user_id)
    do update set last_read_id = greatest(public.conversation_reads.last_read_id, excluded.last_read_id);
end $$;

-- Edad de la cuenta propia (para mostrarla en el perfil sin exponer la fecha a otros).
create function public.my_account() returns table (birth_date date, terms_version text)
language sql stable security definer set search_path = '' as $$
  select d.birth_date, d.terms_version from vaiven_private.account_details d where d.user_id = auth.uid()
$$;

-- -----------------------------------------------------------------------------
-- Permisos y reglas de seguridad (RLS)
-- -----------------------------------------------------------------------------
alter table public.profiles           enable row level security;
alter table public.conversations      enable row level security;
alter table public.messages           enable row level security;
alter table public.conversation_reads enable row level security;
-- Segunda capa: el esquema privado ya no es accesible desde la API, pero sin
-- políticas nadie más que el dueño (las funciones SECURITY DEFINER) puede leerla.
alter table vaiven_private.account_details enable row level security;

revoke all on public.profiles, public.conversations, public.messages, public.conversation_reads from anon, authenticated;
grant select on public.profiles, public.conversations, public.messages, public.conversation_reads to authenticated;
-- De su propio perfil, cada persona solo puede cambiar nombre, biografía y foto.
grant update (display_name, bio, avatar_path) on public.profiles to authenticated;

create policy "perfiles visibles para personas con sesión"
  on public.profiles for select to authenticated using (true);
create policy "cada quien edita su perfil"
  on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "solo participantes ven la conversación"
  on public.conversations for select to authenticated
  using ((select auth.uid()) in (user_low, user_high));

create policy "solo participantes ven los mensajes"
  on public.messages for select to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = conversation_id and (select auth.uid()) in (c.user_low, c.user_high)
  ));

create policy "cada quien ve sus lecturas"
  on public.conversation_reads for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on all functions in schema vaiven_private from public, anon, authenticated;
revoke execute on function public.username_available(text), public.search_profiles(text),
  public.open_conversation(uuid), public.list_conversations(),
  public.send_message(uuid, text, uuid, bigint), public.mark_read(uuid, bigint), public.my_account()
  from public;
grant execute on function public.username_available(text) to anon, authenticated;
grant execute on function public.search_profiles(text), public.open_conversation(uuid),
  public.list_conversations(), public.send_message(uuid, text, uuid, bigint),
  public.mark_read(uuid, bigint), public.my_account()
  to authenticated;

-- -----------------------------------------------------------------------------
-- Tiempo real: los mensajes nuevos llegan al instante (respetando RLS)
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table public.messages, public.conversations;

-- -----------------------------------------------------------------------------
-- Fotos de perfil: bucket público, cada quien escribe solo en su carpeta <uid>/
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars: ver los propios"
  on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: subir en carpeta propia"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: reemplazar los propios"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: borrar los propios"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
