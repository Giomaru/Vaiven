import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import { lastSeenLabel } from './format';

// "En línea" con Realtime Presence en un canal privado (solo personas con sesión).
// Cada persona elige si está Disponible (verde) u Ocupada (rojo); desconectada se ve plomo.
// Además, cada cierto tiempo se guarda la "última vez" en la base.

export type Availability = 'disponible' | 'ocupado';
export type DotState = 'available' | 'busy' | 'offline';

interface PresenceInfo {
  online: Map<string, Availability>;
  leftAt: Map<string, number>;
  mine: Availability;
  setMine: (a: Availability) => void;
}
const PresenceContext = createContext<PresenceInfo>({ online: new Map(), leftAt: new Map(), mine: 'disponible', setMine: () => {} });

const HEARTBEAT_MS = 45_000;
const MY_KEY = 'vaiven-estado';

function storedAvailability(): Availability {
  return localStorage.getItem(MY_KEY) === 'ocupado' ? 'ocupado' : 'disponible';
}

export function PresenceProvider(props: { me: string; share: boolean; children: ReactNode }) {
  const { me, share } = props;
  const [online, setOnline] = useState(new Map<string, Availability>());
  const [leftAt, setLeftAt] = useState(new Map<string, number>());
  const [mine, setMineState] = useState<Availability>(storedAvailability);
  const [channel, setChannel] = useState<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  useEffect(() => {
    const db = supabase!;
    const ch = db.channel('vaiven:online', { config: { private: true, presence: { key: me } } });
    const touch = () => { if (share) db.rpc('touch_presence').then(() => undefined); };

    ch
      .on('presence', { event: 'sync' }, () => {
        const next = new Map<string, Availability>();
        for (const [key, metas] of Object.entries(ch.presenceState<{ status?: Availability }>())) {
          next.set(key, metas[metas.length - 1]?.status === 'ocupado' ? 'ocupado' : 'disponible');
        }
        setOnline(next);
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        setLeftAt((prev) => new Map(prev).set(key, Date.now()));
      });

    db.realtime.setAuth().then(() => {
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') setChannel(ch); });
    });

    touch();
    const beat = setInterval(() => { if (document.visibilityState === 'visible') touch(); }, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', touch);
    window.addEventListener('pagehide', touch);
    return () => {
      clearInterval(beat);
      document.removeEventListener('visibilitychange', touch);
      window.removeEventListener('pagehide', touch);
      setChannel(null);
      db.removeChannel(ch);
    };
  }, [me, share]);

  // Se anuncia solo mientras la pestaña está a la vista, con el estado elegido.
  useEffect(() => {
    if (!channel) return;
    const announce = () => {
      if (share && document.visibilityState === 'visible') channel.track({ at: Date.now(), status: mine });
      else channel.untrack();
    };
    announce();
    document.addEventListener('visibilitychange', announce);
    return () => document.removeEventListener('visibilitychange', announce);
  }, [channel, share, mine]);

  const setMine = (a: Availability) => {
    localStorage.setItem(MY_KEY, a);
    setMineState(a);
  };

  return <PresenceContext.Provider value={{ online, leftAt, mine, setMine }}>{props.children}</PresenceContext.Provider>;
}

/** Mi estado (Disponible u Ocupado) y cómo cambiarlo. */
export function useMyAvailability() {
  const { mine, setMine } = useContext(PresenceContext);
  return { mine, setMine };
}

export interface PeerStatus { state: DotState; label: string }

export const AVAILABILITY_LABEL: Record<Availability, string> = { disponible: 'Disponible', ocupado: 'Ocupado' };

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
  const availability = online.get(id);
  if (availability) return { state: availability === 'ocupado' ? 'busy' : 'available', label: AVAILABILITY_LABEL[availability] };
  const left = leftAt.get(id);
  const saved = lastSeenAt ? new Date(lastSeenAt).getTime() : 0;
  const last = Math.max(left ?? 0, saved);
  return { state: 'offline', label: last ? lastSeenLabel(new Date(last).toISOString()) : 'Desconectado' };
}
