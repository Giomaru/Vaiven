import { ArrowLeft } from 'lucide-react';
import { LegalContent, type LegalDoc } from './Legal';

/** Página completa de un documento legal (enlaces del pie de página). */
export default function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <div className="legal-page">
      <header className="landing-nav">
        <a href="#/" aria-label="Vaivén, inicio"><img src="/brand/logo-horizontal-transparente.svg" alt="Vaivén" className="landing-logo only-light" /><img src="/brand/logo-horizontal-claro.svg" alt="Vaivén" className="landing-logo only-dark" /></a>
        <nav><a href="#/" className="btn btn-ghost"><ArrowLeft size={18} /> Volver</a></nav>
      </header>
      <main className="legal-wrap">
        <LegalContent doc={doc} />
        <p className="legal-switch">
          {doc === 'privacidad' ? <a href="#/terminos">Ver los Términos de uso</a> : <a href="#/privacidad">Ver la Política de privacidad</a>}
        </p>
      </main>
    </div>
  );
}
