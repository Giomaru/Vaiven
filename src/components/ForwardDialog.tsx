import { useEffect, useState } from 'react';
import { Check, Forward, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { copyChatImage } from '../lib/chatImages';
import type { ConversationItem, UiMessage } from '../lib/types';
import Avatar from './Avatar';

const MAX_TARGETS = 5;

/** Elegir a qué chats reenviar un mensaje (hasta 5). Las imágenes se copian al otro chat. */
export default function ForwardDialog(props: {
  me: string; messages: UiMessage[]; conversations: ConversationItem[];
  onClose: () => void; onDone: (count: number) => void; onError: (text: string) => void;
}) {
  const { me, messages, onClose } = props;
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose, busy]);

  const q = filter.trim().toLowerCase().replace(/^@/, '');
  const list = props.conversations.filter((c) =>
    !q || c.peer_display_name.toLowerCase().includes(q) || c.peer_username.includes(q));

  const toggle = (id: string) =>
    setChosen((v) => (v.includes(id) ? v.filter((x) => x !== id) : v.length >= MAX_TARGETS ? v : [...v, id]));

  async function send() {
    setBusy(true);
    let sent = 0;
    for (const room of chosen) {
      try {
        // Una galería se reenvía como galería: todas sus imágenes juntas.
        const album = messages.length > 1 ? crypto.randomUUID() : null;
        for (const message of messages) {
          const image = message.image_path ? await copyChatImage(message.image_path, room, me) : null;
          const { error } = await supabase!.rpc('send_message', {
            p_conversation: room, p_body: message.body, p_nonce: crypto.randomUUID(),
            p_image_path: image, p_image_width: image ? message.image_width : null, p_image_height: image ? message.image_height : null,
            p_forwarded: true, p_album: image ? album : null,
          });
          if (error) throw error;
        }
        sent++;
      } catch (e) {
        props.onError(friendlyError(e as { message: string }));
      }
    }
    setBusy(false);
    if (sent) props.onDone(sent);
  }

  const photos = messages.filter((m) => m.image_path).length;
  const caption = messages.map((m) => m.body).filter(Boolean).join(' ');
  const preview = [photos > 1 ? `📷 ${photos} fotos` : photos === 1 ? '📷' : '', caption || (photos ? '' : '')].filter(Boolean).join(' ') || '📷 Foto';
  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog forward" role="dialog" aria-modal="true" aria-labelledby="fwd-title">
        <h2 id="fwd-title">Reenviar mensaje <button type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}><X /></button></h2>
        <p className="fwd-preview">{preview}</p>
        <input className="fwd-filter" placeholder="Buscar en tus chats" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="fwd-list">
          {list.length === 0 && <p className="empty-list">No hay chats con ese nombre.</p>}
          {list.map((c) => {
            const on = chosen.includes(c.id);
            return (
              <button
                key={c.id} type="button" className={`row ${on ? 'picked' : ''}`} aria-pressed={on}
                disabled={!on && chosen.length >= MAX_TARGETS} onClick={() => toggle(c.id)}
              >
                <Avatar name={c.peer_display_name} seed={c.peer_id} path={c.peer_avatar_path} size={40} />
                <span className="row-main">
                  <span className="row-name">{c.peer_display_name}</span>
                  <span className="row-sub"><span>@{c.peer_username}</span></span>
                </span>
                <span className="pick" aria-hidden="true">{on && <Check size={16} />}</span>
              </button>
            );
          })}
        </div>
        <button type="button" className="btn btn-primary btn-block" disabled={!chosen.length || busy} onClick={send}>
          <Forward size={18} /> {busy ? 'Reenviando…' : chosen.length > 1 ? `Reenviar a ${chosen.length} chats` : 'Reenviar'}
        </button>
      </div>
    </div>
  );
}
