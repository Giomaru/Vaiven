// Imágenes del chat: se reducen y convierten a WebP en el navegador, se suben al bucket
// privado "chat" y se muestran con enlaces firmados que caducan.
import { supabase } from './supabase';
import { loadImage, shrinkOriginal } from './crop';

export const MAX_CHAT_INPUT = 15 * 1024 * 1024;
const SIGN_SECONDS = 60 * 60;

export interface PreparedImage { blob: Blob; width: number; height: number; url: string }

/** Lado mayor ≤ 1600 px, en WebP. Devuelve también una vista previa local. */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const source = URL.createObjectURL(file);
  try {
    const img = await loadImage(source);
    const blob = await shrinkOriginal(img, 1600);
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    return { blob, width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k), url: URL.createObjectURL(blob) };
  } finally {
    URL.revokeObjectURL(source);
  }
}

function extFor(type: string): string {
  return type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : 'png';
}

/** Sube la imagen a <conversación>/<yo>/<id> y devuelve la ruta. */
export async function uploadChatImage(room: string, me: string, blob: Blob): Promise<string> {
  const path = `${room}/${me}/${crypto.randomUUID()}.${extFor(blob.type)}`;
  const { error } = await supabase!.storage.from('chat').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
  if (error) throw error;
  return path;
}

/** Copia una imagen a otra conversación (para reenviarla). */
export async function copyChatImage(path: string, room: string, me: string): Promise<string> {
  const ext = path.split('.').pop() ?? 'webp';
  const target = `${room}/${me}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase!.storage.from('chat').copy(path, target);
  if (error) throw error;
  return target;
}

const cache = new Map<string, { url: string; until: number }>();
const pending = new Map<string, Promise<string | null>>();

/** Enlace firmado (se reutiliza mientras no esté por caducar). */
export function signedUrl(path: string): Promise<string | null> {
  const hit = cache.get(path);
  if (hit && hit.until > Date.now()) return Promise.resolve(hit.url);
  const inFlight = pending.get(path);
  if (inFlight) return inFlight;
  const p = supabase!.storage.from('chat').createSignedUrl(path, SIGN_SECONDS).then(({ data }) => {
    pending.delete(path);
    if (!data) return null;
    cache.set(path, { url: data.signedUrl, until: Date.now() + (SIGN_SECONDS - 120) * 1000 });
    return data.signedUrl;
  });
  pending.set(path, p);
  return p;
}
