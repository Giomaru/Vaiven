-- =============================================================================
-- Vaivén · Galerías: varias imágenes enviadas juntas se agrupan (album_id)
-- =============================================================================
alter table public.messages
  add column album_id uuid,
  add constraint messages_album_has_image check (album_id is null or image_path is not null);

drop function public.send_message(uuid, text, uuid, bigint, text, integer, integer, boolean);
create function public.send_message(
  p_conversation uuid, p_body text, p_nonce uuid, p_reply_to bigint default null,
  p_image_path text default null, p_image_width integer default null, p_image_height integer default null,
  p_forwarded boolean default false, p_album uuid default null
)
returns public.messages
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  body text := btrim(coalesce(p_body, ''));
  existing public.messages;
  created public.messages;
  preview text;
begin
  if not vaiven_private.is_participant(p_conversation, me) then
    raise exception 'CONVERSATION_NOT_FOUND' using errcode = '42501';
  end if;
  if p_nonce is null or char_length(body) > 2000 or (body = '' and p_image_path is null) then
    raise exception 'MESSAGE_INVALID';
  end if;

  select * into existing from public.messages
    where conversation_id = p_conversation and sender_id = me and client_nonce = p_nonce;
  if found then
    if existing.body <> body or existing.image_path is distinct from p_image_path then raise exception 'NONCE_CONFLICT'; end if;
    return existing;
  end if;

  if p_image_path is not null then
    -- Debe ser una imagen ya subida a la carpeta <conversación>/<yo>/ del bucket privado "chat".
    if p_image_path !~ ('^' || p_conversation::text || '/' || me::text || '/[0-9a-f-]{36}\.(webp|jpg|png)$')
       or p_image_width is null or p_image_height is null
       or not exists (select 1 from storage.objects o where o.bucket_id = 'chat' and o.name = p_image_path) then
      raise exception 'IMAGE_INVALID';
    end if;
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

  if p_album is not null and p_image_path is null then raise exception 'MESSAGE_INVALID'; end if;

  insert into public.messages (conversation_id, sender_id, body, reply_to, client_nonce,
                               image_path, image_width, image_height, forwarded, album_id)
    values (p_conversation, me, body, p_reply_to, p_nonce,
            p_image_path, p_image_width, p_image_height, coalesce(p_forwarded, false), p_album)
    returning * into created;

  preview := case
    when p_image_path is not null and body = '' then '📷 Foto'
    when p_image_path is not null then '📷 ' || left(body, 118)
    else left(body, 120)
  end;

  update public.conversations
     set last_message_at = created.created_at,
         last_message_preview = preview,
         last_sender_id = me
   where id = p_conversation;

  insert into public.conversation_reads (conversation_id, user_id, last_read_id)
    values (p_conversation, me, created.id)
    on conflict (conversation_id, user_id)
    do update set last_read_id = greatest(public.conversation_reads.last_read_id, excluded.last_read_id);

  return created;
end $$;

revoke execute on function public.send_message(uuid, text, uuid, bigint, text, integer, integer, boolean, uuid) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, bigint, text, integer, integer, boolean, uuid) to authenticated;
