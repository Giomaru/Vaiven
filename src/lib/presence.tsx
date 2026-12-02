import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import { lastSeenLabel } from './format';

// "En línea" con Realtime Presence en un canal privado (solo personas con sesión).
// Verde = disponible, rojo = ocupado, amarillo = ausente (lo elige la persona, o solo
// cuando deja la pestaña en segundo plano o 5 minutos sin usarla) y plomo = desconectado.
// Además, cada cierto tiempo se guarda la "última vez" en la base.

export type Availability = 'disponible' | 'ocupado' | 'ausente';
export type DotState = 'available' | 'busy' | 'away' | 'offline';

export function dotFor(a: Availability): DotState {
  return a === 'ocupado' ? 'busy' : a === 'ausente' ? 'away' : 'available';
}

function parseAvailability(v: unknown): Availability {
  return v === 'ocupado' || v === 'ausente' ? v : 'disponible';
}

interface PresenceInfo {
  online: Map<string, Availability>;
  leftAt: Map<string, number>;
  mine: Availability;
  setMine: (a: Availability) => void;
}
const PresenceContext = createContext<PresenceInfo>({ online: new Map(), leftAt: new Map(), mine: 'disponible', setMine: () => {} });

const HEARTBEAT_MS = 45_000;
const IDLE_MS = 5 * 60_000;
const MY_KEY = 'vaiven-estado';

function storedAvailability(): Availability {
  return parseAvailability(localStorage.getItem(MY_KEY));
}

export function PresenceProvider(props: { me: string; share: boolean; children: ReactNode }) {
  const { me, share } = props;
  const [online, setOnline] = useState(new Map<string, Availability>());
  const [leftAt, setLeftAt] = useState(new Map<string, number>());
  const [mine, setMineState] = useState<Availability>(storedAvailability);
  const [channel, setChannel] = useState<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  // El canal se crea una sola vez por sesión. supabase-js reutiliza un canal con el mismo
  // nombre, así que antes de crearlo se espera a cerrar cualquier copia anterior.
  useEffect(() => {
    const db = supabase!;
    let cancelled = false;
    let ch: ReturnType<typeof db.channel> | null = null;
    (async () => {
      for (const old of db.getChannels()) {
        if (old.topic === 'realtime:vaiven:online') await db.removeChannel(old);
      }
      await db.realtime.setAuth();
      if (cancelled) return;
      const created = db.channel('vaiven:online', { config: { private: true, presence: { key: me } } });
      ch = created;
      created
        .on('presence', { event: 'sync' }, () => {
          const next = new Map<string, Availability>();
          for (const [key, metas] of Object.entries(created.presenceState<{ status?: Availability }>())) {
            next.set(key, parseAvailability(metas[metas.length - 1]?.status));
          }
          setOnline(next);
        })
        .on('presence', { event: 'leave' }, ({ key }) => {
          setLeftAt((prev) => new Map(prev).set(key, Date.now()));
        })
        .subscribe((status) => { if (status === 'SUBSCRIBED' && !cancelled) setChannel(created); });
    })();
    return () => {
      cancelled = true;
      setChannel(null);
      if (ch) db.removeChannel(ch);
    };
  }, [me]);

  // "Última vez": se guarda al abrir, cada 45 s con la pestaña a la vista y al salir.
  useEffect(() => {
    if (!share) return;
    const touch = () => { supabase!.rpc('touch_presence').then(() => undefined); };
    touch();
    const beat = setInterval(() => { if (document.visibilityState === 'visible') touch(); }, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', touch);
    window.addEventListener('pagehide', touch);
    return () => {
      clearInterval(beat);
      document.removeEventListener('visibilitychange', touch);
      window.removeEventListener('pagehide', touch);
    };
  }, [share]);

  // Se anuncia con el estado elegido. Si está "Disponible" y deja la pestaña en segundo
  // plano o pasa 5 minutos sin usarla, se muestra "Ausente" hasta que vuelva.
  useEffect(() => {
    if (!channel) return;
    let idle = false;
    let sent = '';
    let idleTimer: ReturnType<typeof setTimeout>;
    const announce = () => {
      if (!share) { if (sent !== 'none') channel.untrack(); sent = 'none'; return; }
      const away = document.visibilityState !== 'visible' || idle;
      const status: Availability = mine === 'disponible' && away ? 'ausente' : mine;
      if (status !== sent) channel.track({ at: Date.now(), status });
      sent = status;
    };
    const activity = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { idle = true; announce(); }, IDLE_MS);
      if (idle) { idle = false; announce(); }
    };
    const events = ['pointerdown', 'keydown', 'pointermove', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, activity, { passive: true }));
    document.addEventListener('visibilitychange', announce);
    activity();
    announce();
    return () => {
      clearTimeout(idleTimer);
      events.forEach((e) => window.removeEventListener(e, activity));
      document.removeEventListener('visibilitychange', announce);
    };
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

export const AVAILABILITY_LABEL: Record<Availability, string> = { disponible: 'Disponible', ocupado: 'Ocupado', ausente: 'Ausente' };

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
  if (availability) return { state: dotFor(availability), label: AVAILABILITY_LABEL[availability] };
  const left = leftAt.get(id);
  const saved = lastSeenAt ? new Date(lastSeenAt).getTime() : 0;
  const last = Math.max(left ?? 0, saved);
  return { state: 'offline', label: last ? lastSeenLabel(new Date(last).toISOString()) : 'Desconectado' };
}
