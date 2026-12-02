import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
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

const MAX_VIEW_ZOOM = 5;

export interface ViewerItem { path: string | null; localUrl?: string }

/** Vista a pantalla completa: la imagen se ve entera; se puede acercar (rueda, +/−, doble
 * clic o pellizco), arrastrar cuando está acercada y pasar de una a otra con las flechas. */
export function ImageViewer({ items, start, onClose }: { items: ViewerItem[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const moved = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const item = items[index];
  const { url, failed } = useImageUrl(item.path, item.localUrl);
  const many = items.length > 1;

  const reset = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const go = (d: number) => { setIndex((i) => (i + d + items.length) % items.length); reset(); };
  const zoomTo = (z: number) => {
    const next = Math.min(MAX_VIEW_ZOOM, Math.max(1, z));
    setZoom(next);
    if (next === 1) setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (many && e.key === 'ArrowRight') go(1);
      if (many && e.key === 'ArrowLeft') go(-1);
      if (e.key === '+' || e.key === '=') zoomTo(zoom * 1.25);
      if (e.key === '-') zoomTo(zoom / 1.25);
    };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  });

  // Rueda del mouse para acercar o alejar (listener no pasivo para que la página no se mueva).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => {
        const next = Math.min(MAX_VIEW_ZOOM, Math.max(1, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
        if (next === 1) setPan({ x: 0, y: 0 });
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  function down(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
    setDragging(true);
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      zoomTo(pinch.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.dist));
      moved.current = true;
      return;
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved.current = true;
    if (zoom > 1) setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) setDragging(false);
  }

  // Un clic en el fondo (sin arrastrar y sin zoom) cierra el visor.
  function clickBackground(e: MouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget && !moved.current && zoom === 1) onClose();
  }

  const stop = (e: MouseEvent) => e.stopPropagation();
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Imagen">
      <button type="button" className="icon-btn viewer-close" aria-label="Cerrar" onClick={onClose}><X /></button>
      {many && <span className="viewer-count">{index + 1} / {items.length}</span>}
      <div
        ref={stageRef} className={`viewer-stage ${zoom > 1 ? 'zoomed' : ''} ${dragging ? 'dragging' : ''}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onClick={clickBackground}
        onDoubleClick={() => (zoom > 1 ? reset() : zoomTo(2.5))}
      >
        {url && !failed ? (
          <img
            src={url} alt="" draggable={false}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          />
        ) : <span className="viewer-wait">{failed ? 'No se pudo cargar' : 'Cargando…'}</span>}
      </div>
      {many && <button type="button" className="icon-btn viewer-nav prev" aria-label="Anterior" onClick={(e) => { stop(e); go(-1); }}><ChevronLeft size={28} /></button>}
      {many && <button type="button" className="icon-btn viewer-nav next" aria-label="Siguiente" onClick={(e) => { stop(e); go(1); }}><ChevronRight size={28} /></button>}
      <div className="viewer-zoom" onClick={stop}>
        <button type="button" className="icon-btn" aria-label="Alejar" disabled={zoom <= 1} onClick={() => zoomTo(zoom / 1.5)}><ZoomOut size={20} /></button>
        <span>{Math.round(zoom * 100)} %</span>
        <button type="button" className="icon-btn" aria-label="Acercar" disabled={zoom >= MAX_VIEW_ZOOM} onClick={() => zoomTo(zoom * 1.5)}><ZoomIn size={20} /></button>
        {zoom > 1 && <button type="button" className="icon-btn" aria-label="Ver completa" title="Ver completa" onClick={reset}><Maximize2 size={18} /></button>}
      </div>
    </div>
  );
}
