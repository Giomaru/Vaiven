import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

// "Escribiendo…": cada chat tiene un canal privado de Realtime (vaiven:chat:<id>) por el
// que solo viajan avisos efímeros. Solo las dos personas del chat pueden usarlo.

const SHOW_FOR_MS = 5000;   // si no llega otro aviso, deja de mostrarse
const MAX_CHANNELS = 40;    // los chats más recientes

export function useTyping(me: string, rooms: string[]) {
  const [typing, setTyping] = useState<Map<string, number>>(new Map());
  const channels = useRef(new Map<string, RealtimeChannel>());
  const key = rooms.slice(0, MAX_CHANNELS).join(',');

  useEffect(() => {
    const db = supabase!;
    const wanted = new Set(key ? key.split(',') : []);
    let cancelled = false;
    // Quita los canales de chats que ya no están en la lista.
    for (const [room, ch] of channels.current) {
      if (!wanted.has(room)) { db.removeChannel(ch); channels.current.delete(room); }
    }
    db.realtime.setAuth().then(() => {
      if (cancelled) return;
      for (const room of wanted) {
        if (channels.current.has(room)) continue;
        const ch = db.channel(`vaiven:chat:${room}`, { config: { private: true, broadcast: { self: false } } });
        ch.on('broadcast', { event: 'typing' }, ({ payload }) => {
          if (payload?.user === me) return;
          setTyping((prev) => {
            const next = new Map(prev);
            if (payload?.typing) next.set(room, Date.now() + SHOW_FOR_MS); else next.delete(room);
            return next;
          });
        }).subscribe();
        channels.current.set(room, ch);
      }
    });
    return () => { cancelled = true; };
  }, [me, key]);

  // Al salir, cierra todos los canales.
  useEffect(() => () => {
    for (const ch of channels.current.values()) supabase!.removeChannel(ch);
    channels.current.clear();
  }, []);

  // Borra los avisos vencidos.
  useEffect(() => {
    const t = setInterval(() => {
      setTyping((prev) => {
        const now = Date.now();
        if (![...prev.values()].some((until) => until < now)) return prev;
        return new Map([...prev].filter(([, until]) => until >= now));
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const send = useCallback((room: string, isTyping: boolean) => {
    const ch = channels.current.get(room);
    if (ch?.state === 'joined') ch.send({ type: 'broadcast', event: 'typing', payload: { user: me, typing: isTyping } });
  }, [me]);

  const clear = useCallback((room: string) => {
    setTyping((prev) => { if (!prev.has(room)) return prev; const next = new Map(prev); next.delete(room); return next; });
  }, []);

  return { typing, send, clear };
}
