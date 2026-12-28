import { useEffect, useRef } from 'react';
import { AudioMetrics, EdgeLightStyle, EdgePlacement } from '../types';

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
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  hue: number;
  rot: number;
  kind: 0 | 1 | 2;
  twinkleOffset: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [56, 189, 248];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  f: number,
): [number, number, number] {
  return [
    Math.round(a[0] * (1 - f) + b[0] * f),
    Math.round(a[1] * (1 - f) + b[1] * f),
    Math.round(a[2] * (1 - f) + b[2] * f),
  ];
}

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.3);
  ctx.bezierCurveTo(x - s, y - s * 0.4, x - s * 0.5, y - s * 1.1, x, y - s * 0.45);
  ctx.bezierCurveTo(x + s * 0.5, y - s * 1.1, x + s, y - s * 0.4, x, y + s * 0.3);
  ctx.fill();
}

function createGlowSprite(rgb: [number, number, number]): HTMLCanvasElement {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;

  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.18, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.94)`);
  grad.addColorStop(0.45, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.42)`);
  grad.addColorStop(0.75, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.12)`);
  grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function makeParticle(style: EdgeLightStyle): Particle {
  const kind = (Math.random() < 0.46 ? 0 : Math.random() < 0.78 ? 1 : 2) as 0 | 1 | 2;
  // Bias spawning near glowing sides so embers/bokeh drift inward from the edges like the videos
  const edgeBiasedX =
    Math.random() < 0.65
      ? Math.random() < 0.5
        ? Math.random() * 140
        : window.innerWidth - Math.random() * 140
      : Math.random() * window.innerWidth;
  return {
    x: edgeBiasedX,
    y: Math.random() * window.innerHeight,
    vx: (Math.random() - 0.5) * 32,
    vy:
      style === 'fire' || style === 'bubbles' || style === 'hearts'
        ? -(36 + Math.random() * 82)
        : style === 'rain' || style === 'matrix'
          ? 180 + Math.random() * 200
          : -(10 + Math.random() * 28),
    r: 1.8 + Math.random() * 3.4,
    a: 0.44 + Math.random() * 0.54,
    hue: Math.random() * 360,
    rot: Math.random() * Math.PI * 2,
    kind,
    twinkleOffset: Math.random() * Math.PI * 2,
  };
}

export function EdgeLightCanvas(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef<Props>(props);
  propsRef.current = props;

  const particlesRef = useRef<Particle[]>([]);
  const spritesRef = useRef<[HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] | null>(null);
  const restFadeRef = useRef<number>(props.isPlaying ? 1 : 0.24);
  const phaseRef = useRef<number>(0);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const rgb1 = hexToRgb(props.primaryHex);
    const rgb2 = hexToRgb(props.secondaryHex);
    spritesRef.current = [
      createGlowSprite(rgb1),
      createGlowSprite(rgb2),
      createGlowSprite([255, 248, 235]),
    ];
  }, [props.primaryHex, props.secondaryHex]);

  useEffect(() => {
    const target = props.optimized ? Math.round(props.particleCount * 0.45) : props.particleCount;
    const arr = particlesRef.current;
    while (arr.length < target) arr.push(makeParticle(props.style));
    if (arr.length > target) arr.length = target;
  }, [props.particleCount, props.optimized, props.style]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let lastTs = performance.now();

    const resize = () => {
      const p = propsRef.current;
      const dpr = p.optimized ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (ts: number) => {
      const p = propsRef.current;
      const rawDt = (ts - lastTs) / 1000;
      if (p.optimized && rawDt < 0.032) {
        rafRef.current = requestAnimationFrame(drawFrame);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      lastTs = ts;

      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      if (!p.enabled && !p.particlesEnabled) return;

      const rgb1 = hexToRgb(p.primaryHex);
      const rgb2 = hexToRgb(p.secondaryHex);

      const m = p.getMetrics();
      const targetFade = p.isPlaying ? 1 : 0.24;
      restFadeRef.current += (targetFade - restFadeRef.current) * Math.min(1, dt * (p.isPlaying ? 12 : 5));

      const beatPower = p.isPlaying ? Math.min(1.65, m.bass * p.reactivity) : 0;
      const midPower = p.isPlaying ? Math.min(1.4, m.mid * p.reactivity) : 0;
      if (p.isPlaying) {
        phaseRef.current += dt * p.speed * (1.25 + m.energy * 3.3 * p.reactivity);
      }
      const t = phaseRef.current;

      const breathMult = p.style === 'breathing' ? 0.62 + 0.38 * Math.sin(t * 1.4) : 1;
      const flashBoost = (p.style === 'beat-flash' || p.style === 'lightning') && m.peak ? 0.65 : 0;
      const stylePulse =
        p.style === 'pulse' || p.style === 'beat-flash' ? beatPower * 1.0 : beatPower * 0.56;
      const effIntensity = Math.min(
        1.75,
        p.intensity * restFadeRef.current * breathMult * (0.76 + stylePulse + flashBoost),
      );

      // Dual-layer volumetric side spread: deep ambient feather + crisp inner neon band
      const outerSpread = (p.thickness * 2.2 + p.softness * 2.1) * (0.92 + beatPower * 0.58);
      const innerSpread = (p.thickness * 0.85 + p.softness * 0.45) * (0.9 + beatPower * 0.48);

      const waveA = (Math.sin(t * 1.15) + 1) / 2;
      const waveB = (Math.cos(t * 0.92 + 1.1) + 1) / 2;
      const mixA = mixRgb(rgb1, rgb2, p.style === 'aurora' || p.style === 'prism' ? waveA : waveA * 0.28);
      const mixB = mixRgb(rgb2, rgb1, p.style === 'aurora' || p.style === 'prism' ? waveB : waveB * 0.28);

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
          rgb: [number, number, number],
          alpha: number,
        ) => {
          const grad = ctx.createLinearGradient(x0, y0, x1, y1);
          grad.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`);
          grad.addColorStop(0.22, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(alpha * 0.52).toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(alpha * 0.16).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
          ctx.fillStyle = grad;
          ctx.fillRect(rx, ry, rw, rh);
        };

        const outerAlpha = Math.min(0.88, 0.54 * effIntensity);
        const innerAlpha = Math.min(0.95, 0.68 * effIntensity);

        // 1. Deep volumetric side bleed + bright saturated inner band
        if (p.placement === 'all' || p.placement === 'top') {
          drawVolumetricEdge(0, 0, 0, outerSpread, 0, 0, w, outerSpread, mixA, outerAlpha);
          drawVolumetricEdge(0, 0, 0, innerSpread, 0, 0, w, innerSpread, rgb1, innerAlpha * 0.72);
        }
        if (p.placement === 'all' || p.placement === 'bottom') {
          drawVolumetricEdge(0, h, 0, h - outerSpread, 0, h - outerSpread, w, outerSpread, mixB, outerAlpha);
          drawVolumetricEdge(0, h, 0, h - innerSpread, 0, h - innerSpread, w, innerSpread, rgb2, innerAlpha * 0.72);
        }
        if (p.placement === 'all' || p.placement === 'sides') {
          drawVolumetricEdge(0, 0, outerSpread * 1.15, 0, 0, 0, outerSpread * 1.15, h, mixA, outerAlpha * 0.96);
          drawVolumetricEdge(0, 0, innerSpread, 0, 0, 0, innerSpread, h, rgb1, innerAlpha * 0.75);
          drawVolumetricEdge(w, 0, w - outerSpread * 1.15, 0, w - outerSpread * 1.15, 0, outerSpread * 1.15, h, mixB, outerAlpha * 0.96);
          drawVolumetricEdge(w, 0, w - innerSpread, 0, w - innerSpread, 0, innerSpread, h, rgb2, innerAlpha * 0.75);
        }

        // 2. Traveling chromatic side-edge light blooms (gives the signature living Ambilight side glow from the videos!)
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        if (p.placement === 'all' || p.placement === 'sides') {
          const leftY = h * (0.5 + 0.38 * Math.sin(t * 0.85));
          const rightY = h * (0.5 + 0.38 * Math.cos(t * 0.78 + 0.8));
          const sideRad = (130 + p.softness * 2.2) * (0.9 + beatPower * 0.55);
          const sideGlowAlpha = Math.min(0.68, 0.36 * effIntensity);

          const lg = ctx.createRadialGradient(0, leftY, 6, 0, leftY, sideRad);
          lg.addColorStop(0, `rgba(${mixA[0]},${mixA[1]},${mixA[2]},${sideGlowAlpha.toFixed(3)})`);
          lg.addColorStop(0.45, `rgba(${rgb2[0]},${rgb2[1]},${rgb2[2]},${(sideGlowAlpha * 0.35).toFixed(3)})`);
          lg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = lg;
          ctx.fillRect(0, leftY - sideRad, sideRad, sideRad * 2);

          const rg = ctx.createRadialGradient(w, rightY, 6, w, rightY, sideRad);
          rg.addColorStop(0, `rgba(${mixB[0]},${mixB[1]},${mixB[2]},${sideGlowAlpha.toFixed(3)})`);
          rg.addColorStop(0.45, `rgba(${rgb1[0]},${rgb1[1]},${rgb1[2]},${(sideGlowAlpha * 0.35).toFixed(3)})`);
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = rg;
          ctx.fillRect(w - sideRad, rightY - sideRad, sideRad, sideRad * 2);
        }

        // 3. Corner radiant bloom anchors (all or corners placement)
        if (p.placement === 'all' || p.placement === 'corners') {
          const rad = (p.placement === 'corners' ? outerSpread * 2.4 : outerSpread * 1.45);
          const cornerAlpha = Math.min(0.75, (p.placement === 'corners' ? 0.62 : 0.3) * effIntensity);
          const corners: Array<[number, number, [number, number, number]]> = [
            [0, 0, mixA],
            [w, 0, mixB],
            [0, h, mixB],
            [w, h, mixA],
          ];
          corners.forEach(([cx, cy, rgb]) => {
            const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
            cg.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${cornerAlpha.toFixed(3)})`);
            cg.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
            ctx.fillStyle = cg;
            ctx.fillRect(cx === 0 ? 0 : w - rad, cy === 0 ? 0 : h - rad, rad, rad);
          });
        }
        ctx.restore();

        // 4. Multi-pass hot white-core plasma bezel filament
        if (p.placement === 'all') {
          const pad = 2.5;
          const rad = 16;
          const strokeGrad = ctx.createLinearGradient(
            w * (0.2 + 0.3 * Math.sin(t * 0.6)),
            0,
            w * (0.8 - 0.3 * Math.sin(t * 0.6)),
            h,
          );
          if (p.style === 'prism') {
            strokeGrad.addColorStop(0, `hsl(${(t * 60) % 360}, 92%, 64%)`);
            strokeGrad.addColorStop(0.5, `hsl(${(t * 60 + 120) % 360}, 92%, 66%)`);
            strokeGrad.addColorStop(1, `hsl(${(t * 60 + 240) % 360}, 92%, 64%)`);
          } else {
            strokeGrad.addColorStop(0, `rgba(${mixA[0]},${mixA[1]},${mixA[2]},${Math.min(1, 0.96 * effIntensity).toFixed(3)})`);
            strokeGrad.addColorStop(0.5, `rgba(255,255,255,${Math.min(0.92, (0.45 + beatPower * 0.45) * effIntensity).toFixed(3)})`);
            strokeGrad.addColorStop(1, `rgba(${mixB[0]},${mixB[1]},${mixB[2]},${Math.min(1, 0.96 * effIntensity).toFixed(3)})`);
          }

          ctx.beginPath();
          ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, rad);
          ctx.strokeStyle = `rgba(${mixA[0]},${mixA[1]},${mixA[2]},${Math.min(0.45, 0.24 * effIntensity).toFixed(3)})`;
          ctx.lineWidth = Math.max(8, p.softness * 0.42 + beatPower * 10);
          ctx.stroke();
          ctx.strokeStyle = `rgba(${mixB[0]},${mixB[1]},${mixB[2]},${Math.min(0.7, 0.4 * effIntensity).toFixed(3)})`;
          ctx.lineWidth = Math.max(3.5, p.softness * 0.16 + beatPower * 4.5);
          ctx.stroke();
          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = 2.2 + beatPower * 2.1;
          ctx.stroke();
          // Hot thin white inner specular line on beat
          ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.7, (0.22 + beatPower * 0.38) * effIntensity).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        const perimeter = 2 * (w + h);
        const pointOnEdge = (dist: number): [number, number] => {
          const d = ((dist % perimeter) + perimeter) % perimeter;
          if (d < w) return [d, 6];
          if (d < w + h) return [w - 6, d - w];
          if (d < 2 * w + h) return [w - (d - w - h), h - 6];
          return [6, h - (d - 2 * w - h)];
        };

        if (p.isPlaying) {
          if (p.style === 'snakes' || p.style === 'aurora' || p.style === 'orbit' || p.style === 'laser') {
            const runners = p.style === 'orbit' ? 4 : p.style === 'aurora' ? 3 : 2;
            for (let s = 0; s < runners; s++) {
              const head = (t * (p.style === 'laser' ? 520 : 280) + s * (perimeter / runners)) % perimeter;
              const tailLen = p.style === 'laser' ? 14 : p.style === 'aurora' ? 28 : 22;
              for (let i = 0; i < tailLen; i++) {
                const [px, py] = pointOnEdge(head - i * 12);
                const alpha = (1 - i / tailLen) * 0.9 * effIntensity;
                const rgb = s % 2 === 0 ? mixA : mixB;
                ctx.beginPath();
                ctx.arc(px, py, (p.style === 'aurora' ? 9 : 6) - i * 0.18 + beatPower * 3, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;
                ctx.fill();
              }
            }
          } else if (p.style === 'lava' || p.style === 'ocean') {
            const blobs = p.style === 'ocean' ? 8 : 6;
            for (let i = 0; i < blobs; i++) {
              const bx = ((Math.sin(t * (p.style === 'ocean' ? 1.2 : 0.85) + i * 1.1) + 1) / 2) * w;
              const by = p.style === 'ocean' ? h : i % 2 === 0 ? 0 : h;
              const rad = 115 + p.softness + beatPower * 130;
              const rg = ctx.createRadialGradient(bx, by, 8, bx, by, rad);
              const rgb = i % 2 === 0 ? mixA : mixB;
              rg.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.65 * effIntensity).toFixed(3)})`);
              rg.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
              ctx.fillStyle = rg;
              ctx.fillRect(bx - rad, by - rad, rad * 2, rad * 2);
            }
          } else if (p.style === 'fireworks') {
            for (let b = 0; b < 4; b++) {
              const cycle = (t * 0.9 + b * 0.25) % 1;
              const [cx, cy] = pointOnEdge(((b * 0.27 + Math.floor(t * 0.9 + b * 0.25) * 0.19) % 1) * perimeter);
              const radius = cycle * (68 + beatPower * 58);
              const alpha = (1 - cycle) * 0.92 * effIntensity;
              const rgb = b % 2 === 0 ? mixA : mixB;
              for (let ray = 0; ray < 10; ray++) {
                const ang = (ray / 10) * Math.PI * 2;
                ctx.beginPath();
                ctx.arc(cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius, 2.5 * (1 - cycle * 0.5), 0, Math.PI * 2);
                ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;
                ctx.fill();
              }
            }
          } else if (p.style === 'lightning' && (m.peak || Math.sin(t * 11) > 0.78)) {
            ctx.save();
            ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.95, 0.78 * effIntensity).toFixed(3)})`;
            ctx.lineWidth = 2;
            const startX = ((Math.sin(t * 7.3) + 1) / 2) * w;
            ctx.beginPath();
            ctx.moveTo(startX, 0);
            for (let seg = 1; seg <= 6; seg++) {
              ctx.lineTo(startX + (Math.random() - 0.5) * 55, seg * 26);
            }
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Luminous glowing bokeh particles drifting off the glowing sides
      if (p.particlesEnabled && p.particleCount > 0 && restFadeRef.current > 0.26) {
        const particles = particlesRef.current;
        const sprites = spritesRef.current;
        const speedMult = p.speed * (1 + midPower * 1.45);
        const fadeParticle = Math.max(0, (restFadeRef.current - 0.24) / 0.76);

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i];
          if (p.isPlaying) {
            pt.x += (pt.vx + Math.sin(t * 1.3 + pt.twinkleOffset) * 14) * dt * speedMult;
            pt.y += pt.vy * dt * (p.speed * (1 + beatPower * 1.9));
            pt.rot += dt * 2.2;
          }
          if (pt.y > h + 24) {
            pt.y = -20;
            pt.x = Math.random() * w;
          } else if (pt.y < -24) {
            pt.y = h + 20;
            pt.x = Math.random() * w;
          }
          if (pt.x < -24) pt.x = w + 20;
          if (pt.x > w + 24) pt.x = -20;

          const twinkle = 0.58 + 0.42 * Math.sin(t * 3.4 + pt.twinkleOffset);
          const alpha = Math.min(1, pt.a * effIntensity * fadeParticle * twinkle);

          if (p.style === 'hearts') {
            ctx.fillStyle = `rgba(${mixA[0]},${mixA[1]},${mixA[2]},${alpha.toFixed(3)})`;
            drawHeart(ctx, pt.x, pt.y, pt.r * 2.2 * p.particleGlowSize);
          } else if (p.style === 'rain' || p.style === 'matrix') {
            ctx.strokeStyle =
              p.style === 'matrix'
                ? `rgba(74,222,128,${alpha.toFixed(3)})`
                : `rgba(${mixA[0]},${mixA[1]},${mixA[2]},${alpha.toFixed(3)})`;
            ctx.lineWidth = p.style === 'matrix' ? 2 : 1.5;
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(pt.x, pt.y + (p.style === 'matrix' ? 14 : 20));
            ctx.stroke();
          } else if (p.style === 'confetti' || p.style === 'petals') {
            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(pt.rot);
            ctx.fillStyle =
              p.style === 'confetti'
                ? `hsla(${pt.hue}, 90%, 64%, ${alpha.toFixed(3)})`
                : `rgba(${mixB[0]},${mixB[1]},${mixB[2]},${alpha.toFixed(3)})`;
            ctx.fillRect(-pt.r, -pt.r * 0.5, pt.r * 2.4, pt.r * 1.1);
            ctx.restore();
          } else if (p.style === 'bubbles') {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.r * 2.4 * p.particleGlowSize, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(255,255,255,${(alpha * 0.65).toFixed(3)})`;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          } else if (sprites) {
            const sprite = sprites[pt.kind];
            const glowDiam = pt.r * (6.4 + beatPower * 4.6) * p.particleGlowSize;
            ctx.globalAlpha = Math.min(1, alpha * 0.94);
            ctx.drawImage(sprite, pt.x - glowDiam / 2, pt.y - glowDiam / 2, glowDiam, glowDiam);
          }
        }
        ctx.restore();
      }

      if (!p.isPlaying && Math.abs(restFadeRef.current - targetFade) < 0.008) return;
      rafRef.current = requestAnimationFrame(drawFrame);
    };

    const kick = () => {
      cancelAnimationFrame(rafRef.current);
      lastTs = performance.now();
      rafRef.current = requestAnimationFrame(drawFrame);
    };

    const handleResize = () => {
      resize();
      kick();
    };

    resize();
    kick();
    window.addEventListener('resize', handleResize);
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener('resize', handleResize);
    };
  }, [
    props.enabled,
    props.particlesEnabled,
    props.isPlaying,
    props.optimized,
    props.style,
    props.placement,
    props.thickness,
    props.intensity,
    props.softness,
    props.particleGlowSize,
    props.primaryHex,
    props.secondaryHex,
  ]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 h-full w-full"
    />
  );
}
