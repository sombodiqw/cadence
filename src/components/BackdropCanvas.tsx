import { useEffect, useRef } from 'react';
import { AudioMetrics, FallbackSceneId, Track, WallpaperStyle } from '../types';

interface Props {
  track: Track;
  wallpaperStyle: WallpaperStyle;
  fallbackScene?: FallbackSceneId;
  isPlaying: boolean;
  optimized: boolean;
  paused?: boolean;
  getMetrics: () => AudioMetrics;
}

type RGB = [number, number, number];

function hexToRgb(hex: string, fallback: RGB = [56, 189, 248]): RGB {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return fallback;
}

function rgba(rgb: RGB, alpha: number): string {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

// Deterministic pseudo-random table so starfields & dust motes stay stable across frames
function seeded(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

const FALLBACK_SCENES = new Set<WallpaperStyle>([
  'light-beams',
  'stage-spotlights',
  'liquid-aurora',
  'prism-waves',
  'cosmic-nebula',
  'vinyl-halo',
]);

export function BackdropCanvas({
  track,
  wallpaperStyle,
  fallbackScene = 'light-beams',
  isPlaying,
  optimized,
  paused = false,
  getMetrics,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tRef = useRef(0);
  const peakBloomRef = useRef(0);
  const { accentHex, secondaryHex, backdropGradient } = track;
  const [c0, c1, c2] = backdropGradient;

  const activeScene: WallpaperStyle =
    wallpaperStyle === 'video'
      ? fallbackScene
      : FALLBACK_SCENES.has(wallpaperStyle)
        ? wallpaperStyle
        : wallpaperStyle;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || paused) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const primaryRgb = hexToRgb(accentHex, [56, 189, 248]);
    const secondaryRgb = hexToRgb(secondaryHex, [245, 158, 11]);
    const warmWhite: RGB = [248, 250, 255];
    const blendRgb = mixRgb(primaryRgb, secondaryRgb, 0.5);

    let rafId = 0;
    let lastDraw = 0;

  const resize = () => {
      const scale = optimized ? 0.32 : 0.44;
      canvas.width = Math.max(280, Math.min(864, Math.floor(window.innerWidth * scale)));
      canvas.height = Math.max(180, Math.min(540, Math.floor(window.innerHeight * scale)));
    };
    const onResize = () => {
      resize();
      if (!isPlaying && !(typeof document !== 'undefined' && document.hidden)) {
        lastDraw = 0;
        if (!rafId) rafId = requestAnimationFrame(render);
      }
    };

    resize();
    window.addEventListener('resize', onResize);

    const drawVolumetricCone = (
      ox: number,
      oy: number,
      angleRad: number,
      length: number,
      nearHalfW: number,
      farHalfW: number,
      color: RGB,
      intensity: number,
    ) => {
      const cos = Math.cos(angleRad);
      const sin = Math.sin(angleRad);
      const px = -sin;
      const py = cos;

      const ex = ox + cos * length;
      const ey = oy + sin * length;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ox - px * nearHalfW, oy - py * nearHalfW);
      ctx.lineTo(ox + px * nearHalfW, oy + py * nearHalfW);
      ctx.lineTo(ex + px * farHalfW, ey + py * farHalfW);
      ctx.lineTo(ex - px * farHalfW, ey - py * farHalfW);
      ctx.closePath();

      const grad = ctx.createLinearGradient(ox, oy, ex, ey);
      grad.addColorStop(0, rgba(mixRgb(color, warmWhite, 0.45), intensity * 0.85));
      grad.addColorStop(0.22, rgba(color, intensity * 0.52));
      grad.addColorStop(0.65, rgba(color, intensity * 0.16));
      grad.addColorStop(1, rgba(color, 0));

      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    };

    const drawLightBeams = (w: number, h: number, t: number, m: AudioMetrics, bloom: number) => {
      // Soft atmospheric stage haze behind beams
      const haze1 = ctx.createRadialGradient(
        w * (0.3 + Math.sin(t * 0.25) * 0.12),
        h * 0.18,
        10,
        w * 0.35,
        h * 0.35,
        Math.max(w, h) * 0.65,
      );
      haze1.addColorStop(0, rgba(primaryRgb, 0.22 + m.bass * 0.12 + bloom * 0.08));
      haze1.addColorStop(0.55, rgba(primaryRgb, 0.06));
      haze1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = haze1;
      ctx.fillRect(0, 0, w, h);

      const haze2 = ctx.createRadialGradient(
        w * (0.72 + Math.cos(t * 0.21) * 0.1),
        h * 0.24,
        10,
        w * 0.68,
        h * 0.4,
        Math.max(w, h) * 0.58,
      );
      haze2.addColorStop(0, rgba(secondaryRgb, 0.18 + m.mid * 0.1));
      haze2.addColorStop(0.55, rgba(secondaryRgb, 0.05));
      haze2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = haze2;
      ctx.fillRect(0, 0, w, h);

      // Sweeping volumetric concert light shafts
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const beamCount = optimized ? 4 : 6;
      const diag = Math.hypot(w, h) * 1.15;

      for (let i = 0; i < beamCount; i++) {
        const frac = (i + 0.5) / beamCount;
        const ox = w * (0.08 + frac * 0.84);
        const oy = -h * 0.08;
        const baseAngle = Math.PI * 0.5 + (0.5 - frac) * 0.32;
        const sweep =
          Math.sin(t * (0.38 + i * 0.09) + i * 1.45) * 0.24 +
          Math.cos(t * (0.21 + i * 0.05) + i * 0.7) * 0.09;
        const angle = baseAngle + sweep;
        const spread = w * (0.07 + (i % 2) * 0.03 + m.bass * 0.032 + bloom * 0.015);
        const col = i % 3 === 0 ? primaryRgb : i % 3 === 1 ? secondaryRgb : blendRgb;
        const intensity = 0.26 + m.energy * 0.24 + bloom * 0.14;

        // Wide outer atmospheric shaft
        drawVolumetricCone(ox, oy, angle, diag, w * 0.012, spread * 1.45, col, intensity * 0.55);
        // Crisp inner bright core
        drawVolumetricCone(ox, oy, angle, diag * 0.92, w * 0.004, spread * 0.52, col, intensity * 0.9);
      }

      // Dust motes catching the light beams
      const moteCount = optimized ? 22 : 48;
      for (let i = 0; i < moteCount; i++) {
        const sx = seeded(i, 1);
        const sy = seeded(i, 2);
        const speed = 0.014 + seeded(i, 3) * 0.025;
        const mx = ((sx + Math.sin(t * 0.4 + i) * 0.04 + t * speed * 0.35) % 1 + 1) % 1;
        const my = ((sy - t * speed + 10) % 1 + 1) % 1;
        const size = (0.8 + seeded(i, 4) * 1.9) * (1 + m.treble * 0.45);
        const twinkle = 0.35 + 0.65 * Math.sin(t * (1.8 + seeded(i, 5) * 2.4) + i * 3.1) ** 2;
        const col = i % 2 === 0 ? mixRgb(primaryRgb, warmWhite, 0.65) : mixRgb(secondaryRgb, warmWhite, 0.6);
        ctx.fillStyle = rgba(col, twinkle * (0.22 + m.energy * 0.32));
        ctx.beginPath();
        ctx.arc(mx * w, my * h, size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawStageSpotlights = (w: number, h: number, t: number, m: AudioMetrics, bloom: number) => {
      const diag = Math.hypot(w, h) * 1.2;
      const leftOrigin: [number, number] = [w * 0.08, -h * 0.06];
      const rightOrigin: [number, number] = [w * 0.92, -h * 0.06];

      const leftAngle = 0.62 + Math.sin(t * 0.46) * 0.24 + Math.cos(t * 0.23) * 0.08;
      const rightAngle = Math.PI - (0.62 + Math.cos(t * 0.41 + 0.7) * 0.24 + Math.sin(t * 0.19) * 0.08);

      // Approximate intersection point of the two spotlight rays
      const d1x = Math.cos(leftAngle);
      const d1y = Math.sin(leftAngle);
      const d2x = Math.cos(rightAngle);
      const d2y = Math.sin(rightAngle);
      const denom = d1x * d2y - d1y * d2x;
      let ix = w * 0.5;
      let iy = h * 0.46;
      if (Math.abs(denom) > 0.05) {
        const u = ((rightOrigin[0] - leftOrigin[0]) * d2y - (rightOrigin[1] - leftOrigin[1]) * d2x) / denom;
        if (u > 0 && u < diag) {
          ix = leftOrigin[0] + d1x * u;
          iy = leftOrigin[1] + d1y * u;
        }
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const spread = w * (0.12 + m.bass * 0.04 + bloom * 0.02);
      const power = 0.34 + m.energy * 0.28 + bloom * 0.14;

      // Left twin-layered volumetric spotlight
      drawVolumetricCone(leftOrigin[0], leftOrigin[1], leftAngle, diag, w * 0.01, spread * 1.4, primaryRgb, power * 0.5);
      drawVolumetricCone(leftOrigin[0], leftOrigin[1], leftAngle, diag * 0.95, w * 0.004, spread * 0.58, primaryRgb, power * 0.95);

      // Right twin-layered volumetric spotlight
      drawVolumetricCone(rightOrigin[0], rightOrigin[1], rightAngle, diag, w * 0.01, spread * 1.4, secondaryRgb, power * 0.5);
      drawVolumetricCone(rightOrigin[0], rightOrigin[1], rightAngle, diag * 0.95, w * 0.004, spread * 0.58, secondaryRgb, power * 0.95);

      // Subtle central backlight shaft
      const centerAngle = Math.PI * 0.5 + Math.sin(t * 0.3) * 0.12;
      drawVolumetricCone(w * 0.5, -h * 0.1, centerAngle, diag * 0.85, w * 0.015, w * 0.16, blendRgb, (0.14 + m.mid * 0.14));

      // Intersection volumetric bloom
      const hitGlow = ctx.createRadialGradient(ix, iy, 4, ix, iy, Math.min(w, h) * (0.28 + m.bass * 0.12 + bloom * 0.08));
      hitGlow.addColorStop(0, rgba(mixRgb(blendRgb, warmWhite, 0.55), 0.32 + m.energy * 0.25 + bloom * 0.16));
      hitGlow.addColorStop(0.45, rgba(blendRgb, 0.12 + m.energy * 0.1));
      hitGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hitGlow;
      ctx.fillRect(0, 0, w, h);

      // Floor bounce haze along bottom
      const floorHaze = ctx.createLinearGradient(0, h * 0.72, 0, h);
      floorHaze.addColorStop(0, 'rgba(0,0,0,0)');
      floorHaze.addColorStop(0.65, rgba(blendRgb, 0.09 + m.bass * 0.09));
      floorHaze.addColorStop(1, rgba(primaryRgb, 0.16 + m.bass * 0.1));
      ctx.fillStyle = floorHaze;
      ctx.fillRect(0, h * 0.72, w, h * 0.28);

      // Fixture lens glares at top corners
      for (const [fx, fy, col] of [
        [leftOrigin[0], Math.max(4, h * 0.01), primaryRgb] as const,
        [rightOrigin[0], Math.max(4, h * 0.01), secondaryRgb] as const,
      ]) {
        const g = ctx.createRadialGradient(fx, fy, 1, fx, fy, w * 0.12);
        g.addColorStop(0, rgba(warmWhite, 0.55 + bloom * 0.25));
        g.addColorStop(0.3, rgba(col, 0.28));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(fx - w * 0.12, 0, w * 0.24, w * 0.14);
      }
      ctx.restore();
    };

    const drawLiquidAurora = (w: number, h: number, t: number, m: AudioMetrics, bloom: number) => {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const layers = optimized ? 3 : 5;
      const steps = optimized ? 28 : 48;

      for (let l = 0; l < layers; l++) {
        const ratio = l / Math.max(1, layers - 1);
        const col = mixRgb(primaryRgb, secondaryRgb, ratio);
        const baseY = h * (0.24 + ratio * 0.44);
        const amp = h * (0.065 + (l % 2) * 0.03 + m.bass * 0.055 + m.mid * 0.035);
        const thickness = h * (0.15 + (1 - Math.abs(ratio - 0.5)) * 0.1 + m.energy * 0.07);
        const speed = 0.52 + l * 0.16;

        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const x = u * w;
          const y =
            baseY +
            Math.sin(u * Math.PI * (2.2 + l * 0.45) + t * speed + l * 1.3) * amp +
            Math.cos(u * Math.PI * (3.7 - l * 0.3) - t * speed * 0.65 + l) * (amp * 0.42);
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let s = steps; s >= 0; s--) {
          const u = s / steps;
          const x = u * w;
          const ridge =
            baseY +
            Math.sin(u * Math.PI * (2.2 + l * 0.45) + t * speed + l * 1.3) * amp +
            Math.cos(u * Math.PI * (3.7 - l * 0.3) - t * speed * 0.65 + l) * (amp * 0.42);
          const ribbonH =
            thickness * (0.72 + 0.35 * Math.sin(u * Math.PI * 1.8 - t * 0.4 + l * 2.1));
          ctx.lineTo(x, ridge + ribbonH);
        }
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, baseY - amp, 0, baseY + thickness + amp);
        const alpha = 0.16 + m.energy * 0.18 + bloom * 0.07;
        grad.addColorStop(0, rgba(col, 0));
        grad.addColorStop(0.22, rgba(mixRgb(col, warmWhite, 0.35), alpha * 1.2));
        grad.addColorStop(0.55, rgba(col, alpha * 0.72));
        grad.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp luminous silk crest along the top ridge
        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const x = u * w;
          const y =
            baseY +
            Math.sin(u * Math.PI * (2.2 + l * 0.45) + t * speed + l * 1.3) * amp +
            Math.cos(u * Math.PI * (3.7 - l * 0.3) - t * speed * 0.65 + l) * (amp * 0.42);
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgba(mixRgb(col, warmWhite, 0.55), 0.18 + m.treble * 0.25 + bloom * 0.12);
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawPrismWaves = (w: number, h: number, t: number, m: AudioMetrics, bloom: number) => {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Angled refractive caustic light planes
      const causticCount = optimized ? 3 : 5;
      for (let i = 0; i < causticCount; i++) {
        const cx = w * (0.15 + i * 0.19 + Math.sin(t * 0.32 + i * 1.7) * 0.08);
        const cy = h * (0.35 + Math.cos(t * 0.27 + i * 1.3) * 0.18);
        const r = Math.min(w, h) * (0.28 + (i % 2) * 0.12 + m.bass * 0.08);
        const col = i % 2 === 0 ? primaryRgb : secondaryRgb;
        const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
        rg.addColorStop(0, rgba(col, 0.16 + m.mid * 0.12));
        rg.addColorStop(0.55, rgba(col, 0.05));
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      }

      // Spectral refracted harmonic ribbons crossing the stage
      const prismPalette: RGB[] = [
        primaryRgb,
        mixRgb(primaryRgb, [120, 230, 255], 0.45),
        mixRgb(primaryRgb, secondaryRgb, 0.5),
        secondaryRgb,
        mixRgb(secondaryRgb, warmWhite, 0.4),
      ];
      const waveCount = optimized ? 4 : 7;
      const steps = optimized ? 36 : 64;

      for (let i = 0; i < waveCount; i++) {
        const col = prismPalette[i % prismPalette.length];
        const yOffset = (i - (waveCount - 1) / 2) * (h * 0.055);
        const freq = 1.6 + i * 0.28;
        const amp = h * (0.045 + m.energy * 0.065 + (i % 2) * 0.015);
        const phase = t * (0.65 + i * 0.09) + i * 0.85;

        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const x = u * w;
          const diagY = h * (0.72 - u * 0.46) + yOffset;
          const y =
            diagY +
            Math.sin(u * Math.PI * freq + phase) * amp +
            Math.sin(u * Math.PI * (freq * 2.1) - phase * 0.7) * (amp * 0.32 * (0.5 + m.treble));
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        // Soft wide chromatic aura stroke
        ctx.strokeStyle = rgba(col, 0.14 + m.energy * 0.16 + bloom * 0.08);
        ctx.lineWidth = 10 + m.bass * 12;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Sharp refracted caustic filament
        ctx.strokeStyle = rgba(mixRgb(col, warmWhite, 0.55), 0.34 + m.treble * 0.3 + bloom * 0.15);
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawCosmicNebula = (w: number, h: number, t: number, m: AudioMetrics, bloom: number) => {
      // Multi-layered deep nebula clouds with slow orbital drift
      const cloudCount = optimized ? 4 : 7;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < cloudCount; i++) {
        const orbitR = 0.16 + (i % 3) * 0.1;
        const angle = t * (0.08 + i * 0.025) * (i % 2 === 0 ? 1 : -1) + i * 1.55;
        const cx = w * (0.5 + Math.cos(angle) * orbitR * 1.4);
        const cy = h * (0.46 + Math.sin(angle) * orbitR);
        const radius = Math.min(w, h) * (0.34 + (i % 3) * 0.13 + m.bass * 0.1);
        const col = i % 3 === 0 ? primaryRgb : i % 3 === 1 ? secondaryRgb : blendRgb;
        const rg = ctx.createRadialGradient(cx, cy, radius * 0.04, cx, cy, radius);
        rg.addColorStop(0, rgba(col, 0.24 + m.energy * 0.14 + bloom * 0.08));
        rg.addColorStop(0.45, rgba(col, 0.09 + m.mid * 0.06));
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      }

      // Depth-sorted twinkling starlight field with subtle orbital parallax
      const starCount = optimized ? 55 : 125;
      const cx0 = w * 0.5;
      const cy0 = h * 0.48;
      for (let i = 0; i < starCount; i++) {
        const depth = 0.25 + seeded(i, 10) * 0.75; // 0.25 far .. 1.0 near
        const baseAngle = seeded(i, 11) * Math.PI * 2;
        const dist = (0.06 + Math.sqrt(seeded(i, 12)) * 0.72) * Math.max(w, h);
        const rot = baseAngle + t * 0.018 * depth;
        const sx = cx0 + Math.cos(rot) * dist;
        const sy = cy0 + Math.sin(rot) * dist * 0.68;
        if (sx < -4 || sx > w + 4 || sy < -4 || sy > h + 4) continue;

        const twinkle =
          0.32 + 0.68 * Math.pow(0.5 + 0.5 * Math.sin(t * (1.2 + seeded(i, 13) * 3.1) + i * 2.3), 2);
        const radius = (0.55 + depth * 1.35) * (1 + m.treble * 0.35);
        const tint =
          i % 5 === 0
            ? mixRgb(primaryRgb, warmWhite, 0.7)
            : i % 7 === 0
              ? mixRgb(secondaryRgb, warmWhite, 0.7)
              : warmWhite;
        const alpha = twinkle * (0.28 + depth * 0.55 + m.treble * 0.22);

        ctx.fillStyle = rgba(tint, alpha);
        ctx.beginPath();
        ctx.arc(sx, sy, radius, 0, Math.PI * 2);
        ctx.fill();

        // Soft 4-point glint on foreground bright stars
        if (depth > 0.86 && twinkle > 0.72 && !optimized) {
          const arm = radius * (3.2 + m.treble * 2.5 + bloom * 2);
          ctx.strokeStyle = rgba(tint, alpha * 0.45);
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(sx - arm, sy);
          ctx.lineTo(sx + arm, sy);
          ctx.moveTo(sx, sy - arm);
          ctx.lineTo(sx, sy + arm);
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    const drawVinylHalo = (w: number, h: number, t: number, m: AudioMetrics, bloom: number) => {
      const cx = w * 0.5;
      const cy = h * 0.48;
      const minDim = Math.min(w, h);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Warm breathing center halo
      const haloR = minDim * (0.46 + m.bass * 0.14 + bloom * 0.08);
      const halo = ctx.createRadialGradient(cx, cy, minDim * 0.04, cx, cy, haloR);
      halo.addColorStop(0, rgba(mixRgb(primaryRgb, warmWhite, 0.35), 0.34 + m.energy * 0.22 + bloom * 0.12));
      halo.addColorStop(0.38, rgba(primaryRgb, 0.16 + m.mid * 0.12));
      halo.addColorStop(0.7, rgba(secondaryRgb, 0.07 + m.bass * 0.06));
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);

      // Slow rotating anisotropic vinyl sheen (two opposite radial shimmer wedges)
      const sheenAngle = t * 0.28;
      for (let k = 0; k < 2; k++) {
        const a0 = sheenAngle + k * Math.PI;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, minDim * 0.62, a0 - 0.26, a0 + 0.26);
        ctx.closePath();
        const sg = ctx.createRadialGradient(cx, cy, minDim * 0.08, cx, cy, minDim * 0.62);
        sg.addColorStop(0, rgba(warmWhite, 0));
        sg.addColorStop(0.45, rgba(mixRgb(primaryRgb, warmWhite, 0.55), 0.08 + m.treble * 0.08));
        sg.addColorStop(1, rgba(secondaryRgb, 0));
        ctx.fillStyle = sg;
        ctx.fill();
      }

      // Concentric beat-pulsing acoustic rings
      const ringCount = optimized ? 7 : 12;
      for (let r = 1; r <= ringCount; r++) {
        const frac = r / ringCount;
        const wave = Math.sin(t * 1.4 - frac * 5.2) * (4 + m.bass * 12);
        const radius = minDim * (0.09 + frac * 0.52) + m.bass * (16 * frac) + wave * 0.35;
        const col = r % 3 === 0 ? secondaryRgb : primaryRgb;
        const isAccentRing = r === 3 || r === 6 || r === 9;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(4, radius), 0, Math.PI * 2);
        ctx.strokeStyle = rgba(
          isAccentRing ? mixRgb(col, warmWhite, 0.35) : col,
          isAccentRing
            ? 0.2 + m.energy * 0.28 + bloom * 0.14
            : 0.07 + m.mid * 0.1,
        );
        ctx.lineWidth = isAccentRing ? 1.5 + m.bass * 1.4 : 0.9;
        ctx.stroke();
      }

      // Subtle radial shimmer rays pulsing with treble
      const rayCount = optimized ? 16 : 32;
      for (let i = 0; i < rayCount; i++) {
        const a = (i / rayCount) * Math.PI * 2 + t * 0.08;
        const inner = minDim * (0.16 + m.bass * 0.03);
        const outer = inner + minDim * (0.08 + seeded(i, 20) * 0.14 + m.treble * 0.12);
        const col = i % 2 === 0 ? primaryRgb : secondaryRgb;
        ctx.strokeStyle = rgba(col, 0.06 + m.treble * 0.12);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawLegacyStyle = (w: number, h: number, t: number, m: AudioMetrics) => {
      if (activeScene === 'minimal') {
        const rg = ctx.createRadialGradient(w * 0.5, h * 0.48, 20, w * 0.5, h * 0.48, w * 0.48);
        rg.addColorStop(0, rgba(primaryRgb, 0.2));
        rg.addColorStop(1, 'rgba(8,9,13,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
        return;
      }

      const orbCount = activeScene === 'nebula' ? 5 : 3;
      for (let i = 0; i < orbCount; i++) {
        const ox = w * (0.25 + 0.5 * ((Math.sin(t * (0.6 + i * 0.23) + i * 2.1) + 1) / 2));
        const oy = h * (0.22 + 0.55 * ((Math.cos(t * (0.45 + i * 0.19) + i * 1.6) + 1) / 2));
        const radius = Math.min(w, h) * (0.36 + (i % 2) * 0.14 + m.bass * 0.14);
        const col = i % 2 === 0 ? primaryRgb : secondaryRgb;
        const rg = ctx.createRadialGradient(ox, oy, 8, ox, oy, radius);
        rg.addColorStop(0, rgba(col, activeScene === 'nebula' ? 0.27 : 0.2));
        rg.addColorStop(0.55, rgba(col, 0.08));
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      }

      if (activeScene === 'cinema' || activeScene === 'prism') {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.035)';
        ctx.lineWidth = 1;
        for (let r = 1; r <= 5; r++) {
          ctx.beginPath();
          ctx.arc(w * 0.5, h * 0.48, r * Math.min(w, h) * 0.14 + m.bass * 12, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (activeScene === 'prism') {
          ctx.strokeStyle = rgba(primaryRgb, 0.16);
          ctx.beginPath();
          ctx.moveTo(0, h * (0.2 + Math.sin(t) * 0.08));
          ctx.lineTo(w, h * (0.78 + Math.cos(t) * 0.08));
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    const render = (ts: number) => {
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = 0;
        return;
      }
      const minFrameMs = optimized ? 48 : 36;
      if (isPlaying && lastDraw > 0 && ts - lastDraw < minFrameMs) {
        rafId = requestAnimationFrame(render);
        return;
      }
      lastDraw = ts;

      const w = canvas.width;
      const h = canvas.height;
      const m = getMetrics();

      if (m.peak) {
        peakBloomRef.current = Math.min(1, peakBloomRef.current + 0.55);
      } else {
        peakBloomRef.current *= 0.88;
      }
      const bloom = peakBloomRef.current;

      tRef.current += isPlaying ? 0.01 + m.energy * 0.022 : 0.0028;
      const t = tRef.current;

      // Base track-tinted backdrop gradient
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, c0);
      bg.addColorStop(0.55, c1);
      bg.addColorStop(1, c2);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      switch (activeScene) {
        case 'light-beams':
          drawLightBeams(w, h, t, m, bloom);
          break;
        case 'stage-spotlights':
          drawStageSpotlights(w, h, t, m, bloom);
          break;
        case 'liquid-aurora':
          drawLiquidAurora(w, h, t, m, bloom);
          break;
        case 'prism-waves':
          drawPrismWaves(w, h, t, m, bloom);
          break;
        case 'cosmic-nebula':
          drawCosmicNebula(w, h, t, m, bloom);
          break;
        case 'vinyl-halo':
          drawVinylHalo(w, h, t, m, bloom);
          break;
        default:
          drawLegacyStyle(w, h, t, m);
          break;
      }

      // Subtle edge vignette for crisp foreground text legibility
      const vig = ctx.createRadialGradient(
        w * 0.5,
        h * 0.46,
        Math.min(w, h) * 0.24,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.74,
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(5,6,10,0.62)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // When paused/idle, hold the rendered ambient frame at 0% CPU/GPU instead of spinning RAF continuously
      if (!isPlaying) {
        rafId = 0;
        return;
      }

      rafId = requestAnimationFrame(render);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastDraw = 0;
        rafId = requestAnimationFrame(render);
      }
    };

    if (typeof document === 'undefined' || !document.hidden) {
      rafId = requestAnimationFrame(render);
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [accentHex, secondaryHex, c0, c1, c2, activeScene, isPlaying, optimized, paused, getMetrics]);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      {/* Blurred moving album art echo (unmounted while covered by video wallpaper to avoid wasted GPU blur layer) */}
      {!paused && Boolean(track.coverUrl) && (
        <img
          src={track.coverUrl}
          alt=""
          aria-hidden="true"
          className={`absolute inset-0 h-full w-full object-cover opacity-22 blur-[36px] scale-125 transition-all duration-1000 ${
            isPlaying ? 'scale-[1.28]' : 'scale-120 opacity-14'
          }`}
        />
      )}
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
    </div>
  );
}
