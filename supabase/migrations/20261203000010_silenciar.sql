-- =============================================================================
-- Vaivén · Silenciar un chat: sus mensajes no suenan ni muestran aviso
-- (siguen llegando y contando como no leídos). Se guarda por persona y chat.
-- =============================================================================
alter table public.conversation_members add column muted boolean not null default false;

create function public.set_conversation_muted(p_conversation uuid, p_muted boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := vaiven_private.require_user();
begin
  if not vaiven_private.is_participant(p_conversation, me) then
    raise exception 'CONVERSATION_NOT_FOUND' using errcode = '42501';
  end if;
  insert into public.conversation_members (conversation_id, user_id, muted) values (p_conversation, me, coalesce(p_muted, false))
    on conflict (conversation_id, user_id) do update set muted = excluded.muted;
end $$;

-- La lista de chats también dice si está silenciado.
drop function public.list_conversations();
create function public.list_conversations()
returns table (
  id uuid, peer_id uuid, peer_username text, peer_display_name text, peer_avatar_path text,
  peer_bio text, peer_nickname text, is_contact boolean,
  peer_show_presence boolean, peer_last_seen_at timestamptz,
  accepted boolean, blocked_by_me boolean, blocked_me boolean, cleared_before bigint, muted boolean,
  last_message_at timestamptz, last_message_preview text, last_sender_id uuid, unread integer
)
language sql stable security definer set search_path = '' as $$
  select c.id, p.id, p.username, p.display_name, p.avatar_path,
         p.bio, coalesce(k.nickname, ''), k.contact_id is not null,
         p.show_presence and bl_me.blocker is null and bl_mine.blocked is null,
         case when p.show_presence and bl_me.blocker is null and bl_mine.blocked is null then p.last_seen_at end,
         coalesce(m.accepted, true), bl_mine.blocked is not null, bl_me.blocker is not null, coalesce(m.cleared_before, 0),
         coalesce(m.muted, false),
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

revoke execute on function public.set_conversation_muted(uuid, boolean), public.list_conversations() from public, anon;
grant execute on function public.set_conversation_muted(uuid, boolean), public.list_conversations() to authenticated;
