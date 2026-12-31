import { Bookmark, Film, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AudioMetrics, VideoFxMode, VideoFxStyle, VideoWallpaperItem } from '../types';

type RGB = [number, number, number];

function hexToRgb(hex?: string, fallback: RGB = [56, 189, 248]): RGB {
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

function seeded(i: number, salt: number): number {
  const x = Math.sin(i * 91.3 + salt * 217.7) * 43758.5453;
  return x - Math.floor(x);
}

function isSameOriginOrLocal(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) return true;
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

interface VideoBackdropProps {
  video: VideoWallpaperItem | null;
  enabled: boolean;
  isPlaying: boolean;
  pauseOnAudioPause: boolean;
  windowHidden?: boolean;
  dim: number;
  blurPx: number;
  onVideoElement?: (el: HTMLVideoElement | null) => void;
  syncTimeSec?: number;
  playbackRate?: number;
  accentHex?: string;
  secondaryHex?: string;
  videoFxMode?: VideoFxMode;
  videoFxStyle?: VideoFxStyle;
  isStaticHint?: boolean;
  getMetrics?: () => AudioMetrics;
  onVideoFailed?: () => void;
  onVideoReady?: () => void;
}

export function VideoBackdrop({
  video,
  enabled,
  isPlaying,
  pauseOnAudioPause,
  windowHidden = false,
  dim,
  blurPx,
  onVideoElement,
  syncTimeSec,
  playbackRate = 1,
  accentHex = '#38bdf8',
  secondaryHex = '#f59e0b',
  videoFxMode = 'auto',
  videoFxStyle = 'parallax-beams',
  isStaticHint = false,
  getMetrics,
  onVideoFailed,
  onVideoReady,
}: VideoBackdropProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const motionWrapRef = useRef<HTMLDivElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [detectedBasic, setDetectedBasic] = useState(Boolean(isStaticHint));

  const failedNotifiedRef = useRef(false);
  const lastSyncAttemptRef = useRef(0);
  const pointerTargetRef = useRef({ x: 0, y: 0 });
  const pointerSmoothRef = useRef({ x: 0, y: 0 });
  const smoothBassRef = useRef(0);
  const tRef = useRef(0);

  const callbacksRef = useRef({ onVideoFailed, onVideoReady, getMetrics });
  callbacksRef.current = { onVideoFailed, onVideoReady, getMetrics };

  const triggerFailure = () => {
    setFailed(true);
    if (!failedNotifiedRef.current) {
      failedNotifiedRef.current = true;
      callbacksRef.current.onVideoFailed?.();
    }
  };

  const isStaticHintRef = useRef(isStaticHint);
  isStaticHintRef.current = isStaticHint;

  // Reset per-video state only when source URL changes (never when track metadata hint changes on a pinned video)
  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    setDetectedBasic(Boolean(isStaticHintRef.current));
    failedNotifiedRef.current = false;
    lastSyncAttemptRef.current = 0;
  }, [video?.videoUrl]);

  // Sync static-video hint independently without resetting loaded video playback
  useEffect(() => {
    setDetectedBasic(Boolean(isStaticHint));
  }, [isStaticHint]);

  // Expose live <video> element to parent (for edge color sync, etc.)
  useEffect(() => {
    if (!enabled || !video || !video.videoUrl || failed) {
      onVideoElement?.(null);
      return;
    }
    onVideoElement?.(videoRef.current);
    return () => onVideoElement?.(null);
  }, [enabled, video, failed, loaded, onVideoElement]);

  // Play / pause sync
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !enabled || !video || failed) return;
    if (windowHidden || (pauseOnAudioPause && !isPlaying)) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  }, [enabled, video, isPlaying, pauseOnAudioPause, windowHidden, failed]);

  // Sync playbackRate with audio engine
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !enabled || !video || failed) return;
    const clampedRate = Math.max(0.5, Math.min(2, playbackRate));
    if (Math.abs(el.playbackRate - clampedRate) > 0.01) {
      try {
        el.playbackRate = clampedRate;
      } catch {
        // ignore unsupported playbackRate
      }
    }
  }, [enabled, video, failed, loaded, playbackRate]);

  // Gently resync currentTime when drift from syncTimeSec exceeds 1.8s on track-matched videos
  useEffect(() => {
    const el = videoRef.current;
    if (
      !el ||
      !enabled ||
      !video ||
      failed ||
      !loaded ||
      video.source !== 'music-video' ||
      typeof syncTimeSec !== 'number' ||
      !Number.isFinite(syncTimeSec) ||
      syncTimeSec < 0 ||
      el.readyState < 2
    ) {
      return;
    }
    const dur = el.duration;
    if (!Number.isFinite(dur) || dur <= 4) return;
    const targetSec = syncTimeSec < dur ? syncTimeSec : syncTimeSec % dur;
    const drift = Math.abs(el.currentTime - targetSec);
    const now = performance.now();
    if (drift > 1.8 && now - lastSyncAttemptRef.current > 2400) {
      lastSyncAttemptRef.current = now;
      try {
        el.currentTime = targetSec;
      } catch {
        // ignore seek before buffered
      }
    }
  }, [enabled, video, failed, loaded, syncTimeSec]);

  // Load/stall watchdog: if video doesn't reach canPlay within 8s while visible & active, fail cleanly
  useEffect(() => {
    const resting = windowHidden || (pauseOnAudioPause && !isPlaying);
    if (!enabled || !video?.videoUrl || failed || loaded || resting) return;
    const timer = window.setTimeout(() => {
      const el = videoRef.current;
      if (!el || el.readyState < 3) {
        triggerFailure();
      }
    }, 8000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, video?.videoUrl, failed, loaded, isPlaying, pauseOnAudioPause, windowHidden]);

  // Automatic Basic/Static Video Detection (16x9 pixel delta check every 1.4s when videoFxMode === 'auto')
  useEffect(() => {
    const resting = windowHidden || (pauseOnAudioPause && !isPlaying);
    if (!enabled || !video?.videoUrl || failed || !loaded || resting || videoFxMode !== 'auto') {
      return;
    }
    if (isStaticHint) {
      setDetectedBasic(true);
      return;
    }

    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 16;
    sampleCanvas.height = 9;
    const sctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sctx) return;

    let prevPixels: Uint8ClampedArray | null = null;
    let lowDeltaStreak = 0;
    let highDeltaStreak = 0;

    const timer = window.setInterval(() => {
      const el = videoRef.current;
      if (!el || el.readyState < 2 || el.paused) return;
      try {
        sctx.drawImage(el, 0, 0, 16, 9);
        const curr = sctx.getImageData(0, 0, 16, 9).data;
        if (prevPixels) {
          let totalDiff = 0;
          const pixelCount = 16 * 9;
          for (let i = 0; i < curr.length; i += 4) {
            totalDiff +=
              Math.abs(curr[i] - prevPixels[i]) +
              Math.abs(curr[i + 1] - prevPixels[i + 1]) +
              Math.abs(curr[i + 2] - prevPixels[i + 2]);
          }
          const avgDelta = totalDiff / (pixelCount * 3);
          if (avgDelta < 3.5) {
            lowDeltaStreak++;
            highDeltaStreak = 0;
            if (lowDeltaStreak >= 2) {
              setDetectedBasic(true);
            }
          } else {
            lowDeltaStreak = 0;
            if (avgDelta > 8.5) {
              highDeltaStreak++;
              if (highDeltaStreak >= 3) {
                setDetectedBasic(false);
              }
            }
          }
        }
        prevPixels = new Uint8ClampedArray(curr);
      } catch {
        // Cross-origin tainted canvas: keep hint-only detection and stop polling
        window.clearInterval(timer);
      }
    }, 1400);

    return () => window.clearInterval(timer);
  }, [enabled, video?.videoUrl, failed, loaded, isPlaying, pauseOnAudioPause, videoFxMode, isStaticHint]);

  const fxActive =
    enabled &&
    !windowHidden &&
    Boolean(video?.videoUrl) &&
    !failed &&
    loaded &&
    (videoFxMode === 'always' || (videoFxMode === 'auto' && detectedBasic));

  // Pointer tracking for parallax-beams
  useEffect(() => {
    if (!fxActive || videoFxStyle !== 'parallax-beams') return;
    const onMove = (e: MouseEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      pointerTargetRef.current = { x: nx, y: ny };
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [fxActive, videoFxStyle]);

  // Animated Video FX loop (CSS 3D motion + lightweight volumetric canvas overlay)
  useEffect(() => {
    const wrap = motionWrapRef.current;
    if (!fxActive) {
      if (wrap) wrap.style.transform = 'scale(1.03)';
      return;
    }

    const canvas = fxCanvasRef.current;
    const ctx = canvas?.getContext('2d') ?? null;
    const primaryRgb = hexToRgb(accentHex, [56, 189, 248]);
    const secondaryRgb = hexToRgb(secondaryHex, [245, 158, 11]);
    const warmWhite: RGB = [250, 252, 255];

    const resize = () => {
      if (!canvas) return;
      canvas.width = Math.max(280, Math.min(864, Math.floor(window.innerWidth * 0.45)));
      canvas.height = Math.max(180, Math.min(540, Math.floor(window.innerHeight * 0.45)));
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    let lastTs = 0;

    const drawBeamsOverlay = (
      c: CanvasRenderingContext2D,
      w: number,
      h: number,
      t: number,
      m: AudioMetrics,
      withMotes: boolean,
    ) => {
      const diag = Math.hypot(w, h) * 1.1;
      const beamCount = 4;
      for (let i = 0; i < beamCount; i++) {
        const frac = (i + 0.5) / beamCount;
        const ox = w * (0.12 + frac * 0.76);
        const oy = -h * 0.08;
        const angle =
          Math.PI * 0.5 +
          (0.5 - frac) * 0.34 +
          Math.sin(t * (0.42 + i * 0.11) + i * 1.6) * 0.22;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const px = -sin;
        const py = cos;
        const ex = ox + cos * diag;
        const ey = oy + sin * diag;
        const farW = w * (0.095 + m.bass * 0.04);
        const col = i % 2 === 0 ? primaryRgb : secondaryRgb;
        const intensity = 0.22 + m.energy * 0.22;

        c.beginPath();
        c.moveTo(ox - px * 6, oy - py * 6);
        c.lineTo(ox + px * 6, oy + py * 6);
        c.lineTo(ex + px * farW, ey + py * farW);
        c.lineTo(ex - px * farW, ey - py * farW);
        c.closePath();

        const grad = c.createLinearGradient(ox, oy, ex, ey);
        grad.addColorStop(0, rgba(mixRgb(col, warmWhite, 0.45), intensity * 0.9));
        grad.addColorStop(0.32, rgba(col, intensity * 0.46));
        grad.addColorStop(1, rgba(col, 0));
        c.fillStyle = grad;
        c.fill();
      }

      if (withMotes) {
        for (let i = 0; i < 34; i++) {
          const sx = seeded(i, 1);
          const sy = seeded(i, 2);
          const spd = 0.015 + seeded(i, 3) * 0.024;
          const mx = ((sx + Math.sin(t * 0.45 + i) * 0.04 + t * spd * 0.3) % 1 + 1) % 1;
          const my = ((sy - t * spd + 10) % 1 + 1) % 1;
          const r = 1 + seeded(i, 4) * 2.1;
          const tw = 0.3 + 0.7 * Math.sin(t * (1.7 + seeded(i, 5) * 2.2) + i) ** 2;
          const col = i % 2 === 0 ? mixRgb(primaryRgb, warmWhite, 0.7) : mixRgb(secondaryRgb, warmWhite, 0.65);
          c.fillStyle = rgba(col, tw * (0.28 + m.treble * 0.32));
          c.beginPath();
          c.arc(mx * w, my * h, r, 0, Math.PI * 2);
          c.fill();
        }
      }
    };

    const tick = (ts: number) => {
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = 0;
        return;
      }
      if (ts - lastTs < 38) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastTs = ts;

      const m: AudioMetrics = callbacksRef.current.getMetrics?.() ?? {
        bass: 0.12,
        mid: 0.1,
        treble: 0.08,
        energy: 0.11,
        peak: false,
      };
      smoothBassRef.current = smoothBassRef.current * 0.8 + m.bass * 0.2;
      const sb = smoothBassRef.current;

      tRef.current += isPlaying ? 0.012 + m.energy * 0.014 : 0.004;
      const t = tRef.current;

      // Smooth pointer interpolation
      pointerSmoothRef.current.x += (pointerTargetRef.current.x - pointerSmoothRef.current.x) * 0.06;
      pointerSmoothRef.current.y += (pointerTargetRef.current.y - pointerSmoothRef.current.y) * 0.06;
      const px = pointerSmoothRef.current.x;
      const py = pointerSmoothRef.current.y;

      // Apply smooth CSS motion transform to video wrapper
      if (wrap) {
        if (videoFxStyle === 'parallax-beams') {
          const tx = Math.sin(t * 0.42) * 1.4 - px * 2.2;
          const ty = Math.cos(t * 0.33) * 1.1 - py * 1.6;
          const rx = Math.sin(t * 0.28) * 1.4 - py * 2.8;
          const ry = Math.cos(t * 0.31) * 1.6 + px * 3.2;
          const scale = 1.1 + sb * 0.02;
          wrap.style.transform = `perspective(1100px) scale(${scale.toFixed(4)}) translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
        } else if (videoFxStyle === 'cinematic-drift') {
          const scale = 1.07 + Math.sin(t * 0.24) * 0.045;
          const tx = Math.sin(t * 0.19) * 2.4;
          const ty = Math.cos(t * 0.15) * 1.5;
          wrap.style.transform = `scale(${scale.toFixed(4)}) translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0)`;
        } else if (videoFxStyle === 'beat-zoom') {
          const scale = 1.03 + Math.min(0.06, sb * 0.095);
          wrap.style.transform = `scale(${scale.toFixed(4)})`;
        } else if (videoFxStyle === 'prism-sweep') {
          const scale = 1.05 + Math.sin(t * 0.3) * 0.015;
          const tx = Math.sin(t * 0.22) * 0.9;
          wrap.style.transform = `scale(${scale.toFixed(4)}) translate3d(${tx.toFixed(2)}%, 0, 0)`;
        } else {
          // light-beams
          const scale = 1.04 + sb * 0.015;
          wrap.style.transform = `scale(${scale.toFixed(4)})`;
        }
      }

      // Draw atmospheric canvas FX layer
      if (ctx && canvas) {
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        if (videoFxStyle === 'parallax-beams') {
          drawBeamsOverlay(ctx, w, h, t, m, true);
        } else if (videoFxStyle === 'light-beams') {
          drawBeamsOverlay(ctx, w, h, t, m, false);
          // Soft top haze
          const haze = ctx.createRadialGradient(w * 0.5, h * 0.1, 10, w * 0.5, h * 0.2, w * 0.65);
          haze.addColorStop(0, rgba(primaryRgb, 0.16 + m.energy * 0.12));
          haze.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = haze;
          ctx.fillRect(0, 0, w, h);
        } else if (videoFxStyle === 'cinematic-drift') {
          // Warm floating bokeh particles
          for (let i = 0; i < 24; i++) {
            const bx = ((seeded(i, 10) + t * (0.008 + seeded(i, 11) * 0.012)) % 1.15) - 0.075;
            const by = ((seeded(i, 12) - t * (0.006 + seeded(i, 13) * 0.01) + 10) % 1.15) - 0.075;
            const r = (10 + seeded(i, 14) * 32) * (1 + m.bass * 0.2);
            const col = i % 2 === 0 ? secondaryRgb : primaryRgb;
            const alpha = (0.06 + seeded(i, 15) * 0.12) * (0.7 + m.energy * 0.6);
            const g = ctx.createRadialGradient(bx * w, by * h, 1, bx * w, by * h, r);
            g.addColorStop(0, rgba(mixRgb(col, warmWhite, 0.45), alpha * 1.1));
            g.addColorStop(0.6, rgba(col, alpha * 0.45));
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(bx * w, by * h, r, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (videoFxStyle === 'prism-sweep') {
          // Diagonal anamorphic lens flare streaks & chromatic sweep
          const sweepX = w * (0.15 + 0.7 * ((Math.sin(t * 0.36) + 1) / 2));
          const sweepY = h * (0.28 + 0.44 * ((Math.cos(t * 0.27) + 1) / 2));

          ctx.save();
          ctx.translate(sweepX, sweepY);
          ctx.rotate(-0.28 + Math.sin(t * 0.2) * 0.08);
          const streakW = w * 0.95;
          const streakH = 18 + m.treble * 24;
          const sg = ctx.createLinearGradient(-streakW * 0.5, 0, streakW * 0.5, 0);
          sg.addColorStop(0, 'rgba(0,0,0,0)');
          sg.addColorStop(0.28, rgba(primaryRgb, 0.18 + m.energy * 0.18));
          sg.addColorStop(0.5, rgba(warmWhite, 0.34 + m.treble * 0.24));
          sg.addColorStop(0.72, rgba(secondaryRgb, 0.18 + m.energy * 0.18));
          sg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = sg;
          ctx.fillRect(-streakW * 0.5, -streakH * 0.5, streakW, streakH);

          // Chromatic secondary ghost flares
          for (const [offset, rad, col] of [
            [-w * 0.18, 46, primaryRgb] as const,
            [w * 0.22, 34, secondaryRgb] as const,
          ]) {
            const fg = ctx.createRadialGradient(offset, 0, 2, offset, 0, rad);
            fg.addColorStop(0, rgba(col, 0.22 + m.mid * 0.16));
            fg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.arc(offset, 0, rad, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        } else if (videoFxStyle === 'beat-zoom') {
          // Subtle bass-reactive radial edge sheen
          const sheenAlpha = 0.08 + sb * 0.26;
          const rg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.32, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
          rg.addColorStop(0, 'rgba(0,0,0,0)');
          rg.addColorStop(0.75, rgba(primaryRgb, sheenAlpha * 0.55));
          rg.addColorStop(1, rgba(secondaryRgb, sheenAlpha));
          ctx.fillStyle = rg;
          ctx.fillRect(0, 0, w, h);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    };

    if (typeof document === 'undefined' || !document.hidden) {
      rafId = requestAnimationFrame(tick);
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fxActive, videoFxStyle, accentHex, secondaryHex, isPlaying]);

  if (!enabled || !video || !video.videoUrl || failed) return null;

  const resting = pauseOnAudioPause && !isPlaying;
  const visible = loaded && !resting;
  const allowCors = isSameOriginOrLocal(video.videoUrl);

  return (
    <div
      style={{ opacity: visible ? 1 : 0 }}
      className="pointer-events-none fixed inset-0 z-[1] overflow-hidden transition-opacity duration-700"
    >
      <div
        ref={motionWrapRef}
        className="h-full w-full"
        style={{ transform: 'scale(1.03)' }}
      >
        <video
          key={video.videoUrl}
          ref={videoRef}
          src={video.videoUrl}
          poster={video.posterUrl}
          crossOrigin={allowCors ? 'anonymous' : undefined}
          preload={resting ? 'metadata' : 'auto'}
          autoPlay={!resting}
          loop
          muted
          playsInline
          onCanPlay={() => {
            setLoaded(true);
            callbacksRef.current.onVideoReady?.();
          }}
          onError={() => triggerFailure()}
          style={blurPx > 0 ? { filter: `blur(${blurPx}px) saturate(1.1)` } : undefined}
          className="h-full w-full object-cover"
        />
      </div>

      {/* Animated FX Overlay Canvas */}
      {fxActive && (
        <canvas
          ref={fxCanvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full mix-blend-screen opacity-90"
        />
      )}

      {/* Readability dim & vignette */}
      <div
        style={{
          background: `radial-gradient(circle at 50% 44%, rgba(6,8,14,${Math.max(0.1, dim * 0.65).toFixed(2)}) 0%, rgba(5,7,12,${Math.min(0.92, dim + 0.25).toFixed(2)}) 100%)`,
        }}
        className="absolute inset-0 transition-all duration-500"
      />
    </div>
  );
}

interface VideoSwitcherModalProps {
  open: boolean;
  videos: VideoWallpaperItem[];
  savedVideos: VideoWallpaperItem[];
  activeVideo: VideoWallpaperItem | null;
  videoEnabled: boolean;
  accentHex: string;
  loading: boolean;
  onSelectVideo: (video: VideoWallpaperItem) => void;
  onToggleSaveVideo: (video: VideoWallpaperItem) => void;
  onRemoveSavedVideo: (id: string) => void;
  onSearchArtistVideos: (query: string) => void;
  onUploadLocalVideo: (file: File) => void;
  onReturnAutoMatch: () => void;
  onToggleVideoEnabled: () => void;
  onClose: () => void;
}

export function VideoSwitcherModal({
  open,
  videos,
  savedVideos,
  activeVideo,
  videoEnabled,
  accentHex,
  loading,
  onSelectVideo,
  onToggleSaveVideo,
  onRemoveSavedVideo,
  onSearchArtistVideos,
  onUploadLocalVideo,
  onReturnAutoMatch,
  onToggleVideoEnabled,
  onClose,
}: VideoSwitcherModalProps) {
  const [query, setQuery] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  if (!open) return null;

  const isSaved = (id: string) => savedVideos.some((v) => v.id === id);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Live video wallpaper switcher and history"
      className="fixed inset-0 z-50 menu-backdrop flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="command-surface rounded-2xl w-full max-w-[680px] max-h-[84vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/12">
          <div className="flex items-center gap-2.5">
            <Film className="h-4 w-4" style={{ color: accentHex }} />
            <div>
              <h2 className="text-sm font-bold text-white">Live Video Wallpaper & History</h2>
              <p className="text-[11px] text-white/60">
                Switch matching music videos, search any artist, or upload local MP4/WebM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video switcher"
            className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim().length >= 2) onSearchArtistVideos(query.trim());
          }}
          className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-white/10"
        >
          <div className="flex-1 min-w-[200px] flex items-center gap-2 rounded-full bg-white/8 border border-white/14 px-3.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-white/55" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search music video by artist or song…"
              aria-label="Search music video by artist or song"
              className="flex-1 bg-transparent text-xs text-white placeholder:text-white/45 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            style={{ backgroundColor: accentHex, color: '#06131c' }}
            className="rounded-full px-4 py-1.5 text-xs font-bold shadow"
          >
            Find Videos
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="glass-btn rounded-full px-3.5 py-1.5 text-xs text-white flex items-center gap-1.5"
          >
            <Upload className="h-3.5 w-3.5" /> Local Video
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                onUploadLocalVideo(f);
                onClose();
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={onToggleVideoEnabled}
            className={`glass-btn rounded-full px-3 py-1.5 text-xs font-semibold ${
              videoEnabled ? 'text-rose-300 border-rose-400/35' : 'text-emerald-300 border-emerald-400/35'
            }`}
          >
            {videoEnabled ? 'Turn Off' : 'Turn On'}
          </button>
        </form>

        {activeVideo?.source === 'local' && (
          <div className="mx-5 mt-3 rounded-2xl border border-white/14 bg-white/[0.06] px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-white">Local video active: <strong>{activeVideo.title}</strong></span>
            <button
              type="button"
              onClick={onReturnAutoMatch}
              className="glass-btn rounded-full px-2.5 py-1 text-[11px] text-white/85 flex items-center gap-1 shrink-0"
            >
              <RotateCcw className="h-3 w-3" /> Auto-Match
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2.5">
              {loading ? 'Loading music videos…' : `Matching Music Videos (${videos.length})`}
            </div>
            {videos.length === 0 && !loading ? (
              <div className="text-xs text-white/50 py-4 text-center">
                Type an artist name above or upload a local MP4/WebM video.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {videos.map((v) => {
                  const active = v.id === activeVideo?.id;
                  const saved = isSaved(v.id);
                  return (
                    <div
                      key={v.id}
                      style={active ? { borderColor: accentHex } : undefined}
                      className="rounded-2xl border border-white/14 bg-white/[0.04] overflow-hidden group"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectVideo(v)}
                        className="relative block w-full aspect-video overflow-hidden bg-black/50"
                      >
                        {v.posterUrl ? (
                          <img
                            src={v.posterUrl}
                            alt={v.title}
                            className="h-full w-full object-cover group-hover:scale-105 transition"
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-white/40">
                            <Film className="h-6 w-6" />
                          </div>
                        )}
                        {active && (
                          <span
                            style={{ backgroundColor: accentHex, color: '#06131c' }}
                            className="absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-bold"
                          >
                            Live
                          </span>
                        )}
                      </button>
                      <div className="p-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{v.title}</div>
                          <div className="text-[10px] text-white/55 truncate">{v.artist}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleSaveVideo(v)}
                          aria-label={saved ? 'Remove from saved videos' : 'Save video'}
                          className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 transition ${
                            saved ? 'text-amber-400 bg-amber-400/15' : 'text-white/55 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <Bookmark className={`h-3.5 w-3.5 ${saved ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {savedVideos.length > 0 && (
            <div className="pt-3 border-t border-white/10">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2.5">
                Saved Video History ({savedVideos.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {savedVideos.map((v) => (
                  <div
                    key={v.id}
                    style={v.id === activeVideo?.id ? { borderColor: accentHex } : undefined}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.04] p-2 hover:bg-white/8 transition"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectVideo(v)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      {v.posterUrl ? (
                        <img src={v.posterUrl} alt={v.title} className="h-9 w-12 rounded-md object-cover shrink-0" />
                      ) : (
                        <Film className="h-5 w-5 text-white/50 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{v.title}</div>
                        <div className="text-[10px] text-white/55 truncate">{v.artist}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSavedVideo(v.id)}
                      aria-label={`Remove ${v.title} from saved history`}
                      title="Remove from saved history"
                      className="h-7 w-7 rounded-full flex items-center justify-center text-white/50 hover:text-rose-300 hover:bg-rose-500/15 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
