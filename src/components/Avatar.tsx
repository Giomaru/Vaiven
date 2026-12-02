import { avatarUrl } from '../lib/supabase';
import type { DotState } from '../lib/presence';

// Colores de la marca para las iniciales; cada persona recibe siempre el mismo.
const COLORS = ['#ff6654', '#4b123f', '#c2457a', '#e8875c', '#7a3a6e', '#d0533f'];

function colorFor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
}

interface Props {
  name: string;
  seed: string;
  path?: string | null;
  size?: number;
  /** Punto verde (disponible), rojo (ocupado), amarillo (ausente) o plomo (desconectado). Sin punto si la persona oculta su estado. */
  status?: { state: DotState } | null;
}

const DOT_TITLE: Record<DotState, string> = { available: 'Disponible', busy: 'Ocupado', away: 'Ausente', offline: 'Desconectado' };

export default function Avatar(props: Props) {
  const size = props.size ?? 44;
  const url = avatarUrl(props.path);
  const initials = props.name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? '').join('') || '?';
  const avatar = (
    <span
      className="avatar" aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.4, background: url ? 'var(--surface-2)' : colorFor(props.seed) }}
    >
      {url ? <img src={url} alt="" loading="lazy" /> : initials}
    </span>
  );
  if (!props.status) return avatar;
  const dot = Math.max(10, Math.round(size * 0.26));
  return (
    <span className="avatar-wrap" style={{ width: size, height: size }}>
      {avatar}
      <span
        className={`status-dot ${props.status.state}`}
        style={{ width: dot, height: dot }}
        data-tip={DOT_TITLE[props.status.state]}
      />
    </span>
  );
}
