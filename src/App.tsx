import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { go, useRoute } from './lib/useRoute';
import Portada from './components/Portada';
import Entry from './components/Entry';
import LegalPage from './components/LegalPage';
import ChatApp from './components/ChatApp';
import NewPassword from './components/NewPassword';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const route = useRoute();

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // Al entrar o salir, se limpia la ruta (#/entrar, #/registro…).
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        if (window.location.hash.startsWith('#/') && !['#/privacidad', '#/terminos'].includes(window.location.hash)) go('/');
      }
      setSession(next);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!supabase) return <MissingConfig />;
  if (!ready) return null;

  // Los documentos legales se pueden leer con o sin sesión.
  if (route === '/privacidad') return <LegalPage doc="privacidad" />;
  if (route === '/terminos') return <LegalPage doc="terminos" />;

  if (recovering && session) return <NewPassword onDone={() => setRecovering(false)} />;
  if (session) return <ChatApp session={session} />;

  // Sin sesión: primero la portada; desde ahí, iniciar sesión o crear cuenta.
  if (route === '/entrar' || route === '/registro' || route === '/recuperar') return <Entry route={route} />;
  return <Portada />;
}

function MissingConfig() {
  return (
    <main className="config-note">
      <img src="/brand/logo-horizontal-transparente.svg" alt="Vaivén" width={180} />
      <h1>Falta conectar Supabase</h1>
      <p>
        Copia <code>.env.example</code> como <code>.env.local</code> y completa{' '}
        <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>. Luego reinicia{' '}
        <code>npm run dev</code>.
      </p>
    </main>
  );
}
