import { useEffect, useState, type ReactNode } from 'react';
import { BellRing, Play, ShieldOff, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { SOUNDS, askPermission, browserSupportsAlerts, playSound, useNotifySettings } from '../lib/notify';
import Avatar from './Avatar';

function Shell(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { onClose } = props;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog ${props.wide ? 'dialog-mid' : ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <h2>{props.title} <button type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}><X /></button></h2>
        {props.children}
      </div>
    </div>
  );
}

/** Confirmación para acciones como eliminar un chat o bloquear. */
export function ConfirmDialog(props: {
  title: string; text: ReactNode; confirm: string; danger?: boolean;
  onConfirm: () => Promise<void> | void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Shell title={props.title} onClose={props.onClose}>
      <div className="confirm-text">{props.text}</div>
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={props.onClose} disabled={busy}>Cancelar</button>
        <button
          type="button" className={`btn ${props.danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}
          onClick={async () => { setBusy(true); await props.onConfirm(); setBusy(false); }}
        >
          {busy ? 'Un momento…' : props.confirm}
        </button>
      </div>
    </Shell>
  );
}

/** Añadir a contactos o cambiar el apodo (solo lo ves tú). */
export function ContactDialog(props: {
  person: { id: string; display_name: string; username: string }; nickname: string; isContact: boolean;
  onClose: () => void; onSaved: (text: string) => void;
}) {
  const [nick, setNick] = useState(props.nickname);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(rpc: 'save_contact' | 'remove_contact') {
    setBusy(true);
    const { error } = rpc === 'save_contact'
      ? await supabase!.rpc('save_contact', { p_user: props.person.id, p_nickname: nick.trim() })
      : await supabase!.rpc('remove_contact', { p_user: props.person.id });
    setBusy(false);
    if (error) return setError(friendlyError(error));
    props.onSaved(rpc === 'save_contact' ? (props.isContact ? 'Contacto actualizado' : 'Añadido a tus contactos') : 'Quitado de tus contactos');
  }

  return (
    <Shell title={props.isContact ? 'Editar contacto' : 'Añadir a contactos'} onClose={props.onClose}>
      <p className="confirm-text"><b>{props.person.display_name}</b> · @{props.person.username}</p>
      <div className="field">
        <label htmlFor="ct-nick">Apodo (opcional)</label>
        <input id="ct-nick" maxLength={20} value={nick} onChange={(e) => setNick(e.target.value)} placeholder={`Ej.: ${props.person.display_name.split(' ')[0]} del trabajo`} autoFocus />
        <span className="hint">Hasta 20 caracteres. Solo tú lo ves: en tus chats aparecerá el apodo en lugar de su nombre.</span>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {props.isContact && <button type="button" className="btn btn-ghost danger" disabled={busy} onClick={() => run('remove_contact')}>Quitar contacto</button>}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run('save_contact')}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </Shell>
  );
}

interface BlockedRow { id: string; username: string; display_name: string; avatar_path: string | null }

/** Personas bloqueadas, con opción de desbloquear. */
export function BlockedDialog(props: { onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<BlockedRow[] | null>(null);
  const load = () => supabase!.rpc('list_blocked').then(({ data }) => setRows((data ?? []) as BlockedRow[]));
  useEffect(() => { load(); }, []);
  async function unblock(id: string) {
    await supabase!.rpc('unblock_user', { p_user: id });
    await load();
    props.onChanged();
  }
  return (
    <Shell title="Personas bloqueadas" onClose={props.onClose}>
      <p className="confirm-text">No pueden escribirte, encontrarte en la búsqueda ni ver tu estado.</p>
      {rows === null ? <p className="empty-list">Cargando…</p> : rows.length === 0 ? (
        <p className="empty-list"><ShieldOff size={28} /><br />No has bloqueado a nadie.</p>
      ) : (
        <div className="simple-list">
          {rows.map((r) => (
            <div key={r.id} className="row static">
              <Avatar name={r.display_name} seed={r.id} path={r.avatar_path} size={40} />
              <span className="row-main"><span className="row-name">{r.display_name}</span><span className="row-sub"><span>@{r.username}</span></span></span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => unblock(r.id)}>Desbloquear</button>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}

/** Notificaciones del navegador y sonido de los mensajes nuevos. */
export function SettingsDialog(props: { onClose: () => void }) {
  const [settings, save] = useNotifySettings();
  const [note, setNote] = useState('');
  const supported = browserSupportsAlerts();
  const permission = supported ? Notification.permission : 'denied';

  async function toggleAlerts(on: boolean) {
    setNote('');
    if (!on) return save({ ...settings, alerts: false });
    const ok = await askPermission();
    if (ok) {
      save({ ...settings, alerts: true });
    } else {
      setNote(supported
        ? 'Tu navegador tiene bloqueadas las notificaciones de esta página. Actívalas tocando el candado 🔒 junto a la dirección y vuelve a intentarlo.'
        : 'Este navegador no permite notificaciones.');
    }
  }

  return (
    <Shell title="Notificaciones y sonidos" onClose={props.onClose} wide>
      <label className="switch-row">
        <span>
          <b><BellRing size={16} /> Avisos de mensajes nuevos</b>
          <small>Te avisamos cuando te escriben y estás en otra pestaña o ventana. Funcionan mientras Vaivén esté abierto.</small>
        </span>
        <input type="checkbox" role="switch" checked={settings.alerts && permission === 'granted'} onChange={(e) => toggleAlerts(e.target.checked)} />
        <i aria-hidden="true" />
      </label>
      {note && <p className="form-error" role="alert">{note}</p>}

      <fieldset className="choices sound-choices">
        <legend>Sonido de mensaje</legend>
        <div className="sound-grid">
          {SOUNDS.map((s) => (
            <button
              key={s.id} type="button" className={`chip ${settings.sound === s.id ? 'on' : ''}`} aria-pressed={settings.sound === s.id}
              onClick={() => { save({ ...settings, sound: s.id }); playSound(s.id, settings.volume); }}
            >
              <span aria-hidden="true">{s.emoji}</span> {s.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor="vol">Volumen</label>
        <div className="volume-row">
          <input
            id="vol" type="range" min={0} max={1} step={0.05} value={settings.volume}
            onChange={(e) => save({ ...settings, volume: Number(e.target.value) })}
          />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => playSound(settings.sound, settings.volume)} disabled={settings.sound === 'ninguno'}>
            <Play size={14} /> Probar
          </button>
        </div>
      </div>
    </Shell>
  );
}
