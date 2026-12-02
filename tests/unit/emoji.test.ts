import { describe, expect, it } from 'vitest';
import { emojiOnlyCount, isJumbo } from '../../src/lib/emoji';

describe('emojis grandes', () => {
  it('reconoce mensajes de solo emojis, incluidos los compuestos', () => {
    expect(emojiOnlyCount('😂')).toBe(1);
    expect(emojiOnlyCount('❤️ 🔥')).toBe(2);
    expect(emojiOnlyCount('👨‍👩‍👧')).toBe(1); // familia: un solo emoji
    expect(emojiOnlyCount('👍🏽')).toBe(1); // con tono de piel
    expect(emojiOnlyCount('🇵🇪')).toBe(1); // bandera
  });

  it('no cuenta mensajes con texto', () => {
    expect(emojiOnlyCount('hola 😂')).toBe(0);
    expect(emojiOnlyCount('')).toBe(0);
    expect(emojiOnlyCount('123')).toBe(0);
  });

  it('gigantes solo de 1 a 3 emojis', () => {
    expect(isJumbo('😂😂😂')).toBe(true);
    expect(isJumbo('😂😂😂😂')).toBe(false);
    expect(isJumbo('ok 👍')).toBe(false);
  });
});
