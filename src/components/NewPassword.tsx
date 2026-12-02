import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { passwordProblem } from '../lib/validation';

/** Se muestra al abrir el enlace de recuperación del correo. */
export default function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const problem = passwordProblem(password);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem) return setError(problem);
    setBusy(true);
    const { error } = await supabase!.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(friendlyError(error));
    else onDone();
  }

  return (
    <div className="entry-panel" style={{ minHeight: '100%' }}>
      <form className="auth-card" onSubmit={submit} noValidate>
        <img src="/brand/logo-horizontal-transparente.svg" alt="Vaivén" width={150} style={{ marginBottom: 18 }} />
        <h2>Nueva contraseña</h2>
        <p className="sub">Elige una contraseña de 8 caracteres o más, con letras y números.</p>
        <div className="field">
          <label htmlFor="new-pass">Contraseña</label>
          <input id="new-pass" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y entrar'}</button>
      </form>
    </div>
  );
}
