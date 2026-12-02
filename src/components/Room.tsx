import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import {
  ArrowLeft, Ban, Bell, BellOff, Check, CornerUpLeft, Crop, EllipsisVertical, Forward, ImagePlus, Plus, SendHorizontal, ShieldOff,
  Quote, Smile, Trash2, UserPlus, UserRound, X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { dayKey, dayLabel, timeOf } from '../lib/format';
import { MAX_CHAT_INPUT, uploadChatImage } from '../lib/chatImages';
import { CENTERED, loadImage, renderChatCrop, type CropState } from '../lib/crop';
import { peerName, type ConversationItem, type Message, type UiMessage } from '../lib/types';
import PeerAvatar from './PeerAvatar';
import { usePeerStatus } from '../lib/presence';
import EmojiPicker from './EmojiPicker';
import ChatImage, { ImageViewer, type ViewerItem } from './ChatImage';
import ForwardDialog from './ForwardDialog';
import ImageCropper, { type AspectChoice } from './ImageCropper';
import { ConfirmDialog } from './Dialogs';
import { isJumbo, withBigEmoji } from '../lib/emoji';
import TypingLabel from './TypingLabel';

const PAGE = 50;
const MAX = 2000;
const MAX_IMAGES = 10;

interface Props {
  me: string;
  conversation: ConversationItem;
  conversations: ConversationItem[];
  onBack: () => void;
  onError: (text: string) => void;
  onNotice: (text: string) => void;
  onShowProfile: () => void;
  /** Algo cambió (aceptar, bloquear…): hay que recargar la lista. */
  onChanged: () => void;
  /** El chat se eliminó: hay que cerrarlo. */
  onClosed: () => void;
  onEditContact: () => void;
  /** La otra persona está escribiendo ahora. */
  peerTyping: boolean;
  /** Avisa a la otra persona que estoy escribiendo (true) o que paré (false). */
  onTyping: (typing: boolean) => void;
}

/** Punto del mensaje: plomo = enviando, amarillo = enviado, verde = visto. */
type Tick = 'sending' | 'sent' | 'seen';
const TICK_LABEL: Record<Tick, string> = { sending: 'Enviando…', sent: 'Enviado', seen: 'Visto' };

/** Imagen elegida para enviar: se guarda el original para poder volver a recortarla. */
interface Draft {
  key: string;
  img: HTMLImageElement;
  sourceUrl: string;
  crop: CropState;
  aspect: number;
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

function aspectChoicesFor(img: HTMLImageElement): AspectChoice[] {
  return [
    { label: 'Original', value: img.naturalWidth / img.naturalHeight },
    { label: 'Cuadrada', value: 1 },
    { label: '4:3', value: 4 / 3 },
    { label: '3:4', value: 3 / 4 },
    { label: '16:9', value: 16 / 9 },
  ];
}

export default function Room({ me, conversation, conversations, onBack, onError, onNotice, onShowProfile, onChanged, onClosed, onEditContact, peerTyping, onTyping }: Props) {
  const status = usePeerStatus(conversation.peer_id, conversation.peer_show_presence, conversation.peer_last_seen_at);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<UiMessage | null>(null);
  const [emojis, setEmojis] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);
  const [peerRead, setPeerRead] = useState(0);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [editingDraft, setEditingDraft] = useState<Draft | null>(null);
  const [viewing, setViewing] = useState<{ items: ViewerItem[]; start: number } | null>(null);
  const [forwarding, setForwarding] = useState<UiMessage[] | null>(null);
  const [roomMenu, setRoomMenu] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'block' | null>(null);
  const accepted = conversation.accepted;
  const cleared = conversation.cleared_before ?? 0;
  const name = peerName(conversation);
  const canWrite = accepted && !conversation.blocked_by_me && !conversation.blocked_me;
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickToBottom = useRef(true);
  const typingSentAt = useRef(0);
  const onTypingRef = useRef(onTyping);
  onTypingRef.current = onTyping;
  const room = conversation.id;
  const peer = conversation.peer_id;

  const markRead = useCallback((list: UiMessage[]) => {
    const last = [...list].reverse().find((m) => m.status === 'sent');
    // Las consultas de Supabase son perezosas: sin .then() la petición nunca se envía.
    if (last && accepted && document.visibilityState === 'visible') {
      supabase!.rpc('mark_read', { p_conversation: room, p_last_id: last.id }).then(() => undefined);
    }
  }, [room, accepted]);

  // Al volver a la pestaña, marca como leído lo que llegó mientras no se veía.
  const latest = useRef<UiMessage[]>([]);
  latest.current = messages;
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') markRead(latest.current); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [markRead]);

  // Carga inicial: los 50 mensajes más recientes y hasta dónde leyó la otra persona.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [{ data, error }, reads] = await Promise.all([
        supabase!.from('messages').select('*').eq('conversation_id', room).gt('id', cleared).order('id', { ascending: false }).limit(PAGE),
        supabase!.from('conversation_reads').select('last_read_id').eq('conversation_id', room).eq('user_id', peer).maybeSingle(),
      ]);
      if (cancelled) return;
      if (error) onError(friendlyError(error));
      const list = ((data ?? []) as Message[]).reverse().map((m) => ({ ...m, status: 'sent' as const }));
      setMessages(list);
      setHasMore((data ?? []).length === PAGE);
      if (reads.data) setPeerRead((r) => Math.max(r, reads.data!.last_read_id));
      setLoading(false);
      markRead(list);
      inputRef.current?.focus();
    })();
    return () => { cancelled = true; };
  }, [room, peer, cleared, onError, markRead]);

  // Tiempo real: mensajes nuevos y "visto" de la otra persona llegan solos.
  useEffect(() => {
    const channel = supabase!
      .channel(`room:${room}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${room}` },
        (payload) => {
          const incoming = { ...(payload.new as Message), status: 'sent' as const };
          setMessages((list) => {
            const same = (m: UiMessage) => m.client_nonce === incoming.client_nonce && m.sender_id === incoming.sender_id;
            if (list.some((m) => m.id === incoming.id || same(m))) {
              return list.map((m) => (same(m) ? { ...incoming, localUrl: m.localUrl } : m));
            }
            const next = [...list, incoming];
            if (incoming.sender_id !== me) markRead(next);
            return next;
          });
        })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_reads', filter: `conversation_id=eq.${room}` },
        (payload) => {
          const row = payload.new as { user_id?: string; last_read_id?: number };
          if (row.user_id === peer && row.last_read_id) setPeerRead((r) => Math.max(r, row.last_read_id!));
        })
      .subscribe();
    return () => { supabase!.removeChannel(channel); };
  }, [room, me, peer, markRead]);

  // Mantiene la vista abajo cuando llegan mensajes (si ya estaba abajo).
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, peerTyping]);

  // "Escribiendo…": avisa al empezar (y cada 2,5 s mientras sigue) y al parar.
  function reportTyping(value: string) {
    const now = Date.now();
    if (value.trim()) {
      if (now - typingSentAt.current > 2500) { onTypingRef.current(true); typingSentAt.current = now; }
    } else if (typingSentAt.current) {
      onTypingRef.current(false); typingSentAt.current = 0;
    }
  }
  function stopTyping() {
    if (typingSentAt.current) { onTypingRef.current(false); typingSentAt.current = 0; }
  }
  useEffect(() => () => { if (typingSentAt.current) onTypingRef.current(false); }, []);

  // Libera las vistas previas al salir del chat.
  const draftsRef = useRef<Draft[]>([]);
  draftsRef.current = drafts;
  useEffect(() => () => { draftsRef.current.forEach((d) => URL.revokeObjectURL(d.sourceUrl)); }, []);

  async function loadOlder() {
    const first = messages.find((m) => m.status === 'sent');
    if (!first) return;
    const el = listRef.current;
    const before = el ? el.scrollHeight : 0;
    const { data, error } = await supabase!
      .from('messages').select('*').eq('conversation_id', room).gt('id', cleared).lt('id', first.id).order('id', { ascending: false }).limit(PAGE);
    if (error) return onError(friendlyError(error));
    const older = ((data ?? []) as Message[]).reverse().map((m) => ({ ...m, status: 'sent' as const }));
    stickToBottom.current = false;
    setMessages((list) => [...older, ...list]);
    setHasMore((data ?? []).length === PAGE);
    requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - before; });
  }

  async function deliver(pending: UiMessage) {
    try {
      let imagePath = pending.image_path;
      // Si la imagen aún no se subió (o falló la subida), se sube ahora.
      if (pending.file && !imagePath) {
        imagePath = await uploadChatImage(room, me, pending.file);
        setMessages((list) => list.map((m) => (m.client_nonce === pending.client_nonce && m.sender_id === me ? { ...m, image_path: imagePath } : m)));
      }
      const { data, error } = await supabase!.rpc('send_message', {
        p_conversation: room, p_body: pending.body, p_nonce: pending.client_nonce, p_reply_to: pending.reply_to,
        p_image_path: imagePath, p_image_width: pending.image_width, p_image_height: pending.image_height,
        p_album: pending.album_id,
      });
      if (error) throw error;
      setMessages((list) => list.map((m) =>
        m.client_nonce === pending.client_nonce && m.sender_id === me ? { ...(data as Message), status: 'sent', localUrl: m.localUrl } : m));
    } catch (e) {
      setMessages((list) => list.map((m) => (m.client_nonce === pending.client_nonce && m.sender_id === me ? { ...m, status: 'failed' } : m)));
      onError(friendlyError(e as { message: string }));
    }
  }

  function makePending(body: string, extra: Partial<UiMessage> = {}): UiMessage {
    return {
      id: -Date.now() - Math.random(), conversation_id: room, sender_id: me, body, reply_to: replyTo?.id ?? null,
      client_nonce: crypto.randomUUID(), created_at: new Date().toISOString(), status: 'sending',
      image_path: null, image_width: null, image_height: null, forwarded: false, album_id: null, ...extra,
    };
  }

  async function send() {
    const body = text.trim();
    if ((!body && !drafts.length) || body.length > MAX || preparing) return;
    // Aparecen al instante; el servidor confirma después. El nonce evita duplicados al reintentar.
    // Varias imágenes forman una galería; el texto va con la última.
    const album = drafts.length > 1 ? crypto.randomUUID() : null;
    const pendings = drafts.length
      ? drafts.map((d, i) => makePending(i === drafts.length - 1 ? body : '', {
          image_width: d.width, image_height: d.height, localUrl: d.url, file: d.blob, album_id: album,
          reply_to: i === 0 ? replyTo?.id ?? null : null,
        }))
      : [makePending(body)];
    stickToBottom.current = true;
    stopTyping();
    setMessages((list) => [...list, ...pendings]);
    drafts.forEach((d) => URL.revokeObjectURL(d.sourceUrl));
    setText('');
    setDrafts([]);
    if (inputRef.current) { inputRef.current.style.height = '46px'; inputRef.current.style.overflowY = 'hidden'; }
    setReplyTo(null);
    setEmojis(false);
    inputRef.current?.focus();
    for (const p of pendings) await deliver(p); // en orden, para que la galería quede igual
  }

  function retry(list: UiMessage[]) {
    const failed = list.filter((m) => m.status === 'failed');
    setMessages((all) => all.map((x) => (failed.some((f) => f.client_nonce === x.client_nonce) ? { ...x, status: 'sending' } : x)));
    (async () => { for (const m of failed) await deliver(m); })();
  }

  async function attach(files: File[]) {
    const room_left = MAX_IMAGES - drafts.length;
    if (room_left <= 0) return onError(`Puedes enviar hasta ${MAX_IMAGES} imágenes a la vez.`);
    const chosen = files.filter((f) => f.type.startsWith('image/'));
    if (!chosen.length) return onError('Solo se pueden enviar imágenes (JPG, PNG o WebP).');
    if (chosen.some((f) => f.size > MAX_CHAT_INPUT)) onError('Alguna imagen pesa más de 15 MB y no se agregó.');
    if (chosen.length > room_left) onError(`Solo se agregaron ${room_left}: el máximo es ${MAX_IMAGES} por envío.`);
    setPreparing(true);
    const added: Draft[] = [];
    for (const file of chosen.filter((f) => f.size <= MAX_CHAT_INPUT).slice(0, room_left)) {
      const sourceUrl = URL.createObjectURL(file);
      try {
        const img = await loadImage(sourceUrl);
        const aspect = img.naturalWidth / img.naturalHeight;
        const out = await renderChatCrop(img, CENTERED, aspect);
        added.push({ key: crypto.randomUUID(), img, sourceUrl, crop: CENTERED, aspect, ...out });
      } catch {
        URL.revokeObjectURL(sourceUrl);
        onError('No pudimos leer una de las imágenes. Prueba con JPG, PNG o WebP.');
      }
    }
    setDrafts((list) => [...list, ...added]);
    setPreparing(false);
    inputRef.current?.focus();
  }

  async function applyEdit(crop: CropState, aspect: number) {
    if (!editingDraft) return;
    const out = await renderChatCrop(editingDraft.img, crop, aspect);
    setDrafts((list) => list.map((d) => {
      if (d.key !== editingDraft.key) return d;
      URL.revokeObjectURL(d.url);
      return { ...d, crop, aspect, ...out };
    }));
    setEditingDraft(null);
  }

  function removeDraft(key: string) {
    setDrafts((list) => list.filter((d) => {
      if (d.key === key) { URL.revokeObjectURL(d.url); URL.revokeObjectURL(d.sourceUrl); }
      return d.key !== key;
    }));
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); attach(files); }
  }

  // Crece con el texto hasta 140 px; después aparece la barra de desplazamiento.
  function grow(el: HTMLTextAreaElement) {
    el.style.height = 'auto';
    const h = Math.min(el.scrollHeight + 3, 140);
    el.style.height = `${Math.max(h, 46)}px`;
    el.style.overflowY = el.scrollHeight > 140 ? 'auto' : 'hidden';
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    if (e.key === 'Escape' && replyTo) setReplyTo(null);
  }

  function insertEmoji(emoji: string) {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    if (next.length > MAX) return;
    setText(next);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + emoji.length, start + emoji.length); });
  }

  function jumpTo(id: number) {
    const node = document.getElementById(`msg-${id}`);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlash(id);
    setTimeout(() => setFlash(null), 1300);
  }

  const byId = new Map(messages.map((m) => [m.id, m]));
  const authorName = (m: UiMessage) => (m.sender_id === me ? 'Tú' : name);

  async function act(rpc: string, args: Record<string, unknown>, done: string, close = false) {
    const { error } = await supabase!.rpc(rpc, args);
    setConfirm(null);
    setRoomMenu(false);
    if (error) return onError(friendlyError(error));
    onNotice(done);
    if (close) onClosed(); else onChanged();
  }
  const accept = () => act('accept_conversation', { p_conversation: room }, 'Solicitud aceptada');
  const deleteChat = () => act('delete_conversation', { p_conversation: room }, accepted ? 'Chat eliminado' : 'Solicitud eliminada', true);
  const block = () => act('block_user', { p_user: peer }, `Bloqueaste a ${name}`);
  const unblock = () => act('unblock_user', { p_user: peer }, `Desbloqueaste a ${name}`);
  const toggleMute = () => act('set_conversation_muted', { p_conversation: room, p_muted: !conversation.muted },
    conversation.muted ? `Notificaciones de ${name} activadas` : `Silenciaste a ${name}: sus mensajes no sonarán`);
  const summary = (m: UiMessage) => m.body || (m.image_path || m.localUrl ? '📷 Foto' : '');

  // Agrupa imágenes consecutivas de la misma galería en una sola burbuja.
  const groups: UiMessage[][] = [];
  for (const m of messages) {
    const last = groups[groups.length - 1];
    if (m.album_id && last && last[0].album_id === m.album_id && last[0].sender_id === m.sender_id) last.push(m);
    else groups.push([m]);
  }

  const tickOf = (group: UiMessage[]): Tick =>
    group.some((m) => m.status === 'sending') ? 'sending' : group.every((m) => m.id <= peerRead) ? 'seen' : 'sent';

  const actions = (group: UiMessage[]) => group.every((m) => m.status === 'sent') && (
    <span className="msg-actions">
      <button className="icon-btn" aria-label="Responder" title="Responder" onClick={() => { setReplyTo(group[group.length - 1]); inputRef.current?.focus(); }}><CornerUpLeft size={16} /></button>
      <button className="icon-btn" aria-label="Reenviar" title="Reenviar" onClick={() => setForwarding(group)}><Forward size={16} /></button>
    </span>
  );

  return (
    <section className="room" aria-label={`Chat con ${name}`}>
      <header className="room-head">
        <button className="icon-btn back-btn" onClick={onBack} aria-label="Volver a los chats"><ArrowLeft /></button>
        <button type="button" className="who-btn" onClick={onShowProfile} aria-label={`Ver el perfil de ${name}`}>
          <PeerAvatar
            id={conversation.peer_id} name={conversation.peer_display_name} path={conversation.peer_avatar_path} size={42}
            showPresence={conversation.peer_show_presence} lastSeenAt={conversation.peer_last_seen_at}
          />
          <span className="who">
            <b>{name}{conversation.muted && <BellOff size={14} className="muted-icon" aria-label="Silenciado" />}</b>
            <span className="who-line">
              {peerTyping
                ? <TypingLabel id={conversation.peer_id} showPresence={conversation.peer_show_presence} lastSeenAt={conversation.peer_last_seen_at} />
                : <span className={status ? `st-${status.state}` : ''}>{status ? status.label : `@${conversation.peer_username}`}</span>}
            </span>
          </span>
        </button>
        {conversation.peer_bio && (
          <button type="button" className="head-desc" title={conversation.peer_bio} onClick={onShowProfile} aria-label={`Descripción de ${name}: ${conversation.peer_bio}. Ver perfil`}>
            <span>
              {/* Hasta 2 líneas y "…" al final (estilo en línea para que el empaquetador no lo cambie). */}
              <span className="head-desc-text" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {conversation.peer_bio}
              </span>
            </span>
          </button>
        )}
        <div className="menu room-menu">
          <button className="icon-btn" aria-label="Opciones del chat" aria-expanded={roomMenu} onClick={() => setRoomMenu((v) => !v)}><EllipsisVertical /></button>
          {roomMenu && (
            <div className="menu-pop" role="menu" onMouseLeave={() => setRoomMenu(false)}>
              <button role="menuitem" onClick={() => { setRoomMenu(false); onShowProfile(); }}><UserRound size={18} /> Ver perfil</button>
              <button role="menuitem" onClick={() => { setRoomMenu(false); onEditContact(); }}>
                <UserPlus size={18} /> {conversation.is_contact ? 'Editar apodo' : 'Añadir a contactos'}
              </button>
              <button role="menuitem" onClick={toggleMute}>
                {conversation.muted ? <><Bell size={18} /> Activar notificaciones</> : <><BellOff size={18} /> Silenciar notificaciones</>}
              </button>
              <hr />
              <button role="menuitem" onClick={() => setConfirm('delete')}><Trash2 size={18} /> {accepted ? 'Eliminar chat' : 'Eliminar solicitud'}</button>
              {conversation.blocked_by_me
                ? <button role="menuitem" onClick={unblock}><ShieldOff size={18} /> Desbloquear</button>
                : <button role="menuitem" className="danger" onClick={() => setConfirm('block')}><Ban size={18} /> Bloquear</button>}
            </div>
          )}
        </div>
      </header>
      {conversation.peer_bio && (
        <button type="button" className="desc-strip" onClick={onShowProfile} aria-label={`Descripción de ${name}: ${conversation.peer_bio}. Ver perfil`}>
          <Quote size={15} /><span>{conversation.peer_bio}</span>
        </button>
      )}

      <div
        className="messages" ref={listRef} role="log" aria-live="polite"
        onScroll={(e) => { const el = e.currentTarget; stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
      >
        {hasMore && <button className="btn btn-ghost" style={{ alignSelf: 'center', minHeight: 36 }} onClick={loadOlder}>Ver mensajes anteriores</button>}
        {!loading && messages.length === 0 && (
          <p className="day-sep">{cleared ? 'Aún no hay mensajes nuevos' : `Saluda a ${name.split(' ')[0]} 👋`}</p>
        )}
        {groups.map((group, gi) => {
          const first = group[0];
          const last = group[group.length - 1];
          const mine = first.sender_id === me;
          const quoted = first.reply_to ? byId.get(first.reply_to) : undefined;
          const prev = groups[gi - 1]?.[0];
          const newDay = !prev || dayKey(prev.created_at) !== dayKey(first.created_at);
          const images = group.filter((m) => m.image_path || m.localUrl);
          const caption = group.map((m) => m.body).filter(Boolean).join('\n');
          const tick = mine ? tickOf(group) : null;
          const failed = group.some((m) => m.status === 'failed');
          const items: ViewerItem[] = images.map((m) => ({ path: m.image_path, localUrl: m.localUrl }));
          const shown = images.length > 4 ? images.slice(0, 4) : images;
          // Solo 1 a 3 emojis (sin imágenes): se ven gigantes y sin burbuja.
          const jumbo = !images.length && isJumbo(caption);
          return (
            <Fragment key={first.client_nonce + first.sender_id}>
              {newDay && <div className="day-sep">{dayLabel(first.created_at)}</div>}
              <div id={last.id > 0 ? `msg-${last.id}` : undefined} className={`msg ${mine ? 'me' : 'peer'} ${failed ? 'failed' : ''} ${flash !== null && group.some((m) => m.id === flash) ? 'flash' : ''}`}>
                {group.slice(0, -1).map((m) => m.id > 0 && <span key={m.id} id={`msg-${m.id}`} className="anchor" />)}
                {mine && actions(group)}
                <div className={`bubble ${images.length ? 'has-image' : ''} ${images.length && !caption ? 'image-only' : ''} ${jumbo ? 'jumbo' : ''}`}>
                  {first.forwarded && <span className="forwarded"><Forward size={13} /> Reenviado</span>}
                  {first.reply_to && (
                    <button type="button" className="quote" onClick={() => quoted && jumpTo(quoted.id)}>
                      <b>{quoted ? authorName(quoted) : 'Mensaje'}</b>
                      <span>{quoted ? summary(quoted) : 'Mensaje anterior'}</span>
                    </button>
                  )}
                  {images.length === 1 && (
                    <ChatImage
                      path={images[0].image_path} localUrl={images[0].localUrl} width={images[0].image_width} height={images[0].image_height}
                      onOpen={() => setViewing({ items, start: 0 })}
                    />
                  )}
                  {images.length > 1 && (
                    <div className={`album album-${Math.min(images.length, 4)}`}>
                      {shown.map((m, i) => (
                        <ChatImage
                          key={m.client_nonce} square path={m.image_path} localUrl={m.localUrl} width={m.image_width} height={m.image_height}
                          more={i === 3 && images.length > 4 ? images.length - 4 : undefined}
                          onOpen={() => setViewing({ items, start: i })}
                        />
                      ))}
                    </div>
                  )}
                  {caption && <span className="text">{jumbo ? caption.replace(/\s+/g, ' ').trim() : withBigEmoji(caption)}</span>}
                  <span className="meta">
                    {images.length > 1 && <span className="album-count">{images.length} fotos · </span>}
                    {timeOf(last.created_at)}
                    {tick && !failed && <i className={`tick ${tick}`} data-tip={TICK_LABEL[tick]} aria-label={TICK_LABEL[tick]} tabIndex={0} />}
                  </span>
                  {failed && <button className="retry" onClick={() => retry(group)}>No se envió · Reintentar</button>}
                </div>
                {!mine && actions(group)}
              </div>
            </Fragment>
          );
        })}
        {peerTyping && (
          <div className="msg peer typing-msg" aria-label={`${name} está escribiendo`}>
            <div className="bubble typing-bubble"><i className="typing-dots" aria-hidden="true"><b /><b /><b /></i></div>
          </div>
        )}
      </div>

      {!canWrite ? (
        <div className="composer-note">
          {conversation.blocked_by_me ? (
            <>
              <p><b>Bloqueaste a {name}.</b> No puede escribirte ni ver tu estado.</p>
              <button type="button" className="btn btn-ghost" onClick={unblock}><ShieldOff size={18} /> Desbloquear</button>
            </>
          ) : conversation.blocked_me ? (
            <p>No puedes responder a esta conversación.</p>
          ) : (
            <>
              <p><b>{conversation.peer_display_name}</b> (@{conversation.peer_username}) quiere enviarte mensajes. No sabrá que viste su mensaje hasta que aceptes.</p>
              <div className="request-actions">
                <button type="button" className="btn btn-primary" onClick={accept}><Check size={18} /> Aceptar</button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirm('delete')}><Trash2 size={18} /> Eliminar</button>
                <button type="button" className="btn btn-ghost danger" onClick={() => setConfirm('block')}><Ban size={18} /> Bloquear</button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="composer">
          {replyTo && (
            <div className="replying">
              <CornerUpLeft size={16} />
              <div><b>Respondiendo a {authorName(replyTo)}</b><span>{summary(replyTo)}</span></div>
              <button className="icon-btn" aria-label="Cancelar respuesta" onClick={() => setReplyTo(null)}><X size={16} /></button>
            </div>
          )}
          {(drafts.length > 0 || preparing) && (
            <div className="drafts">
              <div className="drafts-head">
                <b>{drafts.length === 1 ? '1 imagen' : `${drafts.length} imágenes`}{drafts.length > 1 ? ' · se enviarán juntas' : ''}</b>
                <span>Toca ✂ para recortar. Escribe un texto si quieres.</span>
              </div>
              <div className="drafts-row">
                {drafts.map((d) => (
                  <div key={d.key} className="draft">
                    <img src={d.url} alt="" />
                    <button type="button" className="draft-btn edit" aria-label="Recortar imagen" title="Recortar" onClick={() => setEditingDraft(d)}><Crop size={14} /></button>
                    <button type="button" className="draft-btn del" aria-label="Quitar imagen" title="Quitar" onClick={() => removeDraft(d.key)}><X size={14} /></button>
                  </div>
                ))}
                {preparing && <div className="draft"><span className="attachment-loading" /></div>}
                {drafts.length < MAX_IMAGES && !preparing && (
                  <button type="button" className="draft add" aria-label="Agregar más imágenes" onClick={() => fileRef.current?.click()}><Plus size={22} /></button>
                )}
              </div>
            </div>
          )}
          {emojis && <EmojiPicker onPick={insertEmoji} onClose={() => setEmojis(false)} />}
          <div className="composer-row">
            <button className="icon-btn" aria-label="Emojis" aria-expanded={emojis} onClick={() => setEmojis((v) => !v)}><Smile /></button>
            <button className="icon-btn" aria-label="Enviar imágenes" title="Enviar imágenes" disabled={preparing} onClick={() => fileRef.current?.click()}><ImagePlus /></button>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { attach([...(e.target.files ?? [])]); e.target.value = ''; }} />
            <label className="sr-only" htmlFor="composer">Escribe un mensaje</label>
            <textarea
              id="composer" ref={inputRef} rows={1} value={text} maxLength={MAX}
              placeholder={drafts.length ? 'Agrega un texto (opcional)' : 'Escribe un mensaje'}
              onChange={(e) => { setText(e.target.value); grow(e.target); reportTyping(e.target.value); }}
              onBlur={stopTyping}
              onKeyDown={onKey} onPaste={onPaste}
            />
            <button className="send-btn" aria-label="Enviar" disabled={(!text.trim() && !drafts.length) || preparing} onClick={send}><SendHorizontal size={20} /></button>
          </div>
          {text.length > MAX - 200 && <span className="counter">{text.length}/{MAX}</span>}
        </div>
      )}

      {editingDraft && (
        <ImageCropper
          title="Recortar imagen" img={editingDraft.img} aspect={editingDraft.aspect} initial={editingDraft.crop}
          aspectChoices={aspectChoicesFor(editingDraft.img)} applyLabel="Listo"
          onCancel={() => setEditingDraft(null)} onApply={applyEdit}
        />
      )}
      {viewing && <ImageViewer items={viewing.items} start={viewing.start} onClose={() => setViewing(null)} />}
      {confirm === 'delete' && (
        <ConfirmDialog
          title={accepted ? 'Eliminar chat' : 'Eliminar solicitud'} confirm="Eliminar" danger onClose={() => setConfirm(null)} onConfirm={deleteChat}
          text={<p>Se borrará el chat <b>solo para ti</b>. {name} conserva sus mensajes. Si vuelve a escribirte, verás solo lo nuevo.</p>}
        />
      )}
      {confirm === 'block' && (
        <ConfirmDialog
          title={`Bloquear a ${name}`} confirm="Bloquear" danger onClose={() => setConfirm(null)} onConfirm={block}
          text={<p>No podrá escribirte, encontrarte en la búsqueda ni ver tu estado. No se le avisará. Puedes desbloquearlo cuando quieras desde el menú → Personas bloqueadas.</p>}
        />
      )}
      {forwarding && (
        <ForwardDialog
          me={me} messages={forwarding} conversations={conversations.filter((c) => c.accepted && !c.blocked_by_me && !c.blocked_me)}
          onClose={() => setForwarding(null)}
          onDone={(n) => { setForwarding(null); onNotice(n === 1 ? 'Mensaje reenviado' : `Mensaje reenviado a ${n} chats`); }}
          onError={onError}
        />
      )}
    </section>
  );
}
