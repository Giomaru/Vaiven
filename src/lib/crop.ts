// Cálculos del recorte de imágenes (foto de perfil y portada) y conversión a WebP.

/** Posición del recorte: zoom (1 = la imagen justo cubre el marco) y desplazamiento
 * del centro como fracción del ancho/alto del marco, para que valga en cualquier tamaño. */
export interface CropState { zoom: number; x: number; y: number }

export const CENTERED: CropState = { zoom: 1, x: 0, y: 0 };
export const MAX_ZOOM = 4;

/** Escala a la que se dibuja la imagen dentro de un marco de W×H. */
export function scaleFor(natW: number, natH: number, frameW: number, frameH: number, zoom: number): number {
  return Math.max(frameW / natW, frameH / natH) * zoom;
}

/** Mantiene la imagen cubriendo todo el marco (sin bordes vacíos). */
export function clampCrop(c: CropState, natW: number, natH: number, frameW: number, frameH: number): CropState {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, c.zoom));
  const s = scaleFor(natW, natH, frameW, frameH, zoom);
  const maxX = Math.max(0, (natW * s - frameW) / 2) / frameW;
  const maxY = Math.max(0, (natH * s - frameH) / 2) / frameH;
  return { zoom, x: Math.min(maxX, Math.max(-maxX, c.x)), y: Math.min(maxY, Math.max(-maxY, c.y)) };
}

/** Rectángulo de la imagen original que queda dentro del marco. */
export function sourceRect(c: CropState, natW: number, natH: number, frameW: number, frameH: number) {
  const s = scaleFor(natW, natH, frameW, frameH, c.zoom);
  const left = frameW / 2 + c.x * frameW - (natW * s) / 2;
  const top = frameH / 2 + c.y * frameH - (natH * s) / 2;
  return { sx: -left / s + 0, sy: -top / s + 0, sw: frameW / s, sh: frameH / s };
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('IMAGE_UNREADABLE'));
    img.src = src;
  });
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (!b) return reject(new Error('IMAGE_UNREADABLE'));
      resolve(b);
    }, 'image/webp', quality);
  });
}

/** Recorta y exporta en WebP al tamaño final (si el navegador no sabe WebP, sale PNG/JPEG). */
export async function renderCrop(img: HTMLImageElement, c: CropState, outW: number, outH: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  // El marco "lógico" tiene la proporción de la salida; el recorte guardado es relativo.
  const r = sourceRect(c, img.naturalWidth, img.naturalHeight, outW, outH);
  ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, outW, outH);
  return toBlob(canvas, 0.86);
}

/** Copia del original reducida (lado mayor ≤ 2000 px) en WebP, para volver a recortar luego. */
export async function shrinkOriginal(img: HTMLImageElement, maxSide = 2000): Promise<Blob> {
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * k);
  canvas.height = Math.round(img.naturalHeight * k);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return toBlob(canvas, 0.9);
}

/** Recorte para el chat: conserva la proporción elegida y limita el lado mayor (WebP). */
export async function renderChatCrop(img: HTMLImageElement, c: CropState, aspect: number, maxSide = 1600) {
  const fw = 1000;
  const fh = fw / aspect;
  const r = sourceRect(c, img.naturalWidth, img.naturalHeight, fw, fh);
  const k = Math.min(1, maxSide / Math.max(r.sw, r.sh));
  const width = Math.max(1, Math.round(r.sw * k));
  const height = Math.max(1, Math.round(r.sh * k));
  const blob = await renderCrop(img, c, width, height);
  return { blob, width, height, url: URL.createObjectURL(blob) };
}
