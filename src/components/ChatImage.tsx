import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';
import { signedUrl } from '../lib/chatImages';

function useImageUrl(path: string | null, localUrl?: string) {
  const [remote, setRemote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (localUrl || !path) return;
    let alive = true;
    signedUrl(path).then((u) => { if (!alive) return; if (u) setRemote(u); else setFailed(true); });
    return () => { alive = false; };
  }, [path, localUrl]);
  return { url: localUrl ?? remote, failed, setFailed };
}

/** Imagen de un mensaje. Reserva su espacio (ancho/alto) para que el chat no salte al cargar. */
export default function ChatImage(props: {
  path: string | null; localUrl?: string; width: number | null; height: number | null;
  onOpen: () => void; square?: boolean; more?: number;
}) {
  const { url, failed, setFailed } = useImageUrl(props.path, props.localUrl);
  const ratio = props.square ? '1 / 1' : props.width && props.height ? `${props.width} / ${props.height}` : '4 / 3';
  return (
    <button
      type="button" className={`chat-image ${props.square ? 'square' : ''}`} style={{ aspectRatio: ratio }}
      onClick={() => url && props.onOpen()} aria-label="Ver imagen en grande" disabled={!url}
    >
      {url && !failed && <img src={url} alt="" onError={() => setFailed(true)} />}
      {!url && !failed && <span className="chat-image-loading" />}
      {failed && <span className="chat-image-failed"><ImageOff size={22} /> No se pudo cargar</span>}
      {props.more ? <span className="chat-image-more">+{props.more}</span> : null}
    </button>
  );
}

export interface ViewerItem { path: string | null; localUrl?: string }

/** Vista a pantalla completa; con varias imágenes se pasa de una a otra (flechas o teclado). */
export function ImageViewer({ items, start, onClose }: { items: ViewerItem[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const item = items[index];
  const { url, failed } = useImageUrl(item.path, item.localUrl);
  const many = items.length > 1;
  const go = (d: number) => setIndex((i) => (i + d + items.length) % items.length);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (many && e.key === 'ArrowRight') go(1);
      if (many && e.key === 'ArrowLeft') go(-1);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Imagen" onClick={onClose}>
      <button type="button" className="icon-btn viewer-close" aria-label="Cerrar" onClick={onClose}><X /></button>
      {many && <span className="viewer-count">{index + 1} / {items.length}</span>}
      {many && <button type="button" className="icon-btn viewer-nav prev" aria-label="Anterior" onClick={(e) => { e.stopPropagation(); go(-1); }}><ChevronLeft size={28} /></button>}
      {url && !failed ? <img src={url} alt="" onClick={(e) => e.stopPropagation()} /> : <span className="viewer-wait">{failed ? 'No se pudo cargar' : 'Cargando…'}</span>}
      {many && <button type="button" className="icon-btn viewer-nav next" aria-label="Siguiente" onClick={(e) => { e.stopPropagation(); go(1); }}><ChevronRight size={28} /></button>}
    </div>
  );
}
