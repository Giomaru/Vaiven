import { useEffect, useState } from 'react';
import { MessageCircle, Quote, UserPlus, X } from 'lucide-react';
import { avatarUrl } from '../lib/supabase';
import { memberSince } from '../lib/format';
import { HOBBIES, MUSIC_GENRES, choicesFor } from '../lib/catalog';
import { AVAILABILITY_LABEL, dotFor, useMyAvailability, usePeerStatus } from '../lib/presence';
import type { Profile } from '../lib/types';
import Avatar from './Avatar';
import { ImageViewer } from './ChatImage';

interface Props {
  profile: Profile;
  onClose: () => void;
  /** Botón principal, p. ej. "Enviar mensaje" desde la búsqueda. */
  action?: { label: string; onClick: () => void };
  /** Vista previa del propio perfil. */
  self?: boolean;
  /** Apodo que le pusiste (solo lo ves tú). */
  nickname?: string;
  /** Botón secundario, p. ej. "Añadir a contactos". */
  secondary?: { label: string; onClick: () => void };
}

/** Perfil de una persona: portada, foto, estado, biografía, pasatiempos y música. */
export default function ProfileView({ profile: p, onClose, action, self, nickname, secondary }: Props) {
  const peer = usePeerStatus(p.id, p.show_presence, p.last_seen_at);
  const { mine } = useMyAvailability();
  const status = self
    ? (p.show_presence ? { state: dotFor(mine), label: AVAILABILITY_LABEL[mine] } : null)
    : peer;
  const banner = avatarUrl(p.banner_path);
  const hobbies = choicesFor(p.hobbies, HOBBIES);
  const genres = choicesFor(p.music_genres, MUSIC_GENRES);

  const [zoomPhoto, setZoomPhoto] = useState(false);
  const photo = avatarUrl(p.avatar_path);

  useEffect(() => {
    if (zoomPhoto) return; // con la foto en grande, Escape cierra solo la foto
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, [onClose, zoomPhoto]);

  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <article className="dialog profile-view" role="dialog" aria-modal="true" aria-labelledby="pv-name">
        <div className="pv-cover" style={banner ? { backgroundImage: `url(${banner})` } : undefined}>
          <button type="button" className="icon-btn pv-close" aria-label="Cerrar" onClick={onClose}><X /></button>
          {self && <span className="pv-tag">Así te ven los demás</span>}
        </div>
        <div className="pv-body">
          {photo ? (
            <button type="button" className="pv-avatar zoomable" onClick={() => setZoomPhoto(true)} aria-label={`Ver la foto de ${p.display_name} en grande`} title="Ver foto">
              <Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size={104} status={status} />
            </button>
          ) : (
            <div className="pv-avatar"><Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size={104} status={status} /></div>
          )}
          {/* Nombre y estado a la izquierda; la descripción, centrada en el espacio de la derecha. */}
          <div className={`pv-top ${p.bio ? 'has-bio' : ''}`}>
            <div className="pv-ident">
              <h2 id="pv-name" className={p.display_name.length > 12 ? 'long' : ''}>{p.display_name}</h2>
              <p className="pv-user">@{p.username}</p>
              {nickname && <p className="pv-nick" title="Apodo que le pusiste (solo tú lo ves)">“{nickname}”</p>}
              {status && <p className={`pv-status ${status.state}`}><i aria-hidden="true" /> {status.label}</p>}
            </div>
            {p.bio && (
              <blockquote className="pv-bio-card">
                <Quote size={16} aria-hidden="true" />
                <p>{p.bio}</p>
              </blockquote>
            )}
          </div>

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
          {!p.bio && hobbies.length === 0 && genres.length === 0 && (
            <p className="pv-empty">{self ? 'Agrega una biografía, pasatiempos y música para que te conozcan.' : 'Todavía no completó su perfil.'}</p>
          )}
          <p className="pv-since">{memberSince(p.created_at)}</p>
          <div className="pv-actions">
            {action && <button type="button" className="btn btn-primary" onClick={action.onClick}><MessageCircle size={18} /> {action.label}</button>}
            {secondary && !self && <button type="button" className="btn btn-ghost" onClick={secondary.onClick}><UserPlus size={18} /> {secondary.label}</button>}
          </div>
        </div>
      </article>
      {zoomPhoto && photo && <ImageViewer items={[{ path: null, localUrl: photo }]} start={0} onClose={() => setZoomPhoto(false)} />}
    </div>
  );
}
