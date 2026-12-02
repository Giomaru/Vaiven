import { Check } from 'lucide-react';
import { AVAILABILITY_LABEL, dotFor, useMyAvailability, type Availability } from '../lib/presence';
import type { Profile } from '../lib/types';
import Avatar from './Avatar';

/** Mi foto en la barra lateral, con el punto de mi estado. */
export function MyAvatar({ profile }: { profile: Profile }) {
  const { mine } = useMyAvailability();
  const status = profile.show_presence ? { state: dotFor(mine) } : null;
  return <Avatar name={profile.display_name} seed={profile.id} path={profile.avatar_path} size={36} status={status} />;
}

/** Opciones del menú para elegir Disponible u Ocupado. */
export function StatusChoices({ disabled, onPicked }: { disabled: boolean; onPicked: () => void }) {
  const { mine, setMine } = useMyAvailability();
  const options: { value: Availability; dot: string; hint: string }[] = [
    { value: 'disponible', dot: 'available', hint: 'Punto verde' },
    { value: 'ocupado', dot: 'busy', hint: 'Punto rojo' },
    { value: 'ausente', dot: 'away', hint: 'Punto amarillo' },
  ];
  return (
    <div className="status-choices" role="group" aria-label="Mi estado">
      <span className="menu-label">Mi estado</span>
      {options.map((o) => (
        <button
          key={o.value} role="menuitemradio" aria-checked={mine === o.value} disabled={disabled}
          onClick={() => { setMine(o.value); onPicked(); }} title={o.hint}
        >
          <i className={`dot ${o.dot}`} aria-hidden="true" /> {AVAILABILITY_LABEL[o.value]}
          {mine === o.value && <Check size={16} className="check" />}
        </button>
      ))}
      {disabled && <small>Activa “Mostrar cuando estoy en línea” en tu perfil para que se vea.</small>}
    </div>
  );
}
