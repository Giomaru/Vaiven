// Notificaciones y sonidos: preferencias guardadas en este navegador.
// Los sonidos se generan con Web Audio (sin archivos que descargar).
import { useEffect, useState } from 'react';

export type SoundId = 'campanita' | 'gota' | 'burbuja' | 'pop' | 'marimba' | 'ninguno';

export const SOUNDS: { id: SoundId; label: string; emoji: string }[] = [
  { id: 'campanita', label: 'Campanita', emoji: '🔔' },
  { id: 'gota', label: 'Gota', emoji: '💧' },
  { id: 'burbuja', label: 'Burbuja', emoji: '🫧' },
  { id: 'pop', label: 'Pop', emoji: '🎈' },
  { id: 'marimba', label: 'Marimba', emoji: '🎶' },
  { id: 'ninguno', label: 'Sin sonido', emoji: '🔇' },
];

export interface NotifySettings {
  /** Avisos del navegador cuando llega un mensaje y no estás mirando ese chat. */
  alerts: boolean;
  sound: SoundId;
  volume: number;
}

const KEY = 'vaiven-notificaciones';
const DEFAULTS: NotifySettings = { alerts: false, sound: 'campanita', volume: 0.6 };

export function loadSettings(): NotifySettings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; }
}

const listeners = new Set<(s: NotifySettings) => void>();
export function saveSettings(s: NotifySettings) {
  localStorage.setItem(KEY, JSON.stringify(s));
  listeners.forEach((l) => l(s));
}

export function useNotifySettings(): [NotifySettings, (s: NotifySettings) => void] {
  const [settings, setSettings] = useState(loadSettings);
  useEffect(() => { listeners.add(setSettings); return () => { listeners.delete(setSettings); }; }, []);
  return [settings, saveSettings];
}

export function browserSupportsAlerts(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/** Pide permiso al navegador. Devuelve true si quedó permitido. */
export async function askPermission(): Promise<boolean> {
  if (!browserSupportsAlerts()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

export function showAlert(title: string, body: string, icon: string | null, onClick: () => void) {
  if (!browserSupportsAlerts() || Notification.permission !== 'granted') return;
  const n = new Notification(title, { body, icon: icon ?? '/brand/icono-app.png', tag: `vaiven-${title}` });
  n.onclick = () => { window.focus(); onClick(); n.close(); };
}

// ---------------------------------------------------------------------------
// Sonidos
// ---------------------------------------------------------------------------
let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone(a: AudioContext, freq: number, start: number, dur: number, vol: number, type: OscillatorType = 'sine', slideTo?: number) {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, a.currentTime + start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + start + dur);
  gain.gain.setValueAtTime(0.0001, a.currentTime + start);
  gain.gain.exponentialRampToValueAtTime(vol, a.currentTime + start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + start + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(a.currentTime + start);
  osc.stop(a.currentTime + start + dur + 0.02);
}

export function playSound(id: SoundId, volume = 0.6) {
  if (id === 'ninguno' || volume <= 0) return;
  const a = audio();
  if (!a) return;
  const v = 0.35 * volume;
  switch (id) {
    case 'campanita':
      tone(a, 1318, 0, 0.6, v); tone(a, 2637, 0, 0.35, v * 0.35);
      tone(a, 1760, 0.12, 0.7, v * 0.8); break;
    case 'gota':
      tone(a, 1400, 0, 0.18, v, 'sine', 500); break;
    case 'burbuja':
      tone(a, 400, 0, 0.12, v, 'sine', 900); tone(a, 600, 0.1, 0.14, v * 0.8, 'sine', 1300); break;
    case 'pop':
      tone(a, 880, 0, 0.08, v, 'triangle', 220); break;
    case 'marimba':
      tone(a, 784, 0, 0.3, v, 'triangle'); tone(a, 988, 0.11, 0.3, v, 'triangle'); tone(a, 1175, 0.22, 0.45, v, 'triangle'); break;
  }
}
