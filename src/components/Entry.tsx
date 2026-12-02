import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, MessageCircleHeart, ShieldCheck, Zap } from 'lucide-react';
import { supabase, signInWithUsername } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import {
  MINIMUM_AGE, REGISTRATION_VERSION, birthDateProblem, displayNameProblem, isEmail, normalizeUsername,
  latestBirthDate, passwordProblem, usernameProblem,
} from '../lib/validation';
import { NOT_ALLOWED, useTextAllowed } from '../lib/moderation';
import { go, type Route } from '../lib/useRoute';
import { LegalDialog, type LegalDoc } from './Legal';

/** Pantallas de acceso: entrar, crear cuenta y recuperar contraseña. */
export default function Entry({ route }: { route: Route }) {
  return (
    <div className="entry">
      <section className="entry-brand" aria-label="Vaivén">
        <a href="#/" className="entry-back"><ArrowLeft size={18} /> Volver al inicio</a>
        <div style={{ position: 'relative', zIndex: 1 }}>
          <img className="logo" src="/brand/logo-horizontal-claro.svg" alt="Vaivén" />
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
          {route !== '/recuperar' && (
            <div className="tabs" role="tablist" aria-label="Acceso">
              <button role="tab" aria-selected={route === '/entrar'} onClick={() => go('/entrar')}>Iniciar sesión</button>
              <button role="tab" aria-selected={route === '/registro'} onClick={() => go('/registro')}>Crear cuenta</button>
            </div>
          )}
          {route === '/entrar' && <Login />}
          {route === '/registro' && <Register />}
          {route === '/recuperar' && <Forgot />}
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

function Login() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const id = identifier.trim();
    // Con correo se entra directo; con @usuario, la función "login" busca el correo en el servidor.
    const result = isEmail(id)
      ? await supabase!.auth.signInWithPassword({ email: id, password })
      : await signInWithUsername(id, password);
    if (result.error) setError(friendlyError(result.error));
    setBusy(false);
  }

  return (
    <form onSubmit={submit} noValidate>
      <h2>Hola de nuevo</h2>
      <p className="sub">Entra para seguir conversando.</p>
      <div className="field">
        <label htmlFor="login-id">Correo o @usuario</label>
        <input id="login-id" autoComplete="username" autoCapitalize="none" spellCheck={false} value={identifier} onChange={(e) => setIdentifier(e.target.value)} required placeholder="tucorreo@ejemplo.com o @usuario" />
      </div>
      <div className="field">
        <label htmlFor="login-pass">Contraseña</label>
        <PasswordInput id="login-pass" value={password} onChange={setPassword} autoComplete="current-password" />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-block" disabled={busy || !identifier.trim() || !password}>
        {busy ? 'Entrando…' : 'Iniciar sesión'}
      </button>
      <p className="center-note"><a href="#/recuperar" className="link-btn">¿Olvidaste tu contraseña?</a></p>
      <p className="center-note">¿Aún no tienes cuenta? <a href="#/registro" className="link-btn">Créala aquí</a></p>
    </form>
  );
}

function Register() {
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
  const [legal, setLegal] = useState<LegalDoc | null>(null);
  const [resent, setResent] = useState(false);
  const nameOk = useTextAllowed(name);
  const userOk = useTextAllowed(username, !usernameProblem(username));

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

  const emailOk = isEmail(email.trim());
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
    if (nameProblem || userProblem || birthProblem || !terms || available === false || nameOk === false || userOk === false) return;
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

  async function resend() {
    const { error } = await supabase!.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: window.location.origin } });
    if (error) setError(friendlyError(error));
    else setResent(true);
  }

  if (step === 'done') {
    return (
      <div className="success-box">
        <img src="/brand/simbolo-transparente.svg" alt="" />
        <h2>¡Revisa tu correo!</h2>
        <p className="sub">
          Te enviamos un enlace a <b>{email}</b> para confirmar tu cuenta <b>@{normalizeUsername(username)}</b>.
          Al abrirlo entrarás directo a Vaivén.
        </p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-ghost btn-block" onClick={resend} disabled={resent}>
          {resent ? 'Correo reenviado ✓' : '¿No llegó? Reenviar correo'}
        </button>
        <p className="center-note">Revisa también la carpeta de spam.</p>
      </div>
    );
  }

  return (
    <>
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
            <p className="center-note">¿Ya tienes cuenta? <a href="#/entrar" className="link-btn">Inicia sesión</a></p>
          </>
        ) : (
          <>
            <h2>Tu perfil</h2>
            <p className="sub">Paso 2 de 2 · Así te encontrarán.</p>
            <div className="field">
              <label htmlFor="reg-name">Nombre</label>
              <input id="reg-name" autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} required />
              {touched && nameProblem ? <span className="hint bad">{nameProblem}</span>
                : nameOk === false && <span className="hint bad">{NOT_ALLOWED.name}</span>}
            </div>
            <div className="field">
              <label htmlFor="reg-user">Usuario</label>
              <div className="input-prefix">
                <span>@</span>
                <input
                  id="reg-user" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={21} value={username}
                  onChange={(e) => setUsername(normalizeUsername(e.target.value))} required
                />
              </div>
              {userProblem ? (
                (touched || username) && <span className="hint bad">{userProblem}</span>
              ) : userOk === false ? (
                <span className="hint bad">{NOT_ALLOWED.username}</span>
              ) : available === true ? (
                <span className="hint ok">¡@{normalizeUsername(username)} está libre! Es único y no se puede cambiar.</span>
              ) : available === false ? (
                <span className="hint bad">Ese @usuario ya está en uso.</span>
              ) : (
                <span className="hint">Comprobando…</span>
              )}
            </div>
            <div className="field">
              <label htmlFor="reg-birth">Fecha de nacimiento</label>
              <input id="reg-birth" type="date" max={latestBirthDate()} min="1900-01-01" value={birth} onChange={(e) => setBirth(e.target.value)} required />
              <span className={`hint ${touched && birthProblem ? 'bad' : ''}`}>
                {touched && birthProblem ? birthProblem : `Debes tener ${MINIMUM_AGE} años o más. Es privada: nadie más la ve.`}
              </span>
            </div>
            <label className="check">
              <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
              <span>
                Acepto los <button type="button" className="link-btn" onClick={() => setLegal('terminos')}>Términos de uso</button> y la{' '}
                <button type="button" className="link-btn" onClick={() => setLegal('privacidad')}>Política de privacidad</button>.
              </span>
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
      {legal && <LegalDialog doc={legal} onClose={() => setLegal(null)} />}
    </>
  );
}

function Forgot() {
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
          <p className="sub">Escribe el correo de tu cuenta y te enviaremos un enlace.</p>
          <div className="field">
            <label htmlFor="forgot-email">Correo</label>
            <input id="forgot-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy || !email}>{busy ? 'Enviando…' : 'Enviar enlace'}</button>
        </>
      )}
      <p className="center-note"><a href="#/entrar" className="link-btn">Volver a Iniciar sesión</a></p>
    </form>
  );
}
