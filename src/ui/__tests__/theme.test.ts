import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { palettes, resolvePalette } from '../theme';

describe('resolvePalette — Theme Resolution Logic', () => {
  it('resolves explicit light theme regardless of system scheme', () => {
    assert.deepEqual(resolvePalette('light', 'dark'), palettes.light);
    assert.deepEqual(resolvePalette('light', 'light'), palettes.light);
    assert.deepEqual(resolvePalette('light', null), palettes.light);
  });

  it('resolves explicit dark theme regardless of system scheme', () => {
    assert.deepEqual(resolvePalette('dark', 'light'), palettes.dark);
    assert.deepEqual(resolvePalette('dark', 'dark'), palettes.dark);
    assert.deepEqual(resolvePalette('dark', null), palettes.dark);
  });

  it('resolves explicit oled theme with pure black background', () => {
    const palette = resolvePalette('oled', 'light');
    assert.deepEqual(palette, palettes.oled);
    assert.equal(palette.bg, '#000000');
    assert.equal(palette.scheme, 'oled');
  });

  it('resolves system theme matching light system scheme', () => {
    assert.deepEqual(resolvePalette('system', 'light'), palettes.light);
  });

  it('resolves system theme matching dark/unspecified/null system scheme', () => {
    assert.deepEqual(resolvePalette('system', 'dark'), palettes.dark);
    assert.deepEqual(resolvePalette('system', 'unspecified'), palettes.dark);
    assert.deepEqual(resolvePalette('system', null), palettes.dark);
    assert.deepEqual(resolvePalette('system', undefined), palettes.dark);
  });
});

/** WCAG 2.x contrast ratio of two #RRGGBB colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl);
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('palette contrast (WCAG AA, 4.5:1 for text)', () => {
  for (const palette of Object.values(palettes)) {
    it(`${palette.scheme}: every text tone reads on every background`, () => {
      for (const fg of ['text', 'textMuted', 'textFaint'] as const) {
        for (const bg of ['bg', 'surface', 'surfaceAlt'] as const) {
          const ratio = contrast(palette[fg], palette[bg]);
          assert.ok(ratio >= 4.5, `${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
        }
      }
    });

    it(`${palette.scheme}: text on the accent and danger fills reads`, () => {
      assert.ok(contrast(palette.onAccent, palette.accent) >= 4.5, 'onAccent on accent');
      assert.ok(contrast(palette.onDanger, palette.danger) >= 4.5, 'onDanger on danger');
      assert.ok(contrast(palette.accent, palette.bg) >= 4.5, 'accent as text on bg');
    });
  }

  it('every scheme defines the same tokens, so no screen has to branch on the scheme', () => {
    const keys = Object.keys(palettes.dark).sort();
    assert.deepEqual(Object.keys(palettes.light).sort(), keys);
    assert.deepEqual(Object.keys(palettes.oled).sort(), keys);
  });
});
