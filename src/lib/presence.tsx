import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import { lastSeenLabel } from './format';

// "En línea" con Realtime Presence en un canal privado (solo personas con sesión).
// Además, cada cierto tiempo se guarda la "última vez" en la base.

interface PresenceInfo { online: Set<string>; leftAt: Map<string, number> }
const PresenceContext = createContext<PresenceInfo>({ online: new Set(), leftAt: new Map() });

const HEARTBEAT_MS = 45_000;

export function PresenceProvider(props: { me: string; share: boolean; children: ReactNode }) {
  const { me, share } = props;
  const [info, setInfo] = useState<PresenceInfo>({ online: new Set(), leftAt: new Map() });

  useEffect(() => {
    const db = supabase!;
    const channel = db.channel('vaiven:online', { config: { private: true, presence: { key: me } } });
    let joined = false;
    const visible = () => document.visibilityState === 'visible';

    // Solo se anuncia "en línea" mientras la pestaña está a la vista.
    const announce = () => {
      if (!joined) return;
      if (share && visible()) channel.track({ at: Date.now() });
      else channel.untrack();
    };
    const touch = () => { if (share) db.rpc('touch_presence').then(() => undefined); };

    channel
      .on('presence', { event: 'sync' }, () => {
        setInfo((prev) => ({ ...prev, online: new Set(Object.keys(channel.presenceState())) }));
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        setInfo((prev) => ({ ...prev, leftAt: new Map(prev.leftAt).set(key, Date.now()) }));
      });

    db.realtime.setAuth().then(() => {
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') { joined = true; announce(); }
      });
    });

    touch();
    const beat = setInterval(() => { if (visible()) touch(); }, HEARTBEAT_MS);
    const onVisibility = () => { announce(); touch(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', touch);
    return () => {
      clearInterval(beat);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', touch);
      db.removeChannel(channel);
    };
  }, [me, share]);

  return <PresenceContext.Provider value={info}>{props.children}</PresenceContext.Provider>;
}

export interface PeerStatus { online: boolean; label: string }

/** Estado de otra persona; null si eligió no mostrarlo. */
export function usePeerStatus(id: string, showPresence: boolean | undefined, lastSeenAt: string | null | undefined): PeerStatus | null {
  const { online, leftAt } = useContext(PresenceContext);
  // Refresca el texto ("hace un momento" → "hoy a las…") cada minuto.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  if (showPresence === false) return null;
  if (online.has(id)) return { online: true, label: 'En línea' };
  const left = leftAt.get(id);
  const saved = lastSeenAt ? new Date(lastSeenAt).getTime() : 0;
  const last = Math.max(left ?? 0, saved);
  return { online: false, label: last ? lastSeenLabel(new Date(last).toISOString()) : 'Desconectado' };
}
