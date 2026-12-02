-- =============================================================================
-- Vaivén · Vistos en tiempo real, imágenes en el chat y mensajes reenviados
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Vistos: cada participante puede ver hasta dónde leyó la otra persona, y los
-- cambios llegan en tiempo real (punto verde = visto).
-- -----------------------------------------------------------------------------
drop policy "cada quien ve sus lecturas" on public.conversation_reads;
create policy "participantes ven las lecturas de su conversación"
  on public.conversation_reads for select to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = conversation_id and (select auth.uid()) in (c.user_low, c.user_high)
  ));
alter publication supabase_realtime add table public.conversation_reads;

-- -----------------------------------------------------------------------------
-- Imágenes y reenviados en los mensajes
-- Un mensaje puede ser solo texto, solo imagen o imagen con texto.
-- -----------------------------------------------------------------------------
alter table public.messages
  add column image_path   text,
  add column image_width  integer check (image_width between 1 and 10000),
  add column image_height integer check (image_height between 1 and 10000),
  add column forwarded    boolean not null default false,
  drop constraint messages_body_check,
  add constraint messages_body_check check (
    char_length(body) <= 2000 and (body ~ '\S' or image_path is not null)
  ),
  -- La imagen vive en la carpeta de su conversación y de quien la envió.
  add constraint messages_image_folder check (
    image_path is null or (
      split_part(image_path, '/', 1) = conversation_id::text
      and split_part(image_path, '/', 2) = sender_id::text
    )
  ),
  add constraint messages_image_size check ((image_path is null) = (image_width is null and image_height is null));

-- send_message ahora acepta una imagen ya subida y la marca de reenviado.
drop function public.send_message(uuid, text, uuid, bigint);
create function public.send_message(
  p_conversation uuid, p_body text, p_nonce uuid, p_reply_to bigint default null,
  p_image_path text default null, p_image_width integer default null, p_image_height integer default null,
  p_forwarded boolean default false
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

  insert into public.messages (conversation_id, sender_id, body, reply_to, client_nonce,
                               image_path, image_width, image_height, forwarded)
    values (p_conversation, me, body, p_reply_to, p_nonce,
            p_image_path, p_image_width, p_image_height, coalesce(p_forwarded, false))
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

revoke execute on function public.send_message(uuid, text, uuid, bigint, text, integer, integer, boolean) from public, anon;
grant execute on function public.send_message(uuid, text, uuid, bigint, text, integer, integer, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- Bucket PRIVADO "chat": solo las dos personas de la conversación ven sus imágenes
-- (se muestran con enlaces firmados que caducan). Ruta: <conversación>/<quien envía>/<id>.webp
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat', 'chat', false, 5242880, array['image/webp', 'image/jpeg', 'image/png']);

create policy "chat: participantes ven las imágenes"
  on storage.objects for select to authenticated
  using (bucket_id = 'chat' and exists (
    select 1 from public.conversations c
    where c.id::text = (storage.foldername(name))[1] and (select auth.uid()) in (c.user_low, c.user_high)
  ));
create policy "chat: subir en mi carpeta de la conversación"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (storage.foldername(name))[2] = (select auth.uid())::text and exists (
    select 1 from public.conversations c
    where c.id::text = (storage.foldername(name))[1] and (select auth.uid()) in (c.user_low, c.user_high)
  ));
create policy "chat: borrar mis imágenes"
  on storage.objects for delete to authenticated
  using (bucket_id = 'chat' and (storage.foldername(name))[2] = (select auth.uid())::text);
