import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Heart,
  Laptop,
  ListMusic,
  Loader2,
  Mic2,
  Minus,
  Moon,
  Music2,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
  Unplug,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  FALLBACK_SCENE_META,
  FxPreset,
  IDLE_TRACK,
  SKIN_META,
  Track,
  UserPlaylist,
} from '../types';
import { LanCommand, LanHostSnapshot } from '../utils/lanRemote';
import { deterministicPalette } from '../utils/colorExtract';

export interface MobileRemoteViewProps {
  hostUrl: string;
  hostName: string;
  remoteStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  snapshot: LanHostSnapshot | null;
  accentHex: string;
  onSendCommand: (cmd: LanCommand) => void;
  onOpenConnect: () => void;
  onDisconnect: () => void;
}

interface CadenceAndroidBridge {
  openDiscovery?: () => void;
  getHostUrl?: () => string;
  vibrateLight?: () => void;
  getDiscoveredHosts?: () => string;
  connectToHost?: (url: string) => void;
}

interface DiscoveredPcHost {
  hostname: string;
  url: string;
  ip?: string;
  port?: number;
}

interface ApiSearchRow {
  id: string;
  title: string;
  artist: string;
  album?: string;
  year?: number;
  durationSec?: number;
  coverUrl?: string;
  source?: 'youtube' | 'deezer' | 'apple' | 'spotify' | 'soundcloud' | 'amazon' | 'local';
  audioUrl?: string;
  youtubeVideoId?: string;
  externalUrl?: string;
  isPreview?: boolean;
}

type PhoneTab = 'now' | 'search' | 'queue' | 'visuals';
type TabletTab = 'search' | 'queue' | 'playlists' | 'visuals';

const FX_PRESETS: Array<{ id: FxPreset; label: string }> = [
  { id: 'flat', label: 'Flat' },
  { id: 'bass-boost', label: 'Bass Boost' },
  { id: 'vocal', label: 'Vocal' },
  { id: 'club', label: 'Club' },
  { id: 'acoustic', label: 'Acoustic' },
  { id: 'late-night', label: 'Late Night' },
  { id: 'electronic', label: 'Electronic' },
  { id: 'nightcore', label: 'Nightcore' },
  { id: 'slowed-reverb', label: 'Slowed + Reverb' },
  { id: '8d', label: '8D Spatial' },
  { id: 'echo', label: 'Echo' },
];

function getAndroidBridge(): CadenceAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { CadenceAndroid?: CadenceAndroidBridge }).CadenceAndroid;
  return bridge ?? null;
}

function hapticTap(): void {
  try {
    getAndroidBridge()?.vibrateLight?.();
  } catch {
    // Ignore bridge errors outside Android WebView.
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function resolveRemoteImage(hostUrl: string, coverUrl?: string): string {
  if (!coverUrl) return '';
  if (coverUrl.startsWith('/api/')) {
    const clean = hostUrl.trim().replace(/\/+$/, '');
    return clean ? `${clean}${coverUrl}` : coverUrl;
  }
  return coverUrl;
}

function readNativeDiscoveredHosts(): DiscoveredPcHost[] {
  const bridge = getAndroidBridge();
  if (!bridge?.getDiscoveredHosts) return [];
  try {
    const raw = bridge.getDiscoveredHosts();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DiscoveredPcHost =>
        Boolean(item) && typeof item.url === 'string' && typeof item.hostname === 'string',
    );
  } catch {
    return [];
  }
}

function cleanDisplayHost(hostUrl: string, hostName: string, snapshotHost?: string): string {
  if (hostName && hostName.trim()) return hostName.trim();
  if (snapshotHost && snapshotHost.trim()) return snapshotHost.trim();
  try {
    return new URL(hostUrl).hostname;
  } catch {
    return hostUrl || 'Cadence PC';
  }
}

export const MobileRemoteView: React.FC<MobileRemoteViewProps> = ({
  hostUrl,
  hostName,
  remoteStatus,
  snapshot,
  accentHex,
  onSendCommand,
  onOpenConnect,
  onDisconnect,
}) => {
  const cleanHost = useMemo(() => hostUrl.trim().replace(/\/+$/, ''), [hostUrl]);
  const displayHost = useMemo(
    () => cleanDisplayHost(cleanHost, hostName, snapshot?.hostName),
    [cleanHost, hostName, snapshot?.hostName],
  );

  const [phoneTab, setPhoneTab] = useState<PhoneTab>('now');
  const [phoneQueueMode, setPhoneQueueMode] = useState<'queue' | 'playlists'>('queue');
  const [tabletTab, setTabletTab] = useState<TabletTab>('queue');

  // Playback snapshot extraction
  const tracks = snapshot?.tracks ?? [];
  const playlists: UserPlaylist[] = snapshot?.playlists ?? [];
  const activeTrack: Track = useMemo(() => {
    if (!snapshot) return IDLE_TRACK;
    const found = snapshot.tracks.find((t) => t.id === snapshot.activeId);
    return found ?? snapshot.tracks[0] ?? IDLE_TRACK;
  }, [snapshot]);

  const settings = snapshot?.settings ?? {};
  const isPlaying = Boolean(snapshot?.isPlaying);
  const isIdle = activeTrack.id === IDLE_TRACK.id;
  const durationSec = activeTrack.durationSec || 0;
  const volume = typeof settings.volume === 'number' ? settings.volume : 0.78;
  const muted = Boolean(settings.muted);
  const repeatMode = settings.repeatMode ?? 'off';
  const shuffle = Boolean(settings.shuffle);
  const smartShuffle = Boolean(settings.smartShuffle);
  const lyricsEnabled = Boolean(settings.lyricsEnabled);
  const fallbackScene = settings.fallbackScene ?? 'light-beams';
  const alwaysUseFallbackScene = Boolean(settings.alwaysUseFallbackScene);
  const activeSkin = settings.skin ?? 'albums';
  const activeFxPreset = settings.fxPreset ?? 'flat';
  const effectiveAccent = accentHex || activeTrack.accentHex || '#38bdf8';

  // Smooth local playhead interpolation + interactive scrubbing
  const [liveTime, setLiveTime] = useState<number>(snapshot?.currentTime ?? 0);
  const [scrubValue, setScrubValue] = useState<number | null>(null);

  useEffect(() => {
    const base = snapshot?.currentTime ?? 0;
    setLiveTime(base);
    if (!snapshot?.isPlaying) return;

    const receivedAt = Date.now();
    const tick = () => {
      const elapsed = Math.max(0, (Date.now() - receivedAt) / 1000);
      const next = durationSec > 0 ? Math.min(durationSec, base + elapsed) : base + elapsed;
      setLiveTime(next);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [snapshot?.currentTime, snapshot?.updatedAt, snapshot?.isPlaying, durationSec]);

  const displayedTime = scrubValue ?? liveTime;
  const progressPct = durationSec > 0 ? Math.min(100, Math.max(0, (displayedTime / durationSec) * 100)) : 0;

  // Optimistic volume state + hardware volume key HUD (for Android APK volume rockers)
  const [localVolume, setLocalVolume] = useState<number>(volume);
  const volumeRef = useRef<number>(volume);
  const [volumeHudVisible, setVolumeHudVisible] = useState(false);
  const volumeHudTimer = useRef<number | null>(null);
  const [standbyActive, setStandbyActive] = useState(Boolean(snapshot?.standbyActive));

  useEffect(() => {
    if (typeof snapshot?.standbyActive === 'boolean') {
      setStandbyActive(snapshot.standbyActive);
    }
  }, [snapshot?.standbyActive]);

  useEffect(() => {
    setLocalVolume(volume);
    volumeRef.current = volume;
  }, [volume]);

  const lastCmdRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const volThrottleRef = useRef<{ lastSent: number; timer: number | null; pending: number | null }>({
    lastSent: 0,
    timer: null,
    pending: null,
  });

  const send = useCallback(
    (cmd: LanCommand, withHaptic = true) => {
      // Deduplicate rapid double-taps (< 350ms) on track/playlist switches so Android touch bounce never overlaps loads
      if (
        cmd.type === 'playStreamingTrack' ||
        cmd.type === 'selectTrack' ||
        cmd.type === 'playPlaylist'
      ) {
        const key = `${cmd.type}:${JSON.stringify(cmd.payload ?? null)}`;
        const now = Date.now();
        if (lastCmdRef.current.key === key && now - lastCmdRef.current.ts < 350) {
          return;
        }
        lastCmdRef.current = { key, ts: now };
      }
      if (withHaptic) hapticTap();
      onSendCommand(cmd);
    },
    [onSendCommand],
  );

  const applyVolume = useCallback(
    (nextVol: number, showHud = false) => {
      const clamped = Math.round(Math.min(1, Math.max(0, nextVol)) * 100) / 100;
      volumeRef.current = clamped;
      setLocalVolume(clamped);

      const now = Date.now();
      const state = volThrottleRef.current;
      const elapsed = now - state.lastSent;
      if (elapsed >= 80) {
        if (state.timer !== null) {
          window.clearTimeout(state.timer);
          state.timer = null;
        }
        state.pending = null;
        state.lastSent = now;
        onSendCommand({ type: 'setVolume', payload: { volume: clamped } });
      } else {
        state.pending = clamped;
        if (state.timer === null) {
          state.timer = window.setTimeout(() => {
            state.timer = null;
            if (state.pending !== null) {
              const val = state.pending;
              state.pending = null;
              state.lastSent = Date.now();
              onSendCommand({ type: 'setVolume', payload: { volume: val } });
            }
          }, 80 - elapsed);
        }
      }

      if (showHud) {
        setVolumeHudVisible(true);
        if (volumeHudTimer.current) window.clearTimeout(volumeHudTimer.current);
        volumeHudTimer.current = window.setTimeout(() => setVolumeHudVisible(false), 1600);
      }
    },
    [onSendCommand],
  );

  useEffect(() => {
    const handleNativeVolume = (ev: Event) => {
      const detail = (ev as CustomEvent<{ delta?: number }>).detail;
      const delta = typeof detail?.delta === 'number' ? detail.delta : 0;
      if (!delta) return;
      hapticTap();
      applyVolume(volumeRef.current + delta, true);
    };
    window.addEventListener('cadence-native-volume', handleNativeVolume);
    return () => {
      window.removeEventListener('cadence-native-volume', handleNativeVolume);
      if (volumeHudTimer.current) window.clearTimeout(volumeHudTimer.current);
      if (volThrottleRef.current.timer !== null) window.clearTimeout(volThrottleRef.current.timer);
    };
  }, [applyVolume]);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [actionToast, setActionToast] = useState('');
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setActionToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setActionToast(''), 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!cleanHost || q.length < 2) {
      setSearchResults([]);
      setSearchError('');
      setSearchLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      setSearchError('');
      try {
        const res = await fetch(
          `${cleanHost}/api/search?q=${encodeURIComponent(q)}&source=all`,
          { signal: controller.signal },
        );
        if (!res.ok) throw new Error(`Search failed (${res.status})`);
        const data = (await res.json()) as { results?: ApiSearchRow[] };
        const rows = Array.isArray(data?.results) ? data.results : [];
        const mapped: Track[] = rows.map((r) => {
          const palette = deterministicPalette(`${r.artist}-${r.title}-${r.album ?? ''}`);
          return {
            id: r.id,
            title: r.title,
            artist: r.artist,
            album: r.album || 'Single',
            year: r.year || new Date().getFullYear(),
            durationSec: r.durationSec || 180,
            coverUrl: r.coverUrl || '',
            accentHex: palette.accentHex,
            secondaryHex: palette.secondaryHex,
            backdropGradient: palette.backdropGradient,
            source: r.source || 'youtube',
            audioUrl: r.audioUrl,
            youtubeVideoId: r.youtubeVideoId,
            externalUrl: r.externalUrl,
            isPreview: Boolean(r.isPreview),
            lyrics: [],
            liked: false,
          };
        });
        setSearchResults(mapped);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError('Could not reach Cadence PC search.');
        }
      } finally {
        setSearchLoading(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, cleanHost]);

  // Playlists expansion state
  const [expandedPlaylistId, setExpandedPlaylistId] = useState<string | null>(null);

  // Native discovered PCs for disconnected empty state
  const [nativeHosts, setNativeHosts] = useState<DiscoveredPcHost[]>(() => readNativeDiscoveredHosts());
  useEffect(() => {
    if (remoteStatus === 'disconnected' || !cleanHost) {
      setNativeHosts(readNativeDiscoveredHosts());
    }
  }, [remoteStatus, cleanHost]);

  const handleSwitchPc = useCallback(() => {
    hapticTap();
    const bridge = getAndroidBridge();
    if (bridge?.openDiscovery) {
      bridge.openDiscovery();
      return;
    }
    onOpenConnect();
  }, [onOpenConnect]);

  const handlePlaySearchTrack = useCallback(
    (track: Track, mode: 'now' | 'next' | 'queue') => {
      send({ type: 'playStreamingTrack', payload: { track, mode } });
      if (mode === 'now') showToast(`Playing "${track.title}"`);
      else if (mode === 'next') showToast(`Playing next: "${track.title}"`);
      else showToast(`Added "${track.title}" to queue`);
    },
    [send, showToast],
  );

  const commitSeek = useCallback(
    (time: number) => {
      setScrubValue(null);
      setLiveTime(time);
      send({ type: 'seek', payload: { time } }, false);
    },
    [send],
  );

  // Disconnected Empty State
  if (remoteStatus === 'disconnected' || !cleanHost) {
    const bridge = getAndroidBridge();
    return (
      <div className="relative flex h-dvh w-full flex-col items-center justify-center overflow-hidden bg-[#08090d] px-6 text-white safe-top safe-bottom">
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background: `radial-gradient(circle at 50% 24%, ${effectiveAccent}33 0%, transparent 56%)`,
          }}
        />
        <div className="relative z-10 w-full max-w-md rounded-3xl border border-white/10 bg-[#10131c]/85 p-7 shadow-2xl backdrop-blur-2xl">
          <div className="mb-6 flex items-center gap-3.5">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06]"
              style={{ boxShadow: `0 8px 28px ${effectiveAccent}26` }}
            >
              <Radio className="h-6 w-6" style={{ color: effectiveAccent }} />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">Cadence Remote</h1>
              <p className="text-xs text-white/55">Control Cadence PC on your Wi-Fi</p>
            </div>
          </div>

          <p className="mb-6 text-sm leading-relaxed text-white/70">
            Connect to your computer running Cadence on the same local network to control playback,
            search tracks, manage the queue, and adjust visuals.
          </p>

          {nativeHosts.length > 0 && (
            <div className="mb-5 space-y-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
                Discovered on Wi-Fi
              </div>
              {nativeHosts.map((h) => (
                <button
                  key={h.url}
                  type="button"
                  onClick={() => {
                    hapticTap();
                    if (bridge?.connectToHost) {
                      bridge.connectToHost(h.url);
                    } else {
                      onOpenConnect();
                    }
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3 text-left transition active:scale-[0.99] hover:bg-white/[0.09]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Laptop className="h-4 w-4 shrink-0 text-emerald-400" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-white">{h.hostname}</div>
                      <div className="truncate font-mono text-[11px] text-white/50">{h.url.replace(/^https?:\/\//, '')}</div>
                    </div>
                  </div>
                  <span
                    className="ml-3 shrink-0 rounded-full px-3 py-1 text-xs font-medium text-[#08090d]"
                    style={{ backgroundColor: effectiveAccent }}
                  >
                    Connect
                  </span>
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleSwitchPc}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold text-[#08090d] transition active:scale-[0.98]"
            style={{ backgroundColor: effectiveAccent }}
          >
            <Wifi className="h-4 w-4" />
            Connect to Cadence PC
          </button>
        </div>
      </div>
    );
  }

  const activeCover = resolveRemoteImage(cleanHost, activeTrack.coverUrl);

  // Reusable Now Playing Panel (used in Phone Now Playing tab AND Tablet Left Pane)
  const renderNowPlaying = (compactTablet = false) => (
    <div
      className={`flex h-full flex-col justify-between ${
        compactTablet ? 'px-6 py-5' : 'mx-auto w-full max-w-md px-5 py-4'
      }`}
    >
      {/* Album Art */}
      <div className="flex flex-1 items-center justify-center py-2">
        <div className="relative aspect-square w-full max-w-[290px] md:max-w-[300px]">
          <div
            className="pointer-events-none absolute -inset-6 rounded-[36px] opacity-35 blur-3xl transition-colors duration-700"
            style={{ background: effectiveAccent }}
          />
          <div className="relative h-full w-full overflow-hidden rounded-[26px] border border-white/12 bg-[#12151f] shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
            {activeCover ? (
              <img
                src={activeCover}
                alt={activeTrack.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/30">
                <Disc3 className="h-16 w-16 stroke-[1.4]" />
                <span className="text-xs font-medium text-white/40">No active track</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Track Metadata + Like */}
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-semibold tracking-tight text-white">
            {activeTrack.title}
          </h2>
          <p className="mt-0.5 truncate text-sm text-white/65">
            {activeTrack.artist}
            {activeTrack.album && activeTrack.album !== 'Cadence' ? ` · ${activeTrack.album}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => send({ type: 'toggleLike' })}
          disabled={isIdle}
          aria-label={activeTrack.liked ? 'Unlike track' : 'Like track'}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] transition active:scale-95 disabled:opacity-35"
        >
          <Heart
            className="h-5 w-5 transition-colors"
            style={
              activeTrack.liked
                ? { color: effectiveAccent, fill: effectiveAccent }
                : { color: 'rgba(255,255,255,0.65)' }
            }
          />
        </button>
      </div>

      {/* Seek Scrubber */}
      <div className="mt-4">
        <div className="relative flex h-7 items-center">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full transition-[width] duration-150"
              style={{ width: `${progressPct}%`, backgroundColor: effectiveAccent }}
            />
          </div>
          <input
            type="range"
            aria-label="Seek position"
            min={0}
            max={Math.max(1, durationSec)}
            step={0.5}
            value={Math.min(Math.max(0, displayedTime), Math.max(1, durationSec))}
            disabled={isIdle || durationSec <= 0}
            onChange={(e) => setScrubValue(Number(e.target.value))}
            onPointerUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
            onPointerCancel={() => setScrubValue(null)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>
        <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-white/50">
          <span>{formatTime(displayedTime)}</span>
          <span>{durationSec > 0 ? `-${formatTime(Math.max(0, durationSec - displayedTime))}` : '0:00'}</span>
        </div>
      </div>

      {/* Transport Controls */}
      <div className="mt-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => send({ type: 'toggleShuffle' })}
          aria-label="Toggle shuffle"
          className="flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95"
          style={{ color: shuffle ? effectiveAccent : 'rgba(255,255,255,0.55)' }}
        >
          <Shuffle className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => send({ type: 'prev' })}
          aria-label="Previous track"
          className="flex h-12 w-12 items-center justify-center rounded-full text-white/90 transition hover:bg-white/[0.08] active:scale-95"
        >
          <SkipBack className="h-6 w-6 fill-current" />
        </button>

        <button
          type="button"
          onClick={() => send({ type: 'togglePlay' })}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="flex h-16 w-16 items-center justify-center rounded-full text-[#08090d] shadow-xl transition active:scale-95"
          style={{
            backgroundColor: effectiveAccent,
            boxShadow: `0 12px 32px ${effectiveAccent}44`,
          }}
        >
          {isPlaying ? (
            <Pause className="h-7 w-7 fill-current" />
          ) : (
            <Play className="ml-0.5 h-7 w-7 fill-current" />
          )}
        </button>

        <button
          type="button"
          onClick={() => send({ type: 'next' })}
          aria-label="Next track"
          className="flex h-12 w-12 items-center justify-center rounded-full text-white/90 transition hover:bg-white/[0.08] active:scale-95"
        >
          <SkipForward className="h-6 w-6 fill-current" />
        </button>

        <button
          type="button"
          onClick={() => send({ type: 'toggleRepeat' })}
          aria-label="Cycle repeat mode"
          className="flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95"
          style={{ color: repeatMode !== 'off' ? effectiveAccent : 'rgba(255,255,255,0.55)' }}
        >
          {repeatMode === 'one' ? <Repeat1 className="h-5 w-5" /> : <Repeat className="h-5 w-5" />}
        </button>
      </div>

      {/* Smart Shuffle Pill + Volume Row */}
      <div className="mt-4 space-y-3">
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => send({ type: 'toggleMute' })}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/75 transition hover:bg-white/[0.06] active:scale-95"
          >
            {muted || localVolume === 0 ? (
              <VolumeX className="h-4 w-4 text-white/45" />
            ) : localVolume < 0.5 ? (
              <Volume1 className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              hapticTap();
              applyVolume(localVolume - 0.06);
            }}
            aria-label="Decrease volume"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/70 transition hover:bg-white/[0.06] active:scale-95"
          >
            <Minus className="h-4 w-4" />
          </button>

          <div className="relative flex flex-1 items-center px-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.round((muted ? 0 : localVolume) * 100)}%`,
                  backgroundColor: muted ? 'rgba(255,255,255,0.35)' : effectiveAccent,
                }}
              />
            </div>
            <input
              type="range"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : localVolume}
              onChange={(e) => applyVolume(Number(e.target.value))}
              className="absolute inset-0 h-10 w-full cursor-pointer opacity-0"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              hapticTap();
              applyVolume(localVolume + 0.06);
            }}
            aria-label="Increase volume"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/70 transition hover:bg-white/[0.06] active:scale-95"
          >
            <Plus className="h-4 w-4" />
          </button>

          <span className="w-9 shrink-0 text-right font-mono text-[11px] tabular-nums text-white/55">
            {muted ? '0%' : `${Math.round(localVolume * 100)}%`}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => send({ type: 'toggleSmartShuffle' })}
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition active:scale-[0.98] ${
              smartShuffle
                ? 'border-white/20 bg-white/[0.1] text-white'
                : 'border-white/[0.07] bg-white/[0.03] text-white/60'
            }`}
          >
            <Sparkles
              className="h-3.5 w-3.5"
              style={smartShuffle ? { color: effectiveAccent } : undefined}
            />
            Smart Shuffle {smartShuffle ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() =>
              send({ type: 'updateSettings', payload: { lyricsEnabled: !lyricsEnabled } })
            }
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition active:scale-[0.98] ${
              lyricsEnabled
                ? 'border-white/20 bg-white/[0.1] text-white'
                : 'border-white/[0.07] bg-white/[0.03] text-white/60'
            }`}
          >
            <Mic2
              className="h-3.5 w-3.5"
              style={lyricsEnabled ? { color: effectiveAccent } : undefined}
            />
            Lyrics {lyricsEnabled ? 'On' : 'Off'}
          </button>
        </div>
      </div>
    </div>
  );

  // Reusable Search Panel
  const renderSearchPanel = () => (
    <div className="flex h-full flex-col">
      <div className="shrink-0 px-4 pt-4 pb-3">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-white/45" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search songs, artists, or albums..."
            className="min-h-[46px] w-full rounded-2xl border border-white/12 bg-white/[0.05] pl-10 pr-10 text-sm text-white placeholder:text-white/40 focus:border-white/25 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 flex h-9 w-9 items-center justify-center rounded-xl text-white/55 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {searchLoading && (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-white/55">
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: effectiveAccent }} />
            Searching catalog...
          </div>
        )}

        {!searchLoading && searchError && (
          <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {searchError}
          </div>
        )}

        {!searchLoading && !searchError && searchQuery.trim().length < 2 && (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <Search className="mb-3 h-8 w-8 text-white/25" />
            <p className="text-sm font-medium text-white/75">Universal PC Search</p>
            <p className="mt-1 max-w-xs text-xs text-white/45">
              Find any track and tap to play immediately on your PC, queue it up next, or append to the queue.
            </p>
          </div>
        )}

        {!searchLoading && !searchError && searchQuery.trim().length >= 2 && searchResults.length === 0 && (
          <div className="py-14 text-center text-sm text-white/50">
            No matches for &ldquo;{searchQuery.trim()}&rdquo;
          </div>
        )}

        {!searchLoading && searchResults.length > 0 && (
          <div className="space-y-2">
            {searchResults.map((track) => {
              const thumb = resolveRemoteImage(cleanHost, track.coverUrl);
              return (
                <div
                  key={track.id}
                  className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-2.5 transition hover:bg-white/[0.06]"
                >
                  <button
                    type="button"
                    onClick={() => handlePlaySearchTrack(track, 'now')}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/[0.06]">
                      {thumb ? (
                        <img src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/30">
                          <Music2 className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-white">{track.title}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-white/55">
                        <span className="truncate">{track.artist}</span>
                        <span>·</span>
                        <span className="shrink-0 font-mono tabular-nums">
                          {formatTime(track.durationSec)}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handlePlaySearchTrack(track, 'now')}
                      title="Play Now"
                      aria-label={`Play ${track.title} now`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-[#08090d] transition active:scale-95"
                      style={{ backgroundColor: effectiveAccent }}
                    >
                      <Play className="ml-0.5 h-4 w-4 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePlaySearchTrack(track, 'next')}
                      title="Play Next"
                      aria-label={`Play ${track.title} next`}
                      className="flex h-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] px-2.5 text-[11px] font-medium text-white/80 transition hover:bg-white/[0.1] active:scale-95"
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePlaySearchTrack(track, 'queue')}
                      title="Add to Queue"
                      aria-label={`Add ${track.title} to queue`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/80 transition hover:bg-white/[0.1] active:scale-95"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  // Reusable Queue List
  const renderQueuePanel = () => (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-between px-4 pt-4 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Up Next</h3>
          <p className="text-xs text-white/50">{tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} in PC queue</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              send({ type: 'shuffleQueue' });
              showToast('Queue shuffled');
            }}
            disabled={tracks.length < 2}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-medium text-white/80 transition hover:bg-white/[0.1] active:scale-95 disabled:opacity-35"
          >
            <Shuffle className="h-3.5 w-3.5" />
            Shuffle
          </button>
          <button
            type="button"
            onClick={() => {
              send({ type: 'clearQueue' });
              showToast('Queue cleared');
            }}
            disabled={tracks.length === 0}
            aria-label="Clear queue"
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-medium text-rose-200/85 transition hover:bg-rose-500/15 active:scale-95 disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {tracks.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <ListMusic className="mb-3 h-8 w-8 text-white/25" />
            <p className="text-sm font-medium text-white/70">Queue is empty</p>
            <p className="mt-1 text-xs text-white/45">Search a song to start playing on your PC.</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {tracks.map((track) => {
              const isCurrent = track.id === activeTrack.id;
              const thumb = resolveRemoteImage(cleanHost, track.coverUrl);
              return (
                <div
                  key={track.id}
                  className={`flex items-center gap-3 rounded-2xl border p-2 transition ${
                    isCurrent
                      ? 'border-white/20 bg-white/[0.09]'
                      : 'border-white/[0.05] bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => send({ type: 'selectTrack', payload: { id: track.id } })}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/[0.06]">
                      {thumb ? (
                        <img src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/30">
                          <Music2 className="h-4 w-4" />
                        </div>
                      )}
                      {isCurrent && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                          <div className="flex h-3.5 items-end gap-0.5">
                            <span
                              className={`w-0.5 rounded-full ${isPlaying ? 'eq-bar-1' : ''}`}
                              style={{ height: '100%', backgroundColor: effectiveAccent }}
                            />
                            <span
                              className={`w-0.5 rounded-full ${isPlaying ? 'eq-bar-2' : ''}`}
                              style={{ height: '100%', backgroundColor: effectiveAccent }}
                            />
                            <span
                              className={`w-0.5 rounded-full ${isPlaying ? 'eq-bar-3' : ''}`}
                              style={{ height: '100%', backgroundColor: effectiveAccent }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-sm font-medium"
                        style={isCurrent ? { color: effectiveAccent } : { color: '#ffffff' }}
                      >
                        {track.title}
                      </div>
                      <div className="truncate text-xs text-white/55">
                        {track.artist} · <span className="font-mono tabular-nums">{formatTime(track.durationSec)}</span>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => send({ type: 'removeTrack', payload: { id: track.id } })}
                    aria-label={`Remove ${track.title} from queue`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/40 transition hover:bg-white/[0.07] hover:text-rose-300 active:scale-95"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  // Reusable Playlists Panel
  const renderPlaylistsPanel = () => (
    <div className="flex h-full flex-col">
      <div className="shrink-0 px-4 pt-4 pb-3">
        <h3 className="text-sm font-semibold text-white">Synced PC Playlists</h3>
        <p className="text-xs text-white/50">{playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'} available</p>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {playlists.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <Music2 className="mb-3 h-8 w-8 text-white/25" />
            <p className="text-sm font-medium text-white/70">No playlists synced yet</p>
            <p className="mt-1 max-w-xs text-xs text-white/45">
              Playlists created or imported on Cadence PC appear here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {playlists.map((pl) => {
              const isOpen = expandedPlaylistId === pl.id;
              const cover = resolveRemoteImage(cleanHost, pl.tracks[0]?.coverUrl);
              return (
                <div
                  key={pl.id}
                  className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]"
                >
                  <div className="flex items-center gap-3 p-3">
                    <button
                      type="button"
                      onClick={() => setExpandedPlaylistId(isOpen ? null : pl.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/[0.06]">
                        {cover ? (
                          <img src={cover} alt="" className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-white/30">
                            <ListMusic className="h-5 w-5" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-white">{pl.name}</div>
                        <div className="text-xs text-white/50">
                          {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'} · {pl.source}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        send({ type: 'playPlaylist', payload: { playlistId: pl.id } });
                        showToast(`Playing "${pl.name}"`);
                      }}
                      aria-label={`Play playlist ${pl.name}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#08090d] transition active:scale-95"
                      style={{ backgroundColor: effectiveAccent }}
                    >
                      <Play className="ml-0.5 h-4 w-4 fill-current" />
                    </button>
                  </div>

                  {isOpen && pl.tracks.length > 0 && (
                    <div className="border-t border-white/[0.07] bg-black/20 px-2 py-2">
                      {pl.tracks.map((tr) => (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => {
                            send({
                              type: 'playPlaylist',
                              payload: { playlistId: pl.id, trackId: tr.id },
                            });
                            showToast(`Playing "${tr.title}"`);
                          }}
                          className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-white/[0.06]"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-white">{tr.title}</div>
                            <div className="truncate text-[11px] text-white/50">{tr.artist}</div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-white/40">
                            {formatTime(tr.durationSec)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  // Reusable Visuals & EQ Quick Controls Panel
  const renderVisualsPanel = () => (
    <div className="h-full overflow-y-auto px-4 pt-4 pb-8 space-y-6">
      {/* Quick Toggles */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-white/45">Quick Toggles</h3>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() =>
              send({ type: 'updateSettings', payload: { lyricsEnabled: !lyricsEnabled } })
            }
            className={`flex min-h-[48px] items-center justify-between rounded-2xl border px-3.5 text-sm font-medium transition active:scale-[0.98] ${
              lyricsEnabled
                ? 'border-white/25 bg-white/[0.11] text-white'
                : 'border-white/[0.08] bg-white/[0.03] text-white/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <Mic2 className="h-4 w-4" style={lyricsEnabled ? { color: effectiveAccent } : undefined} />
              Lyrics
            </span>
            <span className="text-xs text-white/55">{lyricsEnabled ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !standbyActive;
              setStandbyActive(next);
              send({ type: next ? 'enterStandby' : 'wakeStandby' });
              showToast(next ? 'Standby activated' : 'Standby dismissed');
            }}
            className={`flex min-h-[48px] items-center justify-between rounded-2xl border px-3.5 text-sm font-medium transition active:scale-[0.98] ${
              standbyActive
                ? 'border-white/25 bg-white/[0.11] text-white'
                : 'border-white/[0.08] bg-white/[0.03] text-white/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <Moon className="h-4 w-4" style={standbyActive ? { color: effectiveAccent } : undefined} />
              Standby
            </span>
            <span className="text-xs text-white/55">{standbyActive ? 'On' : 'Off'}</span>
          </button>
        </div>
      </section>

      {/* Animated Fallback Scene */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white/45">
            Animated Scene
          </h3>
          <button
            type="button"
            onClick={() =>
              send({
                type: 'updateSettings',
                payload: { alwaysUseFallbackScene: !alwaysUseFallbackScene },
              })
            }
            className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${
              alwaysUseFallbackScene
                ? 'border-white/25 bg-white/12 text-white'
                : 'border-white/10 bg-white/[0.03] text-white/55'
            }`}
          >
            {alwaysUseFallbackScene ? 'Always On' : 'Fallback Only'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {FALLBACK_SCENE_META.map((scene) => {
            const active = fallbackScene === scene.id;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() =>
                  send({
                    type: 'updateSettings',
                    payload: { fallbackScene: scene.id, alwaysUseFallbackScene: true },
                  })
                }
                className={`min-h-[54px] rounded-2xl border p-3 text-left transition active:scale-[0.98] ${
                  active
                    ? 'border-white/30 bg-white/[0.12]'
                    : 'border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.06]'
                }`}
                style={active ? { borderColor: `${effectiveAccent}88` } : undefined}
              >
                <div className="text-xs font-semibold text-white">{scene.label}</div>
                <div className="mt-0.5 line-clamp-1 text-[11px] text-white/50">{scene.subtitle}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Player Layout / Skin */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-white/45">
          PC Player Layout
        </h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SKIN_META.map((skin) => {
            const active = activeSkin === skin.id;
            return (
              <button
                key={skin.id}
                type="button"
                onClick={() => send({ type: 'updateSettings', payload: { skin: skin.id } })}
                className={`min-h-[46px] rounded-2xl border px-3 py-2.5 text-left transition active:scale-[0.98] ${
                  active
                    ? 'bg-white/[0.12] text-white'
                    : 'border-white/[0.07] bg-white/[0.03] text-white/75 hover:bg-white/[0.06]'
                }`}
                style={active ? { borderColor: `${effectiveAccent}88` } : undefined}
              >
                <div className="text-xs font-semibold">{skin.name}</div>
                <div className="truncate text-[10px] text-white/45">{skin.subtitle.split('·')[0].trim()}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* EQ / Audio FX Presets */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-white/45">
          EQ & Audio FX Preset
        </h3>
        <div className="flex flex-wrap gap-2">
          {FX_PRESETS.map((fx) => {
            const active = activeFxPreset === fx.id;
            return (
              <button
                key={fx.id}
                type="button"
                onClick={() => send({ type: 'selectFxPreset', payload: { preset: fx.id } })}
                className={`min-h-[40px] rounded-xl border px-3.5 text-xs font-medium transition active:scale-95 ${
                  active
                    ? 'text-[#08090d] font-semibold'
                    : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/[0.08]'
                }`}
                style={
                  active
                    ? { backgroundColor: effectiveAccent, borderColor: effectiveAccent }
                    : undefined
                }
              >
                {fx.label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );

  const statusDotClass =
    remoteStatus === 'connected'
      ? 'bg-emerald-400'
      : 'bg-amber-400 animate-pulse';

  const statusLabel =
    remoteStatus === 'connected'
      ? 'Connected'
      : remoteStatus === 'connecting'
      ? 'Connecting…'
      : 'Reconnecting…';

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#08090d] text-white select-none">
      {/* Subtle single-accent ambient backdrop */}
      <div
        className="pointer-events-none absolute inset-0 opacity-30 transition-all duration-700"
        style={{
          background: `radial-gradient(circle at 22% 14%, ${effectiveAccent}38 0%, transparent 52%)`,
        }}
      />

      {/* Top Connection Bar */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0a0c12]/85 px-4 py-2.5 backdrop-blur-xl safe-top">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDotClass}`} />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold leading-tight text-white">
              {displayHost}
            </div>
            <div className="text-[11px] text-white/45">{statusLabel}</div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleSwitchPc}
            className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3.5 text-xs font-medium text-white/85 transition hover:bg-white/[0.1] active:scale-95"
          >
            <Laptop className="h-3.5 w-3.5 text-white/65" />
            Switch PC
          </button>
          <button
            type="button"
            onClick={() => {
              hapticTap();
              onDisconnect();
            }}
            aria-label="Disconnect from PC"
            title="Disconnect"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-white/60 transition hover:bg-white/[0.09] hover:text-white active:scale-95"
          >
            {remoteStatus === 'connected' ? <Unplug className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* ==================== PHONE LAYOUT (< 768px) ==================== */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col md:hidden">
        <main className="min-h-0 flex-1 overflow-y-auto">
          {phoneTab === 'now' && renderNowPlaying(false)}
          {phoneTab === 'search' && renderSearchPanel()}
          {phoneTab === 'queue' && (
            <div className="flex h-full flex-col">
              <div className="shrink-0 px-4 pt-3">
                <div className="grid grid-cols-2 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-1">
                  <button
                    type="button"
                    onClick={() => setPhoneQueueMode('queue')}
                    className={`min-h-[38px] rounded-xl text-xs font-semibold transition ${
                      phoneQueueMode === 'queue' ? 'bg-white/12 text-white' : 'text-white/55'
                    }`}
                  >
                    Queue ({tracks.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhoneQueueMode('playlists')}
                    className={`min-h-[38px] rounded-xl text-xs font-semibold transition ${
                      phoneQueueMode === 'playlists' ? 'bg-white/12 text-white' : 'text-white/55'
                    }`}
                  >
                    Playlists ({playlists.length})
                  </button>
                </div>
              </div>
              <div className="min-h-0 flex-1">
                {phoneQueueMode === 'queue' ? renderQueuePanel() : renderPlaylistsPanel()}
              </div>
            </div>
          )}
          {phoneTab === 'visuals' && renderVisualsPanel()}
        </main>

        {/* Persistent Mini-Player Bar (when not on Now Playing) */}
        {phoneTab !== 'now' && (
          <div className="shrink-0 border-t border-white/[0.08] bg-[#10131d]/95 backdrop-blur-2xl">
            <div className="h-0.5 w-full bg-white/10">
              <div
                className="h-full transition-[width] duration-200"
                style={{ width: `${progressPct}%`, backgroundColor: effectiveAccent }}
              />
            </div>
            <div className="flex items-center gap-3 px-3.5 py-2">
              <button
                type="button"
                onClick={() => setPhoneTab('now')}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/[0.07]">
                  {activeCover ? (
                    <img src={activeCover} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/30">
                      <Disc3 className="h-5 w-5" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-white">{activeTrack.title}</div>
                  <div className="truncate text-xs text-white/55">{activeTrack.artist}</div>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => send({ type: 'togglePlay' })}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-white transition hover:bg-white/10 active:scale-95"
                >
                  {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
                </button>
                <button
                  type="button"
                  onClick={() => send({ type: 'next' })}
                  aria-label="Next track"
                  className="flex h-11 w-11 items-center justify-center rounded-full text-white/80 transition hover:bg-white/10 active:scale-95"
                >
                  <SkipForward className="h-5 w-5 fill-current" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 4-Tab Bottom Navigation Bar */}
        <nav
          aria-label="Remote navigation"
          className="grid shrink-0 grid-cols-4 border-t border-white/[0.08] bg-[#0a0c12]/95 px-2 pt-1.5 pb-2 backdrop-blur-xl safe-bottom"
        >
          {(
            [
              { id: 'now', label: 'Now Playing', icon: Disc3 },
              { id: 'search', label: 'Search', icon: Search },
              { id: 'queue', label: 'Queue', icon: ListMusic },
              { id: 'visuals', label: 'Visuals', icon: Sliders },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = phoneTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  hapticTap();
                  setPhoneTab(id);
                }}
                className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl transition active:scale-95"
                style={{ color: active ? effectiveAccent : 'rgba(255,255,255,0.52)' }}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[11px] font-medium leading-none">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* ==================== TABLET DUAL-PANE LAYOUT (>= 768px) ==================== */}
      <div className="relative z-10 hidden min-h-0 flex-1 md:flex">
        {/* Left Pane (42%): Persistent Now Playing */}
        <aside className="w-[42%] shrink-0 overflow-y-auto border-r border-white/[0.08] bg-[#090b10]/55">
          {renderNowPlaying(true)}
        </aside>

        {/* Right Pane (58%): Search, Queue, Playlists, Visuals & EQ */}
        <section className="flex min-w-0 flex-1 flex-col bg-[#08090d]/40">
          <div className="shrink-0 border-b border-white/[0.08] px-5 py-3">
            <div className="inline-flex rounded-2xl border border-white/[0.08] bg-white/[0.04] p-1">
              {(
                [
                  { id: 'search', label: 'Search', icon: Search },
                  { id: 'queue', label: `Queue (${tracks.length})`, icon: ListMusic },
                  { id: 'playlists', label: 'Playlists', icon: Music2 },
                  { id: 'visuals', label: 'Visuals & EQ', icon: Sliders },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = tabletTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setTabletTab(id);
                    }}
                    className={`flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-xs font-semibold transition ${
                      active ? 'bg-white/12 text-white' : 'text-white/55 hover:text-white/85'
                    }`}
                  >
                    <Icon
                      className="h-3.5 w-3.5"
                      style={active ? { color: effectiveAccent } : undefined}
                    />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-h-0 flex-1">
            {tabletTab === 'search' && renderSearchPanel()}
            {tabletTab === 'queue' && renderQueuePanel()}
            {tabletTab === 'playlists' && renderPlaylistsPanel()}
            {tabletTab === 'visuals' && renderVisualsPanel()}
          </div>
        </section>
      </div>

      {/* Hardware Volume HUD Pill */}
      {volumeHudVisible && (
        <div className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-[#121622]/95 px-4 py-2 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-white">
            <Volume2 className="h-4 w-4" style={{ color: effectiveAccent }} />
            <span>PC Volume</span>
            <span className="font-mono tabular-nums" style={{ color: effectiveAccent }}>
              {Math.round(localVolume * 100)}%
            </span>
          </div>
        </div>
      )}

      {/* Action Confirmation Toast */}
      {actionToast && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-[#121622]/95 px-4 py-2 text-xs font-medium text-white shadow-2xl backdrop-blur-xl md:bottom-6">
          {actionToast}
        </div>
      )}
    </div>
  );
};

export default MobileRemoteView;
