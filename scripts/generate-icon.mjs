import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_DIR = path.resolve(__dirname, '..', 'build');
fs.mkdirSync(BUILD_DIR, { recursive: true });

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0;
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function clamp(v, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}
function distSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const t = clamp((wx * vx + wy * vy) / (vx * vx + vy * vy || 1));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function renderCadenceIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const half = size / 2;
  const aa = 1.6 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5 - half) / half; // -1..1
      const ny = (y + 0.5 - half) / half;

      // Squircle mask
      const boxD = sdRoundedBox(nx, ny, 0.92, 0.92, 0.28);
      const mask = 1 - smoothstep(-aa, aa, boxD);
      if (mask <= 0.001) continue;

      // Deep Obsidian Liquid Glass base gradient
      const bgMix = clamp((nx + ny + 2) / 4);
      let r = 8 + bgMix * 10;
      let g = 13 + bgMix * 14;
      let b = 24 + bgMix * 26;

      // Ambient cyan/gold corner blooms matching Cadence palette
      const glow1 = Math.exp(-((nx + 0.55) ** 2 + (ny + 0.55) ** 2) * 2.2);
      const glow2 = Math.exp(-((nx - 0.65) ** 2 + (ny - 0.65) ** 2) * 2.6);
      r += glow1 * 34 + glow2 * 70;
      g += glow1 * 120 + glow2 * 44;
      b += glow1 * 165 + glow2 * 16;

      // Subtle inner glass rim highlight
      const rim = smoothstep(0.055, 0, Math.abs(boxD + 0.025));
      r += rim * 48;
      g += rim * 70;
      b += rim * 92;

      // Resonant split outer ring with true rounded end-caps (cyan -> indigo gradient)
      const rad = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);
      const gapCenter = -0.35;
      const gapHalf = 0.34;
      let diff = ang - gapCenter;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      let ringDist;
      if (Math.abs(diff) >= gapHalf) {
        ringDist = Math.abs(rad - 0.56);
      } else {
        const capAng = diff >= 0 ? gapCenter + gapHalf : gapCenter - gapHalf;
        ringDist = Math.hypot(nx - Math.cos(capAng) * 0.56, ny - Math.sin(capAng) * 0.56);
      }
      const ringD = ringDist - 0.052;
      const ringAlpha = 1 - smoothstep(-aa * 1.4, aa * 1.4, ringD);
      const ringGlow = Math.exp(-Math.max(0, ringD) * 14) * 0.48;
      const tCol = clamp((nx + 0.6) / 1.2);
      const cr = 56 * (1 - tCol) + 129 * tCol;
      const cg = 189 * (1 - tCol) + 140 * tCol;
      const cb = 248 * (1 - tCol) + 248 * tCol;
      r = r * (1 - ringAlpha) + cr * ringAlpha + cr * ringGlow;
      g = g * (1 - ringAlpha) + cg * ringAlpha + cg * ringGlow;
      b = b * (1 - ringAlpha) + cb * ringAlpha + cb * ringGlow;

      // Three crisp white resonant waveform bars in the center
      const dBar1 = distSegment(nx, ny, -0.22, -0.17, -0.22, 0.17) - 0.055;
      const dBar2 = distSegment(nx, ny, 0.0, -0.29, 0.0, 0.29) - 0.058;
      const dBar3 = distSegment(nx, ny, 0.22, -0.11, 0.22, 0.11) - 0.055;
      const dBars = Math.min(dBar1, dBar2, dBar3);
      const barAlpha = 1 - smoothstep(-aa * 1.3, aa * 1.3, dBars);
      const barGlow = Math.exp(-Math.max(0, dBars) * 16) * 0.35;
      r = r * (1 - barAlpha) + 252 * barAlpha + 56 * barGlow;
      g = g * (1 - barAlpha) + 253 * barAlpha + 189 * barGlow;
      b = b * (1 - barAlpha) + 255 * barAlpha + 248 * barGlow;

      const i = (y * size + x) * 4;
      rgba[i] = Math.round(clamp(r / 255) * 255);
      rgba[i + 1] = Math.round(clamp(g / 255) * 255);
      rgba[i + 2] = Math.round(clamp(b / 255) * 255);
      rgba[i + 3] = Math.round(mask * 255);
    }
  }
  return encodePng(size, size, rgba);
}

// Build multi-resolution PNG-compressed ICO (supported natively on Windows Vista/10/11 & NSIS)
const sizes = [16, 32, 48, 64, 128, 256];
const pngs = sizes.map((s) => ({ size: s, buf: renderCadenceIcon(s) }));

fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), pngs[pngs.length - 1].buf);

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(pngs.length, 4);

const entries = [];
let offset = 6 + pngs.length * 16;
for (const { size, buf } of pngs) {
  const entry = Buffer.alloc(16);
  entry[0] = size === 256 ? 0 : size;
  entry[1] = size === 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(buf.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += buf.length;
}

fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), Buffer.concat([header, ...entries, ...pngs.map((p) => p.buf)]));
console.log('Generated build/icon.png and build/icon.ico');
