import { usePeerStatus } from '../lib/presence';
import Avatar from './Avatar';

/** Avatar de otra persona con su punto de estado (verde en línea, rojo desconectada). */
export default function PeerAvatar(props: {
  id: string; name: string; path: string | null; size?: number;
  showPresence: boolean; lastSeenAt: string | null;
}) {
  const status = usePeerStatus(props.id, props.showPresence, props.lastSeenAt);
  return <Avatar name={props.name} seed={props.id} path={props.path} size={props.size} status={status} />;
}
