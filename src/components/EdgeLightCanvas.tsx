import { useEffect, useRef } from 'react';
import { AudioMetrics, EdgeLightStyle, EdgePlacement, VideoEdgePalette } from '../types';

interface Props {
  enabled: boolean;
  style: EdgeLightStyle;
  placement: EdgePlacement;
  thickness: number;
  intensity: number;
  speed: number;
  reactivity: number;
  softness: number;
  particleCount: number;
  particlesEnabled: boolean;
  particleGlowSize: number;
  primaryHex: string;
  secondaryHex: string;
  isPlaying: boolean;
  optimized: boolean;
  getMetrics: () => AudioMetrics;
  getVideoPalette?: () => VideoEdgePalette | null;
  previewActive?: boolean;
  standbyCalm?: boolean;
  windowHidden?: boolean;
}

type Rgb = [number, number, number];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  hue: number;
  rot: number;
  vRot: number;
  kind: 0 | 1 | 2;
  depth: 0 | 1 | 2; // 0 = far, 1 = mid, 2 = near
  twinkleOffset: number;
  swayFreq: number;
  swayAmp: number;
  flipPhase: number;
  flipSpeed: number;
}

interface PerimeterSample {
  x: number;
  y: number;
  nx: number; // inward unit normal
  ny: number;
  tx: number; // unit tangent
  ty: number;
}

interface BoltBranch {
  xs: Float32Array;
  ys: Float32Array;
  count: number;
  widthScale: number;
  startProgress: number;
}

interface Bolt {
  createdAt: number;
  duration: number;
  originX: number;
  originY: number;
  midX: number;
  midY: number;
  endX: number;
  endY: number;
  rgb: Rgb;
  seed: number;
  branches: BoltBranch[];
}

interface FireworkSpark {
  x: number;
  y: number;
  px: number;
  py: number;
  ppx: number;
  ppy: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  rgb: Rgb;
}

interface Firework {
  phase: 'launch' | 'burst';
  age: number;
  launchDur: number;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  rgb: Rgb;
  secondaryRgb: Rgb;
  sparks: FireworkSpark[];
}

interface Splash {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxR: number;
  rgb: Rgb;
  horizontal: boolean;
}

interface SnakeEmber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  maxAge: number;
  r: number;
  rgb: Rgb;
}

interface MatrixStream {
  x: number;
  y: number;
  speed: number;
  len: number;
  side: 0 | 1 | 2; // 0 = left, 1 = right, 2 = top scatter
  alpha: number;
  seed: number;
}

interface MotionState {
  smoothBass: number;
  smoothMid: number;
  smoothTreble: number;
  smoothEnergy: number;
  beatPulse: number;
  shockwaveAge: number;
  shockwaveActive: boolean;
  lastPeakTime: number;
  lastBoltTime: number;
  lastFireworkTime: number;
  lastEmberTime: number;
  elapsed: number;
  previewTime: number;
  prevPreviewBeat: number;
}

const MAX_RIBBON_PTS = 48;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function easeOutQuad(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u;
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [56, 189, 248];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function mixRgb(a: Rgb, b: Rgb, f: number): Rgb {
  const t = clamp(f, 0, 1);
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgba(rgb: Rgb, alpha: number): string {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp(alpha, 0, 1).toFixed(3)})`;
}

function createGlowSprite(rgb: Rgb): HTMLCanvasElement {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;

  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.16, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.94)`);
  grad.addColorStop(0.42, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.44)`);
  grad.addColorStop(0.72, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.12)`);
  grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function sampleRoundedPerimeter(
  dist: number,
  w: number,
  h: number,
  pad: number,
  cornerRad: number,
  out: PerimeterSample,
): number {
  const r = Math.min(cornerRad, Math.max(4, (w - pad * 2) * 0.25), Math.max(4, (h - pad * 2) * 0.25));
  const sw = Math.max(1, w - pad * 2 - r * 2);
  const sh = Math.max(1, h - pad * 2 - r * 2);
  const arc = 0.5 * Math.PI * r;
  const total = 2 * (sw + sh) + 4 * arc;
  let d = ((dist % total) + total) % total;

  // Top straight (left -> right)
  if (d < sw) {
    out.x = pad + r + d;
    out.y = pad;
    out.nx = 0;
    out.ny = 1;
    out.tx = 1;
    out.ty = 0;
    return total;
  }
  d -= sw;

  // Top-right corner arc (-PI/2 -> 0)
  if (d < arc) {
    const a = -Math.PI * 0.5 + d / r;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.x = w - pad - r + ca * r;
    out.y = pad + r + sa * r;
    out.nx = -ca;
    out.ny = -sa;
    out.tx = -sa;
    out.ty = ca;
    return total;
  }
  d -= arc;

  // Right straight (top -> bottom)
  if (d < sh) {
    out.x = w - pad;
    out.y = pad + r + d;
    out.nx = -1;
    out.ny = 0;
    out.tx = 0;
    out.ty = 1;
    return total;
  }
  d -= sh;

  // Bottom-right corner arc (0 -> PI/2)
  if (d < arc) {
    const a = d / r;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.x = w - pad - r + ca * r;
    out.y = h - pad - r + sa * r;
    out.nx = -ca;
    out.ny = -sa;
    out.tx = -sa;
    out.ty = ca;
    return total;
  }
  d -= arc;

  // Bottom straight (right -> left)
  if (d < sw) {
    out.x = w - pad - r - d;
    out.y = h - pad;
    out.nx = 0;
    out.ny = -1;
    out.tx = -1;
    out.ty = 0;
    return total;
  }
  d -= sw;

  // Bottom-left corner arc (PI/2 -> PI)
  if (d < arc) {
    const a = Math.PI * 0.5 + d / r;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.x = pad + r + ca * r;
    out.y = h - pad - r + sa * r;
    out.nx = -ca;
    out.ny = -sa;
    out.tx = -sa;
    out.ty = ca;
    return total;
  }
  d -= arc;

  // Left straight (bottom -> top)
  if (d < sh) {
    out.x = pad;
    out.y = h - pad - r - d;
    out.nx = 1;
    out.ny = 0;
    out.tx = 0;
    out.ty = -1;
    return total;
  }
  d -= sh;

  // Top-left corner arc (PI -> 3*PI/2)
  const a = Math.PI + d / r;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  out.x = pad + r + ca * r;
  out.y = pad + r + sa * r;
  out.nx = -ca;
  out.ny = -sa;
  out.tx = -sa;
  out.ty = ca;
  return total;
}

function getRoundedPerimeterLength(w: number, h: number, pad: number, cornerRad: number): number {
  const r = Math.min(cornerRad, Math.max(4, (w - pad * 2) * 0.25), Math.max(4, (h - pad * 2) * 0.25));
  const sw = Math.max(1, w - pad * 2 - r * 2);
  const sh = Math.max(1, h - pad * 2 - r * 2);
  return 2 * (sw + sh) + 2 * Math.PI * r;
}

function placementVisibility(
  x: number,
  y: number,
  w: number,
  h: number,
  placement: EdgePlacement,
): number {
  if (placement === 'all') return 1;
  const edgeBand = Math.max(110, Math.min(w, h) * 0.22);
  if (placement === 'top') return clamp(1 - y / edgeBand, 0, 1);
  if (placement === 'bottom') return clamp(1 - (h - y) / edgeBand, 0, 1);
  if (placement === 'sides') {
    const dSide = Math.min(x, w - x);
    return clamp(1 - dSide / edgeBand, 0, 1);
  }
  // corners
  const cx = Math.min(x, w - x);
  const cy = Math.min(y, h - y);
  const dCorner = Math.hypot(cx, cy);
  return clamp(1 - dCorner / (edgeBand * 1.45), 0, 1);
}

function makeParticle(style: EdgeLightStyle, w: number, h: number): Particle {
  const kind = (Math.random() < 0.45 ? 0 : Math.random() < 0.78 ? 1 : 2) as 0 | 1 | 2;
  const depth = (Math.random() < 0.36 ? 0 : Math.random() < 0.75 ? 1 : 2) as 0 | 1 | 2;
  const depthScale = depth === 0 ? 0.62 : depth === 1 ? 1.0 : 1.42;

  const edgeZone = Math.min(180, w * 0.22);
  const edgeBiasedX =
    Math.random() < 0.7
      ? Math.random() < 0.5
        ? Math.random() * edgeZone
        : w - Math.random() * edgeZone
      : Math.random() * w;

  let vy: number;
  let vx: number;
  if (style === 'fire' || style === 'bubbles' || style === 'hearts' || style === 'lava') {
    vy = -(28 + Math.random() * 68) * depthScale;
    vx = (Math.random() - 0.5) * 24 * depthScale;
  } else if (style === 'rain') {
    vy = (280 + Math.random() * 260) * depthScale;
    vx = (24 + Math.random() * 22) * depthScale;
  } else if (style === 'snow') {
    vy = (22 + Math.random() * 44) * depthScale;
    vx = (Math.random() - 0.5) * 18 * depthScale;
  } else if (style === 'petals' || style === 'confetti') {
    vy = (28 + Math.random() * 56) * depthScale;
    vx = (Math.random() - 0.5) * 32 * depthScale;
  } else if (style === 'matrix') {
    vy = (160 + Math.random() * 210) * depthScale;
    vx = 0;
  } else {
    vy = -(12 + Math.random() * 26) * depthScale;
    vx = (Math.random() - 0.5) * 22 * depthScale;
  }

  return {
    x: edgeBiasedX,
    y: Math.random() * h,
    vx,
    vy,
    r: (1.6 + Math.random() * 2.8) * depthScale,
    a: (0.38 + Math.random() * 0.56) * (depth === 0 ? 0.65 : depth === 1 ? 0.88 : 1),
    hue: Math.random() * 360,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 2.6,
    kind,
    depth,
    twinkleOffset: Math.random() * Math.PI * 2,
    swayFreq: 0.7 + Math.random() * 1.4,
    swayAmp: (8 + Math.random() * 18) * depthScale,
    flipPhase: Math.random() * Math.PI * 2,
    flipSpeed: 1.8 + Math.random() * 3.4,
  };
}

function makeMatrixStreams(count: number, w: number, h: number): MatrixStream[] {
  const streams: MatrixStream[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.random();
    const side = (r < 0.42 ? 0 : r < 0.84 ? 1 : 2) as 0 | 1 | 2;
    const band = Math.min(170, w * 0.19);
    const x =
      side === 0
        ? 8 + Math.random() * band
        : side === 1
          ? w - 8 - Math.random() * band
          : Math.random() * w;
    streams.push({
      x,
      y: Math.random() * h,
      speed: 145 + Math.random() * 220,
      len: 75 + Math.random() * 135,
      side,
      alpha: 0.48 + Math.random() * 0.48,
      seed: Math.random() * 100,
    });
  }
  return streams;
}

// Recursive midpoint displacement generator for realistic branched plasma bolts
function buildDisplacedSegment(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  depth: number,
  displacement: number,
): { xs: Float32Array; ys: Float32Array; count: number } {
  const count = (1 << depth) + 1;
  const xs = new Float32Array(count);
  const ys = new Float32Array(count);
  xs[0] = x0;
  ys[0] = y0;
  xs[count - 1] = x1;
  ys[count - 1] = y1;

  let step = count - 1;
  let disp = displacement;
  while (step > 1) {
    const half = step >> 1;
    for (let i = 0; i < count - 1; i += step) {
      const ax = xs[i];
      const ay = ys[i];
      const bx = xs[i + step];
      const by = ys[i + step];
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const offset = (Math.random() - 0.5) * 2 * disp;
      xs[i + half] = (ax + bx) * 0.5 + nx * offset;
      ys[i + half] = (ay + by) * 0.5 + ny * offset;
    }
    step = half;
    disp *= 0.54;
  }
  return { xs, ys, count };
}

function spawnPlasmaBolt(
  now: number,
  w: number,
  h: number,
  placement: EdgePlacement,
  rgb1: Rgb,
  rgb2: Rgb,
  thickness: number,
): Bolt {
  // Choose an active edge based on placement
  let edge: 'top' | 'bottom' | 'left' | 'right';
  if (placement === 'top') {
    edge = 'top';
  } else if (placement === 'bottom') {
    edge = 'bottom';
  } else if (placement === 'sides') {
    edge = Math.random() < 0.5 ? 'left' : 'right';
  } else if (placement === 'corners') {
    const edges: Array<'top' | 'bottom' | 'left' | 'right'> = ['top', 'bottom', 'left', 'right'];
    edge = edges[Math.floor(Math.random() * 4)];
  } else {
    const r = Math.random();
    edge = r < 0.34 ? 'left' : r < 0.68 ? 'right' : r < 0.85 ? 'top' : 'bottom';
  }

  const inset = 22 + thickness * 1.35 + Math.random() * 68;
  let x0 = 0;
  let y0 = 0;
  let x1 = 0;
  let y1 = 0;
  let inwardX = 0;
  let inwardY = 0;

  if (edge === 'top') {
    const span = clamp(w * (0.22 + Math.random() * 0.24), 200, 520);
    x0 =
      placement === 'corners'
        ? Math.random() < 0.5
          ? Math.random() * 140
          : w - Math.random() * 140
        : 60 + Math.random() * Math.max(80, w - 120);
    y0 = 2;
    const dir = x0 > w * 0.5 ? -1 : 1;
    x1 = clamp(x0 + dir * span, 24, w - 24);
    y1 = inset;
    inwardX = 0;
    inwardY = 1;
  } else if (edge === 'bottom') {
    const span = clamp(w * (0.22 + Math.random() * 0.24), 200, 520);
    x0 =
      placement === 'corners'
        ? Math.random() < 0.5
          ? Math.random() * 140
          : w - Math.random() * 140
        : 60 + Math.random() * Math.max(80, w - 120);
    y0 = h - 2;
    const dir = x0 > w * 0.5 ? -1 : 1;
    x1 = clamp(x0 + dir * span, 24, w - 24);
    y1 = h - inset;
    inwardX = 0;
    inwardY = -1;
  } else if (edge === 'left') {
    const span = clamp(h * (0.3 + Math.random() * 0.34), 180, 480);
    x0 = 2;
    y0 =
      placement === 'corners'
        ? Math.random() < 0.5
          ? Math.random() * 120
          : h - Math.random() * 120
        : 40 + Math.random() * Math.max(80, h - 80);
    const dir = y0 > h * 0.5 ? -1 : 1;
    x1 = inset;
    y1 = clamp(y0 + dir * span, 24, h - 24);
    inwardX = 1;
    inwardY = 0;
  } else {
    const span = clamp(h * (0.3 + Math.random() * 0.34), 180, 480);
    x0 = w - 2;
    y0 =
      placement === 'corners'
        ? Math.random() < 0.5
          ? Math.random() * 120
          : h - Math.random() * 120
        : 40 + Math.random() * Math.max(80, h - 80);
    const dir = y0 > h * 0.5 ? -1 : 1;
    x1 = w - inset;
    y1 = clamp(y0 + dir * span, 24, h - 24);
    inwardX = -1;
    inwardY = 0;
  }

  const trunkLen = Math.hypot(x1 - x0, y1 - y0);
  const mainSeg = buildDisplacedSegment(x0, y0, x1, y1, 5, Math.min(58, trunkLen * 0.16));
  const branches: BoltBranch[] = [
    {
      xs: mainSeg.xs,
      ys: mainSeg.ys,
      count: mainSeg.count,
      widthScale: 1,
      startProgress: 0,
    },
  ];

  // Generate 2-3 secondary branches forking off the main trunk
  const branchCount = Math.random() < 0.5 ? 2 : 3;
  for (let b = 0; b < branchCount; b++) {
    const forkRatio = 0.2 + b * 0.22 + Math.random() * 0.14;
    const forkIdx = clamp(Math.floor(forkRatio * (mainSeg.count - 1)), 2, mainSeg.count - 4);
    const fx = mainSeg.xs[forkIdx];
    const fy = mainSeg.ys[forkIdx];

    const tx = mainSeg.xs[Math.min(mainSeg.count - 1, forkIdx + 2)] - fx;
    const ty = mainSeg.ys[Math.min(mainSeg.count - 1, forkIdx + 2)] - fy;
    const baseAngle = Math.atan2(ty, tx);
    const branchAngle = baseAngle + (Math.random() < 0.5 ? -1 : 1) * (0.38 + Math.random() * 0.55);
    const branchLen = trunkLen * (0.28 + Math.random() * 0.24);
    const bx1 = fx + Math.cos(branchAngle) * branchLen + inwardX * (16 + Math.random() * 28);
    const by1 = fy + Math.sin(branchAngle) * branchLen + inwardY * (16 + Math.random() * 28);

    const bSeg = buildDisplacedSegment(fx, fy, bx1, by1, 3, Math.min(26, branchLen * 0.18));
    branches.push({
      xs: bSeg.xs,
      ys: bSeg.ys,
      count: bSeg.count,
      widthScale: 0.44 + Math.random() * 0.24,
      startProgress: forkRatio,
    });
  }

  const midIdx = mainSeg.count >> 1;
  const boltRgb = mixRgb(Math.random() < 0.55 ? rgb1 : rgb2, [195, 228, 255], 0.34);

  return {
    createdAt: now,
    duration: 0.6 + Math.random() * 0.14, // ~650ms visible multi-stage lifecycle
    originX: x0,
    originY: y0,
    midX: mainSeg.xs[midIdx],
    midY: mainSeg.ys[midIdx],
    endX: x1,
    endY: y1,
    rgb: boltRgb,
    seed: Math.random() * 100,
    branches,
  };
}

function spawnFirework(
  w: number,
  h: number,
  placement: EdgePlacement,
  rgb1: Rgb,
  rgb2: Rgb,
): Firework {
  let sx: number;
  let sy: number;
  let tx: number;
  let ty: number;

  if (placement === 'top') {
    sx = 80 + Math.random() * Math.max(80, w - 160);
    sy = 4;
    tx = sx + (Math.random() - 0.5) * 90;
    ty = 65 + Math.random() * Math.min(130, h * 0.2);
  } else if (placement === 'bottom') {
    sx = 80 + Math.random() * Math.max(80, w - 160);
    sy = h - 4;
    tx = sx + (Math.random() - 0.5) * 90;
    ty = h - (75 + Math.random() * Math.min(150, h * 0.22));
  } else if (placement === 'corners') {
    const left = Math.random() < 0.5;
    const top = Math.random() < 0.5;
    sx = left ? 16 : w - 16;
    sy = top ? 16 : h - 16;
    tx = left ? 70 + Math.random() * 120 : w - (70 + Math.random() * 120);
    ty = top ? 65 + Math.random() * 110 : h - (65 + Math.random() * 110);
  } else {
    // Bias launches near the glowing left/right & bottom edges so they frame the player
    const left = Math.random() < 0.5;
    sx = left ? 14 + Math.random() * 70 : w - (14 + Math.random() * 70);
    sy = h - 6;
    tx = left ? 55 + Math.random() * 120 : w - (55 + Math.random() * 120);
    ty = 70 + Math.random() * Math.max(120, h * 0.58);
  }

  const swap = Math.random() < 0.5;
  return {
    phase: 'launch',
    age: 0,
    launchDur: 0.34 + Math.random() * 0.14,
    sx,
    sy,
    tx,
    ty,
    rgb: swap ? rgb2 : rgb1,
    secondaryRgb: swap ? rgb1 : rgb2,
    sparks: [],
  };
}

function detonateFirework(fw: Firework, optimized: boolean, beatPower: number): void {
  fw.phase = 'burst';
  fw.age = 0;
  const count = optimized ? 12 : 20;
  const warmGold: Rgb = [255, 232, 168];
  const baseSpeed = 88 + beatPower * 62;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.26;
    const spd = baseSpeed * (0.48 + Math.random() * 0.72);
    const toneRoll = Math.random();
    const rgb =
      toneRoll < 0.48
        ? fw.rgb
        : toneRoll < 0.82
          ? fw.secondaryRgb
          : mixRgb(fw.rgb, warmGold, 0.7);
    fw.sparks.push({
      x: fw.tx,
      y: fw.ty,
      px: fw.tx,
      py: fw.ty,
      ppx: fw.tx,
      ppy: fw.ty,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 16,
      life: 0,
      maxLife: 0.72 + Math.random() * 0.48,
      size: 1.5 + Math.random() * 1.8,
      rgb,
    });
  }
}

// Shape helpers
function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.32);
  ctx.bezierCurveTo(x - s, y - s * 0.36, x - s * 0.52, y - s * 1.08, x, y - s * 0.42);
  ctx.bezierCurveTo(x + s * 0.52, y - s * 1.08, x + s, y - s * 0.36, x, y + s * 0.32);
  ctx.closePath();
  ctx.fill();
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
  rot: number,
) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rot + (i * Math.PI) / 4;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawCurvedPetal(ctx: CanvasRenderingContext2D, len: number, wid: number) {
  ctx.beginPath();
  ctx.moveTo(-len * 0.5, 0);
  ctx.bezierCurveTo(-len * 0.18, -wid, len * 0.34, -wid * 0.75, len * 0.52, 0);
  ctx.bezierCurveTo(len * 0.3, wid * 0.85, -len * 0.16, wid * 0.72, -len * 0.5, 0);
  ctx.closePath();
  ctx.fill();
}

function drawSnowflakeCrystal(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = rot + (i * Math.PI) / 3;
    const dx = Math.cos(a) * r;
    const dy = Math.sin(a) * r;
    ctx.moveTo(x - dx, y - dy);
    ctx.lineTo(x + dx, y + dy);
  }
  ctx.stroke();
}

// Reusable tapered spline ribbon renderer (builds smooth offset polygon -> zero dots, zero seams)
function drawTaperedRibbon(
  ctx: CanvasRenderingContext2D,
  xs: Float32Array,
  ys: Float32Array,
  nxs: Float32Array,
  nys: Float32Array,
  count: number,
  maxHalfWidth: number,
  fillStyle: CanvasGradient | string,
  lx: Float32Array,
  ly: Float32Array,
  rx: Float32Array,
  ry: Float32Array,
) {
  if (count < 3) return;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1); // 0 = head, 1 = tail
    const headRound = Math.min(1, Math.sqrt(u * 9.5 + 0.04));
    const tailTaper = Math.pow(Math.max(0, 1 - u), 0.88);
    const hw = maxHalfWidth * headRound * tailTaper;
    lx[i] = xs[i] + nxs[i] * hw;
    ly[i] = ys[i] + nys[i] * hw;
    rx[i] = xs[i] - nxs[i] * hw;
    ry[i] = ys[i] - nys[i] * hw;
  }

  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);
  for (let i = 0; i < count - 1; i++) {
    const mx = (lx[i] + lx[i + 1]) * 0.5;
    const my = (ly[i] + ly[i + 1]) * 0.5;
    ctx.quadraticCurveTo(lx[i], ly[i], mx, my);
  }
  ctx.lineTo(xs[count - 1], ys[count - 1]);
  for (let i = count - 1; i > 0; i--) {
    const mx = (rx[i] + rx[i - 1]) * 0.5;
    const my = (ry[i] + ry[i - 1]) * 0.5;
    ctx.quadraticCurveTo(rx[i], ry[i], mx, my);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

export function EdgeLightCanvas(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef<Props>(props);
  propsRef.current = props;

  const particlesRef = useRef<Particle[]>([]);
  const matrixRef = useRef<MatrixStream[]>([]);
  const boltsRef = useRef<Bolt[]>([]);
  const fireworksRef = useRef<Firework[]>([]);
  const splashesRef = useRef<Splash[]>([]);
  const snakeEmbersRef = useRef<SnakeEmber[]>([]);

  const spritesRef = useRef<
    [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] | null
  >(null);
  const colorsRef = useRef<{ rgb1: Rgb; rgb2: Rgb }>({
    rgb1: hexToRgb(props.primaryHex),
    rgb2: hexToRgb(props.secondaryHex),
  });
  const videoBlendRef = useRef<{
    primary: Rgb;
    secondary: Rgb;
    top: Rgb;
    bottom: Rgb;
    left: Rgb;
    right: Rgb;
    lastSpritePrimary: Rgb;
    lastSpriteSecondary: Rgb;
    lastSpriteTs: number;
  }>({
    primary: hexToRgb(props.primaryHex),
    secondary: hexToRgb(props.secondaryHex),
    top: hexToRgb(props.primaryHex),
    bottom: hexToRgb(props.secondaryHex),
    left: hexToRgb(props.primaryHex),
    right: hexToRgb(props.secondaryHex),
    lastSpritePrimary: hexToRgb(props.primaryHex),
    lastSpriteSecondary: hexToRgb(props.secondaryHex),
    lastSpriteTs: 0,
  });

  const restFadeRef = useRef<number>(
    props.isPlaying || props.previewActive ? 1 : props.standbyCalm ? 0.38 : 0.22,
  );
  const phaseRef = useRef<number>(0);
  const rafRef = useRef<number>(0);
  const runningRef = useRef<boolean>(false);
  const kickRef = useRef<(() => void) | null>(null);
  const reducedMotionRef = useRef<boolean>(false);

  const motionRef = useRef<MotionState>({
    smoothBass: 0,
    smoothMid: 0,
    smoothTreble: 0,
    smoothEnergy: 0,
    beatPulse: 0,
    shockwaveAge: 1,
    shockwaveActive: false,
    lastPeakTime: -1,
    lastBoltTime: -1,
    lastFireworkTime: -1,
    lastEmberTime: -1,
    elapsed: 0,
    previewTime: 0,
    prevPreviewBeat: -1,
  });

  // Pre-allocated scratch buffers (zero per-frame allocations inside tight loops)
  const scratchRef = useRef({
    sample: { x: 0, y: 0, nx: 0, ny: 0, tx: 0, ty: 0 } as PerimeterSample,
    xs: new Float32Array(MAX_RIBBON_PTS),
    ys: new Float32Array(MAX_RIBBON_PTS),
    nxs: new Float32Array(MAX_RIBBON_PTS),
    nys: new Float32Array(MAX_RIBBON_PTS),
    lx: new Float32Array(MAX_RIBBON_PTS),
    ly: new Float32Array(MAX_RIBBON_PTS),
    rx: new Float32Array(MAX_RIBBON_PTS),
    ry: new Float32Array(MAX_RIBBON_PTS),
  });

  // Track prefers-reduced-motion live
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Cache RGB + glow sprites when palette changes
  useEffect(() => {
    const rgb1 = hexToRgb(props.primaryHex);
    const rgb2 = hexToRgb(props.secondaryHex);
    colorsRef.current = { rgb1, rgb2 };
    spritesRef.current = [
      createGlowSprite(rgb1),
      createGlowSprite(rgb2),
      createGlowSprite([255, 248, 236]),
      createGlowSprite([255, 162, 58]),
    ];
    videoBlendRef.current.lastSpritePrimary = rgb1;
    videoBlendRef.current.lastSpriteSecondary = rgb2;
  }, [props.primaryHex, props.secondaryHex]);

  // Keep particle & matrix pools sized and style-tuned
  useEffect(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 720;
    const target = props.optimized ? Math.round(props.particleCount * 0.48) : props.particleCount;
    const arr = particlesRef.current;
    arr.length = 0;
    for (let i = 0; i < target; i++) {
      arr.push(makeParticle(props.style, w, h));
    }

    const matrixTarget = props.optimized ? 18 : 34;
    if (matrixRef.current.length !== matrixTarget) {
      matrixRef.current = makeMatrixStreams(matrixTarget, w, h);
    }

    // Clear stale style-specific persistent actors when switching styles
    if (props.style !== 'lightning') boltsRef.current.length = 0;
    if (props.style !== 'fireworks') fireworksRef.current.length = 0;
    if (props.style !== 'rain') splashesRef.current.length = 0;
    if (props.style !== 'snakes') snakeEmbersRef.current.length = 0;
  }, [props.particleCount, props.optimized, props.style]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let lastTs = performance.now();

    const resize = () => {
      const p = propsRef.current;
      // Soft ambient edge glows upscale cleanly via GPU bilinear filtering while cutting CPU raster & GPU texture upload by ~2.8x
      const dpr = p.optimized ? 0.5 : 0.65;
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (ts: number) => {
      const p = propsRef.current;
      if (p.windowHidden || (typeof document !== 'undefined' && document.hidden)) {
        runningRef.current = false;
        return;
      }
      const rawDt = (ts - lastTs) / 1000;
      const minStep = p.optimized ? 0.05 : 0.04;
      if (rawDt < minStep) {
        rafRef.current = requestAnimationFrame(drawFrame);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      lastTs = ts;

      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      if (!p.enabled && !p.particlesEnabled) {
        runningRef.current = false;
        return;
      }

      const reduced = reducedMotionRef.current;
      const preview = Boolean(p.previewActive);
      const active = p.isPlaying || preview;
      const calmStandby = !active && Boolean(p.standbyCalm);

      const ms = motionRef.current;
      ms.elapsed += dt;

      const baseColors = colorsRef.current;
      const liveVideoPal = p.getVideoPalette?.() ?? null;
      const vb = videoBlendRef.current;
      const colorSmooth = 1 - Math.exp(-dt * 4.2);

      const targetPrimary = liveVideoPal ? liveVideoPal.primary : baseColors.rgb1;
      const targetSecondary = liveVideoPal ? liveVideoPal.secondary : baseColors.rgb2;
      const targetTop = liveVideoPal ? liveVideoPal.top : baseColors.rgb1;
      const targetBottom = liveVideoPal ? liveVideoPal.bottom : baseColors.rgb2;
      const targetLeft = liveVideoPal ? liveVideoPal.left : baseColors.rgb1;
      const targetRight = liveVideoPal ? liveVideoPal.right : baseColors.rgb2;

      vb.primary = mixRgb(vb.primary, targetPrimary, colorSmooth);
      vb.secondary = mixRgb(vb.secondary, targetSecondary, colorSmooth);
      vb.top = mixRgb(vb.top, targetTop, colorSmooth);
      vb.bottom = mixRgb(vb.bottom, targetBottom, colorSmooth);
      vb.left = mixRgb(vb.left, targetLeft, colorSmooth);
      vb.right = mixRgb(vb.right, targetRight, colorSmooth);

      const rgb1 = vb.primary;
      const rgb2 = vb.secondary;

      // Refresh bokeh glow sprites cleanly whenever blended colors shift meaningfully
      if (spritesRef.current && ts - vb.lastSpriteTs > 350) {
        const d1 =
          Math.abs(vb.primary[0] - vb.lastSpritePrimary[0]) +
          Math.abs(vb.primary[1] - vb.lastSpritePrimary[1]) +
          Math.abs(vb.primary[2] - vb.lastSpritePrimary[2]);
        const d2 =
          Math.abs(vb.secondary[0] - vb.lastSpriteSecondary[0]) +
          Math.abs(vb.secondary[1] - vb.lastSpriteSecondary[1]) +
          Math.abs(vb.secondary[2] - vb.lastSpriteSecondary[2]);
        if (d1 > 34 || d2 > 34) {
          spritesRef.current[0] = createGlowSprite(vb.primary);
          spritesRef.current[1] = createGlowSprite(vb.secondary);
          vb.lastSpritePrimary = vb.primary;
          vb.lastSpriteSecondary = vb.secondary;
          vb.lastSpriteTs = ts;
        }
      }

      // Determine audio metrics: real metrics when playing, synthetic 118 BPM groove when previewActive
      let rawBass = 0;
      let rawMid = 0;
      let rawTreble = 0;
      let rawEnergy = 0;
      let rawPeak = false;

      if (p.isPlaying) {
        const m = p.getMetrics();
        rawBass = m.bass;
        rawMid = m.mid;
        rawTreble = m.treble;
        rawEnergy = m.energy;
        rawPeak = m.peak;
      } else if (preview) {
        ms.previewTime += dt;
        const beatsPerSec = 118 / 60;
        const beatPos = ms.previewTime * beatsPerSec;
        const beatIdx = Math.floor(beatPos);
        const beatFrac = beatPos - beatIdx;
        const kick = Math.pow(Math.max(0, 1 - beatFrac * 1.45), 2.8);
        const barAccent = beatIdx % 4 === 0 ? 1.18 : beatIdx % 2 === 0 ? 1.0 : 0.78;
        rawBass = clamp(0.16 + kick * 0.68 * barAccent, 0, 1);
        rawMid = clamp(0.24 + 0.36 * Math.sin(beatFrac * Math.PI) + 0.12 * Math.sin(ms.previewTime * 1.7), 0, 1);
        rawTreble = clamp(0.2 + 0.28 * (0.5 + 0.5 * Math.sin(ms.previewTime * 7.4)), 0, 1);
        rawEnergy = clamp(0.36 + kick * 0.38 + rawMid * 0.22, 0, 1);
        if (beatIdx !== ms.prevPreviewBeat) {
          ms.prevPreviewBeat = beatIdx;
          // Trigger peak on downbeats and occasional off-beats for lively preview
          rawPeak = beatIdx % 2 === 0 || beatIdx % 5 === 0;
        }
      }

      // Smooth rest-fade envelope
      const targetFade = active ? 1 : calmStandby ? 0.38 : 0.22;
      const fadeRate = active ? 10.5 : calmStandby ? 3.2 : 4.5;
      restFadeRef.current += (targetFade - restFadeRef.current) * (1 - Math.exp(-dt * fadeRate));

      // Smooth beat envelopes (fast attack, graceful exponential decay -> zero harsh jitter)
      const atkBass = 1 - Math.exp(-dt * 24);
      const decBass = 1 - Math.exp(-dt * 6.2);
      const targetBass = active ? clamp(rawBass * p.reactivity, 0, 1.65) : 0;
      ms.smoothBass += (targetBass - ms.smoothBass) * (targetBass > ms.smoothBass ? atkBass : decBass);

      const atkMid = 1 - Math.exp(-dt * 18);
      const decMid = 1 - Math.exp(-dt * 5.0);
      const targetMid = active ? clamp(rawMid * p.reactivity, 0, 1.4) : 0;
      ms.smoothMid += (targetMid - ms.smoothMid) * (targetMid > ms.smoothMid ? atkMid : decMid);

      const atkTreble = 1 - Math.exp(-dt * 20);
      const decTreble = 1 - Math.exp(-dt * 5.8);
      const targetTreble = active ? clamp(rawTreble * p.reactivity, 0, 1.35) : 0;
      ms.smoothTreble +=
        (targetTreble - ms.smoothTreble) * (targetTreble > ms.smoothTreble ? atkTreble : decTreble);

      const targetEnergy = active ? clamp(rawEnergy * p.reactivity, 0, 1.5) : 0;
      ms.smoothEnergy += (targetEnergy - ms.smoothEnergy) * (1 - Math.exp(-dt * 7.2));

      // Peak trigger with minimum debounce so shockwaves / flashes breathe cleanly
      const peakTriggered = active && rawPeak && ms.elapsed - ms.lastPeakTime > 0.2;
      if (peakTriggered) {
        ms.lastPeakTime = ms.elapsed;
        ms.beatPulse = Math.min(1.25, 0.78 + ms.smoothBass * 0.42);
        ms.shockwaveAge = 0;
        ms.shockwaveActive = true;
      } else {
        ms.beatPulse *= Math.exp(-dt * 5.2);
      }

      if (ms.shockwaveActive) {
        ms.shockwaveAge += dt * (1.2 + p.speed * 0.35);
        if (ms.shockwaveAge >= 1) ms.shockwaveActive = false;
      }

      // Advance phase smoothly
      const motionScale = reduced ? 0.25 : 1;
      if (active) {
        phaseRef.current += dt * p.speed * motionScale * (1.15 + ms.smoothEnergy * 2.15);
      } else if (calmStandby) {
        phaseRef.current += dt * 0.38 * motionScale;
      }
      const t = phaseRef.current;

      const beatPower = ms.smoothBass;
      const midPower = ms.smoothMid;
      const beatDecay = ms.beatPulse;

      // Style-specific global breathing / pulse modulation
      let breathMult = 1;
      if (p.style === 'breathing' || calmStandby) {
        const breathCycle = 0.5 - 0.5 * Math.cos(t * (calmStandby ? 0.95 : 1.15));
        const easedBreath = breathCycle * breathCycle * (3 - 2 * breathCycle);
        breathMult = calmStandby ? 0.55 + 0.45 * easedBreath : 0.48 + 0.62 * easedBreath;
      }

      const flashBoost =
        p.style === 'beat-flash' && !reduced
          ? beatDecay * 0.72
          : p.style === 'pulse'
            ? beatDecay * 0.46
            : p.style === 'lightning' && !reduced
              ? beatDecay * 0.24
              : 0;

      const stylePulse =
        p.style === 'pulse' || p.style === 'beat-flash'
          ? beatPower * 0.78
          : p.style === 'breathing'
            ? beatPower * 0.28
            : beatPower * 0.46;

      const effIntensity = clamp(
        p.intensity * restFadeRef.current * breathMult * (0.76 + stylePulse + flashBoost),
        0,
        1.78,
      );

      // Dynamic chromatic palette harmonies
      const waveA = (Math.sin(t * 0.92) + 1) * 0.5;
      const waveB = (Math.cos(t * 0.78 + 1.15) + 1) * 0.5;
      const colorShiftAmt =
        p.style === 'aurora' || p.style === 'prism' || p.style === 'ocean' ? 0.85 : 0.3;
      const mixA = mixRgb(rgb1, rgb2, waveA * colorShiftAmt);
      const mixB = mixRgb(rgb2, rgb1, waveB * colorShiftAmt);

      const outerSpread = (p.thickness * 2.25 + p.softness * 2.1) * (0.9 + beatPower * 0.52);
      const innerSpread = (p.thickness * 0.82 + p.softness * 0.44) * (0.88 + beatPower * 0.44);

      // =====================================================================
      // LAYER 1: AMBIENT CHROMATIC BED (Volumetric Edge Illumination + Bezel)
      // =====================================================================
      if (p.enabled) {
        const drawVolumetricEdge = (
          x0: number,
          y0: number,
          x1: number,
          y1: number,
          rx: number,
          ry: number,
          rw: number,
          rh: number,
          rgb: Rgb,
          alpha: number,
        ) => {
          if (alpha <= 0.004) return;
          const grad = ctx.createLinearGradient(x0, y0, x1, y1);
          grad.addColorStop(0, rgba(rgb, alpha));
          grad.addColorStop(0.24, rgba(rgb, alpha * 0.52));
          grad.addColorStop(0.56, rgba(rgb, alpha * 0.16));
          grad.addColorStop(1, rgba(rgb, 0));
          ctx.fillStyle = grad;
          ctx.fillRect(rx, ry, rw, rh);
        };

        const tuneEdgeTint = (base: Rgb, alt: Rgb): Rgb =>
          p.style === 'fire'
            ? mixRgb(base, [255, 118, 34], 0.52)
            : p.style === 'matrix'
              ? mixRgb(base, [34, 197, 94], 0.62)
              : p.style === 'ocean'
                ? mixRgb(base, [14, 165, 233], 0.44)
                : p.style === 'snow'
                  ? mixRgb(base, [186, 230, 253], 0.42)
                  : liveVideoPal
                    ? mixRgb(base, alt, waveA * 0.14)
                    : base;

        const bedRgbA: Rgb = tuneEdgeTint(mixA, mixB);
        const bedRgbB: Rgb = tuneEdgeTint(mixB, mixA);
        const edgeTopRgb: Rgb = liveVideoPal ? tuneEdgeTint(vb.top, vb.primary) : bedRgbA;
        const edgeBottomRgb: Rgb = liveVideoPal ? tuneEdgeTint(vb.bottom, vb.secondary) : bedRgbB;
        const edgeLeftRgb: Rgb = liveVideoPal ? tuneEdgeTint(vb.left, vb.primary) : bedRgbA;
        const edgeRightRgb: Rgb = liveVideoPal ? tuneEdgeTint(vb.right, vb.secondary) : bedRgbB;

        // Slightly restrain bed on hero-heavy styles so hero art pops with depth
        const bedScale =
          p.style === 'lightning' || p.style === 'snakes' || p.style === 'laser'
            ? 0.76
            : p.style === 'fire' || p.style === 'aurora'
              ? 0.84
              : 1.0;

        const outerAlpha = Math.min(0.84, 0.5 * effIntensity * bedScale);
        const innerAlpha = Math.min(0.92, 0.64 * effIntensity * bedScale);

        if (p.placement === 'all' || p.placement === 'top') {
          drawVolumetricEdge(0, 0, 0, outerSpread, 0, 0, w, outerSpread, edgeTopRgb, outerAlpha);
          drawVolumetricEdge(0, 0, 0, innerSpread, 0, 0, w, innerSpread, liveVideoPal ? vb.top : rgb1, innerAlpha * 0.68);
        }
        if (p.placement === 'all' || p.placement === 'bottom') {
          drawVolumetricEdge(0, h, 0, h - outerSpread, 0, h - outerSpread, w, outerSpread, edgeBottomRgb, outerAlpha);
          drawVolumetricEdge(0, h, 0, h - innerSpread, 0, h - innerSpread, w, innerSpread, liveVideoPal ? vb.bottom : rgb2, innerAlpha * 0.68);
        }
        if (p.placement === 'all' || p.placement === 'sides') {
          const sideSpread = outerSpread * 1.16;
          drawVolumetricEdge(0, 0, sideSpread, 0, 0, 0, sideSpread, h, edgeLeftRgb, outerAlpha * 0.96);
          drawVolumetricEdge(0, 0, innerSpread, 0, 0, 0, innerSpread, h, liveVideoPal ? vb.left : rgb1, innerAlpha * 0.72);
          drawVolumetricEdge(w, 0, w - sideSpread, 0, w - sideSpread, 0, sideSpread, h, edgeRightRgb, outerAlpha * 0.96);
          drawVolumetricEdge(w, 0, w - innerSpread, 0, w - innerSpread, 0, innerSpread, h, liveVideoPal ? vb.right : rgb2, innerAlpha * 0.72);
        }

        // Traveling chromatic side blooms & corner anchors
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        if (p.placement === 'all' || p.placement === 'sides') {
          const leftY = h * (0.5 + 0.36 * Math.sin(t * 0.72));
          const rightY = h * (0.5 + 0.36 * Math.cos(t * 0.66 + 0.9));
          const sideRad = (132 + p.softness * 2.25) * (0.9 + beatPower * 0.5);
          const sideGlowAlpha = Math.min(0.62, 0.33 * effIntensity * bedScale);

          const lg = ctx.createRadialGradient(0, leftY, 6, 0, leftY, sideRad);
          lg.addColorStop(0, rgba(edgeLeftRgb, sideGlowAlpha));
          lg.addColorStop(0.45, rgba(edgeTopRgb, sideGlowAlpha * 0.34));
          lg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = lg;
          ctx.fillRect(0, leftY - sideRad, sideRad, sideRad * 2);

          const rg = ctx.createRadialGradient(w, rightY, 6, w, rightY, sideRad);
          rg.addColorStop(0, rgba(edgeRightRgb, sideGlowAlpha));
          rg.addColorStop(0.45, rgba(edgeBottomRgb, sideGlowAlpha * 0.34));
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = rg;
          ctx.fillRect(w - sideRad, rightY - sideRad, sideRad, sideRad * 2);
        }

        if (p.placement === 'all' || p.placement === 'corners') {
          const rad = p.placement === 'corners' ? outerSpread * 2.45 : outerSpread * 1.4;
          const cornerAlpha = Math.min(
            0.76,
            (p.placement === 'corners' ? 0.64 : 0.28) * effIntensity * bedScale,
          );
          const c0 = ctx.createRadialGradient(0, 0, 4, 0, 0, rad);
          c0.addColorStop(0, rgba(mixRgb(edgeTopRgb, edgeLeftRgb, 0.5), cornerAlpha));
          c0.addColorStop(1, rgba(edgeLeftRgb, 0));
          ctx.fillStyle = c0;
          ctx.fillRect(0, 0, rad, rad);

          const c1 = ctx.createRadialGradient(w, 0, 4, w, 0, rad);
          c1.addColorStop(0, rgba(mixRgb(edgeTopRgb, edgeRightRgb, 0.5), cornerAlpha));
          c1.addColorStop(1, rgba(edgeRightRgb, 0));
          ctx.fillStyle = c1;
          ctx.fillRect(w - rad, 0, rad, rad);

          const c2 = ctx.createRadialGradient(0, h, 4, 0, h, rad);
          c2.addColorStop(0, rgba(mixRgb(edgeBottomRgb, edgeLeftRgb, 0.5), cornerAlpha));
          c2.addColorStop(1, rgba(edgeLeftRgb, 0));
          ctx.fillStyle = c2;
          ctx.fillRect(0, h - rad, rad, rad);

          const c3 = ctx.createRadialGradient(w, h, 4, w, h, rad);
          c3.addColorStop(0, rgba(mixRgb(edgeBottomRgb, edgeRightRgb, 0.5), cornerAlpha));
          c3.addColorStop(1, rgba(edgeRightRgb, 0));
          ctx.fillStyle = c3;
          ctx.fillRect(w - rad, h - rad, rad, rad);
        }
        ctx.restore();

        // Multi-pass luminous bezel filament (when placement === 'all')
        if (p.placement === 'all') {
          const pad = 2.5;
          const rad = 16;
          const shift = 0.28 * Math.sin(t * 0.55);
          const strokeGrad = ctx.createLinearGradient(w * (0.2 + shift), 0, w * (0.8 - shift), h);
          if (p.style === 'prism') {
            const h0 = (t * 48) % 360;
            strokeGrad.addColorStop(0, `hsla(${h0}, 95%, 66%, ${Math.min(1, 0.92 * effIntensity).toFixed(3)})`);
            strokeGrad.addColorStop(0.33, `hsla(${(h0 + 115) % 360}, 95%, 68%, ${Math.min(1, 0.92 * effIntensity).toFixed(3)})`);
            strokeGrad.addColorStop(0.66, `hsla(${(h0 + 230) % 360}, 95%, 66%, ${Math.min(1, 0.92 * effIntensity).toFixed(3)})`);
            strokeGrad.addColorStop(1, `hsla(${h0}, 95%, 66%, ${Math.min(1, 0.92 * effIntensity).toFixed(3)})`);
          } else {
            strokeGrad.addColorStop(0, rgba(bedRgbA, Math.min(1, 0.92 * effIntensity)));
            strokeGrad.addColorStop(0.5, `rgba(255,255,255,${Math.min(0.88, (0.38 + beatPower * 0.44) * effIntensity).toFixed(3)})`);
            strokeGrad.addColorStop(1, rgba(bedRgbB, Math.min(1, 0.92 * effIntensity)));
          }

          ctx.beginPath();
          ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, rad);
          ctx.strokeStyle = rgba(bedRgbA, Math.min(0.42, 0.22 * effIntensity));
          ctx.lineWidth = Math.max(7, p.softness * 0.38 + beatPower * 9);
          ctx.stroke();
          ctx.strokeStyle = rgba(bedRgbB, Math.min(0.64, 0.36 * effIntensity));
          ctx.lineWidth = Math.max(3.2, p.softness * 0.14 + beatPower * 4);
          ctx.stroke();
          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = 2 + beatPower * 1.9;
          ctx.stroke();
          ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.68, (0.2 + beatPower * 0.35 + beatDecay * 0.22) * effIntensity).toFixed(3)})`;
          ctx.lineWidth = 0.95;
          ctx.stroke();
        }

        // =====================================================================
        // LAYER 2: HERO PERIMETER & EDGE MOTION (Style-Specific Art Direction)
        // =====================================================================
        const heroFade = clamp((restFadeRef.current - 0.18) / 0.82, 0, 1);
        const scratch = scratchRef.current;

        if (heroFade > 0.02 && !calmStandby) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';

          // ----- 1. SNAKES: Continuous tapered luminous spline ribbons + head flare + trailing embers -----
          if (p.style === 'snakes') {
            const pad = 6;
            const cornerRad = 18;
            const perimeter = getRoundedPerimeterLength(w, h, pad, cornerRad);
            const runners = p.optimized ? 2 : 3;
            const pts = p.optimized ? 28 : 42;
            const ribbonLen = Math.min(perimeter * 0.23, 360 + p.thickness * 8.5 + beatPower * 90);
            const travelSpeed = (220 + p.thickness * 2.2) * (reduced ? 0.3 : 1);

            for (let s = 0; s < runners; s++) {
              const headDist = t * travelSpeed + s * (perimeter / runners);
              const snakeColor = s % 2 === 0 ? mixA : mixB;
              const tailColor = s % 2 === 0 ? mixB : mixA;
              const baseInset = 6 + p.thickness * 0.28;
              const slitherAmp = (reduced ? 3 : 9 + p.thickness * 0.26 + beatPower * 9);

              let visAccum = 0;
              for (let i = 0; i < pts; i++) {
                const u = i / (pts - 1);
                sampleRoundedPerimeter(headDist - u * ribbonLen, w, h, pad, cornerRad, scratch.sample);
                const bodyWaveEnv = Math.sin(u * Math.PI);
                const slither =
                  baseInset + slitherAmp * Math.sin(u * 10.5 - t * 5.8 + s * 2.3) * (0.22 + 0.78 * bodyWaveEnv);
                const px = scratch.sample.x + scratch.sample.nx * slither;
                const py = scratch.sample.y + scratch.sample.ny * slither;
                scratch.xs[i] = px;
                scratch.ys[i] = py;
                scratch.nxs[i] = scratch.sample.nx;
                scratch.nys[i] = scratch.sample.ny;
                if (i % 6 === 0) {
                  visAccum += placementVisibility(px, py, w, h, p.placement);
                }
              }

              const placeAlpha = p.placement === 'all' ? 1 : clamp(visAccum / Math.ceil(pts / 6), 0, 1);
              if (placeAlpha <= 0.02) continue;

              const hx = scratch.xs[0];
              const hy = scratch.ys[0];
              const tx = scratch.xs[pts - 1];
              const ty = scratch.ys[pts - 1];
              const aMult = effIntensity * heroFade * placeAlpha;

              // Pass 1: Wide soft atmospheric aura
              const auraGrad = ctx.createLinearGradient(hx, hy, tx, ty);
              auraGrad.addColorStop(0, rgba(snakeColor, 0.34 * aMult));
              auraGrad.addColorStop(0.55, rgba(tailColor, 0.16 * aMult));
              auraGrad.addColorStop(1, rgba(tailColor, 0));
              drawTaperedRibbon(
                ctx,
                scratch.xs,
                scratch.ys,
                scratch.nxs,
                scratch.nys,
                pts,
                14 + p.thickness * 0.42 + beatPower * 7,
                auraGrad,
                scratch.lx,
                scratch.ly,
                scratch.rx,
                scratch.ry,
              );

              // Pass 2: Saturated luminous chromatic body
              const bodyGrad = ctx.createLinearGradient(hx, hy, tx, ty);
              bodyGrad.addColorStop(0, rgba(mixRgb(snakeColor, [255, 255, 255], 0.35), 0.88 * aMult));
              bodyGrad.addColorStop(0.35, rgba(snakeColor, 0.76 * aMult));
              bodyGrad.addColorStop(0.78, rgba(tailColor, 0.34 * aMult));
              bodyGrad.addColorStop(1, rgba(tailColor, 0));
              drawTaperedRibbon(
                ctx,
                scratch.xs,
                scratch.ys,
                scratch.nxs,
                scratch.nys,
                pts,
                5.2 + p.thickness * 0.16 + beatPower * 3.2,
                bodyGrad,
                scratch.lx,
                scratch.ly,
                scratch.rx,
                scratch.ry,
              );

              // Pass 3: Crisp white-hot inner core spine
              const coreGrad = ctx.createLinearGradient(hx, hy, tx, ty);
              coreGrad.addColorStop(0, `rgba(255,255,255,${clamp(0.96 * aMult, 0, 1).toFixed(3)})`);
              coreGrad.addColorStop(0.42, rgba(mixRgb(snakeColor, [255, 255, 255], 0.72), 0.56 * aMult));
              coreGrad.addColorStop(1, 'rgba(255,255,255,0)');
              drawTaperedRibbon(
                ctx,
                scratch.xs,
                scratch.ys,
                scratch.nxs,
                scratch.nys,
                pts,
                1.8 + beatPower * 1.4,
                coreGrad,
                scratch.lx,
                scratch.ly,
                scratch.rx,
                scratch.ry,
              );

              // Articulated glowing head flare
              const headRad = 22 + p.thickness * 0.5 + beatPower * 14;
              const hg = ctx.createRadialGradient(hx, hy, 1, hx, hy, headRad);
              hg.addColorStop(0, `rgba(255,255,255,${clamp(0.98 * aMult, 0, 1).toFixed(3)})`);
              hg.addColorStop(0.24, rgba(snakeColor, 0.72 * aMult));
              hg.addColorStop(0.6, rgba(snakeColor, 0.2 * aMult));
              hg.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = hg;
              ctx.fillRect(hx - headRad, hy - headRad, headRad * 2, headRad * 2);

              // Spawn subtle trailing embers along ribbon body
              if (active && !reduced && ms.elapsed - ms.lastEmberTime > 0.045 && snakeEmbersRef.current.length < (p.optimized ? 18 : 36)) {
                const idx = 2 + Math.floor(Math.random() * Math.max(4, pts * 0.45));
                snakeEmbersRef.current.push({
                  x: scratch.xs[idx],
                  y: scratch.ys[idx],
                  vx: scratch.nxs[idx] * (16 + Math.random() * 26) + (Math.random() - 0.5) * 18,
                  vy: scratch.nys[idx] * (16 + Math.random() * 26) + (Math.random() - 0.5) * 18,
                  age: 0,
                  maxAge: 0.45 + Math.random() * 0.45,
                  r: 1.4 + Math.random() * 2.1,
                  rgb: snakeColor,
                });
              }
            }
            if (active && ms.elapsed - ms.lastEmberTime > 0.045) {
              ms.lastEmberTime = ms.elapsed;
            }

            // Update & draw trailing embers
            const embers = snakeEmbersRef.current;
            for (let i = embers.length - 1; i >= 0; i--) {
              const e = embers[i];
              e.age += dt;
              if (e.age >= e.maxAge) {
                embers.splice(i, 1);
                continue;
              }
              e.x += e.vx * dt;
              e.y += e.vy * dt;
              e.vx *= 1 - dt * 2.2;
              e.vy *= 1 - dt * 2.2;
              const u = 1 - e.age / e.maxAge;
              const ea = u * u * 0.85 * effIntensity * heroFade;
              const er = e.r * (2.6 + u * 2.4);
              const eg = ctx.createRadialGradient(e.x, e.y, 0.5, e.x, e.y, er);
              eg.addColorStop(0, `rgba(255,255,255,${ea.toFixed(3)})`);
              eg.addColorStop(0.4, rgba(e.rgb, ea * 0.72));
              eg.addColorStop(1, rgba(e.rgb, 0));
              ctx.fillStyle = eg;
              ctx.fillRect(e.x - er, e.y - er, er * 2, er * 2);
            }
          }

          // ----- 2. LIGHTNING: Stateful persistent branched plasma bolts (~650ms lifecycle) -----
          else if (p.style === 'lightning') {
            const bolts = boltsRef.current;
            const cooldown = reduced ? 1.8 : clamp(0.32 / Math.max(0.45, p.speed * 0.75), 0.18, 0.55);
            const idleInterval = reduced ? 2.4 : clamp(1.05 / Math.max(0.45, p.speed * 0.8), 0.55, 1.45);
            const shouldSpawn =
              active &&
              bolts.length < (p.optimized ? 3 : 5) &&
              ((peakTriggered && ms.elapsed - ms.lastBoltTime > cooldown) ||
                ms.elapsed - ms.lastBoltTime > idleInterval);

            if (shouldSpawn) {
              ms.lastBoltTime = ms.elapsed;
              bolts.push(spawnPlasmaBolt(ms.elapsed, w, h, p.placement, rgb1, rgb2, p.thickness));
            }

            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            for (let b = bolts.length - 1; b >= 0; b--) {
              const bolt = bolts[b];
              const age = ms.elapsed - bolt.createdAt;
              if (age >= bolt.duration) {
                bolts.splice(b, 1);
                continue;
              }

              // Multi-stage lifecycle:
              // 0..45ms: sharp progressive strike
              // 45..225ms: luminous ionization hold with subtle crackle shimmer
              // 225..duration: exponential decay afterglow
              const strikeDur = 0.045;
              const holdEnd = 0.225;
              let reveal = 1;
              let plasmaAlpha = 1;
              let coreAlpha = 1;
              let haloAlpha = 1;
              let crackle = 0;

              if (age < strikeDur) {
                const u = age / strikeDur;
                reveal = easeOutCubic(u);
                plasmaAlpha = 0.45 + 0.7 * u;
                coreAlpha = 0.65 + 0.45 * u;
                haloAlpha = 0.55 + 0.55 * u;
                crackle = reduced ? 0 : 1.4;
              } else if (age < holdEnd) {
                const shimmer = reduced
                  ? 0.94
                  : 0.84 + 0.16 * Math.sin(age * 112 + bolt.seed) * Math.cos(age * 67 + bolt.seed);
                plasmaAlpha = shimmer;
                coreAlpha = shimmer * 0.98;
                haloAlpha = 0.78 + 0.22 * shimmer;
                crackle = reduced ? 0 : 1.15;
              } else {
                const decayU = (age - holdEnd) / Math.max(0.05, bolt.duration - holdEnd);
                const expFade = Math.exp(-decayU * 4.0) * (1 - decayU * 0.12);
                plasmaAlpha = expFade * 0.92;
                coreAlpha = Math.exp(-decayU * 6.2) * 0.95; // white core cools faster than chromatic aura
                haloAlpha = Math.exp(-decayU * 3.1) * 0.78; // glass illumination lingers
                crackle = reduced ? 0 : 0.45 * expFade;
              }

              const stageScale = effIntensity * heroFade * (reduced ? 0.55 : 1);

              // Localized chromatic edge halo blooms illuminating the glass
              const haloRad = (120 + p.softness * 2.2 + p.thickness * 1.6) * (0.85 + haloAlpha * 0.35);
              const haloPts: Array<[number, number, number]> = [
                [bolt.originX, bolt.originY, 0.52],
                [bolt.midX, bolt.midY, 0.38],
                [bolt.endX, bolt.endY, 0.28],
              ];
              for (let hi = 0; hi < haloPts.length; hi++) {
                const [hx, hy, mult] = haloPts[hi];
                const a = clamp(haloAlpha * mult * stageScale, 0, 0.68);
                if (a <= 0.01) continue;
                const r = haloRad * (hi === 0 ? 1 : 0.82);
                const hg = ctx.createRadialGradient(hx, hy, 4, hx, hy, r);
                hg.addColorStop(0, rgba(mixRgb(bolt.rgb, [255, 255, 255], 0.32), a));
                hg.addColorStop(0.4, rgba(bolt.rgb, a * 0.42));
                hg.addColorStop(1, rgba(bolt.rgb, 0));
                ctx.fillStyle = hg;
                ctx.fillRect(hx - r, hy - r, r * 2, r * 2);
              }

              // Draw main trunk + secondary branches in 3 additive passes
              for (let bi = 0; bi < bolt.branches.length; bi++) {
                const br = bolt.branches[bi];
                if (reveal < br.startProgress) continue;
                const localReveal = clamp(
                  (reveal - br.startProgress) / Math.max(0.08, 1 - br.startProgress),
                  0,
                  1,
                );
                const maxIdx = Math.max(1, Math.floor((br.count - 1) * localReveal));

                const traceBranch = (jitterAmp: number) => {
                  ctx.beginPath();
                  ctx.moveTo(br.xs[0], br.ys[0]);
                  for (let i = 1; i <= maxIdx; i++) {
                    const jx =
                      jitterAmp > 0 && i < maxIdx
                        ? Math.sin(age * 90 + i * 3.7 + bolt.seed) * jitterAmp
                        : 0;
                    const jy =
                      jitterAmp > 0 && i < maxIdx
                        ? Math.cos(age * 83 + i * 4.3 + bolt.seed) * jitterAmp
                        : 0;
                    ctx.lineTo(br.xs[i] + jx, br.ys[i] + jy);
                  }
                  ctx.stroke();
                };

                // Pass 1: Wide outer ionized glow
                ctx.strokeStyle = rgba(bolt.rgb, clamp(0.32 * plasmaAlpha * stageScale, 0, 0.85));
                ctx.lineWidth = (13 + p.thickness * 0.22) * br.widthScale;
                traceBranch(0);

                // Pass 2: Saturated electric plasma body
                ctx.strokeStyle = rgba(
                  mixRgb(bolt.rgb, [235, 246, 255], 0.35),
                  clamp(0.8 * plasmaAlpha * stageScale, 0, 0.98),
                );
                ctx.lineWidth = (4.6 + p.thickness * 0.08) * br.widthScale;
                traceBranch(crackle * 0.7);

                // Pass 3: Razor white-hot arc core
                if (coreAlpha > 0.04) {
                  ctx.strokeStyle = `rgba(255,255,255,${clamp(0.98 * coreAlpha * stageScale, 0, 1).toFixed(3)})`;
                  ctx.lineWidth = Math.max(1.0, 2.0 * br.widthScale);
                  traceBranch(crackle);
                }
              }
            }
          }

          // ----- 3. FIRE: Multi-harmonic buoyant heat tongues + temperature gradient -----
          else if (p.style === 'fire') {
            const drawFlameStrip = (
              edge: 'bottom' | 'left' | 'right' | 'top',
              baseHeight: number,
              colorInner: Rgb,
              colorMid: Rgb,
              colorOuter: Rgb,
              alphaScale: number,
              freqScale: number,
              phaseOffset: number,
            ) => {
              const steps = p.optimized ? 22 : 38;
              const isHoriz = edge === 'bottom' || edge === 'top';
              const span = isHoriz ? w : h;

              ctx.beginPath();
              if (edge === 'bottom') ctx.moveTo(0, h);
              else if (edge === 'top') ctx.moveTo(0, 0);
              else if (edge === 'left') ctx.moveTo(0, 0);
              else ctx.moveTo(w, 0);

              for (let i = 0; i <= steps; i++) {
                const u = i / steps;
                const pos = u * span;
                const h1 = Math.sin(u * 13 * freqScale - t * 3.6 + phaseOffset);
                const h2 = 0.55 * Math.sin(u * 27 * freqScale + t * 5.2 + phaseOffset * 1.7);
                const h3 = 0.3 * Math.cos(u * 43 * freqScale - t * 7.4 + phaseOffset * 0.6);
                const wave = 0.52 + 0.48 * ((h1 + h2 + h3) / 1.85);
                // Side flames rise taller toward bottom half for natural buoyancy
                const buoyancy = isHoriz ? 1 : 0.45 + 0.75 * u;
                const depth = baseHeight * buoyancy * (0.42 + wave * 0.92);

                const px =
                  edge === 'left' ? depth : edge === 'right' ? w - depth : pos;
                const py =
                  edge === 'bottom' ? h - depth : edge === 'top' ? depth : pos;
                ctx.lineTo(px, py);
              }

              if (edge === 'bottom') {
                ctx.lineTo(w, h);
              } else if (edge === 'top') {
                ctx.lineTo(w, 0);
              } else if (edge === 'left') {
                ctx.lineTo(0, h);
              } else {
                ctx.lineTo(w, h);
              }
              ctx.closePath();

              const g =
                edge === 'bottom'
                  ? ctx.createLinearGradient(0, h, 0, h - baseHeight * 1.45)
                  : edge === 'top'
                    ? ctx.createLinearGradient(0, 0, 0, baseHeight * 1.45)
                    : edge === 'left'
                      ? ctx.createLinearGradient(0, 0, baseHeight * 1.45, 0)
                      : ctx.createLinearGradient(w, 0, w - baseHeight * 1.45, 0);

              const a = clamp(alphaScale * effIntensity * heroFade, 0, 0.9);
              g.addColorStop(0, rgba(colorInner, a));
              g.addColorStop(0.32, rgba(colorMid, a * 0.72));
              g.addColorStop(0.72, rgba(colorOuter, a * 0.28));
              g.addColorStop(1, rgba(colorOuter, 0));
              ctx.fillStyle = g;
              ctx.fill();
            };

            const emberRed = mixRgb([220, 38, 38], rgb2, 0.28);
            const moltenAmber = mixRgb([251, 146, 60], rgb1, 0.25);
            const creamGold: Rgb = [255, 245, 208];
            const flameH = (44 + p.thickness * 1.6 + p.softness * 0.85) * (0.9 + beatPower * 0.65);

            const edges: Array<'bottom' | 'left' | 'right' | 'top'> =
              p.placement === 'top'
                ? ['top']
                : p.placement === 'bottom'
                  ? ['bottom']
                  : p.placement === 'sides'
                    ? ['left', 'right']
                    : ['bottom', 'left', 'right'];

            for (let ei = 0; ei < edges.length; ei++) {
              const edge = edges[ei];
              const scale = edge === 'bottom' || edges.length === 1 ? 1.0 : 0.76;
              drawFlameStrip(edge, flameH * 1.25 * scale, moltenAmber, emberRed, emberRed, 0.56, 0.9, ei * 1.9);
              drawFlameStrip(edge, flameH * 0.84 * scale, creamGold, moltenAmber, emberRed, 0.64, 1.35, ei * 3.1 + 1.2);
              drawFlameStrip(edge, flameH * 0.44 * scale, [255, 252, 238], creamGold, moltenAmber, 0.72, 1.8, ei * 2.4 + 2.6);
            }
          }

          // ----- 4. AURORA: Silky overlapping iridescent light curtains -----
          else if (p.style === 'aurora') {
            const cyanHarmonic = mixRgb(rgb1, [52, 211, 153], 0.46);
            const violetHarmonic = mixRgb(rgb2, [167, 139, 250], 0.44);
            const ribbonDepth = (92 + p.thickness * 2.1 + p.softness * 1.55) * (0.9 + beatPower * 0.45);
            const steps = p.optimized ? 22 : 36;

            const drawCurtain = (
              edge: 'top' | 'bottom' | 'left' | 'right',
              bandIdx: number,
              cA: Rgb,
              cB: Rgb,
            ) => {
              const isHoriz = edge === 'top' || edge === 'bottom';
              const span = isHoriz ? w : h;
              const phase = t * (0.55 + bandIdx * 0.18) + bandIdx * 2.1;

              ctx.beginPath();
              if (edge === 'top') ctx.moveTo(0, 0);
              else if (edge === 'bottom') ctx.moveTo(0, h);
              else if (edge === 'left') ctx.moveTo(0, 0);
              else ctx.moveTo(w, 0);

              for (let i = 0; i <= steps; i++) {
                const u = i / steps;
                const pos = u * span;
                const fold =
                  Math.sin(u * 5.2 + phase) * 0.55 +
                  Math.sin(u * 11.4 - phase * 1.35) * 0.3 +
                  Math.cos(u * 2.7 + phase * 0.6) * 0.15;
                const cornerTaper = Math.pow(Math.sin(u * Math.PI), 0.45);
                const reach =
                  ribbonDepth *
                  (0.42 + 0.44 * (0.5 + 0.5 * fold)) *
                  (0.84 + bandIdx * 0.1) *
                  (0.28 + 0.72 * cornerTaper);

                const px = edge === 'left' ? reach : edge === 'right' ? w - reach : pos;
                const py = edge === 'top' ? reach : edge === 'bottom' ? h - reach : pos;
                ctx.lineTo(px, py);
              }

              if (edge === 'top') ctx.lineTo(w, 0);
              else if (edge === 'bottom') ctx.lineTo(w, h);
              else if (edge === 'left') ctx.lineTo(0, h);
              else ctx.lineTo(w, h);
              ctx.closePath();

              const gradSpan = ribbonDepth * 0.96;
              const grad =
                edge === 'top'
                  ? ctx.createLinearGradient(0, 0, 0, gradSpan)
                  : edge === 'bottom'
                    ? ctx.createLinearGradient(0, h, 0, h - gradSpan)
                    : edge === 'left'
                      ? ctx.createLinearGradient(0, 0, gradSpan, 0)
                      : ctx.createLinearGradient(w, 0, w - gradSpan, 0);

              const alpha = clamp((0.17 - bandIdx * 0.03) * effIntensity * heroFade, 0, 0.34);
              grad.addColorStop(0, rgba(cA, alpha));
              grad.addColorStop(0.28, rgba(cB, alpha * 0.62));
              grad.addColorStop(0.62, rgba(mixRgb(cA, cB, 0.5), alpha * 0.16));
              grad.addColorStop(0.86, rgba(cB, alpha * 0.03));
              grad.addColorStop(1, rgba(cB, 0));
              ctx.fillStyle = grad;
              ctx.fill();
            };

            const edges: Array<'top' | 'bottom' | 'left' | 'right'> =
              p.placement === 'bottom'
                ? ['bottom']
                : p.placement === 'sides'
                  ? ['left', 'right']
                  : p.placement === 'top'
                    ? ['top']
                    : ['top', 'left', 'right'];

            const bands = p.optimized ? 2 : 3;
            for (let ei = 0; ei < edges.length; ei++) {
              for (let bi = 0; bi < bands; bi++) {
                const cA = bi === 0 ? cyanHarmonic : bi === 1 ? mixA : violetHarmonic;
                const cB = bi === 0 ? mixB : bi === 1 ? violetHarmonic : cyanHarmonic;
                drawCurtain(edges[ei], bi, cA, cB);
              }
            }
          }

          // ----- 5. LAVA: Viscous slow-merging thermal plumes with incandescent cores -----
          else if (p.style === 'lava') {
            const hotCore = mixRgb(rgb1, [255, 224, 152], 0.55);
            const plumes = p.optimized ? 5 : 8;
            for (let i = 0; i < plumes; i++) {
              const sPhase = t * 0.42 + i * 1.37;
              const edgeSelect =
                p.placement === 'top'
                  ? 0
                  : p.placement === 'bottom'
                    ? 1
                    : p.placement === 'sides'
                      ? 2 + (i % 2)
                      : i % 4;
              let bx: number;
              let by: number;
              if (edgeSelect === 0) {
                bx = (0.1 + 0.8 * ((Math.sin(sPhase) + 1) * 0.5)) * w;
                by = 8 + 18 * Math.sin(sPhase * 1.4);
              } else if (edgeSelect === 1) {
                bx = (0.1 + 0.8 * ((Math.cos(sPhase * 0.92 + 0.8) + 1) * 0.5)) * w;
                by = h - (8 + 18 * Math.cos(sPhase * 1.3));
              } else if (edgeSelect === 2) {
                bx = 8 + 20 * Math.sin(sPhase * 1.2);
                by = (0.12 + 0.76 * ((Math.sin(sPhase * 0.85 + i) + 1) * 0.5)) * h;
              } else {
                bx = w - (8 + 20 * Math.cos(sPhase * 1.2));
                by = (0.12 + 0.76 * ((Math.cos(sPhase * 0.82 + i) + 1) * 0.5)) * h;
              }

              const rad =
                (96 + p.thickness * 1.9 + p.softness * 1.35 + beatPower * 76) *
                (0.76 + 0.28 * Math.sin(sPhase * 1.6 + i));
              const bodyRgb = i % 2 === 0 ? mixA : mixB;
              const a = clamp(0.58 * effIntensity * heroFade, 0, 0.85);

              const lg = ctx.createRadialGradient(bx, by, rad * 0.06, bx, by, rad);
              lg.addColorStop(0, rgba(hotCore, a * 0.92));
              lg.addColorStop(0.28, rgba(bodyRgb, a * 0.74));
              lg.addColorStop(0.64, rgba(bodyRgb, a * 0.24));
              lg.addColorStop(1, rgba(bodyRgb, 0));
              ctx.fillStyle = lg;
              ctx.fillRect(bx - rad, by - rad, rad * 2, rad * 2);
            }
          }

          // ----- 6. OCEAN: Translucent layered caustic swells + shimmering foam crests -----
          else if (p.style === 'ocean') {
            const deepSea = mixRgb(rgb1, [14, 165, 233], 0.45);
            const causticCyan = mixRgb(rgb2, [103, 232, 249], 0.52);
            const foamWhite: Rgb = [236, 254, 255];
            const steps = p.optimized ? 24 : 40;
            const swellBase = (46 + p.thickness * 1.45 + p.softness * 0.8) * (0.9 + beatPower * 0.48);

            const drawOceanEdge = (edge: 'bottom' | 'top' | 'left' | 'right') => {
              const isHoriz = edge === 'bottom' || edge === 'top';
              const span = isHoriz ? w : h;

              for (let layer = 0; layer < 3; layer++) {
                const layerDepth = swellBase * (1.28 - layer * 0.28);
                const dir = layer % 2 === 0 ? 1 : -1;
                const phase = t * (1.15 + layer * 0.35) * dir + layer * 1.8;

                ctx.beginPath();
                if (edge === 'bottom') ctx.moveTo(0, h);
                else if (edge === 'top') ctx.moveTo(0, 0);
                else if (edge === 'left') ctx.moveTo(0, 0);
                else ctx.moveTo(w, 0);

                for (let i = 0; i <= steps; i++) {
                  const u = i / steps;
                  const pos = u * span;
                  const swell =
                    Math.sin(u * (5.5 + layer * 2.2) + phase) * 0.62 +
                    Math.sin(u * (11.5 + layer * 3) - phase * 1.3) * 0.28 +
                    Math.cos(u * 3.1 + phase * 0.5) * 0.1;
                  const reach = layerDepth * (0.64 + 0.38 * swell);
                  const px = edge === 'left' ? reach : edge === 'right' ? w - reach : pos;
                  const py = edge === 'bottom' ? h - reach : edge === 'top' ? reach : pos;
                  ctx.lineTo(px, py);
                }

                // Stroke shimmering specular foam crest on top two wave layers
                if (layer >= 1) {
                  ctx.strokeStyle = rgba(
                    layer === 2 ? foamWhite : causticCyan,
                    clamp((layer === 2 ? 0.52 : 0.34) * effIntensity * heroFade, 0, 0.78),
                  );
                  ctx.lineWidth = layer === 2 ? 1.8 + beatPower * 1.2 : 3.2;
                  ctx.stroke();
                }

                if (edge === 'bottom') ctx.lineTo(w, h);
                else if (edge === 'top') ctx.lineTo(w, 0);
                else if (edge === 'left') ctx.lineTo(0, h);
                else ctx.lineTo(w, h);
                ctx.closePath();

                const g =
                  edge === 'bottom'
                    ? ctx.createLinearGradient(0, h, 0, h - layerDepth * 1.3)
                    : edge === 'top'
                      ? ctx.createLinearGradient(0, 0, 0, layerDepth * 1.3)
                      : edge === 'left'
                        ? ctx.createLinearGradient(0, 0, layerDepth * 1.3, 0)
                        : ctx.createLinearGradient(w, 0, w - layerDepth * 1.3, 0);

                const col = layer === 0 ? deepSea : layer === 1 ? causticCyan : mixA;
                const a = clamp((0.36 - layer * 0.06) * effIntensity * heroFade, 0, 0.65);
                g.addColorStop(0, rgba(col, a));
                g.addColorStop(0.58, rgba(col, a * 0.42));
                g.addColorStop(1, rgba(col, 0));
                ctx.fillStyle = g;
                ctx.fill();
              }
            };

            if (p.placement === 'top') drawOceanEdge('top');
            else if (p.placement === 'sides') {
              drawOceanEdge('left');
              drawOceanEdge('right');
            } else if (p.placement === 'bottom') drawOceanEdge('bottom');
            else {
              drawOceanEdge('bottom');
              drawOceanEdge('left');
              drawOceanEdge('right');
            }
          }

          // ----- 7. FIREWORKS: Real launch arc -> radial burst -> gravity-curved comet trails -----
          else if (p.style === 'fireworks') {
            const fws = fireworksRef.current;
            const maxFw = p.optimized ? 3 : 5;
            const minGap = clamp(0.42 / Math.max(0.5, p.speed * 0.75), 0.25, 0.65);
            const autoGap = clamp(1.15 / Math.max(0.5, p.speed * 0.8), 0.6, 1.5);

            if (
              active &&
              fws.length < maxFw &&
              ((peakTriggered && ms.elapsed - ms.lastFireworkTime > minGap) ||
                ms.elapsed - ms.lastFireworkTime > autoGap)
            ) {
              ms.lastFireworkTime = ms.elapsed;
              fws.push(spawnFirework(w, h, p.placement, rgb1, rgb2));
            }

            ctx.lineCap = 'round';
            for (let fi = fws.length - 1; fi >= 0; fi--) {
              const fw = fws[fi];
              fw.age += dt * (reduced ? 0.45 : 1);

              if (fw.phase === 'launch') {
                const u = clamp(fw.age / fw.launchDur, 0, 1);
                const eu = easeOutQuad(u);
                const prevU = easeOutQuad(Math.max(0, u - 0.14));
                const arcLift = Math.sin(u * Math.PI) * 28;
                const prevArcLift = Math.sin(Math.max(0, u - 0.14) * Math.PI) * 28;

                const cx = fw.sx + (fw.tx - fw.sx) * eu;
                const cy = fw.sy + (fw.ty - fw.sy) * eu - arcLift;
                const px = fw.sx + (fw.tx - fw.sx) * prevU;
                const py = fw.sy + (fw.ty - fw.sy) * prevU - prevArcLift;

                const lg = ctx.createLinearGradient(px, py, cx, cy);
                lg.addColorStop(0, rgba(fw.rgb, 0));
                lg.addColorStop(0.7, rgba(fw.rgb, 0.75 * effIntensity * heroFade));
                lg.addColorStop(1, `rgba(255,255,255,${clamp(0.95 * effIntensity * heroFade, 0, 1).toFixed(3)})`);
                ctx.strokeStyle = lg;
                ctx.lineWidth = 2.6;
                ctx.beginPath();
                ctx.moveTo(px, py);
                ctx.lineTo(cx, cy);
                ctx.stroke();

                const hr = 12;
                const hg = ctx.createRadialGradient(cx, cy, 1, cx, cy, hr);
                hg.addColorStop(0, `rgba(255,255,255,${clamp(0.95 * effIntensity * heroFade, 0, 1).toFixed(3)})`);
                hg.addColorStop(0.4, rgba(fw.rgb, 0.55 * effIntensity * heroFade));
                hg.addColorStop(1, rgba(fw.rgb, 0));
                ctx.fillStyle = hg;
                ctx.fillRect(cx - hr, cy - hr, hr * 2, hr * 2);

                if (u >= 1) {
                  detonateFirework(fw, p.optimized, beatPower);
                }
              } else {
                // Initial detonation bloom flash
                if (fw.age < 0.34) {
                  const fu = 1 - fw.age / 0.34;
                  const fr = (55 + beatPower * 45) * (1.2 - fu * 0.45);
                  const fa = fu * fu * 0.56 * effIntensity * heroFade;
                  const fg = ctx.createRadialGradient(fw.tx, fw.ty, 2, fw.tx, fw.ty, fr);
                  fg.addColorStop(0, `rgba(255,255,255,${(fa * 0.9).toFixed(3)})`);
                  fg.addColorStop(0.35, rgba(fw.rgb, fa * 0.75));
                  fg.addColorStop(1, rgba(fw.rgb, 0));
                  ctx.fillStyle = fg;
                  ctx.fillRect(fw.tx - fr, fw.ty - fr, fr * 2, fr * 2);
                }

                let alive = 0;
                const gravity = 115;
                const drag = Math.exp(-dt * 2.1);
                for (let si = 0; si < fw.sparks.length; si++) {
                  const sp = fw.sparks[si];
                  sp.life += dt;
                  if (sp.life >= sp.maxLife) continue;
                  alive++;

                  sp.ppx = sp.px;
                  sp.ppy = sp.py;
                  sp.px = sp.x;
                  sp.py = sp.y;
                  sp.vx *= drag;
                  sp.vy = sp.vy * drag + gravity * dt;
                  sp.x += sp.vx * dt;
                  sp.y += sp.vy * dt;

                  const remain = 1 - sp.life / sp.maxLife;
                  const twinkle = 0.78 + 0.22 * Math.sin(sp.life * 26 + si * 2.1);
                  const sa = clamp(remain * remain * twinkle * effIntensity * heroFade, 0, 1);

                  // Curved comet trail
                  ctx.strokeStyle = rgba(sp.rgb, sa * 0.78);
                  ctx.lineWidth = sp.size * (0.4 + 0.7 * remain);
                  ctx.beginPath();
                  ctx.moveTo(sp.ppx, sp.ppy);
                  ctx.quadraticCurveTo(sp.px, sp.py, sp.x, sp.y);
                  ctx.stroke();

                  // Luminous spark head
                  ctx.fillStyle = `rgba(255,255,255,${(sa * 0.92).toFixed(3)})`;
                  ctx.beginPath();
                  ctx.arc(sp.x, sp.y, sp.size * (0.45 + 0.4 * remain), 0, Math.PI * 2);
                  ctx.fill();
                }

                if (alive === 0) {
                  fws.splice(fi, 1);
                }
              }
            }
          }

          // ----- 8. ORBIT & PRISM: Continuous smooth tapered light arcs with chromatic dispersion -----
          else if (p.style === 'orbit' || p.style === 'prism') {
            const pad = 5;
            const cornerRad = 18;
            const perimeter = getRoundedPerimeterLength(w, h, pad, cornerRad);
            const isPrism = p.style === 'prism';
            const runners = isPrism ? (p.optimized ? 2 : 3) : p.optimized ? 3 : 4;
            const pts = p.optimized ? 24 : 36;
            const arcLen = Math.min(perimeter * (isPrism ? 0.26 : 0.19), 340 + p.thickness * 7 + beatPower * 80);
            const speedPx = (isPrism ? 245 : 290) * (reduced ? 0.25 : 1);

            for (let s = 0; s < runners; s++) {
              const dir = !isPrism && s % 2 === 1 ? -1 : 1;
              const headDist = t * speedPx * dir + s * (perimeter / runners);
              const hueBase = (t * 58 + s * 115) % 360;
              const arcRgb: Rgb = isPrism
                ? s === 0
                  ? [56, 189, 248]
                  : s === 1
                    ? [244, 114, 182]
                    : [250, 204, 21]
                : s % 2 === 0
                  ? mixA
                  : mixB;

              let visAccum = 0;
              for (let i = 0; i < pts; i++) {
                const u = i / (pts - 1);
                sampleRoundedPerimeter(headDist - dir * u * arcLen, w, h, pad, cornerRad, scratch.sample);
                const inset = 4 + (isPrism ? 2 * Math.sin(u * Math.PI) : 0);
                scratch.xs[i] = scratch.sample.x + scratch.sample.nx * inset;
                scratch.ys[i] = scratch.sample.y + scratch.sample.ny * inset;
                scratch.nxs[i] = scratch.sample.nx;
                scratch.nys[i] = scratch.sample.ny;
                if (i % 6 === 0) {
                  visAccum += placementVisibility(scratch.xs[i], scratch.ys[i], w, h, p.placement);
                }
              }

              const placeAlpha = p.placement === 'all' ? 1 : clamp(visAccum / Math.ceil(pts / 6), 0, 1);
              if (placeAlpha <= 0.02) continue;

              const hx = scratch.xs[0];
              const hy = scratch.ys[0];
              const tx = scratch.xs[pts - 1];
              const ty = scratch.ys[pts - 1];
              const aMult = effIntensity * heroFade * placeAlpha;

              // Chromatic dispersion fringe for prism (and subtle dispersion for orbit)
              const dispShift = isPrism ? 5.5 + beatPower * 3 : 2.2;
              const dispAlpha = isPrism ? 0.44 * aMult : 0.18 * aMult;
              for (let ch = 0; ch < 2; ch++) {
                const sign = ch === 0 ? 1 : -1;
                const dHue = isPrism ? (hueBase + (ch === 0 ? 48 : -48) + 360) % 360 : 0;
                const dCol = isPrism
                  ? `hsla(${dHue}, 95%, 64%, ${clamp(dispAlpha, 0, 0.8).toFixed(3)})`
                  : rgba(ch === 0 ? rgb1 : rgb2, dispAlpha);
                for (let i = 0; i < pts; i++) {
                  scratch.xs[i] += scratch.nxs[i] * sign * dispShift;
                  scratch.ys[i] += scratch.nys[i] * sign * dispShift;
                }
                drawTaperedRibbon(
                  ctx,
                  scratch.xs,
                  scratch.ys,
                  scratch.nxs,
                  scratch.nys,
                  pts,
                  (isPrism ? 9.5 : 8.5) + p.thickness * 0.22 + beatPower * 4,
                  dCol,
                  scratch.lx,
                  scratch.ly,
                  scratch.rx,
                  scratch.ry,
                );
                for (let i = 0; i < pts; i++) {
                  scratch.xs[i] -= scratch.nxs[i] * sign * dispShift;
                  scratch.ys[i] -= scratch.nys[i] * sign * dispShift;
                }
              }

              // Main saturated luminous arc
              const bodyGrad = ctx.createLinearGradient(hx, hy, tx, ty);
              if (isPrism) {
                bodyGrad.addColorStop(0, `hsla(${hueBase}, 95%, 78%, ${clamp(0.92 * aMult, 0, 1).toFixed(3)})`);
                bodyGrad.addColorStop(0.45, `hsla(${(hueBase + 85) % 360}, 92%, 64%, ${clamp(0.68 * aMult, 0, 1).toFixed(3)})`);
                bodyGrad.addColorStop(1, `hsla(${(hueBase + 170) % 360}, 92%, 60%, 0)`);
              } else {
                bodyGrad.addColorStop(0, rgba(mixRgb(arcRgb, [255, 255, 255], 0.35), 0.9 * aMult));
                bodyGrad.addColorStop(0.45, rgba(arcRgb, 0.68 * aMult));
                bodyGrad.addColorStop(1, rgba(arcRgb, 0));
              }
              drawTaperedRibbon(
                ctx,
                scratch.xs,
                scratch.ys,
                scratch.nxs,
                scratch.nys,
                pts,
                4.6 + p.thickness * 0.14 + beatPower * 2.8,
                bodyGrad,
                scratch.lx,
                scratch.ly,
                scratch.rx,
                scratch.ry,
              );

              // White-hot inner core
              const coreGrad = ctx.createLinearGradient(hx, hy, tx, ty);
              coreGrad.addColorStop(0, `rgba(255,255,255,${clamp(0.95 * aMult, 0, 1).toFixed(3)})`);
              coreGrad.addColorStop(0.55, `rgba(255,255,255,${clamp(0.32 * aMult, 0, 1).toFixed(3)})`);
              coreGrad.addColorStop(1, 'rgba(255,255,255,0)');
              drawTaperedRibbon(
                ctx,
                scratch.xs,
                scratch.ys,
                scratch.nxs,
                scratch.nys,
                pts,
                1.6 + beatPower * 1.1,
                coreGrad,
                scratch.lx,
                scratch.ly,
                scratch.rx,
                scratch.ry,
              );

              // Glowing orbital head flare
              const hRad = 18 + beatPower * 11;
              const hg = ctx.createRadialGradient(hx, hy, 1, hx, hy, hRad);
              hg.addColorStop(0, `rgba(255,255,255,${clamp(0.95 * aMult, 0, 1).toFixed(3)})`);
              hg.addColorStop(0.32, rgba(arcRgb, 0.62 * aMult));
              hg.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = hg;
              ctx.fillRect(hx - hRad, hy - hRad, hRad * 2, hRad * 2);
            }
          }

          // ----- 9. LASER: Precision sweeping volumetric beams + corner specular flares -----
          else if (p.style === 'laser') {
            const anchors: Array<[number, number, number, number, Rgb]> =
              p.placement === 'top'
                ? [
                    [0, 0, 0.14, 0.72, mixA],
                    [w, 0, Math.PI - 0.72, Math.PI - 0.14, mixB],
                  ]
                : p.placement === 'bottom'
                  ? [
                      [0, h, -0.72, -0.14, mixA],
                      [w, h, -Math.PI + 0.14, -Math.PI + 0.72, mixB],
                    ]
                  : [
                      [0, 0, 0.12, 0.68, mixA],
                      [w, 0, Math.PI - 0.68, Math.PI - 0.12, mixB],
                      [0, h, -0.68, -0.12, mixB],
                      [w, h, -Math.PI + 0.12, -Math.PI + 0.68, mixA],
                    ];

            const beamLen = Math.hypot(w, h) * 0.56;
            const spreadRad = 0.045 + p.softness * 0.0007 + beatPower * 0.018;

            for (let i = 0; i < anchors.length; i++) {
              const [ax, ay, minAng, maxAng, rgb] = anchors[i];
              const sweep = 0.5 + 0.5 * Math.sin(t * (1.2 + i * 0.21) + i * 1.65);
              // Smoothstep easing at sweep turnarounds
              const easedSweep = sweep * sweep * (3 - 2 * sweep);
              const ang = minAng + (maxAng - minAng) * easedSweep;

              const ex = ax + Math.cos(ang) * beamLen;
              const ey = ay + Math.sin(ang) * beamLen;
              const aMult = effIntensity * heroFade;

              // Volumetric haze cone
              const xL = ax + Math.cos(ang - spreadRad) * beamLen;
              const yL = ay + Math.sin(ang - spreadRad) * beamLen;
              const xR = ax + Math.cos(ang + spreadRad) * beamLen;
              const yR = ay + Math.sin(ang + spreadRad) * beamLen;

              const coneGrad = ctx.createLinearGradient(ax, ay, ex, ey);
              coneGrad.addColorStop(0, rgba(rgb, 0.42 * aMult));
              coneGrad.addColorStop(0.35, rgba(rgb, 0.18 * aMult));
              coneGrad.addColorStop(1, rgba(rgb, 0));
              ctx.fillStyle = coneGrad;
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              ctx.lineTo(xL, yL);
              ctx.lineTo(xR, yR);
              ctx.closePath();
              ctx.fill();

              // Saturated laser core
              const lineGrad = ctx.createLinearGradient(ax, ay, ex, ey);
              lineGrad.addColorStop(0, `rgba(255,255,255,${clamp(0.95 * aMult, 0, 1).toFixed(3)})`);
              lineGrad.addColorStop(0.28, rgba(rgb, 0.85 * aMult));
              lineGrad.addColorStop(0.75, rgba(rgb, 0.25 * aMult));
              lineGrad.addColorStop(1, rgba(rgb, 0));

              ctx.strokeStyle = lineGrad;
              ctx.lineWidth = 3.2 + beatPower * 2.2;
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              ctx.lineTo(ex, ey);
              ctx.stroke();

              // Razor white center filament
              ctx.strokeStyle = `rgba(255,255,255,${clamp((0.55 + beatPower * 0.38) * aMult, 0, 0.95).toFixed(3)})`;
              ctx.lineWidth = 1.1;
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              ctx.lineTo(ax + Math.cos(ang) * beamLen * 0.72, ay + Math.sin(ang) * beamLen * 0.72);
              ctx.stroke();

              // Corner emitter specular flare
              const fRad = 32 + beatPower * 22;
              const fg = ctx.createRadialGradient(ax, ay, 1, ax, ay, fRad);
              fg.addColorStop(0, `rgba(255,255,255,${clamp(0.95 * aMult, 0, 1).toFixed(3)})`);
              fg.addColorStop(0.3, rgba(rgb, 0.65 * aMult));
              fg.addColorStop(1, rgba(rgb, 0));
              ctx.fillStyle = fg;
              ctx.fillRect(ax - fRad, ay - fRad, fRad * 2, fRad * 2);
            }
          }

          // ----- 10. PULSE & BEAT-FLASH: Smooth shockwaves & rhythmic edge sweeps -----
          else if (p.style === 'pulse' || p.style === 'beat-flash') {
            if (ms.shockwaveActive && !reduced) {
              const u = easeOutCubic(ms.shockwaveAge);
              const fade = Math.pow(1 - ms.shockwaveAge, 1.85) * effIntensity * heroFade;
              const maxTravel = (p.style === 'pulse' ? 120 : 88) + p.thickness * 2.2 + p.softness * 1.4;
              const offset = 4 + u * maxTravel;
              const bandW = p.style === 'pulse' ? 18 + (1 - u) * 26 : 10 + (1 - u) * 18;

              if (p.placement === 'all') {
                ctx.beginPath();
                ctx.roundRect(
                  offset,
                  offset,
                  Math.max(4, w - offset * 2),
                  Math.max(4, h - offset * 2),
                  Math.max(4, 18 - u * 6),
                );
                ctx.strokeStyle = rgba(mixA, clamp(fade * 0.44, 0, 0.75));
                ctx.lineWidth = bandW;
                ctx.stroke();

                ctx.strokeStyle = `rgba(255,255,255,${clamp(fade * (p.style === 'beat-flash' ? 0.72 : 0.48), 0, 0.9).toFixed(3)})`;
                ctx.lineWidth = 2.0;
                ctx.stroke();
              } else {
                const drawBand = (rx: number, ry: number, rw: number, rh: number, rgb: Rgb) => {
                  ctx.fillStyle = rgba(rgb, clamp(fade * 0.42, 0, 0.72));
                  ctx.fillRect(rx, ry, rw, rh);
                };
                if (p.placement === 'top') drawBand(0, offset, w, bandW * 0.65, mixA);
                if (p.placement === 'bottom') drawBand(0, h - offset - bandW * 0.65, w, bandW * 0.65, mixB);
                if (p.placement === 'sides') {
                  drawBand(offset, 0, bandW * 0.65, h, mixA);
                  drawBand(w - offset - bandW * 0.65, 0, bandW * 0.65, h, mixB);
                }
              }
            }

            // Beat-flash corner specular bursts
            if (p.style === 'beat-flash' && beatDecay > 0.04 && !reduced) {
              const r = (95 + p.softness * 2.1) * (0.75 + beatDecay * 0.65);
              const fa = clamp(beatDecay * 0.56 * effIntensity * heroFade, 0, 0.78);
              const pts: Array<[number, number, Rgb]> = [
                [0, 0, mixA],
                [w, 0, mixB],
                [0, h, mixB],
                [w, h, mixA],
              ];
              for (let i = 0; i < pts.length; i++) {
                const [cx, cy, rgb] = pts[i];
                const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
                g.addColorStop(0, `rgba(255,255,255,${(fa * 0.82).toFixed(3)})`);
                g.addColorStop(0.28, rgba(rgb, fa * 0.72));
                g.addColorStop(1, rgba(rgb, 0));
                ctx.fillStyle = g;
                ctx.fillRect(cx === 0 ? 0 : w - r, cy === 0 ? 0 : h - r, r, r);
              }
            }
          }

          // ----- 11. MATRIX: Crisp luminous cascading edge streams with white-green heads -----
          else if (p.style === 'matrix') {
            const streams = matrixRef.current;
            const emerald: Rgb = mixRgb([34, 211, 108], rgb1, 0.22);
            const brightHead: Rgb = [232, 255, 240];
            const spdMult = p.speed * (reduced ? 0.3 : 1) * (0.9 + midPower * 0.9);

            ctx.lineCap = 'round';
            for (let i = 0; i < streams.length; i++) {
              const st = streams[i];
              if (active) {
                st.y += st.speed * dt * spdMult;
                if (st.y - st.len > h + 20) {
                  st.y = -Math.random() * 140;
                  const band = Math.min(170, w * 0.19);
                  st.x =
                    st.side === 0
                      ? 8 + Math.random() * band
                      : st.side === 1
                        ? w - 8 - Math.random() * band
                        : Math.random() * w;
                }
              }

              const vis = placementVisibility(st.x, clamp(st.y, 0, h), w, h, p.placement);
              if (vis <= 0.05) continue;

              const a = clamp(st.alpha * effIntensity * heroFade * vis, 0, 0.95);
              const topY = st.y - st.len;
              const grad = ctx.createLinearGradient(st.x, topY, st.x, st.y);
              grad.addColorStop(0, rgba(emerald, 0));
              grad.addColorStop(0.55, rgba(emerald, a * 0.42));
              grad.addColorStop(0.9, rgba(emerald, a * 0.88));
              grad.addColorStop(1, rgba(brightHead, a));

              ctx.strokeStyle = grad;
              ctx.lineWidth = 2.1;
              ctx.beginPath();
              ctx.moveTo(st.x, topY);
              ctx.lineTo(st.x, st.y);
              ctx.stroke();

              // Crisp segmented glyph ticks inside the falling stream
              const segs = p.optimized ? 4 : 7;
              ctx.fillStyle = rgba(emerald, a * 0.65);
              for (let k = 1; k <= segs; k++) {
                const sy = st.y - k * (st.len / (segs + 1));
                if (sy < 0 || sy > h) continue;
                const blink = Math.sin(t * 9 + st.seed + k * 2.7) > -0.25;
                if (blink) {
                  ctx.fillRect(st.x - 1.8, sy, 3.6, 2.2);
                }
              }

              // Bright white-green leading head + soft halo
              const hr = 8 + beatPower * 4;
              const hg = ctx.createRadialGradient(st.x, st.y, 0.5, st.x, st.y, hr);
              hg.addColorStop(0, rgba(brightHead, a));
              hg.addColorStop(0.42, rgba(emerald, a * 0.55));
              hg.addColorStop(1, rgba(emerald, 0));
              ctx.fillStyle = hg;
              ctx.fillRect(st.x - hr, st.y - hr, hr * 2, hr * 2);
            }
          }

          // ----- 12. BREATHING: Soft luminous harmonic rim aura -----
          else if (p.style === 'breathing') {
            const inhale = 0.5 - 0.5 * Math.cos(t * 1.15);
            const eased = inhale * inhale * (3 - 2 * inhale);
            const rad = (110 + p.softness * 2.4) * (0.78 + 0.42 * eased);
            const a = clamp((0.18 + 0.24 * eased) * effIntensity * heroFade, 0, 0.52);
            const anchors: Array<[number, number, Rgb]> = [
              [w * 0.5, 0, mixA],
              [w * 0.5, h, mixB],
              [0, h * 0.5, mixA],
              [w, h * 0.5, mixB],
            ];
            for (let i = 0; i < anchors.length; i++) {
              const [ax, ay, rgb] = anchors[i];
              if (placementVisibility(ax, ay, w, h, p.placement) < 0.25) continue;
              const g = ctx.createRadialGradient(ax, ay, 4, ax, ay, rad);
              g.addColorStop(0, rgba(rgb, a));
              g.addColorStop(0.5, rgba(rgb, a * 0.35));
              g.addColorStop(1, rgba(rgb, 0));
              ctx.fillStyle = g;
              ctx.fillRect(ax - rad, ay - rad, rad * 2, rad * 2);
            }
          }

          // ----- 13. RAIN: Soft edge splash rings (paired with Layer 3 rain streaks) -----
          else if (p.style === 'rain') {
            const splashes = splashesRef.current;
            for (let i = splashes.length - 1; i >= 0; i--) {
              const sp = splashes[i];
              sp.age += dt;
              if (sp.age >= sp.maxAge) {
                splashes.splice(i, 1);
                continue;
              }
              const u = easeOutCubic(sp.age / sp.maxAge);
              const fade = (1 - sp.age / sp.maxAge) * effIntensity * heroFade;
              const rx = sp.maxR * u;
              const ry = sp.horizontal ? rx * 0.34 : rx;
              ctx.strokeStyle = rgba(sp.rgb, clamp(fade * 0.65, 0, 0.85));
              ctx.lineWidth = 1.4 * (1 - u * 0.5);
              ctx.beginPath();
              ctx.ellipse(sp.x, sp.y, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
              ctx.stroke();
            }
          }

          ctx.restore();
        }
      }

      // =====================================================================
      // LAYER 3: SECONDARY MICRO-REACTIONS & 3-PLANE PARALLAX PARTICLES
      // =====================================================================
      if (p.particlesEnabled && p.particleCount > 0 && restFadeRef.current > 0.23) {
        const particles = particlesRef.current;
        const sprites = spritesRef.current;
        const speedMult = p.speed * (reduced ? 0.35 : 1) * (0.95 + midPower * 1.15);
        const fadeParticle = clamp((restFadeRef.current - 0.22) / 0.78, 0, 1);

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i];
          const depthMult = pt.depth === 0 ? 0.68 : pt.depth === 1 ? 1.0 : 1.32;

          if (active || calmStandby) {
            const moveScale = calmStandby ? 0.28 : 1;
            const sway = Math.sin(t * pt.swayFreq + pt.twinkleOffset) * pt.swayAmp;
            pt.x += (pt.vx + sway) * dt * speedMult * moveScale;
            pt.y += pt.vy * dt * p.speed * (reduced ? 0.35 : 1) * (1 + beatPower * 1.35) * moveScale;
            pt.rot += pt.vRot * dt * moveScale;
            pt.flipPhase += pt.flipSpeed * dt * moveScale;
          }

          // Wrap & trigger rain splash when rain streaks hit bottom edge
          if (pt.y > h + 26) {
            if (p.style === 'rain' && active && splashesRef.current.length < (p.optimized ? 10 : 22)) {
              splashesRef.current.push({
                x: clamp(pt.x, 10, w - 10),
                y: h - 4 - Math.random() * 10,
                age: 0,
                maxAge: 0.36 + Math.random() * 0.24,
                maxR: 12 + Math.random() * 16 + beatPower * 8,
                rgb: pt.kind === 0 ? mixA : mixB,
                horizontal: true,
              });
            }
            pt.y = -22;
            const edgeZone = Math.min(180, w * 0.22);
            pt.x =
              Math.random() < 0.7
                ? Math.random() < 0.5
                  ? Math.random() * edgeZone
                  : w - Math.random() * edgeZone
                : Math.random() * w;
          } else if (pt.y < -26) {
            pt.y = h + 22;
            const edgeZone = Math.min(180, w * 0.22);
            pt.x =
              Math.random() < 0.7
                ? Math.random() < 0.5
                  ? Math.random() * edgeZone
                  : w - Math.random() * edgeZone
                : Math.random() * w;
          }
          if (pt.x < -28) pt.x = w + 22;
          if (pt.x > w + 28) pt.x = -22;

          const twinkle = 0.56 + 0.44 * Math.sin(t * 2.9 + pt.twinkleOffset);
          const alpha = clamp(pt.a * effIntensity * fadeParticle * twinkle, 0, 1);
          if (alpha <= 0.015) continue;

          const ptColor = pt.kind === 0 ? mixA : pt.kind === 1 ? mixB : mixRgb(mixA, [255, 250, 240], 0.55);

          if (p.style === 'sparkles') {
            // Sharp 4-point star glints + soft aura halo
            const glint = Math.pow(0.5 + 0.5 * Math.sin(t * 4.4 + pt.twinkleOffset), 2.2);
            const outerR = pt.r * (2.6 + glint * 3.4 + beatPower * 1.6) * p.particleGlowSize;
            const innerR = outerR * 0.2;
            const sa = clamp(alpha * (0.45 + 0.65 * glint), 0, 1);

            if (sprites) {
              const haloD = outerR * 2.8;
              ctx.globalAlpha = sa * 0.52;
              ctx.drawImage(sprites[pt.kind], pt.x - haloD * 0.5, pt.y - haloD * 0.5, haloD, haloD);
              ctx.globalAlpha = 1;
            }
            ctx.fillStyle = rgba(mixRgb(ptColor, [255, 255, 255], 0.65), sa);
            drawFourPointStar(ctx, pt.x, pt.y, outerR, innerR, pt.rot * 0.25);
          } else if (p.style === 'hearts') {
            // Soft aura + luminous floating heart with subtle heartbeat scale
            const heartBeat = 1 + beatDecay * 0.26;
            const s = pt.r * 2.1 * p.particleGlowSize * heartBeat;
            if (sprites) {
              const d = s * 4.2;
              ctx.globalAlpha = alpha * 0.42;
              ctx.drawImage(sprites[pt.kind], pt.x - d * 0.5, pt.y - d * 0.5, d, d);
              ctx.globalAlpha = 1;
            }
            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(Math.sin(t * 1.6 + pt.twinkleOffset) * 0.22);
            ctx.fillStyle = rgba(ptColor, alpha * 0.9);
            drawHeart(ctx, 0, 0, s);
            ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.45).toFixed(3)})`;
            drawHeart(ctx, -s * 0.08, -s * 0.08, s * 0.52);
            ctx.restore();
          } else if (p.style === 'rain') {
            // Motion-blurred angled luminous rain streaks
            const streakLen = (18 + pt.depth * 14 + beatPower * 10) * p.particleGlowSize;
            const dx = streakLen * 0.11;
            const g = ctx.createLinearGradient(pt.x - dx, pt.y - streakLen, pt.x, pt.y);
            g.addColorStop(0, rgba(ptColor, 0));
            g.addColorStop(0.7, rgba(ptColor, alpha * 0.68));
            g.addColorStop(1, `rgba(255,255,255,${(alpha * 0.92).toFixed(3)})`);
            ctx.strokeStyle = g;
            ctx.lineWidth = 0.9 + pt.depth * 0.55;
            ctx.beginPath();
            ctx.moveTo(pt.x - dx, pt.y - streakLen);
            ctx.lineTo(pt.x, pt.y);
            ctx.stroke();
          } else if (p.style === 'snow') {
            // 3-plane frost: near = crisp 6-spoke crystal, mid/far = soft crystalline bokeh
            const r = pt.r * 1.75 * p.particleGlowSize;
            const frostRgb = mixRgb(ptColor, [240, 249, 255], 0.72);
            if (sprites) {
              const d = r * 4.4;
              ctx.globalAlpha = alpha * 0.58;
              ctx.drawImage(sprites[2], pt.x - d * 0.5, pt.y - d * 0.5, d, d);
              ctx.globalAlpha = 1;
            }
            if (pt.depth === 2) {
              ctx.strokeStyle = rgba(frostRgb, alpha * 0.92);
              ctx.lineWidth = 1.1;
              drawSnowflakeCrystal(ctx, pt.x, pt.y, r * 1.35, pt.rot);
            } else {
              ctx.fillStyle = rgba(frostRgb, alpha * 0.82);
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, r * 0.55, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (p.style === 'bubbles') {
            // Iridescent specular-rim bubbles with curved crescent highlight
            const br = pt.r * 2.55 * p.particleGlowSize * (1 + beatPower * 0.14);
            const rimGrad = ctx.createRadialGradient(
              pt.x - br * 0.32,
              pt.y - br * 0.32,
              br * 0.1,
              pt.x,
              pt.y,
              br,
            );
            rimGrad.addColorStop(0, `rgba(255,255,255,${(alpha * 0.12).toFixed(3)})`);
            rimGrad.addColorStop(0.68, rgba(ptColor, alpha * 0.14));
            rimGrad.addColorStop(0.92, rgba(ptColor, alpha * 0.58));
            rimGrad.addColorStop(1, `rgba(255,255,255,${(alpha * 0.72).toFixed(3)})`);

            ctx.fillStyle = rimGrad;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, br, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = `rgba(255,255,255,${(alpha * 0.54).toFixed(3)})`;
            ctx.lineWidth = 0.95;
            ctx.stroke();

            // Specular crescent glint at top-left
            ctx.strokeStyle = `rgba(255,255,255,${(alpha * 0.88).toFixed(3)})`;
            ctx.lineWidth = Math.max(1.0, br * 0.14);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, br * 0.68, Math.PI * 1.08, Math.PI * 1.44);
            ctx.stroke();
          } else if (p.style === 'petals') {
            // Curved tapered organic petal silhouettes with gentle 3D flutter
            const flutter = 0.38 + 0.62 * Math.abs(Math.cos(pt.flipPhase));
            const len = pt.r * 3.8 * p.particleGlowSize;
            const wid = pt.r * 1.95 * p.particleGlowSize * flutter;
            const petalRgb = mixRgb(ptColor, [255, 224, 236], 0.32);

            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(pt.rot);
            ctx.fillStyle = rgba(petalRgb, alpha * 0.84);
            drawCurvedPetal(ctx, len, wid);
            ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.28).toFixed(3)})`;
            drawCurvedPetal(ctx, len * 0.62, wid * 0.42);
            ctx.restore();
          } else if (p.style === 'confetti') {
            // 3D-tumbling ribbons with perspective foreshortening + specular glint
            const flip = Math.cos(pt.flipPhase);
            const scaleY = 0.2 + 0.8 * Math.abs(flip);
            const wRect = pt.r * 2.8 * p.particleGlowSize;
            const hRect = pt.r * 1.25 * p.particleGlowSize * scaleY;
            const glintBoost = Math.abs(flip) > 0.9 ? 16 : 0;

            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(pt.rot);
            ctx.fillStyle = `hsla(${pt.hue.toFixed(0)}, 92%, ${(64 + glintBoost).toFixed(0)}%, ${alpha.toFixed(3)})`;
            ctx.fillRect(-wRect * 0.5, -hRect * 0.5, wRect, hRect);
            ctx.restore();
          } else if (p.style === 'matrix') {
            // Subtle floating digital dust sparks complementing Layer 2 matrix streams
            if (sprites) {
              const d = pt.r * 3.8 * p.particleGlowSize;
              ctx.globalAlpha = alpha * 0.42;
              ctx.drawImage(sprites[0], pt.x - d * 0.5, pt.y - d * 0.5, d, d);
              ctx.globalAlpha = 1;
            }
          } else if (sprites) {
            // Soft 3-plane bokeh glow sprites (fire embers, ambient stardust, aurora motes, etc.)
            const spriteIdx = p.style === 'fire' ? (pt.kind === 2 ? 2 : 3) : pt.kind;
            const glowDiam = pt.r * (5.6 + beatPower * 3.8 * depthMult) * p.particleGlowSize;
            ctx.globalAlpha = clamp(alpha * 0.9, 0, 1);
            ctx.drawImage(
              sprites[spriteIdx],
              pt.x - glowDiam * 0.5,
              pt.y - glowDiam * 0.5,
              glowDiam,
              glowDiam,
            );
            ctx.globalAlpha = 1;
          }
        }
        ctx.restore();
      }

      // Clear lingering actors if layer 2 is inactive so RAF can settle cleanly
      if (!p.enabled || restFadeRef.current <= 0.23) {
        boltsRef.current.length = 0;
        fireworksRef.current.length = 0;
        splashesRef.current.length = 0;
        snakeEmbersRef.current.length = 0;
      }

      // Stop RAF once settled to rest (no active playback, no preview, no standbyCalm, no lingering bolts/fireworks/splashes)
      const hasLingeringActors =
        boltsRef.current.length > 0 ||
        fireworksRef.current.length > 0 ||
        splashesRef.current.length > 0 ||
        snakeEmbersRef.current.length > 0;

      if (!active && !calmStandby && !hasLingeringActors && Math.abs(restFadeRef.current - targetFade) < 0.006) {
        runningRef.current = false;
        return;
      }
      rafRef.current = requestAnimationFrame(drawFrame);
    };

    const kick = () => {
      if (runningRef.current) return;
      if (propsRef.current.windowHidden) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      runningRef.current = true;
      lastTs = performance.now();
      rafRef.current = requestAnimationFrame(drawFrame);
    };
    kickRef.current = kick;

    const handleResize = () => {
      resize();
      kick();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        runningRef.current = false;
        cancelAnimationFrame(rafRef.current);
      } else {
        kick();
      }
    };

    resize();
    kick();
    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      kickRef.current = null;
      runningRef.current = false;
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [props.optimized]);

  // Wake RAF smoothly on prop changes without tearing down canvas or resetting DPR
  useEffect(() => {
    kickRef.current?.();
  }, [
    props.enabled,
    props.particlesEnabled,
    props.isPlaying,
    props.previewActive,
    props.standbyCalm,
    props.windowHidden,
    props.style,
    props.placement,
    props.thickness,
    props.intensity,
    props.speed,
    props.reactivity,
    props.softness,
    props.particleCount,
    props.particleGlowSize,
    props.primaryHex,
    props.secondaryHex,
  ]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 h-full w-full ${
        props.standbyCalm ? 'z-[36]' : 'z-[5]'
      }`}
    />
  );
}
