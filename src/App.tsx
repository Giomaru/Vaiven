import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import Entry from './components/Entry';
import ChatApp from './components/ChatApp';
import NewPassword from './components/NewPassword';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      setSession(next);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!supabase) return <MissingConfig />;
  if (!ready) return null;
  if (recovering && session) return <NewPassword onDone={() => setRecovering(false)} />;
  return session ? <ChatApp session={session} /> : <Entry />;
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
