import { describe, expect, it } from 'vitest';
import { CENTERED, clampCrop, sourceRect } from '../../src/lib/crop';
import { lastSeenLabel } from '../../src/lib/format';
import { HOBBIES, MUSIC_GENRES, choicesFor } from '../../src/lib/catalog';

describe('recorte de imágenes', () => {
  // Foto horizontal 2000×1000 en un marco cuadrado de 500×500.
  it('centrado y sin zoom toma el cuadrado central', () => {
    const r = sourceRect(CENTERED, 2000, 1000, 500, 500);
    expect(r).toEqual({ sx: 500, sy: 0, sw: 1000, sh: 1000 });
  });

  it('con zoom ×2 toma la mitad, siempre centrada', () => {
    const r = sourceRect({ zoom: 2, x: 0, y: 0 }, 2000, 1000, 500, 500);
    expect(r).toEqual({ sx: 750, sy: 250, sw: 500, sh: 500 });
  });

  it('no deja mover la imagen más allá de sus bordes', () => {
    const c = clampCrop({ zoom: 1, x: 5, y: 5 }, 2000, 1000, 500, 500);
    expect(c.y).toBe(0); // a lo alto ya cubre justo el marco
    expect(sourceRect(c, 2000, 1000, 500, 500).sx).toBeCloseTo(0); // llega al borde izquierdo y no más
  });

  it('el zoom va de 1 a 4', () => {
    expect(clampCrop({ zoom: 0.2, x: 0, y: 0 }, 800, 800, 300, 300).zoom).toBe(1);
    expect(clampCrop({ zoom: 9, x: 0, y: 0 }, 800, 800, 300, 300).zoom).toBe(4);
  });

  it('el mismo recorte vale en pantalla y en el archivo final', () => {
    const c = { zoom: 1.7, x: 0.12, y: -0.08 };
    const screen = sourceRect(c, 3000, 2000, 300, 300);
    const file = sourceRect(c, 3000, 2000, 512, 512);
    expect(file.sx).toBeCloseTo(screen.sx);
    expect(file.sw).toBeCloseTo(screen.sw);
  });
});

describe('última vez', () => {
  const now = new Date('2026-12-02T15:00:00-05:00');
  it('describe hace un momento, hoy y ayer', () => {
    expect(lastSeenLabel(new Date(now.getTime() - 20_000).toISOString(), now)).toBe('Últ. vez hace un momento');
    expect(lastSeenLabel('2026-12-02T10:24:00-05:00', now)).toMatch(/^Últ\. vez hoy a las 10:24/);
    expect(lastSeenLabel('2026-12-01T22:05:00-05:00', now)).toMatch(/^Últ\. vez ayer a las/);
    expect(lastSeenLabel(null, now)).toBe('Desconectado');
  });
});

describe('opciones del perfil', () => {
  it('no hay claves repetidas y se ignoran las desconocidas', () => {
    const keys = [...HOBBIES, ...MUSIC_GENRES].map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(choicesFor(['cine', 'inventado'], HOBBIES).map((c) => c.label)).toEqual(['Cine']);
  });
});
