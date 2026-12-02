// Opciones que se pueden elegir en el perfil. Las claves deben coincidir con la
// lista que valida la base de datos (migración 20261203000003).
export interface Choice { key: string; label: string; emoji: string }

export const HOBBIES: Choice[] = [
  { key: 'videojuegos', label: 'Videojuegos', emoji: '🎮' },
  { key: 'lectura', label: 'Lectura', emoji: '📚' },
  { key: 'cine', label: 'Cine', emoji: '🎬' },
  { key: 'series', label: 'Series', emoji: '📺' },
  { key: 'anime', label: 'Anime', emoji: '🍥' },
  { key: 'futbol', label: 'Fútbol', emoji: '⚽' },
  { key: 'gimnasio', label: 'Gimnasio', emoji: '🏋️' },
  { key: 'correr', label: 'Correr', emoji: '🏃' },
  { key: 'viajes', label: 'Viajes', emoji: '✈️' },
  { key: 'cocina', label: 'Cocina', emoji: '🍳' },
  { key: 'fotografia', label: 'Fotografía', emoji: '📷' },
  { key: 'dibujo', label: 'Dibujo', emoji: '🎨' },
  { key: 'programacion', label: 'Programación', emoji: '💻' },
  { key: 'baile', label: 'Baile', emoji: '💃' },
  { key: 'mascotas', label: 'Mascotas', emoji: '🐶' },
  { key: 'naturaleza', label: 'Naturaleza', emoji: '🌿' },
  { key: 'juegos_mesa', label: 'Juegos de mesa', emoji: '🎲' },
  { key: 'escribir', label: 'Escribir', emoji: '✍️' },
  { key: 'cantar', label: 'Cantar', emoji: '🎤' },
  { key: 'tocar_instrumento', label: 'Tocar un instrumento', emoji: '🎸' },
];

export const MUSIC_GENRES: Choice[] = [
  { key: 'pop', label: 'Pop', emoji: '🎧' },
  { key: 'rock', label: 'Rock', emoji: '🤘' },
  { key: 'rock_espanol', label: 'Rock en español', emoji: '🎸' },
  { key: 'reggaeton', label: 'Reguetón', emoji: '🔥' },
  { key: 'salsa', label: 'Salsa', emoji: '💃' },
  { key: 'cumbia', label: 'Cumbia', emoji: '🪇' },
  { key: 'bachata', label: 'Bachata', emoji: '🌹' },
  { key: 'merengue', label: 'Merengue', emoji: '🎺' },
  { key: 'criolla', label: 'Música criolla', emoji: '🪕' },
  { key: 'andina', label: 'Andina', emoji: '🏔️' },
  { key: 'baladas', label: 'Baladas', emoji: '💌' },
  { key: 'electronica', label: 'Electrónica', emoji: '🎛️' },
  { key: 'hiphop', label: 'Hip hop / Rap', emoji: '🎙️' },
  { key: 'trap', label: 'Trap', emoji: '💎' },
  { key: 'rnb', label: 'R&B', emoji: '🎶' },
  { key: 'kpop', label: 'K-pop', emoji: '🫰' },
  { key: 'indie', label: 'Indie', emoji: '🌙' },
  { key: 'metal', label: 'Metal', emoji: '⚡' },
  { key: 'jazz', label: 'Jazz', emoji: '🎷' },
  { key: 'clasica', label: 'Clásica', emoji: '🎻' },
];

export const MAX_CHOICES = 8;

const byKey = new Map([...HOBBIES, ...MUSIC_GENRES].map((c) => [c.key, c]));

/** Convierte claves guardadas en opciones para mostrar (ignora las desconocidas). */
export function choicesFor(keys: string[] | null | undefined, list: Choice[]): Choice[] {
  const allowed = new Set(list.map((c) => c.key));
  return (keys ?? []).filter((k) => allowed.has(k)).map((k) => byKey.get(k)!);
}
