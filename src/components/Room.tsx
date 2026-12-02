import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, Check, Clock, CornerUpLeft, SendHorizontal, Smile, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { dayKey, dayLabel, timeOf } from '../lib/format';
import type { ConversationItem, Message, UiMessage } from '../lib/types';
import PeerAvatar from './PeerAvatar';
import { usePeerStatus } from '../lib/presence';
import EmojiPicker from './EmojiPicker';

const PAGE = 50;
const MAX = 2000;

interface Props {
  me: string;
  conversation: ConversationItem;
  onBack: () => void;
  onError: (text: string) => void;
  onShowProfile: () => void;
}

export default function Room({ me, conversation, onBack, onError, onShowProfile }: Props) {
  const status = usePeerStatus(conversation.peer_id, conversation.peer_show_presence, conversation.peer_last_seen_at);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<UiMessage | null>(null);
  const [emojis, setEmojis] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const room = conversation.id;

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

  // Carga inicial: los 50 mensajes más recientes.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase!
        .from('messages').select('*').eq('conversation_id', room).order('id', { ascending: false }).limit(PAGE);
      if (cancelled) return;
      if (error) onError(friendlyError(error));
      const list = ((data ?? []) as Message[]).reverse().map((m) => ({ ...m, status: 'sent' as const }));
      setMessages(list);
      setHasMore((data ?? []).length === PAGE);
      setLoading(false);
      markRead(list);
      inputRef.current?.focus();
    })();
    return () => { cancelled = true; };
  }, [room, onError, markRead]);

  // Tiempo real: los mensajes nuevos de esta conversación llegan solos.
  useEffect(() => {
    const channel = supabase!
      .channel(`room:${room}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${room}` },
        (payload) => {
          const incoming = { ...(payload.new as Message), status: 'sent' as const };
          setMessages((list) => {
            if (list.some((m) => m.id === incoming.id || (m.client_nonce === incoming.client_nonce && m.sender_id === incoming.sender_id))) {
              return list.map((m) => (m.client_nonce === incoming.client_nonce && m.sender_id === incoming.sender_id ? incoming : m));
            }
            const next = [...list, incoming];
            if (incoming.sender_id !== me) markRead(next);
            return next;
          });
        })
      .subscribe();
    return () => { supabase!.removeChannel(channel); };
  }, [room, me, markRead]);

  // Mantiene la vista abajo cuando llegan mensajes (si ya estaba abajo).
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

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
    const { data, error } = await supabase!.rpc('send_message', {
      p_conversation: room, p_body: pending.body, p_nonce: pending.client_nonce, p_reply_to: pending.reply_to,
    });
    setMessages((list) => list.map((m) => {
      if (m.client_nonce !== pending.client_nonce || m.sender_id !== me) return m;
      return error ? { ...m, status: 'failed' } : { ...(data as Message), status: 'sent' };
    }));
    if (error) onError(friendlyError(error));
  }

  function send() {
    const body = text.trim();
    if (!body || body.length > MAX) return;
    // Aparece al instante; el servidor confirma después. El nonce evita duplicados al reintentar.
    const pending: UiMessage = {
      id: -Date.now(), conversation_id: room, sender_id: me, body, reply_to: replyTo?.id ?? null,
      client_nonce: crypto.randomUUID(), created_at: new Date().toISOString(), status: 'sending',
    };
    stickToBottom.current = true;
    setMessages((list) => [...list, pending]);
    setText('');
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
          return (
            <Fragment key={m.client_nonce + m.sender_id}>
              {newDay && <div className="day-sep">{dayLabel(m.created_at)}</div>}
              <div id={m.id > 0 ? `msg-${m.id}` : undefined} className={`msg ${mine ? 'me' : 'peer'} ${m.status === 'failed' ? 'failed' : ''} ${flash === m.id ? 'flash' : ''}`}>
                {mine && m.status === 'sent' && (
                  <button className="icon-btn msg-actions" aria-label="Responder" onClick={() => { setReplyTo(m); inputRef.current?.focus(); }}><CornerUpLeft size={16} /></button>
                )}
                <div className="bubble">
                  {m.reply_to && (
                    <button type="button" className="quote" onClick={() => quoted && jumpTo(quoted.id)}>
                      <b>{quoted ? authorName(quoted) : 'Mensaje'}</b>
                      <span>{quoted ? quoted.body : 'Mensaje anterior'}</span>
                    </button>
                  )}
                  {m.body}
                  <span className="meta">
                    {timeOf(m.created_at)}
                    {mine && (m.status === 'sending' ? <Clock size={12} aria-label="Enviando" /> : m.status === 'sent' ? <Check size={12} aria-label="Enviado" /> : null)}
                  </span>
                  {m.status === 'failed' && <button className="retry" onClick={() => retry(m)}>No se envió · Reintentar</button>}
                </div>
                {!mine && (
                  <button className="icon-btn msg-actions" aria-label="Responder" onClick={() => { setReplyTo(m); inputRef.current?.focus(); }}><CornerUpLeft size={16} /></button>
                )}
              </div>
            </Fragment>
          );
        })}
      </div>

      <div className="composer">
        {replyTo && (
          <div className="replying">
            <CornerUpLeft size={16} />
            <div><b>Respondiendo a {authorName(replyTo)}</b><span>{replyTo.body}</span></div>
            <button className="icon-btn" aria-label="Cancelar respuesta" onClick={() => setReplyTo(null)}><X size={16} /></button>
          </div>
        )}
        {emojis && <EmojiPicker onPick={insertEmoji} onClose={() => setEmojis(false)} />}
        <div className="composer-row">
          <button className="icon-btn" aria-label="Emojis" aria-expanded={emojis} onClick={() => setEmojis((v) => !v)}><Smile /></button>
          <label className="sr-only" htmlFor="composer">Escribe un mensaje</label>
          <textarea
            id="composer" ref={inputRef} rows={1} value={text} maxLength={MAX} placeholder="Escribe un mensaje"
            onChange={(e) => { setText(e.target.value); grow(e.target); }}
            onKeyDown={onKey}
          />
          <button className="send-btn" aria-label="Enviar" disabled={!text.trim()} onClick={send}><SendHorizontal size={20} /></button>
        </div>
        {text.length > MAX - 200 && <span className="counter">{text.length}/{MAX}</span>}
      </div>
    </section>
  );
}
