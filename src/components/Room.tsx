import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, CornerUpLeft, Forward, ImagePlus, SendHorizontal, Smile, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { dayKey, dayLabel, timeOf } from '../lib/format';
import { MAX_CHAT_INPUT, prepareImage, uploadChatImage, type PreparedImage } from '../lib/chatImages';
import type { ConversationItem, Message, UiMessage } from '../lib/types';
import PeerAvatar from './PeerAvatar';
import { usePeerStatus } from '../lib/presence';
import EmojiPicker from './EmojiPicker';
import ChatImage, { ImageViewer } from './ChatImage';
import ForwardDialog from './ForwardDialog';

const PAGE = 50;
const MAX = 2000;

interface Props {
  me: string;
  conversation: ConversationItem;
  conversations: ConversationItem[];
  onBack: () => void;
  onError: (text: string) => void;
  onNotice: (text: string) => void;
  onShowProfile: () => void;
}

/** Punto del mensaje: plomo = enviando, amarillo = enviado, verde = visto. */
type Tick = 'sending' | 'sent' | 'seen';
const TICK_LABEL: Record<Tick, string> = { sending: 'Enviando', sent: 'Enviado', seen: 'Visto' };

export default function Room({ me, conversation, conversations, onBack, onError, onNotice, onShowProfile }: Props) {
  const status = usePeerStatus(conversation.peer_id, conversation.peer_show_presence, conversation.peer_last_seen_at);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<UiMessage | null>(null);
  const [emojis, setEmojis] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);
  const [peerRead, setPeerRead] = useState(0);
  const [attachment, setAttachment] = useState<PreparedImage | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState<UiMessage | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickToBottom = useRef(true);
  const room = conversation.id;
  const peer = conversation.peer_id;

  const markRead = useCallback((list: UiMessage[]) => {
    const last = [...list].reverse().find((m) => m.status === 'sent');
    // Las consultas de Supabase son perezosas: sin .then() la petición nunca se envía.
    if (last && document.visibilityState === 'visible') {
      supabase!.rpc('mark_read', { p_conversation: room, p_last_id: last.id }).then(() => undefined);
    }
  }, [room]);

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
        supabase!.from('messages').select('*').eq('conversation_id', room).order('id', { ascending: false }).limit(PAGE),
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
  }, [room, peer, onError, markRead]);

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
  }, [messages]);

  useEffect(() => () => { if (attachment) URL.revokeObjectURL(attachment.url); }, [attachment]);

  async function loadOlder() {
    const first = messages.find((m) => m.status === 'sent');
    if (!first) return;
    const el = listRef.current;
    const before = el ? el.scrollHeight : 0;
    const { data, error } = await supabase!
      .from('messages').select('*').eq('conversation_id', room).lt('id', first.id).order('id', { ascending: false }).limit(PAGE);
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
      });
      if (error) throw error;
      setMessages((list) => list.map((m) =>
        m.client_nonce === pending.client_nonce && m.sender_id === me ? { ...(data as Message), status: 'sent', localUrl: m.localUrl } : m));
    } catch (e) {
      setMessages((list) => list.map((m) => (m.client_nonce === pending.client_nonce && m.sender_id === me ? { ...m, status: 'failed' } : m)));
      onError(friendlyError(e as { message: string }));
    }
  }

  function send() {
    const body = text.trim();
    if ((!body && !attachment) || body.length > MAX) return;
    // Aparece al instante; el servidor confirma después. El nonce evita duplicados al reintentar.
    const pending: UiMessage = {
      id: -Date.now(), conversation_id: room, sender_id: me, body, reply_to: replyTo?.id ?? null,
      client_nonce: crypto.randomUUID(), created_at: new Date().toISOString(), status: 'sending',
      image_path: null, image_width: attachment?.width ?? null, image_height: attachment?.height ?? null, forwarded: false,
      localUrl: attachment?.url, file: attachment?.blob,
    };
    stickToBottom.current = true;
    setMessages((list) => [...list, pending]);
    setText('');
    setAttachment(null);
    if (inputRef.current) { inputRef.current.style.height = '46px'; inputRef.current.style.overflowY = 'hidden'; }
    setReplyTo(null);
    setEmojis(false);
    deliver(pending);
    inputRef.current?.focus();
  }

  function retry(m: UiMessage) {
    setMessages((list) => list.map((x) => (x.client_nonce === m.client_nonce ? { ...x, status: 'sending' } : x)));
    deliver(m);
  }

  async function attach(file: File | null | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return onError('Solo se pueden enviar imágenes (JPG, PNG o WebP).');
    if (file.size > MAX_CHAT_INPUT) return onError('La imagen es muy pesada: elige una de menos de 15 MB.');
    setPreparing(true);
    try {
      const prepared = await prepareImage(file);
      setAttachment((old) => { if (old) URL.revokeObjectURL(old.url); return prepared; });
      inputRef.current?.focus();
    } catch {
      onError('No pudimos leer esa imagen. Prueba con una JPG, PNG o WebP.');
    }
    setPreparing(false);
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (file) { e.preventDefault(); attach(file); }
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
  const authorName = (m: UiMessage) => (m.sender_id === me ? 'Tú' : conversation.peer_display_name);
  const tickOf = (m: UiMessage): Tick => (m.status === 'sending' ? 'sending' : m.id <= peerRead ? 'seen' : 'sent');
  const summary = (m: UiMessage) => m.body || (m.image_path || m.localUrl ? '📷 Foto' : '');

  const actions = (m: UiMessage) => m.status === 'sent' && (
    <span className="msg-actions">
      <button className="icon-btn" aria-label="Responder" title="Responder" onClick={() => { setReplyTo(m); inputRef.current?.focus(); }}><CornerUpLeft size={16} /></button>
      <button className="icon-btn" aria-label="Reenviar" title="Reenviar" onClick={() => setForwarding(m)}><Forward size={16} /></button>
    </span>
  );

  return (
    <section className="room" aria-label={`Chat con ${conversation.peer_display_name}`}>
      <header className="room-head">
        <button className="icon-btn back-btn" onClick={onBack} aria-label="Volver a los chats"><ArrowLeft /></button>
        <button type="button" className="who-btn" onClick={onShowProfile} aria-label={`Ver el perfil de ${conversation.peer_display_name}`}>
          <PeerAvatar
            id={conversation.peer_id} name={conversation.peer_display_name} path={conversation.peer_avatar_path} size={42}
            showPresence={conversation.peer_show_presence} lastSeenAt={conversation.peer_last_seen_at}
          />
          <span className="who">
            <b>{conversation.peer_display_name}</b>
            <span className={status ? `st-${status.state}` : ''}>{status ? status.label : `@${conversation.peer_username}`}</span>
          </span>
        </button>
      </header>

      <div
        className="messages" ref={listRef} role="log" aria-live="polite"
        onScroll={(e) => { const el = e.currentTarget; stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
      >
        {hasMore && <button className="btn btn-ghost" style={{ alignSelf: 'center', minHeight: 36 }} onClick={loadOlder}>Ver mensajes anteriores</button>}
        {!loading && messages.length === 0 && (
          <p className="day-sep">Saluda a {conversation.peer_display_name.split(' ')[0]} 👋</p>
        )}
        {messages.map((m, i) => {
          const mine = m.sender_id === me;
          const quoted = m.reply_to ? byId.get(m.reply_to) : undefined;
          const newDay = i === 0 || dayKey(messages[i - 1].created_at) !== dayKey(m.created_at);
          const hasImage = Boolean(m.image_path || m.localUrl);
          const tick = mine ? tickOf(m) : null;
          return (
            <Fragment key={m.client_nonce + m.sender_id}>
              {newDay && <div className="day-sep">{dayLabel(m.created_at)}</div>}
              <div id={m.id > 0 ? `msg-${m.id}` : undefined} className={`msg ${mine ? 'me' : 'peer'} ${m.status === 'failed' ? 'failed' : ''} ${flash === m.id ? 'flash' : ''}`}>
                {mine && actions(m)}
                <div className={`bubble ${hasImage ? 'has-image' : ''} ${hasImage && !m.body ? 'image-only' : ''}`}>
                  {m.forwarded && <span className="forwarded"><Forward size={13} /> Reenviado</span>}
                  {m.reply_to && (
                    <button type="button" className="quote" onClick={() => quoted && jumpTo(quoted.id)}>
                      <b>{quoted ? authorName(quoted) : 'Mensaje'}</b>
                      <span>{quoted ? summary(quoted) : 'Mensaje anterior'}</span>
                    </button>
                  )}
                  {hasImage && (
                    <ChatImage
                      path={m.image_path} localUrl={m.localUrl} width={m.image_width} height={m.image_height}
                      onOpen={(url) => setViewing(url)}
                    />
                  )}
                  {m.body && <span className="text">{m.body}</span>}
                  <span className="meta">
                    {timeOf(m.created_at)}
                    {tick && m.status !== 'failed' && <i className={`tick ${tick}`} title={TICK_LABEL[tick]} aria-label={TICK_LABEL[tick]} />}
                  </span>
                  {m.status === 'failed' && <button className="retry" onClick={() => retry(m)}>No se envió · Reintentar</button>}
                </div>
                {!mine && actions(m)}
              </div>
            </Fragment>
          );
        })}
      </div>

      <div className="composer">
        {replyTo && (
          <div className="replying">
            <CornerUpLeft size={16} />
            <div><b>Respondiendo a {authorName(replyTo)}</b><span>{summary(replyTo)}</span></div>
            <button className="icon-btn" aria-label="Cancelar respuesta" onClick={() => setReplyTo(null)}><X size={16} /></button>
          </div>
        )}
        {(attachment || preparing) && (
          <div className="attachment">
            {attachment ? <img src={attachment.url} alt="Imagen para enviar" /> : <span className="attachment-loading" />}
            <div><b>{preparing ? 'Preparando imagen…' : 'Imagen lista'}</b><span>Escribe un texto si quieres y pulsa enviar.</span></div>
            <button className="icon-btn" aria-label="Quitar imagen" onClick={() => setAttachment(null)}><X size={16} /></button>
          </div>
        )}
        {emojis && <EmojiPicker onPick={insertEmoji} onClose={() => setEmojis(false)} />}
        <div className="composer-row">
          <button className="icon-btn" aria-label="Emojis" aria-expanded={emojis} onClick={() => setEmojis((v) => !v)}><Smile /></button>
          <button className="icon-btn" aria-label="Enviar imagen" title="Enviar imagen" disabled={preparing} onClick={() => fileRef.current?.click()}><ImagePlus /></button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ''; }} />
          <label className="sr-only" htmlFor="composer">Escribe un mensaje</label>
          <textarea
            id="composer" ref={inputRef} rows={1} value={text} maxLength={MAX}
            placeholder={attachment ? 'Agrega un texto (opcional)' : 'Escribe un mensaje'}
            onChange={(e) => { setText(e.target.value); grow(e.target); }}
            onKeyDown={onKey} onPaste={onPaste}
          />
          <button className="send-btn" aria-label="Enviar" disabled={(!text.trim() && !attachment) || preparing} onClick={send}><SendHorizontal size={20} /></button>
        </div>
        {text.length > MAX - 200 && <span className="counter">{text.length}/{MAX}</span>}
      </div>

      {viewing && <ImageViewer url={viewing} onClose={() => setViewing(null)} />}
      {forwarding && (
        <ForwardDialog
          me={me} message={forwarding} conversations={conversations}
          onClose={() => setForwarding(null)}
          onDone={(n) => { setForwarding(null); onNotice(n === 1 ? 'Mensaje reenviado' : `Mensaje reenviado a ${n} chats`); }}
          onError={onError}
        />
      )}
    </section>
  );
}
