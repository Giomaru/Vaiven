import { useEffect } from 'react';
import { X } from 'lucide-react';

// Documentos legales de la demostración. La versión coincide con la que se guarda
// al aceptar en el registro (REGISTRATION_VERSION).
export type LegalDoc = 'privacidad' | 'terminos';

export const LEGAL_VERSION = '2026-12.1';

export function LegalContent({ doc }: { doc: LegalDoc }) {
  if (doc === 'privacidad') {
    return (
      <article className="legal">
        <h1>Política de privacidad</h1>
        <p className="legal-meta">Versión {LEGAL_VERSION} · Vaivén es un proyecto de demostración de portafolio.</p>

        <h2>1. Qué datos guardamos</h2>
        <ul>
          <li><b>Cuenta:</b> correo electrónico y contraseña (la contraseña se guarda cifrada por Supabase Auth; nadie puede leerla).</li>
          <li><b>Perfil público:</b> nombre, @usuario, biografía y foto, si decides subir una.</li>
          <li><b>Fecha de nacimiento:</b> solo para comprobar que tienes 14 años o más. Es privada: no aparece en tu perfil ni la ve nadie más.</li>
          <li><b>Mensajes:</b> el texto de tus conversaciones, quién lo envió, cuándo y hasta dónde leíste.</li>
        </ul>
        <p>No pedimos número de teléfono, ubicación ni contactos.</p>

        <h2>2. Para qué los usamos</h2>
        <p>Solo para que la app funcione: crear tu cuenta, verificar tu edad, mostrar tu perfil a otras personas y entregar tus mensajes. No vendemos datos, no mostramos publicidad y no los usamos para entrenar modelos.</p>

        <h2>3. Quién puede ver qué</h2>
        <ul>
          <li>Personas con sesión iniciada: tu nombre, @usuario, biografía y foto.</li>
          <li>Una conversación: solo las dos personas que participan en ella.</li>
          <li>Tu correo y tu fecha de nacimiento: nadie más que tú.</li>
        </ul>

        <h2>4. Dónde se guardan</h2>
        <p>En <b>Supabase</b> (base de datos y archivos, región São Paulo, Brasil). La web se sirve desde <b>Cloudflare</b>. Las conexiones van cifradas (HTTPS).</p>

        <h2>5. Edad mínima</h2>
        <p>Vaivén es para personas de <b>14 años o más</b>, edad a partir de la cual se puede consentir el uso de datos personales en el Perú (Ley N.° 29733 y su reglamento).</p>

        <h2>6. Tus derechos</h2>
        <p>Puedes editar tu perfil en cualquier momento y pedir el acceso, la corrección o la eliminación de tu cuenta y tus datos. Al ser una demostración, los datos pueden borrarse periódicamente.</p>

        <h2>7. Importante</h2>
        <p>Los mensajes no tienen cifrado de extremo a extremo. <b>No compartas información sensible</b> (contraseñas, datos bancarios, documentos).</p>
      </article>
    );
  }
  return (
    <article className="legal">
      <h1>Términos de uso</h1>
      <p className="legal-meta">Versión {LEGAL_VERSION}</p>

      <h2>1. Qué es Vaivén</h2>
      <p>Una app de mensajería instantánea 1 a 1 creada como <b>proyecto de demostración</b>. Se ofrece “tal cual”, sin garantías de disponibilidad; puede cambiar, reiniciarse o dejar de funcionar.</p>

      <h2>2. Tu cuenta</h2>
      <ul>
        <li>Debes tener 14 años o más y dar datos verdaderos.</li>
        <li>Tu @usuario es único y no se puede cambiar.</li>
        <li>Eres responsable de cuidar tu contraseña.</li>
      </ul>

      <h2>3. Uso respetuoso</h2>
      <p>No envíes acoso, amenazas, spam, contenido ilegal ni información privada de otras personas. Hay un límite de 30 mensajes por minuto para evitar abusos. Podemos eliminar cuentas que incumplan estas reglas.</p>

      <h2>4. Tu contenido</h2>
      <p>Lo que escribes es tuyo. Nos das permiso para guardarlo y mostrarlo a la persona con quien conversas, solo para que la app funcione.</p>

      <h2>5. Cambios</h2>
      <p>Si estos términos cambian, se publicará una nueva versión y podremos pedirte que la aceptes de nuevo.</p>
    </article>
  );
}

/** Muestra un documento encima del formulario, sin perder lo que ya escribiste. */
export function LegalDialog({ doc, onClose }: { doc: LegalDoc; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog dialog-wide" role="dialog" aria-modal="true" aria-label={doc === 'privacidad' ? 'Política de privacidad' : 'Términos de uso'}>
        <button className="icon-btn dialog-close" aria-label="Cerrar" onClick={onClose}><X /></button>
        <LegalContent doc={doc} />
        <button className="btn btn-primary btn-block" onClick={onClose}>Entendido</button>
      </div>
    </div>
  );
}
