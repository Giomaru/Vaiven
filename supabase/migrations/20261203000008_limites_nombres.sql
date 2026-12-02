-- =============================================================================
-- Vaivén · Límites más cortos: @usuario de 3 a 15, nombre y apodo hasta 20
-- (la descripción sigue en 160). Las cuentas que ya existen no se rompen:
-- el límite se aplica al registrarse y al cambiar el nombre o el apodo.
-- =============================================================================

create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select vaiven_private.normal_username(p_username) ~ '^[a-z0-9_]{3,15}$'
     and not exists (
       select 1 from public.profiles p where p.username = vaiven_private.normal_username(p_username)
     )
$$;

create or replace function vaiven_private.tidy_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.hobbies := array(select h from unnest(new.hobbies) with ordinality as t(h, n) group by h order by min(n));
  new.music_genres := array(select g from unnest(new.music_genres) with ordinality as t(g, n) group by g order by min(n));
  new.bio := btrim(new.bio);
  if not new.show_presence then new.last_seen_at := null; end if;

  -- Límites actuales: @usuario de 3 a 15 y nombre hasta 20. Se aplican al crear la cuenta
  -- y al cambiar el nombre; las cuentas antiguas no se rompen por editar otra cosa.
  if tg_op = 'INSERT' and char_length(new.username) > 15 then raise exception 'USERNAME_INVALID'; end if;
  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name)
     and char_length(btrim(new.display_name)) > 20 then
    raise exception 'DISPLAY_NAME_INVALID';
  end if;

  if tg_op = 'INSERT' and vaiven_private.has_blocked_words(new.username) then
    raise exception 'USERNAME_NOT_ALLOWED';
  end if;
  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name)
     and vaiven_private.has_blocked_words(new.display_name) then
    raise exception 'NAME_NOT_ALLOWED';
  end if;
  if (tg_op = 'INSERT' or new.bio is distinct from old.bio)
     and vaiven_private.has_blocked_words(new.bio) then
    raise exception 'BIO_NOT_ALLOWED';
  end if;
  return new;
end $$;

create or replace function public.save_contact(p_user uuid, p_nickname text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  nick text := btrim(coalesce(p_nickname, ''));
begin
  if p_user is null or p_user = me or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'PEER_INVALID';
  end if;
  if char_length(nick) > 20 then raise exception 'NICKNAME_INVALID'; end if;
  insert into public.contacts (owner_id, contact_id, nickname) values (me, p_user, nick)
    on conflict (owner_id, contact_id) do update set nickname = excluded.nickname;
  update public.conversation_members m set accepted = true
    from public.conversations c
   where m.conversation_id = c.id and m.user_id = me
     and c.user_low = least(me, p_user) and c.user_high = greatest(me, p_user);
end $$;
