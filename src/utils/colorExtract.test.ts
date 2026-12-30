import { describe, expect, it } from 'vitest';
import { extractPaletteFromPixels } from './colorExtract';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function makeImage(
  width: number,
  height: number,
  painter: (x: number, y: number) => [number, number, number],
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = painter(x, y);
      const i = (y * width + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = 255;
    }
  }
  return buf;
}

describe('extractPaletteFromPixels', () => {
  it('picks dominant album color instead of a tiny high-saturation outlier pixel', () => {
    // 99% deep blue cover with a 2x2 neon red sticker in the corner
    const buf = makeImage(32, 32, (x, y) => {
      if (x < 2 && y < 2) return [255, 0, 20];
      return [24, 92, 198];
    });
    const pal = extractPaletteFromPixels(buf, 32, 32);
    expect(pal).not.toBeNull();
    const [r, , b] = hexToRgb(pal!.accentHex);
    expect(b).toBeGreaterThan(r + 60);
  });

  it('returns neutral silver/slate for monochrome black-and-white covers', () => {
    const buf = makeImage(32, 32, (x, y) => {
      // Mostly grayscale with 3 stray chroma noise pixels
      if (x === 0 && y < 3) return [40, 220, 40];
      const v = ((x + y) % 2 === 0 ? 220 : 30);
      return [v, v, v];
    });
    const pal = extractPaletteFromPixels(buf, 32, 32);
    expect(pal).not.toBeNull();
    const [r, g, b] = hexToRgb(pal!.accentHex);
    expect(Math.abs(r - g)).toBeLessThan(25);
    expect(Math.abs(g - b)).toBeLessThan(35);
  });

  it('extracts both primary and contrasting secondary colors from two-tone covers', () => {
    // Left 65% warm amber, right 35% teal
    const buf = makeImage(32, 32, (x) => (x < 21 ? [225, 130, 30] : [20, 170, 165]));
    const pal = extractPaletteFromPixels(buf, 32, 32);
    expect(pal).not.toBeNull();
    const [pr, , pb] = hexToRgb(pal!.accentHex);
    const [sr, sg, sb] = hexToRgb(pal!.secondaryHex);
    expect(pr).toBeGreaterThan(pb + 50); // warm amber primary
    expect(Math.max(sg, sb)).toBeGreaterThan(sr + 40); // cool teal secondary
  });
});
