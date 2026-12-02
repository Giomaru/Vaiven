const timeFmt = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
const shortFmt = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit' });

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function timeOf(iso: string): string {
  return timeFmt.format(new Date(iso));
}

/** Hora si es de hoy, "Ayer" o fecha corta. Para la lista de chats. */
export function listTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (sameDay(d, now)) return timeFmt.format(d);
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return 'Ayer';
  return shortFmt.format(d);
}

/** Separador de día dentro de la conversación. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return 'Hoy';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return 'Ayer';
  const label = dayFmt.format(d);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

const monthYearFmt = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' });
const dayMonthFmt = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short' });

/** "Últ. vez hoy a las 10:24", "ayer a las…", "el 3 dic." Para personas desconectadas. */
export function lastSeenLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'Desconectado';
  const d = new Date(iso);
  if (now.getTime() - d.getTime() < 60_000) return 'Últ. vez hace un momento';
  if (sameDay(d, now)) return `Últ. vez hoy a las ${timeFmt.format(d)}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return `Últ. vez ayer a las ${timeFmt.format(d)}`;
  return `Últ. vez el ${dayMonthFmt.format(d)}`;
}

/** "En Vaivén desde diciembre de 2026". */
export function memberSince(iso: string): string {
  return `En Vaivén desde ${monthYearFmt.format(new Date(iso))}`;
}
