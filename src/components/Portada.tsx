import { AtSign, Check, CornerUpLeft, LockKeyhole, MailCheck, Search, ShieldCheck, Smile, Zap } from 'lucide-react';

// Portada pública: lo primero que ve quien no tiene sesión.
export default function Portada() {
  return (
    <div className="landing">
      <header className="landing-nav">
        <a href="#/" aria-label="Vaivén, inicio"><img src="/brand/logo-horizontal-transparente.svg" alt="Vaivén" className="landing-logo only-light" /><img src="/brand/logo-horizontal-claro.svg" alt="Vaivén" className="landing-logo only-dark" /></a>
        <nav>
          <button type="button" className="nav-link" onClick={() => document.getElementById('como-funciona')?.scrollIntoView({ behavior: 'smooth' })}>Cómo funciona</button>
          <a href="#/privacidad" className="nav-link">Privacidad</a>
          <a href="#/entrar" className="btn btn-ghost">Iniciar sesión</a>
          <a href="#/registro" className="btn btn-primary">Crear cuenta</a>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Mensajería instantánea · 1 a 1</p>
          <h1>Mensajes que <em>van y vienen.</em></h1>
          <p className="hero-lead">
            Crea tu @usuario, encuentra a tus personas y conversa en tiempo real. Sin números de teléfono, sin anuncios.
          </p>
          <div className="hero-cta">
            <a href="#/registro" className="btn btn-primary btn-lg">Crear mi cuenta gratis</a>
            <a href="#/entrar" className="btn btn-ghost btn-lg">Ya tengo cuenta</a>
          </div>
          <ul className="hero-checks">
            <li><Check size={16} /> Gratis y sin anuncios</li>
            <li><Check size={16} /> Tiempo real</li>
            <li><Check size={16} /> Celular y PC</li>
          </ul>
        </div>

        {/* Vista previa de una conversación, hecha con los mismos estilos de la app. */}
        <div className="hero-demo" aria-hidden="true">
          <div className="demo-phone">
            <div className="demo-head">
              <span className="avatar" style={{ width: 38, height: 38, fontSize: 15, background: '#c2457a' }}>VL</span>
              <div><b>Valeria</b><span>@vale_luna</span></div>
            </div>
            <div className="demo-body">
              <div className="day-sep">Hoy</div>
              <div className="msg peer"><div className="bubble">¡Holaaa! ¿Ya te instalaste en Lima? 🏙️<span className="meta">10:24</span></div></div>
              <div className="msg me"><div className="bubble">¡Sí! Ayer llegué 🙌<span className="meta">10:25 ✓</span></div></div>
              <div className="msg peer"><div className="bubble"><span className="quote"><b>Tú</b><span>¡Sí! Ayer llegué 🙌</span></span>¡Qué bien! Vamos por un ceviche el sábado 🐟<span className="meta">10:26</span></div></div>
              <div className="msg me"><div className="bubble">¡Hecho! ❤️<span className="meta">10:26 ✓</span></div></div>
            </div>
            <div className="demo-compose"><span>Escribe un mensaje</span><b>➤</b></div>
          </div>
        </div>
      </section>

      <section className="features" aria-label="Funciones">
        <article><Zap /><h3>Al instante</h3><p>Los mensajes llegan en tiempo real, sin recargar la página.</p></article>
        <article><AtSign /><h3>Tu @usuario único</h3><p>Solo te encuentra quien sabe tu @usuario exacto. Nadie ve tu correo ni tu teléfono.</p></article>
        <article><CornerUpLeft /><h3>Responde y reacciona</h3><p>Cita un mensaje para responderlo y acompaña tus palabras con emojis.</p></article>
        <article><ShieldCheck /><h3>Privado</h3><p>Cada conversación la ven solo las dos personas que participan.</p></article>
      </section>

      <section className="steps-section" id="como-funciona">
        <h2>Empieza en 3 pasos</h2>
        <ol className="how">
          <li><span><Smile /></span><h3>Crea tu cuenta</h3><p>Correo, contraseña, tu nombre y tu @usuario.</p></li>
          <li><span><MailCheck /></span><h3>Confirma tu correo</h3><p>Te enviamos un enlace para activar tu cuenta.</p></li>
          <li><span><Search /></span><h3>Busca y conversa</h3><p>Escribe el @usuario exacto de alguien y empieza a chatear.</p></li>
        </ol>
      </section>

      <section className="privacy-band">
        <LockKeyhole size={32} />
        <div>
          <h2>Tu fecha de nacimiento es solo para verificar tu edad</h2>
          <p>Vaivén es para personas de 14 años o más. Esa fecha no aparece en tu perfil y nadie más puede verla. <a href="#/privacidad">Lee la política de privacidad</a>.</p>
        </div>
        <a href="#/registro" className="btn btn-primary">Crear cuenta</a>
      </section>

      <footer className="landing-foot">
        <img src="/brand/simbolo-transparente.svg" alt="" width={36} />
        <p>Vaivén · Proyecto de demostración hecho por <a href="https://github.com/Giomaru" target="_blank" rel="noopener">Giomar Ramirez</a></p>
        <nav><a href="#/privacidad">Privacidad</a><a href="#/terminos">Términos</a></nav>
      </footer>
    </div>
  );
}
