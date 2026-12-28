import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId?: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onApiChange?: (e: { target: YTPlayerInstance }) => void;
            onError?: (e: { data: number }) => void;
          };
        },
      ) => YTPlayerInstance;
      PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YTPlayerInstance {
  loadVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState?: () => number;
  unloadModule?: (moduleName: string) => void;
  setOption?: (moduleName: string, option: string, value: unknown) => void;
  destroy: () => void;
}

export interface YouTubeStageHandle {
  play: () => void;
  pause: () => void;
  seek: (sec: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
}

interface Props {
  videoId: string | null;
  /** 'track' = full-length audio + synced live video; 'wallpaper' = muted looping background video */
  mode: 'track' | 'wallpaper';
  isPlaying: boolean;
  videoVisible: boolean;
  volume: number; // 0..1
  muted: boolean;
  playbackRate: number;
  dim: number;
  blurPx: number;
  startSec?: number;
  onDuration?: (sec: number) => void;
  onEnded?: () => void;
  onError?: (msg: string) => void;
  onUnavailable?: (code: number) => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

function suppressYouTubeCaptions(p: YTPlayerInstance) {
  try {
    p.unloadModule?.('captions');
    p.unloadModule?.('cc');
    p.setOption?.('captions', 'track', {});
  } catch {
    // ignore if captions module is not loaded
  }
}

const FATAL_YT_CODES = new Set([2, 5, 100, 101, 150]);

export const YouTubeStage = forwardRef<YouTubeStageHandle, Props>(function YouTubeStage(
  {
    videoId,
    mode,
    isPlaying,
    videoVisible,
    volume,
    muted,
    playbackRate,
    dim,
    blurPx,
    startSec = 0,
    onDuration,
    onEnded,
    onError,
    onUnavailable,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const hasPlayedRef = useRef(false);
  const loadedIdRef = useRef<string | null>(null);
  const videoIdRef = useRef(videoId);
  videoIdRef.current = videoId;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;
  const startSecRef = useRef(startSec);
  startSecRef.current = startSec;
  const callbacksRef = useRef({ onDuration, onEnded, onError, onUnavailable });
  callbacksRef.current = { onDuration, onEnded, onError, onUnavailable };

  // Reset availability state whenever videoId changes
  useEffect(() => {
    setUnavailable(false);
    hasPlayedRef.current = false;
  }, [videoId]);

  useImperativeHandle(ref, () => ({
    play: () => {
      if (readyRef.current && playerRef.current) playerRef.current.playVideo();
    },
    pause: () => {
      if (readyRef.current && playerRef.current) playerRef.current.pauseVideo();
    },
    seek: (sec: number) => {
      if (readyRef.current && playerRef.current) playerRef.current.seekTo(sec, true);
    },
    getCurrentTime: () => {
      if (readyRef.current && playerRef.current) {
        const t = playerRef.current.getCurrentTime();
        return Number.isFinite(t) ? t : 0;
      }
      return 0;
    },
    getDuration: () => {
      if (readyRef.current && playerRef.current) {
        const d = playerRef.current.getDuration();
        return Number.isFinite(d) ? d : 0;
      }
      return 0;
    },
  }));

  // Initialize YT.Player once when we first get a videoId
  useEffect(() => {
    if (!videoId || playerRef.current) return;
    let cancelled = false;

    void loadYouTubeApi().then(() => {
      if (cancelled || !hostRef.current || !window.YT?.Player || playerRef.current) return;
      const initialId = videoIdRef.current;
      if (!initialId) return;
      const mount = document.createElement('div');
      mount.style.width = '100%';
      mount.style.height = '100%';
      hostRef.current.innerHTML = '';
      hostRef.current.appendChild(mount);

      loadedIdRef.current = initialId;
      playerRef.current = new window.YT.Player(mount, {
        videoId: initialId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: isPlayingRef.current ? 1 : 0,
          cc_load_policy: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          hl: 'en',
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
          ...(startSecRef.current > 0 ? { start: Math.floor(startSecRef.current) } : {}),
        },
        events: {
          onReady: (e) => {
            readyRef.current = true;
            setReady(true);
            const p = e.target;
            suppressYouTubeCaptions(p);

            if (modeRef.current === 'wallpaper' || mutedRef.current) {
              p.mute();
            } else {
              p.unMute();
              p.setVolume(Math.round(volumeRef.current * 100));
            }
            if (modeRef.current === 'track') {
              try {
                p.setPlaybackRate(playbackRateRef.current);
              } catch {
                // ignore unsupported rate
              }
            }
            const latestId = videoIdRef.current;
            if (!latestId) {
              loadedIdRef.current = null;
              p.stopVideo();
              return;
            }
            if (loadedIdRef.current !== latestId) {
              loadedIdRef.current = latestId;
              hasPlayedRef.current = false;
              if (isPlayingRef.current) {
                p.loadVideoById({ videoId: latestId, startSeconds: startSecRef.current });
              } else {
                p.cueVideoById({ videoId: latestId, startSeconds: startSecRef.current });
              }
            } else {
              const d = p.getDuration();
              if (Number.isFinite(d) && d > 0) callbacksRef.current.onDuration?.(Math.round(d));
              if (isPlayingRef.current) {
                p.playVideo();
              } else {
                p.pauseVideo();
              }
            }
          },
          onApiChange: (e) => {
            suppressYouTubeCaptions(e.target);
          },
          onStateChange: (e) => {
            suppressYouTubeCaptions(e.target);
            const state = window.YT?.PlayerState;
            if (!state) return;
            if (e.data === state.PLAYING) {
              hasPlayedRef.current = true;
              setUnavailable(false);
              const d = e.target.getDuration();
              if (Number.isFinite(d) && d > 0) callbacksRef.current.onDuration?.(Math.round(d));
            } else if (e.data === state.ENDED) {
              if (modeRef.current === 'wallpaper') {
                e.target.seekTo(0, true);
                e.target.playVideo();
              } else {
                callbacksRef.current.onEnded?.();
              }
            }
          },
          onError: (e) => {
            // Immediately stop & hide the iframe so YouTube's "This video is unavailable" box or background audio never lingers
            try {
              playerRef.current?.stopVideo();
            } catch {
              // ignore
            }
            if (FATAL_YT_CODES.has(e.data) || e.data > 0) {
              setUnavailable(true);
              callbacksRef.current.onUnavailable?.(e.data);
            }
            if (modeRef.current === 'track') {
              callbacksRef.current.onError?.(
                e.data === 101 || e.data === 150
                  ? 'Uploader disabled embed for this video — switching source'
                  : 'Could not load YouTube stream — switching source',
              );
            }
          },
        },
      });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(videoId)]);

  // Watchdog: if video stays unstarted/unavailable for 6.5s while visible & playing, hide and fallback
  useEffect(() => {
    if (!videoId || !videoVisible || !isPlaying || unavailable) return;
    const timer = window.setTimeout(() => {
      if (hasPlayedRef.current) return;
      const state = playerRef.current?.getPlayerState?.();
      const playingState = window.YT?.PlayerState?.PLAYING ?? 1;
      if (state !== playingState) {
        try {
          playerRef.current?.stopVideo();
        } catch {
          // ignore
        }
        setUnavailable(true);
        callbacksRef.current.onUnavailable?.(150);
      }
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [videoId, videoVisible, isPlaying, unavailable]);

  // Switch video ID when active track or selected wallpaper video changes
  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p) return;
    if (!videoId) {
      loadedIdRef.current = null;
      hasPlayedRef.current = false;
      p.stopVideo();
      return;
    }
    if (loadedIdRef.current !== videoId) {
      loadedIdRef.current = videoId;
      hasPlayedRef.current = false;
      setUnavailable(false);
      if (isPlaying) {
        p.loadVideoById({ videoId, startSeconds: startSec });
      } else {
        p.cueVideoById({ videoId, startSeconds: startSec });
      }
      suppressYouTubeCaptions(p);
    }
  }, [ready, videoId, isPlaying, startSec]);

  // Sync play / pause state
  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p || !videoId || unavailable) return;
    if (isPlaying) {
      p.playVideo();
    } else {
      p.pauseVideo();
    }
  }, [ready, isPlaying, videoId, unavailable]);

  // Sync volume, mute & playback speed
  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p) return;
    if (mode === 'wallpaper' || muted) {
      p.mute();
    } else {
      p.unMute();
      p.setVolume(Math.round(volume * 100));
    }
  }, [ready, mode, volume, muted]);

  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p) return;
    if (mode === 'track') {
      try {
        p.setPlaybackRate(playbackRate);
      } catch {
        // ignore unsupported rate
      }
    }
  }, [ready, mode, playbackRate]);

  // Cleanup player on unmount
  useEffect(() => {
    return () => {
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore
      }
      playerRef.current = null;
      readyRef.current = false;
      loadedIdRef.current = null;
    };
  }, []);

  const showIframe = Boolean(videoId) && videoVisible && !unavailable;

  return (
    <div
      aria-hidden={!showIframe}
      className={`pointer-events-none fixed inset-0 z-[1] overflow-hidden transition-opacity duration-700 ${
        showIframe ? 'opacity-100' : 'opacity-0 pointer-events-none invisible'
      }`}
    >
      {/* Oversized 16:9 viewport-covering container crops out any YouTube letterbox/chrome */}
      <div
        style={{
          filter: blurPx > 0 ? `blur(${blurPx}px) saturate(1.12)` : 'saturate(1.08)',
        }}
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[max(106vw,188vh)] h-[max(106vh,60vw)]"
      >
        <div ref={hostRef} className="w-full h-full" />
      </div>

      {/* Cinematic readability dim & vignette */}
      <div
        style={{
          background: `radial-gradient(circle at 50% 44%, rgba(6,8,14,${Math.max(0.12, dim * 0.65).toFixed(2)}) 0%, rgba(5,7,12,${Math.min(0.92, dim + 0.25).toFixed(2)}) 100%)`,
        }}
        className="absolute inset-0 transition-all duration-500"
      />
    </div>
  );
});
