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
  onReadyChange?: (ready: boolean) => void;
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
  .ytp-error, .ytp-error-content,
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
  onReadyChange,
}: Props) {
  const wvRef = useRef<ElectronWebviewElement | null>(null);
  const initialSrcRef = useRef<string>(
    `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
  );
  const domReadyRef = useRef(false);
  const loadedVideoIdRef = useRef<string>(videoId);
  const retriedIdRef = useRef<string | null>(null);
  const lastSyncRef = useRef(0);
  const [ready, setReady] = useState(false);

  const stateRef = useRef({ videoId, visible, isPlaying, playbackRate, blurPx, syncTimeSec });
  stateRef.current = { videoId, visible, isPlaying, playbackRate, blurPx, syncTimeSec };

  const onReadyChangeRef = useRef(onReadyChange);
  onReadyChangeRef.current = onReadyChange;

  const showLayer = visible && ready;

  useEffect(() => {
    onReadyChangeRef.current?.(showLayer);
  }, [showLayer]);

  useEffect(() => {
    return () => {
      onReadyChangeRef.current?.(false);
    };
  }, []);

  // Helper to apply play/pause, quality cap, ad skip, error recovery & drift sync
  const applyVideoStateRef = useRef<() => void>(() => {});
  applyVideoStateRef.current = () => {
    const wv = wvRef.current;
    if (!wv || !domReadyRef.current || !wv.executeJavaScript) return;

    const {
      videoId: targetId,
      visible: wantVisible,
      isPlaying: wantPlay,
      playbackRate: rate,
      blurPx: blur,
      syncTimeSec: targetSec,
    } = stateRef.current;

    const pageHidden = typeof document !== 'undefined' && document.hidden;
    const effectivePlay = wantPlay && wantVisible && !pageHidden;
    const clampedRate = Math.max(0.5, Math.min(2, Number.isFinite(rate) ? rate : 1));
    const maxQuality = blur >= 6 ? 'large' : 'hd720';
    const now = performance.now();
    const allowSeek =
      effectivePlay &&
      typeof targetSec === 'number' &&
      Number.isFinite(targetSec) &&
      targetSec >= 0 &&
      now - lastSyncRef.current > 3200;
    const seekExpr = allowSeek ? targetSec : -1;

    const script = `(() => {
      const player = document.getElementById('movie_player');
      const errEl = document.querySelector('.ytp-error-content-wrap-reason, yt-playability-error-supported-renderers');
      const hasErrText = Boolean(errEl && errEl.textContent && errEl.textContent.trim().length > 0);
      const ad = document.querySelector('.ad-showing, .ad-interrupting');
      const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
      if (!v) return { ready: false, error: hasErrText };
      v.muted = true;
      v.volume = 0;
      if (v.error || hasErrText) {
        return { ready: false, error: true };
      }
      if (player) {
        try {
          if (typeof player.setPlaybackQualityRange === 'function') {
            player.setPlaybackQualityRange('small', ${JSON.stringify(maxQuality)});
          }
        } catch {}
      }
      if (ad) {
        const skip = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern');
        if (skip) skip.click();
        if (Number.isFinite(v.duration) && v.duration > 0 && v.duration < 120) {
          try { v.currentTime = v.duration - 0.1; } catch {}
        }
        return { ready: false, error: false };
      }
      try { if (Math.abs(v.playbackRate - ${clampedRate}) > 0.02) v.playbackRate = ${clampedRate}; } catch {}
      if (${seekExpr} >= 0 && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 4) {
        const target = ${seekExpr} < v.duration ? ${seekExpr} : (${seekExpr} % v.duration);
        if (Math.abs(v.currentTime - target) > 2.4) {
          try { v.currentTime = target; } catch {}
        }
      }
      if (${effectivePlay ? 'true' : 'false'}) {
        if (v.ended) { try { v.currentTime = 0; } catch {} }
        if (v.paused && v.readyState >= 2) v.play().catch(() => {});
      } else if (!v.paused) {
        v.pause();
      }
      return { ready: v.readyState >= 2 && !ad, error: false };
    })()`;

    void wv
      .executeJavaScript(script, true)
      .then((res) => {
        const r = res as { ready?: boolean; error?: boolean } | null;
        if (!r) return;
        if (allowSeek) lastSyncRef.current = now;
        if (r.error) {
          setReady(false);
          if (retriedIdRef.current !== targetId) {
            retriedIdRef.current = targetId;
            const startAt = typeof targetSec === 'number' && Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;
            void wv
              .executeJavaScript?.(
                `(() => { const p = document.getElementById('movie_player'); if (p && typeof p.loadVideoById === 'function') { p.loadVideoById({ videoId: ${JSON.stringify(targetId)}, startSeconds: ${startAt} }); return true; } return false; })()`,
                true,
              )
              .catch(() => {});
          }
          return;
        }
        if (r.ready) {
          setReady(true);
        }
      })
      .catch(() => {});
  };

  // Switch videos in-place on the single persistent <webview> (zero Chromium process churn!)
  useEffect(() => {
    setReady(false);
    lastSyncRef.current = 0;
    retriedIdRef.current = null;

    if (loadedVideoIdRef.current === videoId) return;
    loadedVideoIdRef.current = videoId;

    const wv = wvRef.current;
    if (!wv) return;
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

    if (!domReadyRef.current || !wv.executeJavaScript) {
      void wv.loadURL?.(watchUrl).catch(() => {});
      return;
    }

    const startAt =
      typeof stateRef.current.syncTimeSec === 'number' && Number.isFinite(stateRef.current.syncTimeSec)
        ? Math.max(0, stateRef.current.syncTimeSec)
        : 0;
    const maxQuality = stateRef.current.blurPx >= 6 ? 'large' : 'hd720';

    void wv
      .executeJavaScript(
        `(() => {
          const p = document.getElementById('movie_player');
          if (!p || typeof p.loadVideoById !== 'function') return false;
          try {
            if (typeof p.setPlaybackQualityRange === 'function') {
              p.setPlaybackQualityRange('small', ${JSON.stringify(maxQuality)});
            }
            p.loadVideoById({ videoId: ${JSON.stringify(videoId)}, startSeconds: ${startAt} });
            return true;
          } catch { return false; }
        })()`,
        true,
      )
      .then((ok) => {
        if (ok !== true) {
          void wv.loadURL?.(watchUrl).catch(() => {});
        } else {
          applyVideoStateRef.current();
        }
      })
      .catch(() => {
        void wv.loadURL?.(watchUrl).catch(() => {});
      });
  }, [videoId]);

  // Attach dom-ready & visibility listeners once for the persistent <webview>
  useEffect(() => {
    const wv = wvRef.current;
    if (!wv) return;
    let alive = true;
    let tickTimer: number | null = null;

    const startInterval = () => {
      if (tickTimer !== null) window.clearInterval(tickTimer);
      if (typeof document !== 'undefined' && document.hidden) return;
      tickTimer = window.setInterval(() => {
        if (!alive) return;
        applyVideoStateRef.current();
      }, 1200);
    };

    const onDomReady = () => {
      if (!alive) return;
      domReadyRef.current = true;
      try {
        wv.setAudioMuted?.(true);
      } catch {
        // ignore
      }
      void wv.insertCSS?.(HIDE_YT_CHROME_CSS).catch(() => {});
      applyVideoStateRef.current();
      startInterval();
    };

    const onVisibilityChange = () => {
      if (!alive || !domReadyRef.current) return;
      if (document.hidden) {
        if (tickTimer !== null) {
          window.clearInterval(tickTimer);
          tickTimer = null;
        }
        applyVideoStateRef.current();
      } else {
        applyVideoStateRef.current();
        startInterval();
      }
    };

    wv.addEventListener('dom-ready', onDomReady);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      alive = false;
      domReadyRef.current = false;
      wv.removeEventListener('dom-ready', onDomReady);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (tickTimer !== null) window.clearInterval(tickTimer);
    };
  }, []);

  // Immediately react to play/pause, visibility, or speed changes without waiting for the 1.2s tick
  useEffect(() => {
    applyVideoStateRef.current();
  }, [visible, isPlaying, playbackRate, blurPx]);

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
          ref={wvRef}
          src={initialSrcRef.current}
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
