/**
 * Extracts dominant, visually balanced primary and secondary hex colors from
 * album artwork using quantized color clustering + HSL legibility normalization.
 */

export interface ExtractedPalette {
  accentHex: string;
  secondaryHex: string;
  backdropGradient: [string, string, string];
}

const paletteCache = new Map<string, ExtractedPalette>();
const MAX_CACHE = 200;

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = l - c / 2;
  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hn < 60) [rn, gn, bn] = [c, x, 0];
  else if (hn < 120) [rn, gn, bn] = [x, c, 0];
  else if (hn < 180) [rn, gn, bn] = [0, c, x];
  else if (hn < 240) [rn, gn, bn] = [0, x, c];
  else if (hn < 300) [rn, gn, bn] = [x, 0, c];
  else [rn, gn, bn] = [c, 0, x];
  return [(rn + m) * 255, (gn + m) * 255, (bn + m) * 255];
}

function hslToHex(h: number, s: number, l: number): string {
  const [r, g, b] = hslToRgb(h, s, l);
  return rgbToHex(r, g, b);
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function darkenHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) * factor;
  const g = parseInt(clean.slice(2, 4), 16) * factor;
  const b = parseInt(clean.slice(4, 6), 16) * factor;
  return rgbToHex(r, g, b);
}

/** Normalize a dominant hue so it stays true to the cover while remaining crisp on dark glass. */
function polishForDarkUi(h: number, s: number, l: number): string {
  // Yellows/greens appear perceptually brighter than blues/purples at the same HSL lightness
  const isWarmBright = h >= 42 && h <= 165;
  const isDeepBluePurple = h >= 210 && h <= 285;
  const minL = isDeepBluePurple ? 0.58 : isWarmBright ? 0.5 : 0.54;
  const maxL = isWarmBright ? 0.68 : 0.74;
  const targetL = Math.max(minL, Math.min(maxL, l < 0.45 ? minL + (l / 0.45) * 0.08 : l));
  const targetS = Math.max(0.32, Math.min(0.84, s));
  return hslToHex(h, targetS, targetL);
}

export function deterministicPalette(seedText: string): ExtractedPalette {
  let hash = 0;
  for (let i = 0; i < seedText.length; i++) {
    hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  const palettes: Array<[string, string]> = [
    ['#38bdf8', '#818cf8'],
    ['#f59e0b', '#fb7185'],
    ['#34d399', '#22d3ee'],
    ['#fb923c', '#f43f5e'],
    ['#a78bfa', '#38bdf8'],
    ['#facc15', '#f97316'],
    ['#60a5fa', '#f59e0b'],
  ];
  const [accentHex, secondaryHex] = palettes[hash % palettes.length];
  return {
    accentHex,
    secondaryHex,
    backdropGradient: [darkenHex(accentHex, 0.16), darkenHex(secondaryHex, 0.12), '#07090e'],
  };
}

interface ColorCluster {
  rSum: number;
  gSum: number;
  bSum: number;
  weight: number;
  count: number;
}

/**
 * Pure pixel-buffer palette extractor:
 * - Quantizes pixels into 4-bit-per-channel clusters (ignoring near-black/near-white letterboxes).
 * - Scores clusters by area (count^0.65) * vibrance so 1px stickers/JPEG artifacts never win.
 * - Handles monochrome/B&W covers cleanly with a neutral silver palette instead of random noise.
 */
export function extractPaletteFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): ExtractedPalette | null {
  const totalPixels = Math.floor(data.length / 4);
  if (totalPixels === 0 || width <= 0 || height <= 0) return null;

  const clusters = new Map<number, ColorCluster>();
  let chromaticPixels = 0;
  let lumSum = 0;
  let visiblePixels = 0;

  for (let idx = 0; idx < totalPixels; idx++) {
    const off = idx * 4;
    const a = data[off + 3];
    if (a < 128) continue;

    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    const [, s, l] = rgbToHsl(r, g, b);
    visiblePixels++;
    lumSum += l;

    // Skip pure black letterbox bars, near-black shadows, and blown-out white borders
    if (l < 0.08 || l > 0.94) continue;
    // Skip near-gray pixels from chromatic clustering
    if (s < 0.16) continue;

    chromaticPixels++;

    // Slight center bias to down-weight YouTube 16:9 side borders/watermarks
    const x = idx % width;
    const y = Math.floor(idx / width);
    const nx = (x + 0.5) / width - 0.5;
    const ny = (y + 0.5) / height - 0.5;
    const centerWeight = nx * nx + ny * ny < 0.18 ? 1.25 : 0.85;

    // 4-bit quantization per channel (16x16x16 bins) merges similar tones cleanly
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const existing = clusters.get(key);
    if (existing) {
      existing.rSum += r * centerWeight;
      existing.gSum += g * centerWeight;
      existing.bSum += b * centerWeight;
      existing.weight += centerWeight;
      existing.count += 1;
    } else {
      clusters.set(key, {
        rSum: r * centerWeight,
        gSum: g * centerWeight,
        bSum: b * centerWeight,
        weight: centerWeight,
        count: 1,
      });
    }
  }

  if (visiblePixels === 0) return null;

  // Monochrome / grayscale cover (< 3.5% chromatic pixels): return clean silver/slate
  if (chromaticPixels / visiblePixels < 0.035 || clusters.size === 0) {
    const avgLum = lumSum / visiblePixels;
    const accentHex = avgLum > 0.55 ? '#e2e8f0' : '#cbd5e1';
    const secondaryHex = avgLum > 0.55 ? '#94a3b8' : '#64748b';
    return {
      accentHex,
      secondaryHex,
      backdropGradient: ['#1a202c', '#111622', '#07090e'],
    };
  }

  // Merge quantized clusters into 24-degree hue buckets (15 bins) so smooth gradients consolidate
  const scored = Array.from(clusters.values())
    .map((c) => {
      const r = c.rSum / c.weight;
      const g = c.gSum / c.weight;
      const b = c.bSum / c.weight;
      const [h, s, l] = rgbToHsl(r, g, b);
      // Area dominates over tiny saturated specks; mid-luminance & rich saturation win ties
      const lumComfort = 1 - Math.min(1, Math.abs(l - 0.5) * 1.45);
      const areaFactor = Math.pow(c.weight, 0.72);
      const satFactor = 0.35 + s * 0.95;
      const score = areaFactor * satFactor * (0.45 + 0.55 * lumComfort);
      return { r, g, b, h, s, l, weight: c.weight, count: c.count, score };
    })
    // Drop single-pixel / tiny noise clusters when real regions exist
    .sort((a, b) => b.score - a.score);

  const minClusterCount = Math.max(2, Math.floor(chromaticPixels * 0.02));
  const significant = scored.filter((c) => c.count >= minClusterCount);
  const candidates = significant.length > 0 ? significant : scored;

  // Consolidate nearby-hue top clusters around the winning primary for a truer average
  const primarySeed = candidates[0];
  let pr = 0;
  let pg = 0;
  let pb = 0;
  let pw = 0;
  for (const c of candidates) {
    if (hueDistance(c.h, primarySeed.h) <= 22 && Math.abs(c.l - primarySeed.l) <= 0.25) {
      pr += c.r * c.weight;
      pg += c.g * c.weight;
      pb += c.b * c.weight;
      pw += c.weight;
    }
  }
  const [ph, ps, pl] = rgbToHsl(pr / pw, pg / pw, pb / pw);
  const accentHex = polishForDarkUi(ph, ps, pl);

  // Pick a distinct secondary cluster (at least 38 deg away in hue, with real area)
  const secondaryCluster = candidates.find(
    (c) => hueDistance(c.h, ph) >= 38 && c.weight >= primarySeed.weight * 0.12,
  );

  let secondaryHex: string;
  if (secondaryCluster) {
    secondaryHex = polishForDarkUi(secondaryCluster.h, secondaryCluster.s, secondaryCluster.l);
  } else {
    // Harmonious analogous accent when the cover is single-hue
    secondaryHex = polishForDarkUi((ph + 32) % 360, Math.max(0.35, ps * 0.9), Math.min(0.7, pl + 0.06));
  }

  return {
    accentHex,
    secondaryHex,
    backdropGradient: [darkenHex(accentHex, 0.17), darkenHex(secondaryHex, 0.13), '#07090e'],
  };
}

function cacheSet(key: string, value: ExtractedPalette) {
  if (paletteCache.size >= MAX_CACHE) {
    const oldest = paletteCache.keys().next().value;
    if (oldest !== undefined) paletteCache.delete(oldest);
  }
  paletteCache.set(key, value);
}

function loadImagePixels(url: string): Promise<ExtractedPalette | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = window.setTimeout(() => resolve(null), 2500);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        resolve(extractPaletteFromPixels(data, size, size));
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };

    img.src = url;
  });
}

export async function extractAlbumColors(
  imageUrl: string,
  seedFallback: string,
): Promise<ExtractedPalette> {
  if (typeof document === 'undefined' || !imageUrl) {
    return deterministicPalette(seedFallback);
  }

  const cached = paletteCache.get(imageUrl);
  if (cached) return cached;

  // Prefer same-origin /api/thumb proxy for https URLs if direct CORS load fails
  let extracted = await loadImagePixels(imageUrl);
  if (!extracted && /^https:\/\//i.test(imageUrl)) {
    extracted = await loadImagePixels(`/api/thumb?url=${encodeURIComponent(imageUrl)}`);
  }

  const result = extracted ?? deterministicPalette(seedFallback);
  if (extracted) cacheSet(imageUrl, result);
  return result;
}
