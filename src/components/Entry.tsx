import { useEffect, useState, type FormEvent } from 'react';
import { MessageCircleHeart, ShieldCheck, Zap, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import {
  MINIMUM_AGE, REGISTRATION_VERSION, birthDateProblem, displayNameProblem, normalizeUsername,
  passwordProblem, todayInLima, usernameProblem,
} from '../lib/validation';

type Mode = 'login' | 'register' | 'forgot';

export default function Entry() {
  const [mode, setMode] = useState<Mode>('login');
  return (
    <div className="entry">
      <section className="entry-brand" aria-label="Vaivén">
        <img className="logo" src="/brand/logo-horizontal-claro.svg" alt="Vaivén" />
        <div style={{ position: 'relative', zIndex: 1 }}>
          <h1>Mensajes que <em>van y vienen.</em></h1>
          <p>Encuentra a tus personas por su @usuario y conversa en tiempo real, sin números de teléfono.</p>
          <ul className="entry-points">
            <li><Zap size={20} /> Mensajes al instante, sin recargar</li>
            <li><MessageCircleHeart size={20} /> Responde mensajes y usa emojis</li>
            <li><ShieldCheck size={20} /> Solo tú y la otra persona ven el chat</li>
          </ul>
        </div>
        <p className="entry-foot">Proyecto de demostración · Hecho por Giomar Ramirez</p>
      </section>

      <section className="entry-panel">
        <div className="auth-card">
          {mode !== 'forgot' && (
            <div className="tabs" role="tablist" aria-label="Acceso">
              <button role="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}>Entrar</button>
              <button role="tab" aria-selected={mode === 'register'} onClick={() => setMode('register')}>Crear cuenta</button>
            </div>
          )}
          {mode === 'login' && <Login onForgot={() => setMode('forgot')} />}
          {mode === 'register' && <Register onLogin={() => setMode('login')} />}
          {mode === 'forgot' && <Forgot onBack={() => setMode('login')} />}
        </div>
      </section>
    </div>
  );
}

function PasswordInput(props: { id: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <input
        id={props.id} type={show ? 'text' : 'password'} value={props.value} autoComplete={props.autoComplete}
        onChange={(e) => props.onChange(e.target.value)} required style={{ paddingRight: 48 }}
      />
      <button
        type="button" className="icon-btn" onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        style={{ position: 'absolute', right: 4, top: 3 }}
      >
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

function Login({ onForgot }: { onForgot: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setError(friendlyError(error));
    setBusy(false);
  }

  return (
    <form onSubmit={submit} noValidate>
      <h2>Hola de nuevo</h2>
      <p className="sub">Entra para seguir conversando.</p>
      <div className="field">
        <label htmlFor="login-email">Correo</label>
        <input id="login-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="login-pass">Contraseña</label>
        <PasswordInput id="login-pass" value={password} onChange={setPassword} autoComplete="current-password" />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-block" disabled={busy || !email || !password}>
        {busy ? 'Entrando…' : 'Entrar'}
      </button>
      <p className="center-note"><button type="button" className="link-btn" onClick={onForgot}>¿Olvidaste tu contraseña?</button></p>
    </form>
  );
}

function Register({ onLogin }: { onLogin: () => void }) {
  const [step, setStep] = useState<1 | 2 | 'done'>(1);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [birth, setBirth] = useState('');
  const [terms, setTerms] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Comprueba si el @usuario está libre mientras se escribe.
  useEffect(() => {
    const u = normalizeUsername(username);
    setAvailable(null);
    if (usernameProblem(u)) return;
    const t = setTimeout(async () => {
      const { data } = await supabase!.rpc('username_available', { p_username: u });
      setAvailable(data === true);
    }, 400);
    return () => clearTimeout(t);
  }, [username]);

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const pwProblem = passwordProblem(password);
  const nameProblem = displayNameProblem(name);
  const userProblem = usernameProblem(username);
  const birthProblem = birthDateProblem(birth);

  function next(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (emailOk && !pwProblem) { setTouched(false); setStep(2); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (nameProblem || userProblem || birthProblem || !terms || available === false) return;
    setBusy(true);
    setError('');
    const { data, error } = await supabase!.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: window.location.origin,
        data: {
          vaiven_registration: {
            version: REGISTRATION_VERSION,
            username: normalizeUsername(username),
            display_name: name.trim(),
            birth_date: birth,
            accepted_terms: true,
          },
        },
      },
    });
    setBusy(false);
    if (error) return setError(friendlyError(error));
    // Supabase no avisa si el correo ya existía: devuelve un usuario sin identidades.
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      return setError('Ya existe una cuenta con ese correo.');
    }
    if (!data.session) setStep('done');
  }

  if (step === 'done') {
    return (
      <div className="success-box">
        <img src="/brand/simbolo-transparente.svg" alt="" />
        <h2>¡Revisa tu correo!</h2>
        <p className="sub">Te enviamos un enlace a <b>{email}</b> para confirmar tu cuenta. Después podrás entrar.</p>
        <button className="btn btn-ghost btn-block" onClick={onLogin}>Ir a Entrar</button>
      </div>
    );
  }

  return (
    <form onSubmit={step === 1 ? next : submit} noValidate>
      <div className="steps" aria-hidden="true"><i className="on" /><i className={step === 2 ? 'on' : ''} /></div>
      {step === 1 ? (
        <>
          <h2>Crea tu cuenta</h2>
          <p className="sub">Paso 1 de 2 · Tus datos de acceso.</p>
          <div className="field">
            <label htmlFor="reg-email">Correo</label>
            <input id="reg-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            {touched && !emailOk && <span className="hint bad">Escribe un correo válido.</span>}
          </div>
          <div className="field">
            <label htmlFor="reg-pass">Contraseña</label>
            <PasswordInput id="reg-pass" value={password} onChange={setPassword} autoComplete="new-password" />
            <span className={`hint ${touched && pwProblem ? 'bad' : ''}`}>{pwProblem ?? 'Contraseña segura.'}</span>
          </div>
          <button className="btn btn-primary btn-block">Continuar</button>
        </>
      ) : (
        <>
          <h2>Tu perfil</h2>
          <p className="sub">Paso 2 de 2 · Así te encontrarán.</p>
          <div className="field">
            <label htmlFor="reg-name">Nombre</label>
            <input id="reg-name" autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} required />
            {touched && nameProblem && <span className="hint bad">{nameProblem}</span>}
          </div>
          <div className="field">
            <label htmlFor="reg-user">Usuario</label>
            <div className="input-prefix">
              <span>@</span>
              <input
                id="reg-user" autoComplete="username" maxLength={21} value={username}
                onChange={(e) => setUsername(normalizeUsername(e.target.value))} required
              />
            </div>
            {userProblem ? (
              (touched || username) && <span className="hint bad">{userProblem}</span>
            ) : available === true ? (
              <span className="hint ok">¡@{normalizeUsername(username)} está libre!</span>
            ) : available === false ? (
              <span className="hint bad">Ese @usuario ya está en uso.</span>
            ) : (
              <span className="hint">Comprobando…</span>
            )}
          </div>
          <div className="field">
            <label htmlFor="reg-birth">Fecha de nacimiento</label>
            <input id="reg-birth" type="date" max={todayInLima()} min="1900-01-01" value={birth} onChange={(e) => setBirth(e.target.value)} required />
            <span className={`hint ${touched && birthProblem ? 'bad' : ''}`}>
              {touched && birthProblem ? birthProblem : `Debes tener ${MINIMUM_AGE} años o más. No se muestra a nadie.`}
            </span>
          </div>
          <label className="check">
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
            <span>Entiendo que Vaivén es un proyecto de demostración y acepto que se guarden mis datos para usarlo.</span>
          </label>
          {touched && !terms && <p className="form-error">Debes aceptar para continuar.</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>Atrás</button>
            <button className="btn btn-primary" style={{ flex: 1 }} disabled={busy}>
              {busy ? 'Creando…' : 'Crear cuenta'}
            </button>
          </div>
        </>
      )}
    </form>
  );
}

function Forgot({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await supabase!.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
    setBusy(false);
    if (error) setError(friendlyError(error));
    else setSent(true);
  }

  return (
    <form onSubmit={submit} noValidate>
      <h2>Recupera tu acceso</h2>
      {sent ? (
        <p className="sub">Si existe una cuenta con <b>{email}</b>, te llegará un enlace para crear una nueva contraseña.</p>
      ) : (
        <>
          <p className="sub">Te enviaremos un enlace a tu correo.</p>
          <div className="field">
            <label htmlFor="forgot-email">Correo</label>
            <input id="forgot-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy || !email}>{busy ? 'Enviando…' : 'Enviar enlace'}</button>
        </>
      )}
      <p className="center-note"><button type="button" className="link-btn" onClick={onBack}>Volver a Entrar</button></p>
    </form>
  );
}
