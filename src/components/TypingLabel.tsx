import { usePeerStatus } from '../lib/presence';

/** "escribiendo…" con el color del estado de la persona (verde, rojo o amarillo). */
export default function TypingLabel(props: { id: string; showPresence: boolean; lastSeenAt: string | null; className?: string }) {
  const status = usePeerStatus(props.id, props.showPresence, props.lastSeenAt);
  const state = status && status.state !== 'offline' ? status.state : 'available';
  return (
    <span className={`typing-label st-${state} ${props.className ?? ''}`}>
      escribiendo<i className="typing-dots" aria-hidden="true"><b /><b /><b /></i>
    </span>
  );
}
