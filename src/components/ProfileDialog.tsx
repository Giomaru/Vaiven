import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, Eye, ImagePlus, X } from 'lucide-react';
import { avatarUrl, supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { ageOn, displayNameProblem, todayInLima } from '../lib/validation';
import { memberSince } from '../lib/format';
import { HOBBIES, MAX_CHOICES, MUSIC_GENRES, type Choice } from '../lib/catalog';
import { CENTERED, loadImage, renderCrop, shrinkOriginal, type CropState } from '../lib/crop';
import { PROFILE_COLUMNS, type Profile } from '../lib/types';
import { NOT_ALLOWED, useTextAllowed } from '../lib/moderation';
import Avatar from './Avatar';
import ImageCropper from './ImageCropper';
import ProfileView from './ProfileView';

type Kind = 'avatar' | 'banner';
const IMAGE = {
  avatar: { title: 'Ajusta tu foto', aspect: 1, out: [512, 512], column: 'avatar_path', round: true },
  banner: { title: 'Ajusta tu portada', aspect: 3, out: [1500, 500], column: 'banner_path', round: false },
} as const;
const MAX_INPUT = 15 * 1024 * 1024;

interface Cropping { kind: Kind; img: HTMLImageElement; initial: CropState; fresh: boolean }

const cropKey = (me: string, kind: Kind) => `vaiven-crop:${me}:${kind}`;
function savedCrop(me: string, kind: Kind): CropState {
  try { return JSON.parse(localStorage.getItem(cropKey(me, kind)) ?? '') as CropState; } catch { return CENTERED; }
}

export default function ProfileDialog(props: { profile: Profile; onClose: () => void; onSaved: (p: Profile) => void }) {
  const p = props.profile;
  const me = p.id;
  const [name, setName] = useState(p.display_name);
  const [bio, setBio] = useState(p.bio);
  const [hobbies, setHobbies] = useState<string[]>(p.hobbies);
  const [genres, setGenres] = useState<string[]>(p.music_genres);
  const [showPresence, setShowPresence] = useState(p.show_presence);
  const [current, setCurrent] = useState<Profile>(p);
  const [age, setAge] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cropping, setCropping] = useState<Cropping | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickFor = useRef<Kind>('avatar');
  const objectUrl = useRef<string | null>(null);
  const { onClose } = props;
  const nameOk = useTextAllowed(name, name.trim() !== p.display_name);
  const bioOk = useTextAllowed(bio, bio.trim() !== p.bio);

  useEffect(() => {
    supabase!.rpc('my_account').then(({ data }) => {
      const row = Array.isArray(data) ? data[0] : null;
      if (row?.birth_date) setAge(ageOn(row.birth_date, todayInLima()));
    });
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !cropping && !previewing) onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose, cropping, previewing]);

  useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, []);

  function freeUrl() {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = null;
  }

  function pick(kind: Kind) {
    pickFor.current = kind;
    fileRef.current?.click();
  }

  async function onFile(file: File) {
    setError('');
    if (!file.type.startsWith('image/')) return setError('Elige un archivo de imagen (JPG, PNG o WebP).');
    if (file.size > MAX_INPUT) return setError('La imagen es muy pesada: elige una de menos de 15 MB.');
    freeUrl();
    objectUrl.current = URL.createObjectURL(file);
    try {
      const img = await loadImage(objectUrl.current);
      setCropping({ kind: pickFor.current, img, initial: CENTERED, fresh: true });
    } catch {
      setError('No pudimos leer esa imagen. Prueba con una JPG, PNG o WebP.');
    }
  }

  /** Vuelve a abrir el recorte con la imagen original (guardada en privado). */
  async function adjust(kind: Kind) {
    const path = kind === 'avatar' ? current.avatar_path : current.banner_path;
    if (!path) return pick(kind);
    setError('');
    setBusy(true);
    try {
      const { data } = await supabase!.storage.from('originales').download(`${me}/${kind}.webp`);
      freeUrl();
      if (data) objectUrl.current = URL.createObjectURL(data);
      // Si no hay original (fotos antiguas), se usa la imagen ya recortada.
      const img = await loadImage(objectUrl.current ?? avatarUrl(path)!);
      setCropping({ kind, img, initial: data ? savedCrop(me, kind) : CENTERED, fresh: !data });
    } catch {
      setError('No pudimos abrir la imagen. Intenta subirla de nuevo.');
    }
    setBusy(false);
  }

  async function save(patch: Partial<Profile>): Promise<Profile | null> {
    const { data, error } = await supabase!.from('profiles').update(patch).eq('id', me).select(PROFILE_COLUMNS).single();
    if (error) { setError(friendlyError(error)); return null; }
    setCurrent(data as Profile);
    props.onSaved(data as Profile);
    return data as Profile;
  }

  async function apply(crop: CropState) {
    if (!cropping) return;
    const { kind, img, fresh } = cropping;
    const cfg = IMAGE[kind];
    setBusy(true);
    setError('');
    try {
      const blob = await renderCrop(img, crop, cfg.out[0], cfg.out[1]);
      if (fresh) {
        const original = await shrinkOriginal(img);
        await supabase!.storage.from('originales').upload(`${me}/${kind}.webp`, original, { contentType: original.type, upsert: true, cacheControl: '0' });
      }
      const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/jpeg' ? 'jpg' : 'png';
      const path = `${me}/${kind}-${Date.now()}.${ext}`;
      const up = await supabase!.storage.from('avatars').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
      if (up.error) throw up.error;
      const old = kind === 'avatar' ? current.avatar_path : current.banner_path;
      if (await save({ [cfg.column]: path })) {
        if (old) await supabase!.storage.from('avatars').remove([old]);
        localStorage.setItem(cropKey(me, kind), JSON.stringify(crop));
        setCropping(null);
        freeUrl();
      }
    } catch (e) {
      setError(friendlyError(e as { message: string }));
    }
    setBusy(false);
  }

  async function removeImage(kind: Kind) {
    const old = kind === 'avatar' ? current.avatar_path : current.banner_path;
    setBusy(true);
    if (await save({ [IMAGE[kind].column]: null })) {
      const tasks = [supabase!.storage.from('originales').remove([`${me}/${kind}.webp`])];
      if (old) tasks.push(supabase!.storage.from('avatars').remove([old]));
      await Promise.all(tasks);
      localStorage.removeItem(cropKey(me, kind));
      setCropping(null);
      freeUrl();
    }
    setBusy(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = displayNameProblem(name);
    if (problem) return setError(problem);
    if (nameOk === false) return setError(NOT_ALLOWED.name);
    if (bioOk === false) return setError(NOT_ALLOWED.bio);
    setBusy(true);
    const saved = await save({
      display_name: name.trim(), bio: bio.trim(), hobbies, music_genres: genres, show_presence: showPresence,
    });
    setBusy(false);
    if (saved) props.onClose();
  }

  const bannerUrl = avatarUrl(current.banner_path);
  const draft: Profile = {
    ...current, display_name: name.trim() || current.display_name, bio, hobbies,
    music_genres: genres, show_presence: showPresence,
  };

  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && props.onClose()}>
      <form className="dialog profile-editor" role="dialog" aria-modal="true" aria-labelledby="profile-title" onSubmit={submit} noValidate>
        <div className="pe-head">
          <h2 id="profile-title">Editar perfil</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreviewing(true)}><Eye size={16} /> Vista previa</button>
          <button type="button" className="icon-btn" aria-label="Cerrar" onClick={props.onClose}><X /></button>
        </div>

        <div className="pe-cover">
          <button
            type="button" className="cover" disabled={busy} onClick={() => adjust('banner')}
            style={bannerUrl ? { backgroundImage: `url(${bannerUrl})` } : undefined}
            aria-label={bannerUrl ? 'Ajustar portada' : 'Agregar portada'}
          >
            <span className="cover-chip"><ImagePlus size={16} /> {bannerUrl ? 'Ajustar portada' : 'Agregar portada'}</span>
          </button>
          <button type="button" className="pe-avatar" disabled={busy} onClick={() => adjust('avatar')} aria-label={current.avatar_path ? 'Ajustar foto' : 'Agregar foto'}>
            <Avatar name={name || p.display_name} seed={me} path={current.avatar_path} size={96} />
            <span className="cam"><Camera size={16} /></span>
          </button>
        </div>

        <p className="pe-meta">
          @{p.username}{age !== null ? ` · ${age} años (solo tú lo ves)` : ''}<br />
          <span>{memberSince(p.created_at)}</span>
        </p>

        <div className="field">
          <label htmlFor="pf-name">Nombre</label>
          <input id="pf-name" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={nameOk === false} />
          {nameOk === false && <span className="hint bad">{NOT_ALLOWED.name}</span>}
        </div>
        <div className="field">
          <label htmlFor="pf-bio">Descripción</label>
          <textarea id="pf-bio" maxLength={160} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Una frase corta que te describa (se ve arriba en tus chats)" />
          <span className={`hint ${bioOk === false ? 'bad' : ''}`}>{bioOk === false ? NOT_ALLOWED.bio : `${bio.length}/160`}</span>
        </div>

        <ChoiceGroup title="Pasatiempos" options={HOBBIES} value={hobbies} onChange={setHobbies} />
        <ChoiceGroup title="Géneros musicales" options={MUSIC_GENRES} value={genres} onChange={setGenres} />

        <label className="switch-row">
          <span>
            <b>Mostrar cuando estoy en línea</b>
            <small>Si lo apagas, nadie verá tu punto verde ni tu última vez.</small>
          </span>
          <input type="checkbox" role="switch" checked={showPresence} onChange={(e) => setShowPresence(e.target.checked)} />
          <i aria-hidden="true" />
        </label>

        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="pe-save">
          <button className="btn btn-primary btn-block" disabled={busy || nameOk === false || bioOk === false}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      </form>

      {cropping && (
        <ImageCropper
          title={IMAGE[cropping.kind].title} img={cropping.img} aspect={IMAGE[cropping.kind].aspect}
          round={IMAGE[cropping.kind].round} initial={cropping.initial} busy={busy}
          onCancel={() => { setCropping(null); freeUrl(); }}
          onApply={apply}
          onPickOther={() => pick(cropping.kind)}
          onRemove={(cropping.kind === 'avatar' ? current.avatar_path : current.banner_path) ? () => removeImage(cropping.kind) : undefined}
        />
      )}
      {previewing && <ProfileView profile={draft} self onClose={() => setPreviewing(false)} />}
    </div>
  );
}

function ChoiceGroup(props: { title: string; options: Choice[]; value: string[]; onChange: (v: string[]) => void }) {
  const full = props.value.length >= MAX_CHOICES;
  const toggle = (key: string) =>
    props.onChange(props.value.includes(key) ? props.value.filter((k) => k !== key) : full ? props.value : [...props.value, key]);
  return (
    <fieldset className="choices">
      <legend>{props.title} <span>{props.value.length}/{MAX_CHOICES}</span></legend>
      <div className="chips">
        {props.options.map((o) => {
          const on = props.value.includes(o.key);
          return (
            <button
              key={o.key} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on}
              disabled={!on && full} onClick={() => toggle(o.key)}
            >
              <span aria-hidden="true">{o.emoji}</span> {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
