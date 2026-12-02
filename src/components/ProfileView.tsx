import { useEffect } from 'react';
import { MessageCircle, Music, X } from 'lucide-react';
import { avatarUrl } from '../lib/supabase';
import { memberSince } from '../lib/format';
import { HOBBIES, MUSIC_GENRES, choicesFor } from '../lib/catalog';
import { AVAILABILITY_LABEL, useMyAvailability, usePeerStatus } from '../lib/presence';
import type { Profile } from '../lib/types';
import Avatar from './Avatar';

interface Props {
  profile: Profile;
  onClose: () => void;
  /** Botón principal, p. ej. "Enviar mensaje" desde la búsqueda. */
  action?: { label: string; onClick: () => void };
  /** Vista previa del propio perfil. */
  self?: boolean;
}

/** Perfil de una persona: portada, foto, estado, biografía, pasatiempos y música. */
export default function ProfileView({ profile: p, onClose, action, self }: Props) {
  const peer = usePeerStatus(p.id, p.show_presence, p.last_seen_at);
  const { mine } = useMyAvailability();
  const status = self
    ? (p.show_presence ? { state: mine === 'ocupado' ? 'busy' as const : 'available' as const, label: AVAILABILITY_LABEL[mine] } : null)
    : peer;
  const banner = avatarUrl(p.banner_path);
  const hobbies = choicesFor(p.hobbies, HOBBIES);
  const genres = choicesFor(p.music_genres, MUSIC_GENRES);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, [onClose]);

  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <article className="dialog profile-view" role="dialog" aria-modal="true" aria-labelledby="pv-name">
        <div className="pv-cover" style={banner ? { backgroundImage: `url(${banner})` } : undefined}>
          <button type="button" className="icon-btn pv-close" aria-label="Cerrar" onClick={onClose}><X /></button>
          {self && <span className="pv-tag">Así te ven los demás</span>}
        </div>
        <div className="pv-body">
          <div className="pv-avatar"><Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size={104} status={status} /></div>
          <h2 id="pv-name">{p.display_name}</h2>
          <p className="pv-user">@{p.username}</p>
          {status && <p className={`pv-status ${status.state}`}><i aria-hidden="true" /> {status.label}</p>}
          {p.bio && <p className="pv-bio">{p.bio}</p>}

          {hobbies.length > 0 && (
            <section>
              <h3>Pasatiempos</h3>
              <div className="chips">{hobbies.map((h) => <span key={h.key} className="chip static">{h.emoji} {h.label}</span>)}</div>
            </section>
          )}
          {genres.length > 0 && (
            <section>
              <h3>Géneros musicales</h3>
              <div className="chips">{genres.map((g) => <span key={g.key} className="chip static">{g.emoji} {g.label}</span>)}</div>
            </section>
          )}
          {p.favorite_music && (
            <section>
              <h3>Música favorita</h3>
              <p className="pv-fav"><Music size={16} /> {p.favorite_music}</p>
            </section>
          )}
          {!p.bio && hobbies.length === 0 && genres.length === 0 && !p.favorite_music && (
            <p className="pv-empty">{self ? 'Agrega una biografía, pasatiempos y música para que te conozcan.' : 'Todavía no completó su perfil.'}</p>
          )}
          <p className="pv-since">{memberSince(p.created_at)}</p>
          {action && <button type="button" className="btn btn-primary btn-block" onClick={action.onClick}><MessageCircle size={18} /> {action.label}</button>}
        </div>
      </article>
    </div>
  );
}
