import { useEffect, useRef, useState } from 'react';

interface ElectronWebviewElement extends HTMLElement {
  src: string;
  partition?: string;
  setAudioMuted?: (muted: boolean) => void;
  insertCSS?: (css: string) => Promise<string>;
  executeJavaScript?: (code: string, userGesture?: boolean) => Promise<unknown>;
  loadURL?: (url: string) => Promise<void>;
}

interface Props {
  videoId: string;
  visible: boolean;
  isPlaying: boolean;
  playbackRate: number;
  dim: number;
  blurPx: number;
  syncTimeSec?: number;
}

const HIDE_YT_CHROME_CSS = `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    overflow: hidden !important;
    background: #08090d !important;
  }
  ytd-masthead, #masthead-container, #secondary, #below, #chat,
  .ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom,
  .ytp-caption-window-container, .caption-window, .ytp-ce-element,
  .ytp-cards-button, .ytp-watermark, .iv-branding, .annotation,
  .ytp-pause-overlay, .ytp-endscreen-content, .ytp-suggested-action,
  tp-yt-paper-dialog, ytd-popup-container, .ytp-ad-overlay-container,
  .ytp-ad-player-overlay {
    display: none !important;
    opacity: 0 !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }
  video.html5-main-video {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    left: 0 !important;
    top: 0 !important;
    object-fit: cover !important;
    z-index: 2147483647 !important;
    background: #08090d !important;
  }
`;

export function ElectronYouTubeWallpaper({
  videoId,
  visible,
  isPlaying,
  playbackRate,
  dim,
  blurPx,
  syncTimeSec,
}: Props) {
  const wvRef = useRef<ElectronWebviewElement | null>(null);
  const [ready, setReady] = useState(false);
  const lastSyncRef = useRef(0);
  const stateRef = useRef({ isPlaying, playbackRate, syncTimeSec });
  stateRef.current = { isPlaying, playbackRate, syncTimeSec };

  useEffect(() => {
    setReady(false);
    lastSyncRef.current = 0;
  }, [videoId]);

  useEffect(() => {
    const wv = wvRef.current;
    if (!wv) return;
    let alive = true;
    let tickTimer: number | null = null;

    const applyVideoState = () => {
      if (!alive || !wv.executeJavaScript) return;
      const { isPlaying: wantPlay, playbackRate: rate, syncTimeSec: targetSec } = stateRef.current;
      const clampedRate = Math.max(0.5, Math.min(2, Number.isFinite(rate) ? rate : 1));
      const now = performance.now();
      const allowSeek =
        typeof targetSec === 'number' &&
        Number.isFinite(targetSec) &&
        targetSec >= 0 &&
        now - lastSyncRef.current > 2400;
      const seekExpr = allowSeek ? targetSec : -1;

      const script = `(() => {
        const ad = document.querySelector('.ad-showing, .ad-interrupting');
        const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
        if (!v) return false;
        v.muted = true;
        v.volume = 0;
        if (ad) {
          const skip = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern');
          if (skip) skip.click();
          if (Number.isFinite(v.duration) && v.duration > 0 && v.duration < 120) {
            try { v.currentTime = v.duration - 0.1; } catch {}
          }
          return false;
        }
        try { if (Math.abs(v.playbackRate - ${clampedRate}) > 0.02) v.playbackRate = ${clampedRate}; } catch {}
        if (${seekExpr} >= 0 && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 4) {
          const target = ${seekExpr} < v.duration ? ${seekExpr} : (${seekExpr} % v.duration);
          if (Math.abs(v.currentTime - target) > 2.2) {
            try { v.currentTime = target; } catch {}
          }
        }
        if (${wantPlay ? 'true' : 'false'}) {
          if (v.ended) { try { v.currentTime = 0; } catch {} }
          if (v.paused && v.readyState >= 2) v.play().catch(() => {});
        } else if (!v.paused) {
          v.pause();
        }
        return v.readyState >= 2 && !ad;
      })()`;

      void wv
        .executeJavaScript(script, true)
        .then((res) => {
          if (!alive) return;
          if (allowSeek) lastSyncRef.current = now;
          if (res === true) setReady(true);
        })
        .catch(() => {});
    };

    const onDomReady = () => {
      if (!alive) return;
      try {
        wv.setAudioMuted?.(true);
      } catch {
        // ignore
      }
      void wv.insertCSS?.(HIDE_YT_CHROME_CSS).catch(() => {});
      applyVideoState();
      if (tickTimer !== null) window.clearInterval(tickTimer);
      tickTimer = window.setInterval(applyVideoState, 450);
    };

    wv.addEventListener('dom-ready', onDomReady);
    return () => {
      alive = false;
      wv.removeEventListener('dom-ready', onDomReady);
      if (tickTimer !== null) window.clearInterval(tickTimer);
    };
  }, [videoId]);

  const showLayer = visible && ready;
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

  return (
    <div
      aria-hidden={!showLayer}
      style={{ opacity: showLayer ? 1 : 0 }}
      className="pointer-events-none fixed inset-0 z-[1] overflow-hidden transition-opacity duration-700"
    >
      <div
        className="h-full w-full"
        style={{
          filter: blurPx > 0 ? `blur(${blurPx}px) saturate(1.1)` : 'saturate(1.06)',
          transform: 'scale(1.04)',
        }}
      >
        <webview
          key={videoId}
          ref={wvRef}
          src={watchUrl}
          partition="persist:cadence-auth-youtube"
          style={{ width: '100%', height: '100%', display: 'flex', pointerEvents: 'none' }}
        />
      </div>

      <div
        style={{
          background: `radial-gradient(circle at 50% 44%, rgba(6,8,14,${Math.max(0.1, dim * 0.65).toFixed(2)}) 0%, rgba(5,7,12,${Math.min(0.92, dim + 0.25).toFixed(2)}) 100%)`,
        }}
        className="absolute inset-0 transition-all duration-500"
      />
    </div>
  );
}
