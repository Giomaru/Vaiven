-- =============================================================================
-- Vaivén · Gestión de contactos
--   * Solicitudes de mensaje: si alguien te escribe por primera vez, su chat llega
--     a "Solicitudes" hasta que lo aceptes (o respondas).
--   * Eliminar chat (solo para ti): se oculta y se borra tu historial; si te
--     vuelven a escribir, reaparece solo con lo nuevo.
--   * Bloquear: la otra persona no puede escribirte ni encontrarte.
--   * Contactos con apodo: tu lista privada de amigos; el apodo solo lo ves tú.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Estado de cada persona en cada conversación
-- -----------------------------------------------------------------------------
create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  accepted        boolean not null default false,
  hidden          boolean not null default false,
  cleared_before  bigint not null default 0,
  primary key (conversation_id, user_id)
);
alter table public.conversation_members enable row level security;
create policy "cada quien ve su estado en sus conversaciones"
  on public.conversation_members for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.conversation_members from anon, authenticated;
grant select on public.conversation_members to authenticated;

-- Las conversaciones que ya existen quedan aceptadas por ambas personas.
insert into public.conversation_members (conversation_id, user_id, accepted)
select id, user_low, true from public.conversations
union all
select id, user_high, true from public.conversations
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Bloqueos y contactos
-- -----------------------------------------------------------------------------
create table public.blocks (
  blocker    uuid not null references public.profiles (id) on delete cascade,
  blocked    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
alter table public.blocks enable row level security;
create policy "cada quien ve a quién bloqueó"
  on public.blocks for select to authenticated using (blocker = (select auth.uid()));
revoke all on public.blocks from anon, authenticated;
grant select on public.blocks to authenticated;

create table public.contacts (
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid not null references public.profiles (id) on delete cascade,
  nickname   text not null default '' check (char_length(nickname) <= 40),
  created_at timestamptz not null default now(),
  primary key (owner_id, contact_id),
  check (owner_id <> contact_id)
);
alter table public.contacts enable row level security;
create policy "cada quien ve su lista de contactos"
  on public.contacts for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.contacts from anon, authenticated;
grant select on public.contacts to authenticated;

create function vaiven_private.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks
    where (blocker = a and blocked = b) or (blocker = b and blocked = a)
  )
$$;

create function vaiven_private.peer_of(conversation uuid, person uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when c.user_low = person then c.user_high else c.user_low end
  from public.conversations c where c.id = conversation
$$;

-- -----------------------------------------------------------------------------
-- Abrir conversación: quien la abre la acepta; para la otra persona llega como
-- solicitud, salvo que te tenga en sus contactos.
-- -----------------------------------------------------------------------------
create or replace function public.open_conversation(p_peer uuid) returns uuid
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
  if vaiven_private.is_blocked_between(me, p_peer) then raise exception 'BLOCKED'; end if;
  insert into public.conversations (user_low, user_high) values (low, high)
    on conflict (user_low, user_high) do nothing;
  select id into room from public.conversations where user_low = low and user_high = high;

  insert into public.conversation_members (conversation_id, user_id, accepted) values (room, me, true)
    on conflict (conversation_id, user_id) do update set accepted = true, hidden = false;
  insert into public.conversation_members (conversation_id, user_id, accepted)
    values (room, p_peer, exists (select 1 from public.contacts where owner_id = p_peer and contact_id = me))
    on conflict do nothing;
  return room;
end $$;

-- Enviar: no se puede si hay un bloqueo. Al enviar, aceptas la conversación y,
-- si la otra persona la había eliminado, le vuelve a aparecer (solo con lo nuevo).
create or replace function vaiven_private.after_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare peer uuid := vaiven_private.peer_of(new.conversation_id, new.sender_id);
begin
  insert into public.conversation_members (conversation_id, user_id, accepted) values (new.conversation_id, new.sender_id, true)
    on conflict (conversation_id, user_id) do update set accepted = true, hidden = false;
  insert into public.conversation_members (conversation_id, user_id, accepted)
    values (new.conversation_id, peer, exists (select 1 from public.contacts where owner_id = peer and contact_id = new.sender_id))
    on conflict (conversation_id, user_id) do update set hidden = false;
  return new;
end $$;
create trigger messages_after_insert after insert on public.messages
  for each row execute function vaiven_private.after_message();

create function vaiven_private.check_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if vaiven_private.is_blocked_between(new.sender_id, vaiven_private.peer_of(new.conversation_id, new.sender_id)) then
    raise exception 'BLOCKED';
  end if;
  return new;
end $$;
create trigger messages_check_block before insert on public.messages
  for each row execute function vaiven_private.check_block();

-- -----------------------------------------------------------------------------
-- Acciones sobre una conversación
-- -----------------------------------------------------------------------------
create function public.accept_conversation(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := vaiven_private.require_user();
begin
  if not vaiven_private.is_participant(p_conversation, me) then
    raise exception 'CONVERSATION_NOT_FOUND' using errcode = '42501';
  end if;
  insert into public.conversation_members (conversation_id, user_id, accepted) values (p_conversation, me, true)
    on conflict (conversation_id, user_id) do update set accepted = true, hidden = false;
end $$;

-- Eliminar chat (solo para mí): se oculta y no vuelvo a ver los mensajes anteriores.
create function public.delete_conversation(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  last_id bigint;
begin
  if not vaiven_private.is_participant(p_conversation, me) then
    raise exception 'CONVERSATION_NOT_FOUND' using errcode = '42501';
  end if;
  select coalesce(max(id), 0) into last_id from public.messages where conversation_id = p_conversation;
  insert into public.conversation_members (conversation_id, user_id, hidden, cleared_before)
    values (p_conversation, me, true, last_id)
    on conflict (conversation_id, user_id) do update set hidden = true, cleared_before = excluded.cleared_before;
end $$;

create function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := vaiven_private.require_user();
begin
  if p_user is null or p_user = me or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'PEER_INVALID';
  end if;
  insert into public.blocks (blocker, blocked) values (me, p_user) on conflict do nothing;
end $$;

create function public.unblock_user(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.blocks where blocker = auth.uid() and blocked = p_user
$$;

-- Añadir o editar un contacto (con apodo opcional). Si tenías su mensaje en
-- solicitudes, queda aceptado.
create function public.save_contact(p_user uuid, p_nickname text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  nick text := btrim(coalesce(p_nickname, ''));
begin
  if p_user is null or p_user = me or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'PEER_INVALID';
  end if;
  if char_length(nick) > 40 then raise exception 'NICKNAME_INVALID'; end if;
  insert into public.contacts (owner_id, contact_id, nickname) values (me, p_user, nick)
    on conflict (owner_id, contact_id) do update set nickname = excluded.nickname;
  update public.conversation_members m set accepted = true
    from public.conversations c
   where m.conversation_id = c.id and m.user_id = me
     and c.user_low = least(me, p_user) and c.user_high = greatest(me, p_user);
end $$;

create function public.remove_contact(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.contacts where owner_id = auth.uid() and contact_id = p_user
$$;

-- Mis contactos y las personas que bloqueé, con su perfil público.
create function public.list_contacts()
returns table (id uuid, username text, display_name text, nickname text, avatar_path text,
               show_presence boolean, last_seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, k.nickname, p.avatar_path, p.show_presence,
         case when p.show_presence then p.last_seen_at end
  from public.contacts k join public.profiles p on p.id = k.contact_id
  where k.owner_id = auth.uid()
    and not vaiven_private.is_blocked_between(auth.uid(), p.id)
  order by lower(coalesce(nullif(k.nickname, ''), p.display_name))
$$;

create function public.list_blocked()
returns table (id uuid, username text, display_name text, avatar_path text, blocked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path, b.created_at
  from public.blocks b join public.profiles p on p.id = b.blocked
  where b.blocker = auth.uid()
  order by b.created_at desc
$$;

-- -----------------------------------------------------------------------------
-- Búsqueda: quien te bloqueó (o a quien bloqueaste) no aparece.
-- -----------------------------------------------------------------------------
create or replace function public.search_profiles(p_query text)
returns table (
  id uuid, username text, display_name text, bio text, avatar_path text, banner_path text,
  hobbies text[], music_genres text[], show_presence boolean,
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
           p.hobbies, p.music_genres, p.show_presence,
           case when p.show_presence then p.last_seen_at end, p.created_at
    from public.profiles p
    where p.username = q and p.id <> me and not vaiven_private.is_blocked_between(me, p.id);
end $$;

-- -----------------------------------------------------------------------------
-- Lista de chats con todo lo nuevo: solicitud o aceptado, bloqueos, apodo,
-- descripción y el punto desde donde se ve el historial.
-- -----------------------------------------------------------------------------
drop function public.list_conversations();
create function public.list_conversations()
returns table (
  id uuid, peer_id uuid, peer_username text, peer_display_name text, peer_avatar_path text,
  peer_bio text, peer_nickname text, is_contact boolean,
  peer_show_presence boolean, peer_last_seen_at timestamptz,
  accepted boolean, blocked_by_me boolean, blocked_me boolean, cleared_before bigint,
  last_message_at timestamptz, last_message_preview text, last_sender_id uuid, unread integer
)
language sql stable security definer set search_path = '' as $$
  select c.id, p.id, p.username, p.display_name, p.avatar_path,
         p.bio, coalesce(k.nickname, ''), k.contact_id is not null,
         p.show_presence and bl_me.blocker is null and bl_mine.blocked is null,
         case when p.show_presence and bl_me.blocker is null and bl_mine.blocked is null then p.last_seen_at end,
         coalesce(m.accepted, true), bl_mine.blocked is not null, bl_me.blocker is not null, coalesce(m.cleared_before, 0),
         case when c.last_message_id > coalesce(m.cleared_before, 0) then c.last_message_at end,
         case when c.last_message_id > coalesce(m.cleared_before, 0) then c.last_message_preview end,
         case when c.last_message_id > coalesce(m.cleared_before, 0) then c.last_sender_id end,
         (select count(*)::integer from public.messages x
           where x.conversation_id = c.id and x.sender_id <> auth.uid()
             and x.id > greatest(coalesce(m.cleared_before, 0), coalesce((select r.last_read_id from public.conversation_reads r
                                  where r.conversation_id = c.id and r.user_id = auth.uid()), 0)))
  from (
    select cv.*, (select max(mm.id) from public.messages mm where mm.conversation_id = cv.id) as last_message_id
    from public.conversations cv
    where auth.uid() in (cv.user_low, cv.user_high)
  ) c
  join public.profiles p on p.id = case when c.user_low = auth.uid() then c.user_high else c.user_low end
  left join public.conversation_members m on m.conversation_id = c.id and m.user_id = auth.uid()
  left join public.contacts k on k.owner_id = auth.uid() and k.contact_id = p.id
  left join public.blocks bl_mine on bl_mine.blocker = auth.uid() and bl_mine.blocked = p.id
  left join public.blocks bl_me on bl_me.blocker = p.id and bl_me.blocked = auth.uid()
  where not coalesce(m.hidden, false)
    -- Una solicitud solo aparece cuando ya tiene algún mensaje.
    and (coalesce(m.accepted, true) or c.last_message_id is not null)
  order by coalesce(c.last_message_at, c.created_at) desc
$$;

revoke execute on function public.list_conversations(), public.accept_conversation(uuid), public.delete_conversation(uuid),
  public.block_user(uuid), public.unblock_user(uuid), public.save_contact(uuid, text), public.remove_contact(uuid),
  public.list_contacts(), public.list_blocked(), public.search_profiles(text), public.open_conversation(uuid)
  from public, anon;
grant execute on function public.list_conversations(), public.accept_conversation(uuid), public.delete_conversation(uuid),
  public.block_user(uuid), public.unblock_user(uuid), public.save_contact(uuid, text), public.remove_contact(uuid),
  public.list_contacts(), public.list_blocked(), public.search_profiles(text), public.open_conversation(uuid)
  to authenticated;
revoke all on all functions in schema vaiven_private from public, anon, authenticated;

-- Los cambios de mi estado (aceptar, eliminar) refrescan la lista al instante.
alter publication supabase_realtime add table public.conversation_members;
