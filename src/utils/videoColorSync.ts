import { VideoEdgePalette } from '../types';

export interface VideoStoryboardInfo {
  sheetUrl: string | null;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  cols: number;
  rows: number;
  intervalSec: number;
  durationSec: number;
  fallbackUrls: string[];
}

export interface VideoTimelineData {
  frames: VideoEdgePalette[];
  durationSec: number;
  intervalSec: number;
}

type Rgb = [number, number, number];

const MAX_TIMELINE_CACHE_ENTRIES = 30;
const timelineCache = new Map<string, Promise<VideoTimelineData | null>>();

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function boostVibrancy(rgb: Rgb): Rgb {
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;

  if (d < 0.02) {
    // Low-chroma dark/neutral frame: lift gently to cool slate so edge glow stays atmospheric
    const base = Math.max(0.28, Math.min(0.68, l + 0.14));
    return [clampByte(base * 220), clampByte(base * 235), clampByte(base * 255)];
  }

  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;

  const s = d / (1 - Math.abs(2 * l - 1));
  const boostedS = Math.min(0.95, Math.max(0.45, s * 1.35));
  const boostedL = Math.min(0.64, Math.max(0.36, l * 1.12));

  const q = boostedL < 0.5 ? boostedL * (1 + boostedS) : boostedL + boostedS - boostedL * boostedS;
  const p = 2 * boostedL - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  return [
    clampByte(hue2rgb(h + 1 / 3) * 255),
    clampByte(hue2rgb(h) * 255),
    clampByte(hue2rgb(h - 1 / 3) * 255),
  ];
}

export function sampleRegionColor(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
): Rgb {
  const startX = Math.max(0, Math.floor(x0));
  const startY = Math.max(0, Math.floor(y0));
  const endX = Math.min(imgW, Math.ceil(x0 + rw));
  const endY = Math.min(imgH, Math.ceil(y0 + rh));

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let totalW = 0;
  let fallbackR = 0;
  let fallbackG = 0;
  let fallbackB = 0;
  let count = 0;

  for (let y = startY; y < endY; y++) {
    const rowOff = y * imgW;
    for (let x = startX; x < endX; x++) {
      const idx = (rowOff + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      fallbackR += r;
      fallbackG += g;
      fallbackB += b;
      count++;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const lum = (max + min) * 0.5;
      // Skip pure letterbox black and blown-out white glare
      if (max < 22 || (min > 238 && max - min < 16)) continue;

      const sat = max > 0 ? (max - min) / max : 0;
      const lumBias = 1 - Math.abs(lum / 255 - 0.52) * 0.7;
      const weight = (0.25 + sat * sat * 3.4) * Math.max(0.2, lumBias);
      sumR += r * weight;
      sumG += g * weight;
      sumB += b * weight;
      totalW += weight;
    }
  }

  if (totalW > 0.01) {
    return boostVibrancy([sumR / totalW, sumG / totalW, sumB / totalW]);
  }
  if (count > 0) {
    return boostVibrancy([fallbackR / count, fallbackG / count, fallbackB / count]);
  }
  return [56, 189, 248];
}

export function extractEdgePaletteFromImageData(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): VideoEdgePalette {
  // Trim 12% top/bottom to avoid letterbox black bars in widescreen music videos
  const innerY = Math.floor(h * 0.12);
  const innerH = Math.max(2, h - innerY * 2);
  const edgeX = Math.max(2, Math.floor(w * 0.3));
  const edgeY = Math.max(2, Math.floor(innerH * 0.34));

  const left = sampleRegionColor(data, w, h, 0, innerY, edgeX, innerH);
  const right = sampleRegionColor(data, w, h, w - edgeX, innerY, edgeX, innerH);
  const top = sampleRegionColor(data, w, h, 0, innerY, w, edgeY);
  const bottom = sampleRegionColor(data, w, h, 0, innerY + innerH - edgeY, w, edgeY);

  return {
    left,
    right,
    top,
    bottom,
    primary: left,
    secondary: right,
  };
}

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

export function interpolateVideoPalette(
  timeline: VideoTimelineData,
  currentTimeSec: number,
  fallbackDurationSec = 180,
): VideoEdgePalette | null {
  const { frames } = timeline;
  if (frames.length === 0) return null;
  if (frames.length === 1) return frames[0];

  const dur = timeline.durationSec > 0 ? timeline.durationSec : fallbackDurationSec;
  const pos =
    timeline.intervalSec > 0
      ? currentTimeSec / timeline.intervalSec
      : dur > 0
        ? (currentTimeSec / dur) * (frames.length - 1)
        : 0;

  const clamped = Math.max(0, Math.min(frames.length - 1, pos));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(frames.length - 1, i0 + 1);
  const frac = clamped - i0;

  if (i0 === i1 || frac <= 0.001) return frames[i0];
  const a = frames[i0];
  const b = frames[i1];
  return {
    primary: lerpRgb(a.primary, b.primary, frac),
    secondary: lerpRgb(a.secondary, b.secondary, frac),
    top: lerpRgb(a.top, b.top, frac),
    bottom: lerpRgb(a.bottom, b.bottom, frac),
    left: lerpRgb(a.left, b.left, frac),
    right: lerpRgb(a.right, b.right, frac),
  };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = url;
  });
}

async function buildTimelineFromSpec(spec: VideoStoryboardInfo): Promise<VideoTimelineData | null> {
  if (typeof document === 'undefined') return null;

  if (spec.sheetUrl && spec.cols > 0 && spec.rows > 0 && spec.frameCount > 0) {
    try {
      const img = await loadImage(spec.sheetUrl);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || spec.frameWidth * spec.cols;
      canvas.height = img.naturalHeight || spec.frameHeight * spec.rows;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const cellW = Math.max(1, Math.floor(canvas.width / spec.cols));
        const cellH = Math.max(1, Math.floor(canvas.height / spec.rows));
        const maxCells = Math.min(spec.frameCount, spec.cols * spec.rows);
        const frames: VideoEdgePalette[] = [];

        for (let i = 0; i < maxCells; i++) {
          const col = i % spec.cols;
          const row = Math.floor(i / spec.cols);
          const imgData = ctx.getImageData(col * cellW, row * cellH, cellW, cellH);
          frames.push(extractEdgePaletteFromImageData(imgData.data, cellW, cellH));
        }

        if (frames.length > 0) {
          return {
            frames,
            durationSec: spec.durationSec,
            intervalSec: spec.intervalSec,
          };
        }
      }
    } catch {
      // Fall through to individual still thumbnails
    }
  }

  // Fallback: extract real colors from YouTube's official timestamped stills (1.jpg, 2.jpg, 3.jpg)
  const fallbackFrames: VideoEdgePalette[] = [];
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 24;
  sampleCanvas.height = 14;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return null;

  for (const url of spec.fallbackUrls) {
    try {
      const img = await loadImage(url);
      sCtx.drawImage(img, 0, 0, 24, 14);
      const imgData = sCtx.getImageData(0, 0, 24, 14);
      fallbackFrames.push(extractEdgePaletteFromImageData(imgData.data, 24, 14));
    } catch {
      // skip unavailable still
    }
  }

  if (fallbackFrames.length === 0) return null;
  return {
    frames: fallbackFrames,
    durationSec: spec.durationSec,
    intervalSec: 0,
  };
}

export function loadYouTubeVideoTimeline(videoId: string): Promise<VideoTimelineData | null> {
  if (!videoId) return Promise.resolve(null);
  const existing = timelineCache.get(videoId);
  if (existing) return existing;

  const task = (async (): Promise<VideoTimelineData | null> => {
    try {
      const res = await fetch(`/api/video-storyboard?videoId=${encodeURIComponent(videoId)}`);
      if (!res.ok) return null;
      const spec = (await res.json()) as VideoStoryboardInfo;
      return await buildTimelineFromSpec(spec);
    } catch {
      return null;
    }
  })().then((result) => {
    if (result === null && timelineCache.get(videoId) === task) {
      timelineCache.delete(videoId);
    }
    return result;
  });

  while (timelineCache.size >= MAX_TIMELINE_CACHE_ENTRIES) {
    const oldestKey = timelineCache.keys().next().value;
    if (oldestKey === undefined) break;
    timelineCache.delete(oldestKey);
  }
  timelineCache.set(videoId, task);
  return task;
}

export function sampleLiveVideoElement(
  videoEl: HTMLVideoElement | null,
  scratchCanvas: HTMLCanvasElement | null,
): VideoEdgePalette | null {
  if (!videoEl || !scratchCanvas) return null;
  if (videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return null;

  const w = 24;
  const h = 14;
  if (scratchCanvas.width !== w) scratchCanvas.width = w;
  if (scratchCanvas.height !== h) scratchCanvas.height = h;
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  try {
    ctx.drawImage(videoEl, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    return extractEdgePaletteFromImageData(imgData.data, w, h);
  } catch {
    // Tainted cross-origin HTML5 video without CORS header
    return null;
  }
}
