import { useEffect, useRef } from 'react';
import { AudioMetrics, Track, WallpaperStyle } from '../types';

interface Props {
  track: Track;
  wallpaperStyle: WallpaperStyle;
  isPlaying: boolean;
  optimized: boolean;
  getMetrics: () => AudioMetrics;
}

export function BackdropCanvas({
  track,
  wallpaperStyle,
  isPlaying,
  optimized,
  getMetrics,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tRef = useRef(0);
  const { accentHex, secondaryHex, backdropGradient } = track;
  const [c0, c1, c2] = backdropGradient;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;

    const resize = () => {
      const scale = optimized ? 0.5 : 0.75;
      canvas.width = Math.max(320, Math.floor(window.innerWidth * scale));
      canvas.height = Math.max(200, Math.floor(window.innerHeight * scale));
    };
    const onResize = () => {
      resize();
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(render);
    };

    resize();
    window.addEventListener('resize', onResize);

    const render = (ts: number) => {
      if (ts - lastDraw < (optimized ? 50 : 24)) {
        rafId = requestAnimationFrame(render);
        return;
      }
      lastDraw = ts;

      const w = canvas.width;
      const h = canvas.height;
      const m = getMetrics();
      tRef.current += isPlaying ? 0.008 + m.energy * 0.02 : 0.001;
      const t = tRef.current;

      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, c0);
      bg.addColorStop(0.55, c1);
      bg.addColorStop(1, c2);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      if (wallpaperStyle === 'minimal') {
        const rg = ctx.createRadialGradient(w * 0.5, h * 0.48, 20, w * 0.5, h * 0.48, w * 0.48);
        rg.addColorStop(0, `${accentHex}30`);
        rg.addColorStop(1, 'rgba(8,9,13,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      } else {
        // Organic moving ambient atmosphere orbs
        const orbCount = wallpaperStyle === 'nebula' ? 5 : 3;
        for (let i = 0; i < orbCount; i++) {
          const ox = w * (0.25 + 0.5 * ((Math.sin(t * (0.6 + i * 0.23) + i * 2.1) + 1) / 2));
          const oy = h * (0.22 + 0.55 * ((Math.cos(t * (0.45 + i * 0.19) + i * 1.6) + 1) / 2));
          const radius = Math.min(w, h) * (0.36 + (i % 2) * 0.14 + m.bass * 0.14);
          const hex = i % 2 === 0 ? accentHex : secondaryHex;
          const rg = ctx.createRadialGradient(ox, oy, 8, ox, oy, radius);
          rg.addColorStop(0, `${hex}${wallpaperStyle === 'nebula' ? '44' : '32'}`);
          rg.addColorStop(0.55, `${hex}14`);
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = rg;
          ctx.fillRect(0, 0, w, h);
        }

        // Subtle concentric acoustic rings (cinema / prism)
        if (wallpaperStyle === 'cinema' || wallpaperStyle === 'prism') {
          ctx.save();
          ctx.strokeStyle = 'rgba(255,255,255,0.035)';
          ctx.lineWidth = 1;
          for (let r = 1; r <= 5; r++) {
            ctx.beginPath();
            ctx.arc(w * 0.5, h * 0.48, r * Math.min(w, h) * 0.14 + m.bass * 12, 0, Math.PI * 2);
            ctx.stroke();
          }
          if (wallpaperStyle === 'prism') {
            ctx.strokeStyle = `${accentHex}28`;
            ctx.beginPath();
            ctx.moveTo(0, h * (0.2 + Math.sin(t) * 0.08));
            ctx.lineTo(w, h * (0.78 + Math.cos(t) * 0.08));
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Vignette for high foreground legibility
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.46, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(5,6,10,0.62)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      if (!isPlaying) return;
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [accentHex, secondaryHex, c0, c1, c2, wallpaperStyle, isPlaying, optimized, getMetrics]);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      {/* Blurred moving album art echo */}
      {Boolean(track.coverUrl) && (
        <img
          src={track.coverUrl}
          alt=""
          aria-hidden="true"
          className={`absolute inset-0 h-full w-full object-cover opacity-22 blur-[70px] scale-125 transition-all duration-1000 ${
            isPlaying ? 'scale-[1.28]' : 'scale-120 opacity-14'
          }`}
        />
      )}
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
    </div>
  );
}
