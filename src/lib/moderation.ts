import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/**
 * Pregunta a la base si un texto tiene malas palabras (mientras se escribe).
 * Devuelve true/false, o null mientras comprueba. La regla real la aplica el servidor.
 */
export function useTextAllowed(text: string, enabled = true): boolean | null {
  const [allowed, setAllowed] = useState<boolean | null>(true);
  useEffect(() => {
    const value = text.trim();
    if (!enabled || !value) { setAllowed(true); return; }
    setAllowed(null);
    let alive = true;
    const t = setTimeout(async () => {
      const { data, error } = await supabase!.rpc('text_allowed', { p_text: value });
      if (alive) setAllowed(error ? true : data === true);
    }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [text, enabled]);
  return allowed;
}

export const NOT_ALLOWED = {
  name: 'Ese nombre tiene palabras no permitidas.',
  username: 'Ese @usuario no está permitido.',
  bio: 'Tu descripción tiene palabras no permitidas.',
};
