-- =============================================================================
-- Vaivén · "Escribiendo…" en tiempo real
-- Cada conversación tiene un canal privado de Realtime "vaiven:chat:<id>".
-- Solo las dos personas del chat pueden unirse, y no si hay un bloqueo entre ellas.
-- Por ese canal solo viajan avisos efímeros (no se guardan mensajes).
-- =============================================================================

-- ¿Puede la persona con sesión usar este canal de chat?
create function public.can_use_chat_channel(p_topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  room uuid;
  peer uuid;
begin
  if me is null or p_topic !~ '^vaiven:chat:[0-9a-f-]{36}$' then return false; end if;
  room := split_part(p_topic, ':', 3)::uuid;
  select case when c.user_low = me then c.user_high else c.user_low end into peer
    from public.conversations c where c.id = room and me in (c.user_low, c.user_high);
  if peer is null then return false; end if;
  return not vaiven_private.is_blocked_between(me, peer);
end $$;
revoke execute on function public.can_use_chat_channel(text) from public, anon;
grant execute on function public.can_use_chat_channel(text) to authenticated;

create policy "vaiven: escuchar el canal de mi chat"
  on realtime.messages for select to authenticated
  using (realtime.topic() like 'vaiven:chat:%' and extension in ('broadcast', 'presence')
         and public.can_use_chat_channel(realtime.topic()));
create policy "vaiven: avisar en el canal de mi chat"
  on realtime.messages for insert to authenticated
  with check (realtime.topic() like 'vaiven:chat:%' and extension = 'broadcast'
              and public.can_use_chat_channel(realtime.topic()));
