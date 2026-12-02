import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { ageOn, displayNameProblem, todayInLima } from '../lib/validation';
import type { Profile } from '../lib/types';
import Avatar from './Avatar';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export default function ProfileDialog(props: { profile: Profile; onClose: () => void; onSaved: (p: Profile) => void }) {
  const [name, setName] = useState(props.profile.display_name);
  const [bio, setBio] = useState(props.profile.bio);
  const [avatarPath, setAvatarPath] = useState(props.profile.avatar_path);
  const [age, setAge] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const me = props.profile.id;

  useEffect(() => {
    supabase!.rpc('my_account').then(({ data }) => {
      const row = Array.isArray(data) ? data[0] : null;
      if (row?.birth_date) setAge(ageOn(row.birth_date, todayInLima()));
    });
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [props]);

  async function upload(file: File) {
    setError('');
    if (!TYPES.includes(file.type)) return setError('Usa una imagen PNG, JPG o WebP.');
    if (file.size > 2 * 1024 * 1024) return setError('La imagen debe pesar menos de 2 MB.');
    setBusy(true);
    const ext = file.type.split('/')[1].replace('jpeg', 'jpg');
    const path = `${me}/${Date.now()}.${ext}`;
    const { error } = await supabase!.storage.from('avatars').upload(path, file, { contentType: file.type, cacheControl: '3600' });
    if (error) { setBusy(false); return setError(friendlyError(error)); }
    const old = avatarPath;
    const saved = await save({ avatar_path: path });
    if (saved && old) await supabase!.storage.from('avatars').remove([old]);
    setBusy(false);
  }

  async function removePhoto() {
    if (!avatarPath) return;
    setBusy(true);
    const old = avatarPath;
    if (await save({ avatar_path: null })) await supabase!.storage.from('avatars').remove([old]);
    setBusy(false);
  }

  async function save(patch: Partial<Profile>): Promise<boolean> {
    const { data, error } = await supabase!.from('profiles').update(patch).eq('id', me)
      .select('id, username, display_name, bio, avatar_path').single();
    if (error) { setError(friendlyError(error)); return false; }
    setAvatarPath(data.avatar_path);
    props.onSaved(data);
    return true;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = displayNameProblem(name);
    if (problem) return setError(problem);
    setBusy(true);
    if (await save({ display_name: name.trim(), bio: bio.trim() })) props.onClose();
    setBusy(false);
  }

  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="profile-title" onSubmit={submit} noValidate>
        <h2 id="profile-title">Mi perfil <button type="button" className="icon-btn" aria-label="Cerrar" onClick={props.onClose}><X /></button></h2>
        <div className="avatar-edit">
          <Avatar name={name || props.profile.display_name} seed={me} path={avatarPath} size={84} />
          <div style={{ display: 'grid', gap: 8 }}>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => fileRef.current?.click()}><Camera size={18} /> Cambiar foto</button>
            {avatarPath && <button type="button" className="btn btn-ghost" disabled={busy} onClick={removePhoto}><Trash2 size={18} /> Quitar</button>}
            <input ref={fileRef} type="file" accept={TYPES.join(',')} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
          </div>
        </div>
        <p className="sub" style={{ margin: '0 0 14px', color: 'var(--muted)' }}>
          @{props.profile.username}{age !== null ? ` · ${age} años (solo tú lo ves)` : ''}
        </p>
        <div className="field">
          <label htmlFor="pf-name">Nombre</label>
          <input id="pf-name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="pf-bio">Sobre ti</label>
          <textarea id="pf-bio" maxLength={160} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Una frase para que te conozcan" />
          <span className="hint">{bio.length}/160</span>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </form>
    </div>
  );
}
