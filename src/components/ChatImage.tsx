import { useEffect, useState } from 'react';
import { ImageOff, X } from 'lucide-react';
import { signedUrl } from '../lib/chatImages';

/** Imagen de un mensaje. Reserva su espacio (ancho/alto) para que el chat no salte al cargar. */
export default function ChatImage(props: {
  path: string | null; localUrl?: string; width: number | null; height: number | null; onOpen: (url: string) => void;
}) {
  const [remote, setRemote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const url = props.localUrl ?? remote;

  useEffect(() => {
    if (props.localUrl || !props.path) return;
    let alive = true;
    signedUrl(props.path).then((u) => { if (!alive) return; if (u) setRemote(u); else setFailed(true); });
    return () => { alive = false; };
  }, [props.path, props.localUrl]);

  const ratio = props.width && props.height ? `${props.width} / ${props.height}` : '4 / 3';
  return (
    <button
      type="button" className="chat-image" style={{ aspectRatio: ratio }}
      onClick={() => url && props.onOpen(url)} aria-label="Ver imagen en grande" disabled={!url}
    >
      {url && !failed && <img src={url} alt="" onError={() => setFailed(true)} />}
      {!url && !failed && <span className="chat-image-loading" />}
      {failed && <span className="chat-image-failed"><ImageOff size={22} /> No se pudo cargar</span>}
    </button>
  );
}

/** Vista a pantalla completa. */
export function ImageViewer({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Imagen" onClick={onClose}>
      <button type="button" className="icon-btn viewer-close" aria-label="Cerrar" onClick={onClose}><X /></button>
      <img src={url} alt="" onClick={(e) => e.stopPropagation()} />
    </div>
  );
}
