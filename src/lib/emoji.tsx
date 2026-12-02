import type { ReactNode } from 'react';

// Emojis grandes: solos (1 a 3) se ven 4 veces más grandes; dentro de un texto, al doble.
const segmenter = new Intl.Segmenter('es', { granularity: 'grapheme' });
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

export const MAX_JUMBO = 3;

function graphemes(text: string): string[] {
  return [...segmenter.segment(text)].map((s) => s.segment);
}

export function isEmoji(grapheme: string): boolean {
  return EMOJI.test(grapheme);
}

/** Cuántos emojis tiene un mensaje formado SOLO por emojis (0 si tiene otra cosa). */
export function emojiOnlyCount(text: string): number {
  const compact = text.replace(/\s+/g, '');
  if (!compact) return 0;
  const parts = graphemes(compact);
  return parts.every(isEmoji) ? parts.length : 0;
}

/** ¿Se muestra en tamaño gigante? (1 a 3 emojis, sin nada más) */
export function isJumbo(text: string): boolean {
  const n = emojiOnlyCount(text);
  return n > 0 && n <= MAX_JUMBO;
}

/** Texto con cada emoji envuelto para mostrarlo al doble de tamaño. */
export function withBigEmoji(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let buffer = '';
  graphemes(text).forEach((g, i) => {
    if (isEmoji(g)) {
      if (buffer) { out.push(buffer); buffer = ''; }
      out.push(<span key={i} className="emo">{g}</span>);
    } else {
      buffer += g;
    }
  });
  if (buffer) out.push(buffer);
  return out;
}
