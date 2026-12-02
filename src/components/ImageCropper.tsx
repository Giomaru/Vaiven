import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ImageUp, RotateCcw, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { CENTERED, MAX_ZOOM, clampCrop, scaleFor, type CropState } from '../lib/crop';

export interface AspectChoice { label: string; value: number }

interface Props {
  title: string;
  img: HTMLImageElement;
  /** Ancho ÷ alto del recorte: 1 para la foto, 3 para la portada. */
  aspect: number;
  /** Si se pasan, se puede elegir la proporción (p. ej. Original, Cuadrada, 4:3…). */
  aspectChoices?: AspectChoice[];
  round?: boolean;
  initial?: CropState;
  busy?: boolean;
  applyLabel?: string;
  onCancel: () => void;
  onApply: (crop: CropState, aspect: number) => void;
  onPickOther?: () => void;
  onRemove?: () => void;
}

/** Editor para encuadrar una imagen: arrastrar para mover, rueda/pellizco/barra para acercar. */
export default function ImageCropper(props: Props) {
  const { img } = props;
  const [aspect, setAspect] = useState(props.aspect);
  const stageRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ w: 320, h: 320 / aspect });
  const [crop, setCrop] = useState<CropState>(props.initial ?? CENTERED);
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;

  // El marco ocupa el espacio disponible sin pasar de 60 % del alto de la pantalla.
  useLayoutEffect(() => {
    const measure = () => {
      const avail = stageRef.current?.parentElement?.clientWidth ?? 320;
      const maxW = props.aspectChoices ? 560 : aspect > 1 ? 560 : 320;
      const maxH = Math.max(200, window.innerHeight * 0.55);
      const w = Math.min(avail, maxW, maxH * aspect);
      setFrame({ w, h: w / aspect });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [aspect, props.aspectChoices]);

  const set = (next: CropState) => setCrop(clampCrop(next, natW, natH, frame.w, frame.h));
  useEffect(() => { setCrop((c) => clampCrop(c, natW, natH, frame.w, frame.h)); }, [frame, natW, natH]);

  // Rueda del mouse para acercar (necesita un listener no pasivo para evitar el scroll).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setCrop((c) => clampCrop({ ...c, zoom: c.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08) }, natW, natH, frame.w, frame.h));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [frame, natW, natH]);

  function down(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: crop.zoom };
    }
    setDragging(true);
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      set({ ...crop, zoom: pinch.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.dist) });
      return;
    }
    set({ ...crop, x: crop.x + (e.clientX - prev.x) / frame.w, y: crop.y + (e.clientY - prev.y) / frame.h });
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) setDragging(false);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = 0.02;
    const moves: Record<string, Partial<CropState>> = {
      ArrowLeft: { x: crop.x - step }, ArrowRight: { x: crop.x + step },
      ArrowUp: { y: crop.y - step }, ArrowDown: { y: crop.y + step },
      '+': { zoom: crop.zoom * 1.1 }, '=': { zoom: crop.zoom * 1.1 }, '-': { zoom: crop.zoom / 1.1 },
    };
    if (e.key === 'Escape') { e.stopPropagation(); props.onCancel(); return; }
    if (moves[e.key]) { e.preventDefault(); set({ ...crop, ...moves[e.key] }); }
  }

  const s = scaleFor(natW, natH, frame.w, frame.h, crop.zoom);
  const imgStyle = {
    width: natW * s,
    height: natH * s,
    transform: `translate(calc(-50% + ${crop.x * frame.w}px), calc(-50% + ${crop.y * frame.h}px))`,
  };

  return (
    <div className="cropper-back" onKeyDown={onKey}>
      <div className="cropper" role="dialog" aria-modal="true" aria-labelledby="crop-title">
        <header>
          <h2 id="crop-title">{props.title}</h2>
          <button type="button" className="icon-btn" aria-label="Cancelar" onClick={props.onCancel}><X /></button>
        </header>
        <p className="cropper-help">Arrastra para acomodar · Usa la rueda, pellizca o la barra para acercar</p>
        {props.aspectChoices && (
          <div className="aspect-row" role="radiogroup" aria-label="Forma del recorte">
            {props.aspectChoices.map((c) => (
              <button
                key={c.label} type="button" role="radio" aria-checked={Math.abs(c.value - aspect) < 0.001}
                className={`chip ${Math.abs(c.value - aspect) < 0.001 ? 'on' : ''}`}
                onClick={() => { setAspect(c.value); setCrop(CENTERED); }}
              >{c.label}</button>
            ))}
          </div>
        )}
        <div className="cropper-area">
          <div
            ref={stageRef} tabIndex={0}
            className={`crop-stage ${props.round ? 'round' : ''} ${dragging ? 'dragging' : ''}`}
            style={{ width: frame.w, height: frame.h }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            aria-label="Área de recorte: arrastra o usa las flechas para mover, + y - para acercar"
          >
            <img src={img.src} alt="" draggable={false} style={imgStyle} />
            <div className="crop-mask" aria-hidden="true" />
            <div className="crop-grid" aria-hidden="true" />
          </div>
        </div>
        <div className="zoom-row">
          <button type="button" className="icon-btn" aria-label="Alejar" onClick={() => set({ ...crop, zoom: crop.zoom / 1.15 })}><ZoomOut size={20} /></button>
          <input
            type="range" min={1} max={MAX_ZOOM} step={0.01} value={crop.zoom} aria-label="Acercar"
            onChange={(e) => set({ ...crop, zoom: Number(e.target.value) })}
          />
          <button type="button" className="icon-btn" aria-label="Acercar" onClick={() => set({ ...crop, zoom: crop.zoom * 1.15 })}><ZoomIn size={20} /></button>
          <button type="button" className="icon-btn" aria-label="Centrar" title="Centrar" onClick={() => set(CENTERED)}><RotateCcw size={18} /></button>
        </div>
        <div className="cropper-actions">
          {props.onPickOther && (
            <button type="button" className="btn btn-ghost" disabled={props.busy} onClick={props.onPickOther}><ImageUp size={18} /> Otra imagen</button>
          )}
          {props.onRemove && (
            <button type="button" className="btn btn-ghost danger" disabled={props.busy} onClick={props.onRemove}><Trash2 size={18} /> Quitar</button>
          )}
          <button type="button" className="btn btn-primary" disabled={props.busy} onClick={() => props.onApply(crop, aspect)}>
            {props.busy ? 'Guardando…' : props.applyLabel ?? 'Aplicar'}
          </button>
        </div>
      </div>
    </div>
  );
}
