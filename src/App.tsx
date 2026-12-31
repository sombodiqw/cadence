import { ChevronLeft, ChevronRight, Film, HelpCircle, Keyboard, ListMusic, Library, Maximize2, Minimize2, Palette, Search, Settings as SettingsIcon, Sparkles, Trash2, Wifi, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from './audio/AudioEngine';
import { BackdropCanvas } from './components/BackdropCanvas';
import { CadenceLogo } from './components/BrandIcons';
import { EdgeLightCanvas } from './components/EdgeLightCanvas';
import { ElectronYouTubeWallpaper } from './components/ElectronYouTubeWallpaper';
import { EmptyStage } from './components/EmptyStage';
import { EqPopover } from './components/EqPopover';
import { InlineStageLyrics } from './components/InlineStageLyrics';
import { LanConnectModal } from './components/LanConnectModal';
import { LiveDockBadge } from './components/LiveDockBadge';
import { LyricsOverlay } from './components/LyricsOverlay';
import { MobileRemoteView } from './components/MobileRemoteView';
import { ArtistProfileModal, ArtistProfileTarget } from './components/ArtistProfileModal';
import { OnboardingModal } from './components/OnboardingModal';
import { MiniLibraryPopover } from './components/MiniLibraryPopover';
import { PlaylistsModal } from './components/PlaylistsModal';
import { QuickGridPicker } from './components/QuickGridPicker';
import { QueueSidebar } from './components/QueueSidebar';
import { SearchModal } from './components/SearchModal';
import { SettingsDrawer } from './components/SettingsDrawer';
import { StandbyScreen } from './components/StandbyScreen';
import { StickersLayer, createPhotoCutoutSticker } from './components/StickersLayer';
import { VideoBackdrop, VideoSwitcherModal } from './components/VideoBackdrop';
import { YouTubeStage, YouTubeStageHandle } from './components/YouTubeStage';
import {
  AlbumsSkin,
  ArcSkin,
  DialSkin,
  PearlSkin,
  SkinClock,
  SkinProps,
  StudioSkin,
} from './components/skins/CoreSkins';
import {
  LyricStageSkin,
  PocketSkin,
  ShowcaseSkin,
  SpotlightSkin,
  TileSkin,
  VisionSkin,
} from './components/skins/SpatialAndCornerSkins';
import {
  DEFAULT_DESKTOP_SETTINGS,
  DEFAULT_SETTINGS,
  DesktopSticker,
  DesktopWindowSettings,
  FxPreset,
  IDLE_TRACK,
  LyricLine,
  PlayerSettings,
  SKIN_META,
  SettingsFocusTarget,
  THEME_META,
  Track,
  UserPlaylist,
  VideoWallpaperItem,
  resolveColorChoice,
} from './types';
import {
  AccountPlatform,
  ConnectedAccount,
  completeSpotifyPkceCallback,
  loadConnectedAccounts,
  mergeSyncedPlaylists,
  normalizeAccountHandle,
  saveConnectedAccounts,
  startSpotifyPkceAuth,
  syncAccountPlaylists,
} from './utils/accountSync';
import {
  SavedLanHost,
  getActiveLanHost,
  isNativeAndroid,
  loadRecentLanHosts,
  normalizeLanUrl,
  saveRecentLanHost,
  setActiveLanHost,
} from './utils/apiBase';
import { deterministicPalette, extractAlbumColors } from './utils/colorExtract';
import { DesktopAuthProvider, desktopBridge } from './utils/desktopBridge';
import { getStrings } from './utils/i18n';
import {
  LanCommand,
  LanHostSnapshot,
  LanInfo,
  fetchLanInfo,
  pushHostState,
  sendRemoteCommand,
  subscribeHostCommands,
  subscribeRemoteState,
} from './utils/lanRemote';
import { makeLocalCover } from './utils/localCover';
import { getActiveLyricIndex } from './utils/lrc';
import { fetchLyricsCandidates } from './utils/lyricsAuto';
import {
  ListeningHistoryEntry,
  fetchSmartNextTracks,
  loadListeningHistory,
  pickSmartNextIndex,
  popBackHistory,
  pushBackHistory,
  recordTrackPlay,
  saveListeningHistory,
} from './utils/smartShuffle';
import {
  VideoTimelineData,
  interpolateVideoPalette,
  loadYouTubeVideoTimeline,
  sampleLiveVideoElement,
} from './utils/videoColorSync';
import { searchMusicVideos } from './utils/videoSearch';

const SETTINGS_KEY = 'cadence.settings.v3';
const LIKES_KEY = 'cadence.likes.v1';
const OFFSETS_KEY = 'cadence.lyricOffsets.v1';
const SAVED_VIDEOS_KEY = 'cadence.savedVideos.v1';
const STICKERS_KEY = 'cadence.stickers.v1';
const PLAYLISTS_KEY = 'cadence.playlists.v1';
const QUEUE_KEY = 'cadence.queue.v1';
const ONBOARDED_KEY = 'cadence.onboarded.v1';

const PREVIEW_LYRIC_LINES: LyricLine[] = [
  { timeSec: 0, text: 'Soft light tracing across the quiet room' },
  { timeSec: 4, text: 'Every detail shifts live as you shape it', adlib: '(live preview)' },
  { timeSec: 8, text: 'Clean glass, calm motion, zero clutter' },
];

const LEGACY_DEMO_IDS = new Set([
  'amber-avenue',
  'neon-horizon',
  'velvet-orbit',
  'emerald-static',
  'solar-drift',
  'cobalt-echo',
  'terracotta-haze',
]);

function loadSavedQueue(): Track[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Track[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t) =>
        t &&
        typeof t.id === 'string' &&
        !LEGACY_DEMO_IDS.has(t.id) &&
        !(t.audioUrl && t.audioUrl.startsWith('blob:')),
    );
  } catch {
    return [];
  }
}

function loadSettings(): PlayerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PlayerSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      linkedPlatforms: {
        ...DEFAULT_SETTINGS.linkedPlatforms,
        ...(parsed.linkedPlatforms ?? {}),
      },
      eqBands:
        Array.isArray(parsed.eqBands) && parsed.eqBands.length === 10
          ? parsed.eqBands
          : DEFAULT_SETTINGS.eqBands,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function buildDirectAudioStreamUrl(track: Track): string | null {
  if (track.youtubeVideoId) {
    const q = `${track.artist || ''} ${track.title || ''}`.trim();
    return `/api/audio-stream?v=${encodeURIComponent(track.youtubeVideoId)}&q=${encodeURIComponent(q)}`;
  }
  return track.audioUrl || null;
}

function toAudioPlayableTrack(track: Track): Track {
  const streamUrl = buildDirectAudioStreamUrl(track);
  if (!streamUrl || streamUrl === track.audioUrl) return track;
  return { ...track, audioUrl: streamUrl };
}

function isRemoteUrlParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('remote') === '1' || params.get('android') === '1';
}

function parseFilename(name: string): { artist: string; title: string } {
  const clean = name.replace(/\.[^.]+$/, '').trim();
  const parts = clean.split(/\s+-\s+/);
  if (parts.length >= 2) {
    return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
  }
  return { artist: 'Local File', title: clean || 'Untitled Track' };
}

export function App() {
  const [settings, setSettings] = useState<PlayerSettings>(loadSettings);
  const [likes, setLikes] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(LIKES_KEY);
      if (raw) return JSON.parse(raw) as Record<string, boolean>;
    } catch {
      // ignore
    }
    return {};
  });
  const [lyricOffsets, setLyricOffsets] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(OFFSETS_KEY);
      return raw ? (JSON.parse(raw) as Record<string, number>) : {};
    } catch {
      return {};
    }
  });
  const [savedVideos, setSavedVideos] = useState<VideoWallpaperItem[]>(() =>
    loadArray<VideoWallpaperItem>(SAVED_VIDEOS_KEY),
  );
  const [stickers, setStickers] = useState<DesktopSticker[]>(() =>
    loadArray<DesktopSticker>(STICKERS_KEY),
  );
  const [playlists, setPlaylists] = useState<UserPlaylist[]>(() =>
    loadArray<UserPlaylist>(PLAYLISTS_KEY),
  );
  const [connectedAccounts, setConnectedAccounts] = useState<ConnectedAccount[]>(() =>
    loadConnectedAccounts(),
  );
  const [syncingAccounts, setSyncingAccounts] = useState(false);
  const [listeningHistory, setListeningHistory] = useState<ListeningHistoryEntry[]>(() =>
    loadListeningHistory(),
  );
  const [smartLoading, setSmartLoading] = useState(false);

  const [initialQueue] = useState<Track[]>(() => loadSavedQueue());
  const [tracks, setTracks] = useState<Track[]>(() =>
    initialQueue.map((t) => ({ ...t, liked: likes[t.id] ?? t.liked })),
  );
  const [activeId, setActiveId] = useState<string>(() => initialQueue[0]?.id ?? '');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [eqOpen, setEqOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [artistProfileTarget, setArtistProfileTarget] = useState<ArtistProfileTarget | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<SettingsFocusTarget>(null);
  const [standbyActive, setStandbyActive] = useState(false);
  const [videoSwitcherOpen, setVideoSwitcherOpen] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [playlistsOpen, setPlaylistsOpen] = useState(false);
  const [miniLibraryOpen, setMiniLibraryOpen] = useState(false);
  const playlistsBtnRef = useRef<HTMLButtonElement | null>(null);
  const [playlistsTab, setPlaylistsTab] = useState<'playlists' | 'accounts'>('playlists');
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const [gridPickerOpen, setGridPickerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(() => {
    try {
      if (isRemoteUrlParam() || isNativeAndroid()) return false;
      return localStorage.getItem(ONBOARDED_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [lyricsFullscreen, setLyricsFullscreen] = useState(false);
  const [globalDrag, setGlobalDrag] = useState(false);

  // Desktop Windows settings, Fullscreen, Private Auth & LAN/Android Remote state
  const isDesktop = desktopBridge.isElectron;
  const [desktopSettings, setDesktopSettings] = useState<DesktopWindowSettings>(DEFAULT_DESKTOP_SETTINGS);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [privateAuthStatus, setPrivateAuthStatus] = useState<{
    youtube?: { connected: boolean; displayName?: string };
    spotify?: { connected: boolean; displayName?: string };
    googleOAuthBuiltIn?: boolean;
  }>({});
  const [ytAudioFallbackId, setYtAudioFallbackId] = useState<string | null>(null);
  const [directAudioFailedId, setDirectAudioFailedId] = useState<string | null>(null);
  const directAudioFailedIdRef = useRef<string | null>(null);
  directAudioFailedIdRef.current = directAudioFailedId;
  const [desktopYtFailedId, setDesktopYtFailedId] = useState<string | null>(null);
  const desktopYtFailedIdRef = useRef<string | null>(null);
  desktopYtFailedIdRef.current = desktopYtFailedId;
  const [windowHidden, setWindowHidden] = useState(false);
  const [failedVideoIds, setFailedVideoIds] = useState<Record<string, boolean>>({});
  const failedVideoIdsRef = useRef(failedVideoIds);
  failedVideoIdsRef.current = failedVideoIds;
  const [failedYtWallpaperIds, setFailedYtWallpaperIds] = useState<Record<string, boolean>>({});
  const failedYtWallpaperIdsRef = useRef(failedYtWallpaperIds);
  failedYtWallpaperIdsRef.current = failedYtWallpaperIds;
  const loadedDesktopYtIdRef = useRef<string | null>(null);
  const [lanModalOpen, setLanModalOpen] = useState(false);
  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null);
  const [connectedRemotesCount, setConnectedRemotesCount] = useState(0);
  const [connectedHostUrl, setConnectedHostUrl] = useState<string>(() => {
    if (isRemoteUrlParam()) {
      return typeof window !== 'undefined' ? window.location.origin : '';
    }
    return isNativeAndroid() ? getActiveLanHost() : '';
  });
  const [connectedHostName, setConnectedHostName] = useState<string>('Cadence PC');
  const [remoteStatus, setRemoteStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'reconnecting'>(
    () => (isRemoteUrlParam() ? 'connecting' : 'disconnected'),
  );
  const [remoteSnapshot, setRemoteSnapshot] = useState<LanHostSnapshot | null>(null);
  const [recentLanHosts, setRecentLanHosts] = useState<SavedLanHost[]>(() => loadRecentLanHosts());
  const isRemoteMode = isRemoteUrlParam() || isNativeAndroid() || Boolean(connectedHostUrl);

  // Toast feedback state
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Live video wallpaper state
  const [matchedVideos, setMatchedVideos] = useState<VideoWallpaperItem[]>([]);
  const [activeVideo, setActiveVideo] = useState<VideoWallpaperItem | null>(null);
  const [videoPinnedManual, setVideoPinnedManual] = useState(false);
  const [videosLoading, setVideosLoading] = useState(false);
  const [videoWallpaperCovering, setVideoWallpaperCovering] = useState(false);
  const objectUrlsRef = useRef<string[]>([]);
  const localVideoUrlRef = useRef<string | null>(null);
  const ytStageRef = useRef<YouTubeStageHandle | null>(null);
  const liveVideoElRef = useRef<HTMLVideoElement | null>(null);
  const liveVideoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveVideoSampleRef = useRef<{ ts: number; palette: ReturnType<typeof sampleLiveVideoElement> }>({
    ts: 0,
    palette: null,
  });
  const ytVideoTimelineRef = useRef<{ videoId: string; data: VideoTimelineData | null }>({
    videoId: '',
    data: null,
  });
  const smartFetchInFlightRef = useRef(false);
  const smartAbortRef = useRef<AbortController | null>(null);
  const lastSmartSeedRef = useRef<string>('');
  const lastActivityRef = useRef<number>(Date.now());
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const resolveAbortRef = useRef<AbortController | null>(null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const lastUiTimeRef = useRef(0);
  const lastRecordedTrackIdRef = useRef<string>('');
  const sessionPlayedIdsRef = useRef<Set<string>>(new Set());
  const recentArtistsRef = useRef<string[]>([]);
  const playHistoryBackRef = useRef<string[]>([]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const hasTracks = tracks.length > 0;

  const activeIndex = useMemo(() => {
    if (tracks.length === 0) return -1;
    const idx = tracks.findIndex((t) => t.id === activeId);
    return idx >= 0 ? idx : 0;
  }, [tracks, activeId]);

  const activeTrack: Track = activeIndex >= 0 ? tracks[activeIndex] : IDLE_TRACK;
  // Direct-first audio on Desktop & Web: use lightweight HTML5 <audio> + Web Audio 10-band EQ/DSP (/api/audio-stream)
  // with automatic seamless fallback to Electron's hidden YouTube audio engine (and then YouTubeStage) if a stream fails.
  const usingYtAudioFallback = Boolean(
    ytAudioFallbackId && activeTrack.youtubeVideoId && ytAudioFallbackId === activeTrack.youtubeVideoId,
  );
  const usingDesktopYtAudio = Boolean(
    isDesktop &&
      activeTrack.youtubeVideoId &&
      directAudioFailedId === activeTrack.youtubeVideoId &&
      !usingYtAudioFallback &&
      desktopYtFailedId !== activeTrack.youtubeVideoId,
  );
  const activeTrackRef = useRef(activeTrack);
  activeTrackRef.current = activeTrack;
  const usingYtAudioFallbackRef = useRef(usingYtAudioFallback);
  usingYtAudioFallbackRef.current = usingYtAudioFallback;
  const usingDesktopYtAudioRef = useRef(usingDesktopYtAudio);
  usingDesktopYtAudioRef.current = usingDesktopYtAudio;

  const startTrackPlayback = useCallback(
    (track: Track, startSec: number, autoPlay: boolean) => {
      if (isDesktop) {
        loadedDesktopYtIdRef.current = null;
        void desktopBridge.ytAudioStop();
        audioEngine.setExternalTelemetry(null);
      }
      // Never play 30-second Deezer/iTunes/Spotify previews directly; resolve full-length YouTube track instead
      if (track.isPreview && !track.youtubeVideoId) {
        audioEngine.stop();
        ytStageRef.current?.pause();
        return false;
      }
      const playable = toAudioPlayableTrack(track);
      if (playable.audioUrl || playable.synth) {
        ytStageRef.current?.pause();
        audioEngine.loadTrack(playable, startSec, autoPlay);
        return true;
      }
      audioEngine.stop();
      ytStageRef.current?.pause();
      return false;
    },
    [isDesktop],
  );

  const completeOnboarding = useCallback((nextAction?: 'search' | 'playlists') => {
    try {
      localStorage.setItem(ONBOARDED_KEY, '1');
    } catch {
      // ignore
    }
    setOnboardingOpen(false);
    void fetch('/api/app-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onboarded: true }),
    }).catch(() => {});
    if (nextAction === 'search') setSearchOpen(true);
    if (nextAction === 'playlists') setPlaylistsOpen(true);
  }, []);
  const nextTrack: Track | null = useMemo(() => {
    if (tracks.length <= 1 || activeIndex < 0) return null;
    if (activeIndex + 1 < tracks.length) return tracks[activeIndex + 1];
    if (settings.repeatMode === 'all') return tracks[0];
    return null;
  }, [tracks, activeIndex, settings.repeatMode]);

  // Background prefetch for the upcoming track so Next/auto-advance starts seamlessly
  useEffect(() => {
    if (!nextTrack || nextTrack.id === IDLE_TRACK.id) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      if ((!nextTrack.youtubeVideoId && !nextTrack.audioUrl && !nextTrack.synth) || (nextTrack.isPreview && !nextTrack.youtubeVideoId)) {
        void fetch(
          `/api/resolve-track?q=${encodeURIComponent(`${nextTrack.artist} ${nextTrack.title}`)}`,
          { signal: ctrl.signal },
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { track?: { youtubeVideoId?: string; coverUrl?: string; durationSec?: number } } | null) => {
            if (ctrl.signal.aborted || !data?.track?.youtubeVideoId) return;
            const ytId = data.track.youtubeVideoId;
            setTracks((prev) =>
              prev.map((t) =>
                t.id === nextTrack.id && !t.youtubeVideoId
                  ? {
                      ...t,
                      youtubeVideoId: ytId,
                      audioUrl: undefined,
                      isPreview: false,
                      coverUrl: t.coverUrl || data.track?.coverUrl || '',
                      durationSec: data.track?.durationSec || t.durationSec,
                    }
                  : t,
              ),
            );
            void fetch(`/api/stream?videoId=${encodeURIComponent(ytId)}`, { signal: ctrl.signal }).catch(() => {});
          })
          .catch(() => {});
      } else if (nextTrack.youtubeVideoId) {
        void fetch(`/api/stream?videoId=${encodeURIComponent(nextTrack.youtubeVideoId)}`, {
          signal: ctrl.signal,
        }).catch(() => {});
      }
    }, 1200);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [nextTrack?.id, nextTrack?.youtubeVideoId, nextTrack?.audioUrl, isDesktop]);
  const ui = getStrings(settings.language);

  const accentHex = resolveColorChoice(settings.accentColorChoice, activeTrack);
  const edgePrimaryHex = resolveColorChoice(settings.edgeColorChoice, activeTrack);
  const edgeSecondaryHex = resolveColorChoice(
    settings.edgeSecondaryChoice,
    activeTrack,
    activeTrack.secondaryHex,
  );
  const clockColorHex = resolveColorChoice(settings.clockColorChoice, activeTrack);
  const lyricsColorHex = resolveColorChoice(settings.lyricsColorChoice, activeTrack);

  // Keep active track's album colors synced whenever track or artwork changes (covers queue, playlists, artist profiles)
  useEffect(() => {
    const cover = activeTrack.coverUrl;
    const trackId = activeTrack.id;
    if (!cover || trackId === IDLE_TRACK.id) return;
    let cancelled = false;
    void extractAlbumColors(cover, `${activeTrack.artist}-${activeTrack.title}`).then((colors) => {
      if (cancelled) return;
      setTracks((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.id !== trackId) return t;
          if (t.accentHex === colors.accentHex && t.secondaryHex === colors.secondaryHex) return t;
          changed = true;
          return {
            ...t,
            accentHex: colors.accentHex,
            secondaryHex: colors.secondaryHex,
            backdropGradient: colors.backdropGradient,
          };
        });
        return changed ? next : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [activeTrack.id, activeTrack.coverUrl, activeTrack.artist, activeTrack.title]);

  const currentSkinIndex = SKIN_META.findIndex((s) => s.id === settings.skin);
  const currentThemeIndex = THEME_META.findIndex((t) => t.id === settings.theme);

  // Persist user data
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(LIKES_KEY, JSON.stringify(likes));
    } catch {
      // ignore
    }
  }, [likes]);

  useEffect(() => {
    try {
      localStorage.setItem(OFFSETS_KEY, JSON.stringify(lyricOffsets));
    } catch {
      // ignore
    }
  }, [lyricOffsets]);

  useEffect(() => {
    try {
      localStorage.setItem(
        SAVED_VIDEOS_KEY,
        JSON.stringify(savedVideos.filter((v) => v.source !== 'local')),
      );
    } catch {
      // ignore
    }
  }, [savedVideos]);

  useEffect(() => {
    try {
      localStorage.setItem(STICKERS_KEY, JSON.stringify(stickers));
    } catch {
      showToast('Storage full — some photo stickers may not persist after reload');
    }
  }, [stickers, showToast]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(playlists));
    } catch {
      // ignore storage quota
    }
  }, [playlists]);

  useEffect(() => {
    try {
      const persistable = tracks
        .filter((t) => !(t.audioUrl && t.audioUrl.startsWith('blob:')))
        .slice(0, 80);
      localStorage.setItem(QUEUE_KEY, JSON.stringify(persistable));
    } catch {
      // ignore storage quota
    }
  }, [tracks]);

  useEffect(() => {
    saveListeningHistory(listeningHistory);
  }, [listeningHistory]);

  useEffect(() => {
    saveConnectedAccounts(connectedAccounts);
  }, [connectedAccounts]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.style.setProperty('--track-accent', accentHex);
    document.documentElement.style.setProperty('--track-secondary', edgeSecondaryHex);
  }, [settings.theme, accentHex, edgeSecondaryHex]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      resolveAbortRef.current?.abort();
      objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      if (localVideoUrlRef.current) URL.revokeObjectURL(localVideoUrlRef.current);
    };
  }, []);

  // Auto-fetch real music video wallpaper for the active track (multi-source + instant fallback)
  useEffect(() => {
    if (!hasTracks || activeTrack.id === IDLE_TRACK.id) {
      setActiveVideo(null);
      setMatchedVideos([]);
      return;
    }
    if (!settings.videoEnabled || settings.alwaysUseFallbackScene || !settings.videoAutoMatch || videoPinnedManual) {
      return;
    }

    const ctrl = new AbortController();
    const query = `${activeTrack.artist} ${activeTrack.title}`;
    setVideosLoading(true);

    // If the track has a YouTube video ID, immediately prepare its direct video stream AND fetch alternates in background
    const ownVideo: VideoWallpaperItem | null = activeTrack.youtubeVideoId
      ? {
          id: `ytv-${activeTrack.youtubeVideoId}`,
          title: activeTrack.title,
          artist: activeTrack.artist,
          youtubeVideoId: activeTrack.youtubeVideoId,
          videoUrl: `/api/video-stream?v=${encodeURIComponent(activeTrack.youtubeVideoId)}`,
          posterUrl: activeTrack.coverUrl,
          source: 'music-video',
        }
      : null;

    if (ownVideo && !failedVideoIdsRef.current[ownVideo.id]) {
      setActiveVideo(ownVideo);
    }

    // Defer alternate video search briefly so track audio & primary video get full network/CPU priority
    const searchDelayMs = ownVideo ? 450 : 0;
    const searchTimer = window.setTimeout(() => {
      if (ctrl.signal.aborted) return;
      void searchMusicVideos(query, ctrl.signal)
        .then((list) => {
          if (ctrl.signal.aborted) return;
          const enriched = list.map((v) =>
            v.youtubeVideoId && !v.videoUrl
              ? { ...v, videoUrl: `/api/video-stream?v=${encodeURIComponent(v.youtubeVideoId)}` }
              : v,
          );
          const merged = ownVideo
            ? [ownVideo, ...enriched.filter((v) => v.youtubeVideoId !== ownVideo.youtubeVideoId)]
            : enriched;
          setMatchedVideos(merged);
          if (!ownVideo || failedVideoIdsRef.current[ownVideo.id]) {
            const usable = merged.find((v) => !failedVideoIdsRef.current[v.id]) ?? null;
            setActiveVideo(usable);
          }
        })
        .catch(() => {
          if (ownVideo && !ctrl.signal.aborted) {
            setMatchedVideos((prev) => (prev.some((v) => v.id === ownVideo.id) ? prev : [ownVideo]));
          }
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setVideosLoading(false);
        });
    }, searchDelayMs);

    return () => {
      window.clearTimeout(searchTimer);
      ctrl.abort();
    };
  }, [hasTracks, activeTrack.id, activeTrack.artist, activeTrack.title, activeTrack.youtubeVideoId, activeTrack.coverUrl, settings.videoEnabled, settings.alwaysUseFallbackScene, settings.videoAutoMatch, videoPinnedManual]);

  // Auto-find synced lyrics in the background whenever the active track changes
  useEffect(() => {
    if (isRemoteMode || !hasTracks || activeTrack.id === IDLE_TRACK.id || activeTrack.lyrics.length > 0) {
      return;
    }
    const ctrl = new AbortController();
    const targetId = activeTrack.id;
    const lyricsTimer = window.setTimeout(() => {
      if (ctrl.signal.aborted) return;
      void fetchLyricsCandidates(
        {
          id: activeTrack.id,
          artist: activeTrack.artist,
          title: activeTrack.title,
          durationSec: activeTrack.durationSec,
        },
        ctrl.signal,
      )
        .then((candidates) => {
          if (ctrl.signal.aborted || candidates.length === 0) return;
          setTracks((prev) =>
            prev.map((t) =>
              t.id === targetId && t.lyrics.length === 0 ? { ...t, lyrics: candidates[0].lines } : t,
            ),
          );
        })
        .catch(() => {
          // Silent background lookup; Lyrics overlay also retries if opened
        });
    }, 450);
    return () => {
      window.clearTimeout(lyricsTimer);
      ctrl.abort();
    };
  }, [isRemoteMode, hasTracks, activeTrack.id, activeTrack.artist, activeTrack.title, activeTrack.durationSec, activeTrack.lyrics.length]);

  // Hydrate disk-persisted app state (prevents onboarding re-appearing across port/origin changes) & desktop settings
  useEffect(() => {
    if (isRemoteMode) return;
    let cancelled = false;
    void fetch('/api/app-state')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { state?: { onboarded?: boolean } } | null) => {
        if (cancelled) return;
        if (data?.state?.onboarded) {
          try {
            localStorage.setItem(ONBOARDED_KEY, '1');
          } catch {
            // ignore
          }
          setOnboardingOpen(false);
        }
      })
      .catch(() => {});

    void fetch('/api/auth/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((status) => {
        if (!cancelled && status && typeof status === 'object') {
          setPrivateAuthStatus(status);
        }
      })
      .catch(() => {});

    void desktopBridge.getSettings().then((ds) => {
      if (!cancelled) setDesktopSettings(ds);
    });
    void desktopBridge.isFullscreen().then((fs) => {
      if (!cancelled) setIsFullscreen(fs);
    });

    const unsubFs = desktopBridge.onFullscreenChange((fs) => setIsFullscreen(fs));
    const unsubSettings = desktopBridge.onSettingsChange((ds) => setDesktopSettings(ds));
    const unsubVisibility = desktopBridge.onWindowVisibility((visible) => setWindowHidden(!visible));
    return () => {
      cancelled = true;
      unsubFs();
      unsubSettings();
      unsubVisibility();
    };
  }, [isRemoteMode]);

  useEffect(() => {
    if (isRemoteMode) return;
    void desktopBridge.setPlaybackActive(isPlaying);
  }, [isPlaying, isRemoteMode]);

  // Sync volume, mute, 10-band EQ, preamp, bypass & Sound FX to Electron's native YouTube DSP engine
  useEffect(() => {
    if (isRemoteMode || !isDesktop) return;
    void desktopBridge.ytAudioSetVolume(settings.volume, settings.muted);
  }, [isRemoteMode, isDesktop, settings.volume, settings.muted]);

  useEffect(() => {
    if (isRemoteMode || !isDesktop) return;
    void desktopBridge.ytAudioSetDsp({
      eqBands: settings.eqBands,
      eqBypass: settings.eqBypass,
      preampDb: settings.eqPreamp,
      speed: settings.fxSpeed,
      reverb: settings.fxReverb,
      echo: settings.fxEcho,
      stereo8D: settings.fx8D,
    });
  }, [
    isRemoteMode,
    isDesktop,
    settings.eqBands,
    settings.eqBypass,
    settings.eqPreamp,
    settings.fxSpeed,
    settings.fxReverb,
    settings.fxEcho,
    settings.fx8D,
  ]);

  // Receive live full-length time, duration, real FFT spectrum & ended events from Electron YouTube Audio Engine
  const handleTrackEndedRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (isRemoteMode || !isDesktop) return;
    const unsubState = desktopBridge.onYtAudioState((ev) => {
      if (!usingDesktopYtAudioRef.current) return;
      const cur = activeTrackRef.current;
      if (!cur.youtubeVideoId || cur.youtubeVideoId !== ev.videoId) return;
      if (Number.isFinite(ev.currentTime)) {
        currentTimeRef.current = ev.currentTime;
        // Throttle React state updates to ~4 Hz (progress bar & lyrics stay smooth while avoiding 15fps full-tree re-renders)
        if (
          Math.abs(ev.currentTime - lastUiTimeRef.current) >= 0.25 ||
          ev.currentTime < lastUiTimeRef.current
        ) {
          lastUiTimeRef.current = ev.currentTime;
          setCurrentTime(ev.currentTime);
        }
      }
      if (Number.isFinite(ev.duration) && ev.duration > 10 && Math.abs(Math.round(ev.duration) - cur.durationSec) >= 2) {
        const rounded = Math.round(ev.duration);
        setTracks((prev) => prev.map((t) => (t.id === cur.id ? { ...t, durationSec: rounded } : t)));
      }
      if (ev.paused) {
        audioEngine.setExternalTelemetry(null);
      } else if (ev.metrics) {
        audioEngine.setExternalTelemetry(ev.metrics, ev.bins);
      }
    });
    const unsubEnded = desktopBridge.onYtAudioEnded((ev) => {
      if (!usingDesktopYtAudioRef.current) return;
      if (activeTrackRef.current.youtubeVideoId === ev.videoId) {
        handleTrackEndedRef.current();
      }
    });
    const unsubErr = desktopBridge.onYtAudioError((ev) => {
      const cur = activeTrackRef.current;
      if (cur.youtubeVideoId === ev.videoId) {
        loadedDesktopYtIdRef.current = null;
        void desktopBridge.ytAudioStop();
        audioEngine.setExternalTelemetry(null);
        setDesktopYtFailedId(ev.videoId);
        // Fall back to YouTubeStage as final backup if hidden Electron YouTube audio also fails
        setYtAudioFallbackId(ev.videoId);
      }
    });
    return () => {
      unsubState();
      unsubEnded();
      unsubErr();
    };
  }, [isRemoteMode, isDesktop]);

  // Hydrate AudioEngine cleanly once on mount (instance stores fine FX before AudioContext exists)
  useEffect(() => {
    if (isRemoteMode) return;
    audioEngine.setVolume(settings.volume, settings.muted);
    audioEngine.setEqBands(settings.eqBands);
    audioEngine.setPreamp(settings.eqPreamp);
    audioEngine.setEqBypass(settings.eqBypass);
    audioEngine.setFineFx({
      speed: settings.fxSpeed,
      reverb: settings.fxReverb,
      echo: settings.fxEcho,
      stereo8D: settings.fx8D,
    });
    audioEngine.setOnDuration((trackId, dur) => {
      setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, durationSec: dur } : t)));
    });
    audioEngine.setOnError((msg) => {
      // Ignore any stale AudioEngine error while Electron's native YouTube audio engine owns playback
      if (usingDesktopYtAudioRef.current) return;
      const cur = activeTrackRef.current;
      if (cur.youtubeVideoId && !usingYtAudioFallbackRef.current) {
        // On Electron Desktop, try hidden signed-in YouTube audio engine before falling back to YouTubeStage
        if (
          desktopBridge.hasYtAudioEngine &&
          directAudioFailedIdRef.current !== cur.youtubeVideoId &&
          desktopYtFailedIdRef.current !== cur.youtubeVideoId
        ) {
          audioEngine.stop();
          setDirectAudioFailedId(cur.youtubeVideoId);
          loadedDesktopYtIdRef.current = cur.youtubeVideoId;
          void desktopBridge.ytAudioLoad(cur.youtubeVideoId, currentTimeRef.current, true);
          return;
        }
        // Automatic last-resort fallback to YouTube player only after stopping all other engines
        audioEngine.stop();
        if (desktopBridge.isElectron) {
          loadedDesktopYtIdRef.current = null;
          void desktopBridge.ytAudioStop();
        }
        setYtAudioFallbackId(cur.youtubeVideoId);
        return;
      }
      setIsPlaying(false);
      showToast(msg);
    });
    if (hasTracks && activeTrack.id !== IDLE_TRACK.id) {
      const playable = toAudioPlayableTrack(activeTrack);
      if (playable.audioUrl || playable.synth) {
        audioEngine.loadTrack(playable, settings.startAt15s ? 15 : 0, false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Record active track into listening history once per track play (pause/resume does not double-count)
  useEffect(() => {
    if (!hasTracks || activeTrack.id === IDLE_TRACK.id) {
      lastRecordedTrackIdRef.current = '';
      return;
    }
    if (!isPlaying) return;
    if (lastRecordedTrackIdRef.current === activeTrack.id) return;
    lastRecordedTrackIdRef.current = activeTrack.id;
    sessionPlayedIdsRef.current.add(activeTrack.id);
    if (activeTrack.artist) {
      recentArtistsRef.current = [...recentArtistsRef.current.slice(-5), activeTrack.artist];
    }
    setListeningHistory((prev) => recordTrackPlay(prev, activeTrack));
  }, [isPlaying, hasTracks, activeTrack]);

  // Smart Shuffle: automatically link similar-vibe songs from the current playing track & queue
  const enqueueSmartPicks = useCallback(
    async (options?: {
      force?: boolean;
      autoPlayFirst?: boolean;
      replaceSmartTail?: boolean;
      allowEmptyRadio?: boolean;
    }) => {
      const seedTrack = hasTracks && activeTrack.id !== IDLE_TRACK.id ? activeTrack : null;
      if (!seedTrack && !options?.allowEmptyRadio) {
        if (options?.force) showToast('Play a song first to use Smart Shuffle');
        return;
      }
      if (smartFetchInFlightRef.current) return;
      smartAbortRef.current?.abort();
      const controller = new AbortController();
      smartAbortRef.current = controller;
      smartFetchInFlightRef.current = true;
      setSmartLoading(true);
      try {
        const existingIds = tracks.map((t) => t.id);
        const picks = await fetchSmartNextTracks({
          currentTrack: seedTrack,
          history: seedTrack ? [] : listeningHistory,
          queueTracks: tracks,
          existingQueueIds: existingIds,
          limit: 5,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (picks.length === 0) {
          if (options?.force) showToast('No smart picks found right now — try searching a song first');
          return;
        }
        setTracks((prev) => {
          const curIdx = prev.findIndex((t) => t.id === activeIdRef.current);
          const base = options?.replaceSmartTail
            ? prev.filter((t, idx) => idx <= curIdx || t.addedBy !== 'smart-shuffle')
            : prev;
          const seen = new Set(base.map((t) => t.id));
          const fresh = picks.filter((p) => !seen.has(p.id));
          return [...base, ...fresh];
        });
        if (options?.autoPlayFirst && picks[0]) {
          const first = picks[0];
          activeIdRef.current = first.id;
          setActiveId(first.id);
          setCurrentTime(0);
          setYtAudioFallbackId(null);
          setDesktopYtFailedId(null);
          if (startTrackPlayback(first, 0, true)) {
            setVideoPinnedManual(false);
            setIsPlaying(true);
          }
          showToast(`Smart Shuffle playing "${first.title}"`);
        } else if (options?.force) {
          showToast(`Linked ${picks.length} Smart Shuffle songs into queue`);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        lastSmartSeedRef.current = '';
        if (options?.force) showToast('Smart Shuffle unavailable offline');
      } finally {
        if (smartAbortRef.current === controller) {
          smartAbortRef.current = null;
          smartFetchInFlightRef.current = false;
          setSmartLoading(false);
        }
      }
    },
    [hasTracks, activeTrack, tracks, listeningHistory, showToast],
  );

  useEffect(() => {
    if (!settings.smartShuffle || !hasTracks || !isPlaying || activeTrack.id === IDLE_TRACK.id) return;
    const remaining = activeIndex >= 0 ? tracks.length - 1 - activeIndex : 0;
    const seedKey = `${activeTrack.id}:${tracks.length}`;
    if (remaining < 3 && !smartFetchInFlightRef.current && lastSmartSeedRef.current !== seedKey) {
      lastSmartSeedRef.current = seedKey;
      void enqueueSmartPicks();
    }
  }, [settings.smartShuffle, hasTracks, isPlaying, activeTrack.id, activeIndex, tracks.length, enqueueSmartPicks]);

  // 1-Click Private Account Sign-In & Sync (YouTube Music / Spotify private & Liked playlists)
  const handleSyncPrivateAccount = useCallback(
    async (provider: DesktopAuthProvider, silent = false) => {
      setSyncingAccounts(true);
      try {
        const res = await fetch(`/api/auth/sync-private?provider=${encodeURIComponent(provider)}`, {
          method: 'POST',
        });
        const data = (await res.json().catch(() => ({}))) as {
          account?: { platform: AccountPlatform; handle: string; displayName: string; avatarUrl?: string };
          playlists?: Array<{
            id: string;
            name: string;
            source: AccountPlatform;
            sourceUrl?: string;
            tracks: Array<{
              id: string;
              title: string;
              artist: string;
              album: string;
              year: number;
              durationSec: number;
              coverUrl: string;
              source: 'youtube' | 'spotify' | 'deezer' | 'apple';
              audioUrl?: string;
              youtubeVideoId?: string;
              externalUrl?: string;
              isPreview?: boolean;
            }>;
          }>;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `Could not sync private ${provider} playlists`);
        }

        const now = Date.now();
        const syncedPlaylists: UserPlaylist[] = (data.playlists ?? [])
          .filter((pl) => Array.isArray(pl.tracks) && pl.tracks.length > 0)
          .map((pl) => ({
            id: `priv-${provider}-${pl.id}`,
            name: pl.name,
            source: provider,
            sourceUrl: pl.sourceUrl,
            createdAt: now,
            tracks: pl.tracks.map((row) => {
              const pal = deterministicPalette(`${row.artist}-${row.title}-${row.album}`);
              return {
                ...row,
                year: row.year || new Date().getFullYear(),
                durationSec: row.durationSec || 180,
                accentHex: pal.accentHex,
                secondaryHex: pal.secondaryHex,
                backdropGradient: pal.backdropGradient,
                lyrics: [],
                liked: false,
                addedBy: 'playlist' as const,
              };
            }),
          }));

        setPlaylists((prev) => mergeSyncedPlaylists(prev, syncedPlaylists, `priv-${provider}-`));
        if (data.account) {
          const acctId = `private:${provider}:${data.account.handle}`;
          const nextAcct: ConnectedAccount = {
            id: acctId,
            platform: provider,
            handle: data.account.handle,
            displayName: data.account.displayName || (provider === 'youtube' ? 'YouTube Music' : 'Spotify'),
            avatarUrl: data.account.avatarUrl,
            connectedAt: now,
            lastSyncedAt: now,
            autoSync: true,
          };
          setConnectedAccounts((prev) => [nextAcct, ...prev.filter((a) => a.id !== acctId)]);
          setPrivateAuthStatus((prev) => ({
            ...prev,
            [provider]: { connected: true, displayName: nextAcct.displayName },
          }));
        }
        if (!silent) {
          showToast(
            `Synced ${syncedPlaylists.length} private ${provider === 'youtube' ? 'YouTube Music' : 'Spotify'} playlist${syncedPlaylists.length === 1 ? '' : 's'}`,
          );
        }
      } finally {
        setSyncingAccounts(false);
      }
    },
    [showToast],
  );

  const handleSignInPrivateAccount = useCallback(
    async (provider: DesktopAuthProvider) => {
      const auth = await desktopBridge.signInAccount(provider);
      if (auth.cancelled) return;
      if (!auth.ok) {
        throw new Error(auth.error || `Could not sign in to ${provider}`);
      }
      setPrivateAuthStatus((prev) => ({
        ...prev,
        [provider]: { connected: true, displayName: prev[provider]?.displayName || 'Signed in' },
      }));
      await handleSyncPrivateAccount(provider);
    },
    [handleSyncPrivateAccount],
  );

  const handleQuickConnectSession = useCallback(
    async (provider: 'youtube' | 'spotify', raw: string) => {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, raw }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; displayName?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Could not connect ${provider} session`);
      }
      setPrivateAuthStatus((prev) => ({
        ...prev,
        [provider]: {
          connected: true,
          displayName: data.displayName || (provider === 'youtube' ? 'YouTube Music' : 'Spotify'),
        },
      }));
      await handleSyncPrivateAccount(provider);
    },
    [handleSyncPrivateAccount],
  );

  const handleStartGoogleBrowserOAuth = useCallback(
    async (clientId?: string, clientSecret?: string) => {
      const startRes = await fetch('/api/auth/youtube/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: clientId || '', clientSecret: clientSecret || '' }),
      });
      const startData = (await startRes.json().catch(() => ({}))) as {
        authUrl?: string;
        error?: string;
      };
      if (!startRes.ok || !startData.authUrl) {
        throw new Error(startData.error || 'Could not start Google OAuth sign-in');
      }

      showToast('Opened Google Sign-In in your browser…');
      await desktopBridge.openExternalUrl(startData.authUrl);

      // Poll loopback auth status until browser OAuth finishes (up to 3 minutes)
      const deadline = Date.now() + 180_000;
      while (Date.now() < deadline) {
        await new Promise((r) => window.setTimeout(r, 1500));
        try {
          const stRes = await fetch('/api/auth/status');
          if (!stRes.ok) continue;
          const st = (await stRes.json()) as {
            youtube?: { connected?: boolean; displayName?: string };
          };
          if (st?.youtube?.connected) {
            setPrivateAuthStatus((prev) => ({
              ...prev,
              youtube: {
                connected: true,
                displayName: st.youtube?.displayName || 'YouTube Account',
              },
            }));
            await handleSyncPrivateAccount('youtube');
            return;
          }
        } catch {
          // keep polling
        }
      }
      throw new Error('Timed out waiting for Google sign-in in your browser. Try again.');
    },
    [handleSyncPrivateAccount, showToast],
  );

  const handleSignOutPrivateAccount = useCallback(
    async (provider: DesktopAuthProvider) => {
      await desktopBridge.signOutAccount(provider);
      await fetch(`/api/auth/signout?provider=${encodeURIComponent(provider)}`, {
        method: 'POST',
      }).catch(() => {});
      setPrivateAuthStatus((prev) => ({ ...prev, [provider]: { connected: false } }));
      setConnectedAccounts((prev) => prev.filter((a) => !a.id.startsWith(`private:${provider}:`)));
      showToast(`Signed out of ${provider === 'youtube' ? 'YouTube Music' : 'Spotify'}`);
    },
    [showToast],
  );

  // Personal Account connection & auto-sync (Spotify OAuth PKCE + YouTube / Deezer / Spotify handle sync)
  const handleSyncAccounts = useCallback(
    async (accountId?: string, silent = false) => {
      const targets = accountId
        ? connectedAccounts.filter((a) => a.id === accountId)
        : connectedAccounts;
      if (targets.length === 0) return;

      setSyncingAccounts(true);
      let syncedPlaylistCount = 0;
      const now = Date.now();
      try {
        for (const acct of targets) {
          try {
            if (acct.id.startsWith('private:')) {
              await handleSyncPrivateAccount(acct.platform as DesktopAuthProvider, silent);
              continue;
            }
            const res = await syncAccountPlaylists(acct);
            syncedPlaylistCount += res.playlists.length;
            setPlaylists((prev) => mergeSyncedPlaylists(prev, res.playlists, `acct-${acct.platform}-`));
            setConnectedAccounts((prev) =>
              prev.map((a) =>
                a.id === acct.id
                  ? {
                      ...a,
                      displayName: res.accountMeta.displayName || a.displayName,
                      avatarUrl: res.accountMeta.avatarUrl || a.avatarUrl,
                      lastSyncedAt: now,
                    }
                  : a,
              ),
            );
          } catch (err) {
            if (!silent) showToast((err as Error).message || `Could not sync ${acct.displayName}`);
          }
        }
        if (!silent && syncedPlaylistCount > 0) {
          showToast(`Synced ${syncedPlaylistCount} playlist${syncedPlaylistCount === 1 ? '' : 's'}`);
        }
      } finally {
        setSyncingAccounts(false);
      }
    },
    [connectedAccounts, handleSyncPrivateAccount, showToast],
  );

  const handleConnectAccount = useCallback(
    async (platform: AccountPlatform, rawHandle: string) => {
      const handle = normalizeAccountHandle(platform, rawHandle);
      if (!handle) {
        throw new Error('Enter a valid handle, username, or profile link');
      }
      setSyncingAccounts(true);
      try {
        const res = await syncAccountPlaylists({ platform, handle });
        const now = Date.now();
        const acctId = `${platform}:${res.accountMeta.handle.toLowerCase()}`;
        const nextAccount: ConnectedAccount = {
          id: acctId,
          platform,
          handle: res.accountMeta.handle,
          displayName: res.accountMeta.displayName || handle,
          avatarUrl: res.accountMeta.avatarUrl,
          connectedAt: now,
          lastSyncedAt: now,
          autoSync: true,
        };
        setConnectedAccounts((prev) => [nextAccount, ...prev.filter((a) => a.id !== acctId)]);
        setPlaylists((prev) => mergeSyncedPlaylists(prev, res.playlists, `acct-${platform}-`));
        showToast(
          `Connected ${nextAccount.displayName} · ${res.playlists.length} playlist${res.playlists.length === 1 ? '' : 's'} synced`,
        );
      } finally {
        setSyncingAccounts(false);
      }
    },
    [showToast],
  );

  const handleDisconnectAccount = useCallback(
    (accountId: string) => {
      if (accountId.startsWith('private:')) {
        const provider = accountId.split(':')[1] as DesktopAuthProvider;
        if (provider === 'youtube' || provider === 'spotify') {
          void handleSignOutPrivateAccount(provider);
          return;
        }
      }
      setConnectedAccounts((prev) => prev.filter((a) => a.id !== accountId));
      showToast('Account disconnected');
    },
    [handleSignOutPrivateAccount, showToast],
  );

  const handleToggleAccountAutoSync = useCallback((accountId: string) => {
    setConnectedAccounts((prev) =>
      prev.map((a) => (a.id === accountId ? { ...a, autoSync: !a.autoSync } : a)),
    );
  }, []);

  const handleStartSpotifyOAuth = useCallback(
    (clientId: string) => {
      void startSpotifyPkceAuth(clientId).catch((err) => {
        showToast((err as Error).message || 'Could not start Spotify authorization');
      });
    },
    [showToast],
  );

  // Handle Spotify OAuth PKCE callback & background auto-sync on app launch
  useEffect(() => {
    let cancelled = false;
    void completeSpotifyPkceCallback()
      .then(async (auth) => {
        if (!auth || cancelled) return;
        setSyncingAccounts(true);
        try {
          const res = await syncAccountPlaylists({
            platform: 'spotify',
            handle: 'me',
            accessToken: auth.accessToken,
          });
          if (cancelled) return;
          const now = Date.now();
          const acctId = `spotify:${res.accountMeta.handle.toLowerCase()}`;
          const nextAcct: ConnectedAccount = {
            id: acctId,
            platform: 'spotify',
            handle: res.accountMeta.handle,
            displayName: res.accountMeta.displayName,
            avatarUrl: res.accountMeta.avatarUrl,
            connectedAt: now,
            lastSyncedAt: now,
            autoSync: true,
            accessToken: auth.accessToken,
            tokenExpiresAt: auth.expiresAt,
            clientId: auth.clientId,
          };
          setConnectedAccounts((prev) => [nextAcct, ...prev.filter((a) => a.id !== acctId)]);
          setPlaylists((prev) => mergeSyncedPlaylists(prev, res.playlists));
          showToast(`Spotify connected · ${res.playlists.length} playlists synced`);
        } catch (err) {
          if (!cancelled) showToast((err as Error).message || 'Spotify sync failed');
        } finally {
          if (!cancelled) setSyncingAccounts(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showToast((err as Error)?.message || 'Spotify authorization failed');
        }
      });

    // Silent auto-sync for existing autoSync accounts stale > 10m
    const stale = connectedAccounts.filter(
      (a) => a.autoSync && (!a.lastSyncedAt || Date.now() - a.lastSyncedAt > 10 * 60_000),
    );
    if (stale.length > 0) {
      void Promise.all(
        stale.map(async (acct) => {
          try {
            if (acct.id.startsWith('private:')) {
              await handleSyncPrivateAccount(acct.platform as DesktopAuthProvider, true);
              return;
            }
            const res = await syncAccountPlaylists(acct);
            if (cancelled) return;
            setPlaylists((prev) => mergeSyncedPlaylists(prev, res.playlists));
            setConnectedAccounts((prev) =>
              prev.map((a) => (a.id === acct.id ? { ...a, lastSyncedAt: Date.now() } : a)),
            );
          } catch {
            // silent background auto-sync
          }
        }),
      );
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Standby screen idle timer (activates when paused/stopped for standbyTimeoutMin minutes)
  useEffect(() => {
    if (isPlaying && standbyActive) {
      setStandbyActive(false);
    }
  }, [isPlaying, standbyActive]);

  useEffect(() => {
    const recordActivity = (e?: Event) => {
      if (e && e.type === 'mousemove') {
        const me = e as MouseEvent;
        const prev = lastPointerPosRef.current;
        if (prev) {
          const dist = Math.hypot(me.clientX - prev.x, me.clientY - prev.y);
          if (dist < 14) return;
        }
        lastPointerPosRef.current = { x: me.clientX, y: me.clientY };
      }
      lastActivityRef.current = Date.now();
      setStandbyActive((was) => (was ? false : was));
    };

    window.addEventListener('mousemove', recordActivity, { passive: true });
    window.addEventListener('mousedown', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity);
    window.addEventListener('touchstart', recordActivity, { passive: true });
    window.addEventListener('wheel', recordActivity, { passive: true });

    const interval = window.setInterval(() => {
      if (!settings.standbyEnabled || isPlaying) return;
      if (settingsOpen || searchOpen || playlistsOpen || onboardingOpen || videoSwitcherOpen) return;
      const idleMs = Date.now() - lastActivityRef.current;
      const thresholdMs = Math.max(1, settings.standbyTimeoutMin) * 60_000;
      if (idleMs >= thresholdMs) {
        setStandbyActive(true);
      }
    }, 5000);

    return () => {
      window.removeEventListener('mousemove', recordActivity);
      window.removeEventListener('mousedown', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('touchstart', recordActivity);
      window.removeEventListener('wheel', recordActivity);
      window.clearInterval(interval);
    };
  }, [
    settings.standbyEnabled,
    settings.standbyTimeoutMin,
    isPlaying,
    settingsOpen,
    searchOpen,
    playlistsOpen,
    onboardingOpen,
    videoSwitcherOpen,
  ]);

  useEffect(() => {
    audioEngine.setVolume(settings.volume, settings.muted);
  }, [settings.volume, settings.muted]);

  // Apply persisted cross-platform UI zoom (Electron native webFrame zoom or CSS zoom on Web/Android)
  useEffect(() => {
    desktopBridge.setZoomFactor(settings.uiZoom ?? 1);
  }, [settings.uiZoom]);

  // Ctrl/Cmd + Mouse Wheel zoom
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.05 : -0.05;
      setSettings((prev) => {
        const nextZoom = Math.round(Math.max(0.75, Math.min(1.5, (prev.uiZoom ?? 1) + delta)) * 100) / 100;
        if (nextZoom === prev.uiZoom) return prev;
        showToast(`Zoom ${Math.round(nextZoom * 100)}%`);
        return { ...prev, uiZoom: nextZoom };
      });
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [showToast]);

  useEffect(() => {
    if (!isPlaying || usingDesktopYtAudio) return;
    const needFastTicks = settings.lyricsEnabled || lyricsFullscreen || settings.skin === 'lyric-stage';
    const intervalMs = needFastTicks ? 250 : 500;
    const thresholdSec = needFastTicks ? 0.2 : 0.45;
    const id = window.setInterval(() => {
      const nextTime =
        usingYtAudioFallback && ytStageRef.current
          ? ytStageRef.current.getCurrentTime()
          : audioEngine.getCurrentTime();
      currentTimeRef.current = nextTime;
      if (Math.abs(nextTime - lastUiTimeRef.current) >= thresholdSec || nextTime < lastUiTimeRef.current) {
        lastUiTimeRef.current = nextTime;
        setCurrentTime(nextTime);
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, usingYtAudioFallback, usingDesktopYtAudio, settings.lyricsEnabled, lyricsFullscreen, settings.skin]);

  const resolveAndPlayTrack = useCallback(
    (track: Track, options?: { autoPlay?: boolean; toastText?: string }) => {
      const autoPlay = options?.autoPlay ?? true;
      resolveAbortRef.current?.abort();
      const ctrl = new AbortController();
      resolveAbortRef.current = ctrl;

      audioEngine.stop();
      ytStageRef.current?.pause();
      if (isDesktop) {
        void desktopBridge.ytAudioStop();
        audioEngine.setExternalTelemetry(null);
        loadedDesktopYtIdRef.current = null;
      }
      setDesktopYtFailedId(null);
      setDirectAudioFailedId(null);
      setIsPlaying(false);
      showToast(options?.toastText ?? `Finding full video for "${track.title}"…`);

      void fetch(
        `/api/resolve-track?q=${encodeURIComponent(`${track.artist} ${track.title}`)}`,
        { signal: ctrl.signal },
      )
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            data: {
              track?: { youtubeVideoId?: string; coverUrl?: string; durationSec?: number };
            } | null,
          ) => {
            if (ctrl.signal.aborted) return;
            const ytId = data?.track?.youtubeVideoId;
            if (!ytId) {
              if (activeIdRef.current === track.id) {
                showToast(`Could not resolve playable stream for "${track.title}"`);
              }
              return;
            }
            const resolvedCover = track.coverUrl || data?.track?.coverUrl || '';
            setTracks((prev) =>
              prev.map((t) =>
                t.id === track.id
                  ? {
                      ...t,
                      youtubeVideoId: ytId,
                      audioUrl: undefined,
                      isPreview: false,
                      coverUrl: resolvedCover,
                      durationSec: data?.track?.durationSec || t.durationSec,
                    }
                  : t,
              ),
            );
            if (resolvedCover) {
              void extractAlbumColors(resolvedCover, `${track.artist}-${track.title}`).then((c) => {
                setTracks((prev) =>
                  prev.map((t) =>
                    t.id === track.id
                      ? {
                          ...t,
                          accentHex: c.accentHex,
                          secondaryHex: c.secondaryHex,
                          backdropGradient: c.backdropGradient,
                        }
                      : t,
                  ),
                );
              });
            }
            if (activeIdRef.current === track.id) {
              setYtAudioFallbackId(null);
              setDirectAudioFailedId(null);
              setDesktopYtFailedId(null);
              setVideoPinnedManual(false);
              const resolvedTrack: Track = {
                ...track,
                youtubeVideoId: ytId,
                audioUrl: undefined,
                isPreview: false,
                coverUrl: resolvedCover,
                durationSec: data?.track?.durationSec || track.durationSec,
              };
              startTrackPlayback(resolvedTrack, 0, autoPlay);
              setIsPlaying(autoPlay);
            }
          },
        )
        .catch((err) => {
          if (ctrl.signal.aborted || (err as DOMException)?.name === 'AbortError') return;
          if (activeIdRef.current === track.id) {
            showToast(`Offline — could not resolve "${track.title}"`);
          }
        });
    },
    [isDesktop, showToast, startTrackPlayback],
  );

  const selectAndPlay = useCallback(
    (id: string, autoPlay = true, trackList?: Track[], options?: { recordBackHistory?: boolean }) => {
      const sourceTracks = trackList ?? tracks;
      const nextTrack = sourceTracks.find((t) => t.id === id);
      if (!nextTrack) return;
      // Record completion/skip ratio and back-navigation history for the track we are leaving
      const leaving = activeTrackRef.current;
      if (leaving && leaving.id !== IDLE_TRACK.id && leaving.id !== id) {
        if (options?.recordBackHistory !== false) {
          playHistoryBackRef.current = pushBackHistory(playHistoryBackRef.current, leaving.id);
        }
        if (leaving.durationSec > 0 && currentTimeRef.current > 1) {
          const ratio = Math.max(0, Math.min(1, currentTimeRef.current / leaving.durationSec));
          setListeningHistory((prev) => recordTrackPlay(prev, leaving, ratio));
        }
      }
      resolveAbortRef.current?.abort();
      activeIdRef.current = id;
      setActiveId(id);
      setYtAudioFallbackId(null);
      setDirectAudioFailedId(null);
      setDesktopYtFailedId(null);
      const startSec = settings.startAt15s && nextTrack.durationSec > 45 ? 15 : 0;
      lastUiTimeRef.current = startSec;
      setCurrentTime(startSec);
      if (startTrackPlayback(nextTrack, startSec, autoPlay)) {
        setVideoPinnedManual(false);
        setIsPlaying(autoPlay);
      } else {
        // Imported playlist track (e.g. Spotify/M3U) without a resolved stream yet -> auto-resolve on demand
        resolveAndPlayTrack(nextTrack, { autoPlay });
      }
    },
    [tracks, settings.startAt15s, resolveAndPlayTrack, startTrackPlayback],
  );

  const pickNextIndex = useCallback((): number => {
    if (tracks.length <= 1) return 0;
    if (settings.shuffle) {
      if (sessionPlayedIdsRef.current.size >= tracks.length) {
        sessionPlayedIdsRef.current.clear();
        if (activeTrack.id !== IDLE_TRACK.id) {
          sessionPlayedIdsRef.current.add(activeTrack.id);
        }
      }
      return pickSmartNextIndex(tracks, activeIndex, {
        playedIds: sessionPlayedIdsRef.current,
        recentArtists: recentArtistsRef.current,
        history: listeningHistory,
      });
    }
    return (activeIndex + 1) % tracks.length;
  }, [tracks, settings.shuffle, activeIndex, activeTrack.id, listeningHistory]);

  // Manual Next always advances (even in repeatMode: 'one')
  const handleNext = useCallback(() => {
    if (tracks.length === 0) return;
    selectAndPlay(tracks[pickNextIndex()].id, true);
  }, [tracks, pickNextIndex, selectAndPlay]);

  const handlePrev = useCallback(() => {
    if (tracks.length === 0) return;
    const elapsed = usingDesktopYtAudio
      ? currentTimeRef.current
      : usingYtAudioFallback
        ? ytStageRef.current?.getCurrentTime() ?? currentTimeRef.current
        : audioEngine.getCurrentTime();
    if (elapsed > 4) {
      if (usingDesktopYtAudio) {
        void desktopBridge.ytAudioSeek(0);
      } else if (usingYtAudioFallback) {
        ytStageRef.current?.seek(0);
      } else {
        audioEngine.seek(0);
      }
      lastUiTimeRef.current = 0;
      setCurrentTime(0);
      return;
    }
    if (settings.shuffle) {
      const { prevId, nextStack } = popBackHistory(playHistoryBackRef.current, tracks, activeIdRef.current);
      playHistoryBackRef.current = nextStack;
      if (prevId) {
        selectAndPlay(prevId, true, undefined, { recordBackHistory: false });
        return;
      }
    }
    const prevIdx = (activeIndex - 1 + tracks.length) % tracks.length;
    selectAndPlay(tracks[prevIdx].id, true, undefined, { recordBackHistory: false });
  }, [tracks, activeIndex, settings.shuffle, selectAndPlay, usingYtAudioFallback, usingDesktopYtAudio]);

  const handleTrackEnded = useCallback(() => {
    if (activeTrack.id !== IDLE_TRACK.id) {
      setListeningHistory((prev) => recordTrackPlay(prev, activeTrack, 1));
    }
    if (settings.repeatMode === 'one') {
      if (usingDesktopYtAudio) {
        void desktopBridge.ytAudioSeek(0);
        void desktopBridge.ytAudioPlay();
        setCurrentTime(0);
        setIsPlaying(true);
      } else if (usingYtAudioFallback) {
        ytStageRef.current?.seek(0);
        ytStageRef.current?.play();
        setCurrentTime(0);
        setIsPlaying(true);
      } else {
        audioEngine.seek(0);
        setCurrentTime(0);
        void audioEngine.play().then((ok) => setIsPlaying(ok));
      }
      return;
    }
    if (settings.repeatMode === 'off' && (tracks.length <= 1 || (!settings.shuffle && activeIndex === tracks.length - 1))) {
      if (settings.smartShuffle) {
        void enqueueSmartPicks({ autoPlayFirst: true });
        return;
      }
      audioEngine.pause();
      ytStageRef.current?.pause();
      if (isDesktop) {
        void desktopBridge.ytAudioPause();
        audioEngine.setExternalTelemetry(null);
      }
      setIsPlaying(false);
      return;
    }
    if (tracks.length > 0) {
      selectAndPlay(tracks[pickNextIndex()].id, true);
    }
  }, [settings.repeatMode, settings.shuffle, settings.smartShuffle, activeIndex, tracks, pickNextIndex, selectAndPlay, usingYtAudioFallback, usingDesktopYtAudio, isDesktop, enqueueSmartPicks]);

  handleTrackEndedRef.current = handleTrackEnded;

  // Auto-end handler for AudioEngine
  useEffect(() => {
    audioEngine.setOnEnded(handleTrackEnded);
  }, [handleTrackEnded]);

  const handleTogglePlay = useCallback(() => {
    if (!hasTracks) {
      setSearchOpen(true);
      return;
    }
    if (usingDesktopYtAudio) {
      if (isPlaying) {
        void desktopBridge.ytAudioPause();
        audioEngine.setExternalTelemetry(null);
        setIsPlaying(false);
      } else {
        if (loadedDesktopYtIdRef.current !== activeTrack.youtubeVideoId && activeTrack.youtubeVideoId) {
          const startSec = currentTimeRef.current || (settings.startAt15s && activeTrack.durationSec > 45 ? 15 : 0);
          loadedDesktopYtIdRef.current = activeTrack.youtubeVideoId;
          if (startSec > 0 && currentTimeRef.current === 0) setCurrentTime(startSec);
          void desktopBridge.ytAudioLoad(activeTrack.youtubeVideoId, startSec, true);
        } else {
          void desktopBridge.ytAudioPlay();
        }
        setIsPlaying(true);
      }
      return;
    }
    if (usingYtAudioFallback) {
      if (isPlaying) {
        ytStageRef.current?.pause();
        setIsPlaying(false);
      } else {
        ytStageRef.current?.play();
        setIsPlaying(true);
      }
      return;
    }
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      const playable = toAudioPlayableTrack(activeTrack);
      if ((activeTrack.isPreview && !activeTrack.youtubeVideoId) || (!playable.audioUrl && !playable.synth)) {
        resolveAndPlayTrack(activeTrack, { autoPlay: true });
        return;
      }
      if (!audioEngine.hasLoadedTrack(activeTrack.id)) {
        audioEngine.loadTrack(playable, currentTimeRef.current, true);
        setIsPlaying(true);
        return;
      }
      setIsPlaying(true);
      void audioEngine.play().then((ok) => {
        if (!ok) setIsPlaying(false);
      });
    }
  }, [hasTracks, settings.startAt15s, isPlaying, usingYtAudioFallback, usingDesktopYtAudio, activeTrack, resolveAndPlayTrack]);

  const handleSeek = useCallback(
    (sec: number) => {
      if (usingDesktopYtAudio) {
        void desktopBridge.ytAudioSeek(sec);
      } else if (usingYtAudioFallback) {
        ytStageRef.current?.seek(sec);
      } else {
        audioEngine.seek(sec);
      }
      lastUiTimeRef.current = sec;
      setCurrentTime(sec);
    },
    [usingYtAudioFallback, usingDesktopYtAudio],
  );

  const updateSettings = useCallback((patch: Partial<PlayerSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectSkinIndex = useCallback(
    (idx: number) => {
      const safe = ((idx % SKIN_META.length) + SKIN_META.length) % SKIN_META.length;
      updateSettings({ skin: SKIN_META[safe].id });
    },
    [updateSettings],
  );

  const handleCycleTheme = useCallback(() => {
    const nextIdx = (currentThemeIndex + 1) % THEME_META.length;
    const next = THEME_META[nextIdx];
    updateSettings({ theme: next.id });
    showToast(`Theme: ${next.name}`);
  }, [currentThemeIndex, updateSettings, showToast]);

  const handleTogglePlatformLink = useCallback(
    (id: 'spotify' | 'youtube' | 'apple' | 'soundcloud' | 'amazon') => {
      setSettings((prev) => ({
        ...prev,
        linkedPlatforms: { ...prev.linkedPlatforms, [id]: !prev.linkedPlatforms[id] },
      }));
    },
    [],
  );

  const handleToggleLike = useCallback(() => {
    const nextVal = !activeTrack.liked;
    setLikes((prev) => ({ ...prev, [activeTrack.id]: nextVal }));
    setTracks((prev) => prev.map((t) => (t.id === activeTrack.id ? { ...t, liked: nextVal } : t)));
  }, [activeTrack]);

  const handleToggleRepeat = useCallback(() => {
    const order: PlayerSettings['repeatMode'][] = ['off', 'all', 'one'];
    const next = order[(order.indexOf(settings.repeatMode) + 1) % order.length];
    updateSettings({ repeatMode: next });
    showToast(`Repeat: ${next}`);
  }, [settings.repeatMode, updateSettings, showToast]);

  const handleShuffleQueue = useCallback(() => {
    setTracks((prev) => {
      const current = prev.find((t) => t.id === activeId);
      const rest = prev.filter((t) => t.id !== activeId);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      return current ? [current, ...rest] : rest;
    });
    showToast('Queue shuffled');
  }, [activeId, showToast]);

  const handlePlayNext = useCallback(
    (id: string) => {
      if (id === activeId) return;
      const found = tracks.find((t) => t.id === id);
      setTracks((prev) => {
        const item = prev.find((t) => t.id === id);
        if (!item) return prev;
        const without = prev.filter((t) => t.id !== id);
        const curIdx = without.findIndex((t) => t.id === activeId);
        without.splice(curIdx + 1, 0, item);
        return without;
      });
      if (found) showToast(`Playing next: ${found.title}`);
    },
    [activeId, tracks, showToast],
  );

  const handleAddToQueue = useCallback(
    (id: string) => {
      const found = tracks.find((t) => t.id === id);
      setTracks((prev) => {
        const item = prev.find((t) => t.id === id);
        if (!item) return prev;
        return [...prev.filter((t) => t.id !== id), item];
      });
      if (found) showToast(`Added to queue: ${found.title}`);
    },
    [tracks, showToast],
  );

  const handlePlayStreamingTrack = useCallback(
    (track: Track, mode: 'now' | 'next' | 'queue') => {
      setTracks((prev) => {
        const exists = prev.some((t) => t.id === track.id);
        const clean = exists ? prev.filter((t) => t.id !== track.id) : [...prev];
        if (mode === 'now') return [track, ...clean];
        if (mode === 'next') {
          const curIdx = clean.findIndex((t) => t.id === activeId);
          clean.splice(curIdx + 1, 0, track);
          return clean;
        }
        return [...clean, track];
      });

      void extractAlbumColors(track.coverUrl, `${track.artist}-${track.title}`).then((colors) => {
        setTracks((prev) =>
          prev.map((t) =>
            t.id === track.id
              ? {
                  ...t,
                  accentHex: colors.accentHex,
                  secondaryHex: colors.secondaryHex,
                  backdropGradient: colors.backdropGradient,
                }
              : t,
          ),
        );
      });

      if (mode === 'now') {
        resolveAbortRef.current?.abort();
        activeIdRef.current = track.id;
        setActiveId(track.id);
        setYtAudioFallbackId(null);
        setDirectAudioFailedId(null);
        setDesktopYtFailedId(null);
        setCurrentTime(0);
        if (startTrackPlayback(track, 0, true)) {
          setVideoPinnedManual(false);
          setIsPlaying(true);
        } else {
          resolveAndPlayTrack(track, { autoPlay: true });
        }
      } else if (mode === 'next') {
        showToast(`Playing next: ${track.title}`);
      } else {
        showToast(`Added to queue: ${track.title}`);
      }
    },
    [activeId, showToast, resolveAndPlayTrack, startTrackPlayback],
  );

  const handleOpenArtist = useCallback((target: ArtistProfileTarget) => {
    setSearchOpen(false);
    setArtistProfileTarget(target);
  }, []);

  const handlePlayTrackList = useCallback(
    (list: Track[], options?: { shuffle?: boolean; label?: string }) => {
      if (list.length === 0) return;
      const ordered = options?.shuffle
        ? [...list].sort(() => Math.random() - 0.5)
        : [...list];
      smartAbortRef.current?.abort();
      smartAbortRef.current = null;
      smartFetchInFlightRef.current = false;
      setSmartLoading(false);
      resolveAbortRef.current?.abort();

      const hydrated = ordered.map((t) => ({
        ...t,
        liked: likes[t.id] ?? t.liked ?? false,
      }));
      const first = hydrated[0];
      setTracks(hydrated);
      activeIdRef.current = first.id;
      setActiveId(first.id);
      setYtAudioFallbackId(null);
      setDirectAudioFailedId(null);
      setDesktopYtFailedId(null);
      setCurrentTime(0);
      setArtistProfileTarget(null);
      if (startTrackPlayback(first, 0, true)) {
        setVideoPinnedManual(false);
        setIsPlaying(true);
      } else {
        resolveAndPlayTrack(first, { autoPlay: true });
      }
      if (options?.label) {
        showToast(`Playing ${options.label} (${hydrated.length} tracks)`);
      }
    },
    [likes, resolveAndPlayTrack, showToast, startTrackPlayback],
  );

  const handleQueueTrackList = useCallback(
    (list: Track[], label?: string) => {
      if (list.length === 0) return;
      setTracks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const fresh = list
          .filter((t) => !existingIds.has(t.id))
          .map((t) => ({ ...t, liked: likes[t.id] ?? t.liked ?? false }));
        return [...prev, ...fresh];
      });
      showToast(label ? `Queued ${label} (${list.length} tracks)` : `Added ${list.length} tracks to queue`);
    },
    [likes, showToast],
  );

  const handleImportYouTubeUrl = useCallback(
    (videoId: string) => {
      const thumb = `/api/thumb?url=${encodeURIComponent(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`)}`;
      const newTrack: Track = {
        id: `yt-${videoId}`,
        title: `YouTube Track (${videoId})`,
        artist: 'YouTube Music',
        album: 'YouTube Live Video',
        year: new Date().getFullYear(),
        durationSec: 210,
        coverUrl: thumb,
        accentHex: '#38bdf8',
        secondaryHex: '#f59e0b',
        backdropGradient: ['#101828', '#15121e', '#08090d'],
        source: 'youtube',
        youtubeVideoId: videoId,
        externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
        lyrics: [],
        liked: false,
      };
      handlePlayStreamingTrack(newTrack, 'now');
      showToast('Playing full YouTube video');
    },
    [handlePlayStreamingTrack, showToast],
  );

  const handleImportAudioUrl = useCallback(
    (url: string) => {
      const cleanName = decodeURIComponent(url.split('/').pop()?.split('?')[0] ?? 'Stream Track');
      const { artist, title } = parseFilename(cleanName);
      const art = makeLocalCover(title, tracks.length + 1);
      const id = `url-${Date.now()}`;
      const newTrack: Track = {
        id,
        title,
        artist,
        album: 'Direct Stream',
        year: new Date().getFullYear(),
        durationSec: 180,
        coverUrl: art.coverUrl,
        accentHex: art.accentHex,
        secondaryHex: art.secondaryHex,
        backdropGradient: art.backdropGradient,
        source: 'local',
        audioUrl: url,
        lyrics: [],
        liked: false,
      };
      setTracks((prev) => [newTrack, ...prev]);
      resolveAbortRef.current?.abort();
      activeIdRef.current = id;
      setActiveId(id);
      setYtAudioFallbackId(null);
      setDirectAudioFailedId(null);
      setDesktopYtFailedId(null);
      setCurrentTime(0);
      if (startTrackPlayback(newTrack, 0, true)) {
        setVideoPinnedManual(false);
        setIsPlaying(true);
      }
      showToast(`Streaming: ${title}`);
    },
    [tracks.length, showToast, startTrackPlayback],
  );

  const handleUploadLocalVideo = useCallback(
    (file: File) => {
      if (localVideoUrlRef.current) URL.revokeObjectURL(localVideoUrlRef.current);
      const url = URL.createObjectURL(file);
      localVideoUrlRef.current = url;
      const item: VideoWallpaperItem = {
        id: `local-vid-${Date.now()}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        artist: 'Local Video',
        videoUrl: url,
        source: 'local',
      };
      setActiveVideo(item);
      setVideoPinnedManual(true);
      updateSettings({ videoEnabled: true, alwaysUseFallbackScene: false });
      showToast(`Video wallpaper: ${item.title}`);
    },
    [updateSettings, showToast],
  );

  const handleImportFiles = useCallback(
    (fileList: FileList | File[]) => {
      const all = Array.from(fileList);
      const videoFile = all.find((f) => f.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(f.name));
      if (videoFile) {
        handleUploadLocalVideo(videoFile);
      }

      const files = all.filter(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a)$/i.test(f.name),
      );
      if (files.length === 0) {
        if (!videoFile) showToast('Unsupported file — drop MP3, WAV, FLAC, OGG, M4A, or MP4/WebM');
        return;
      }

      const added: Track[] = files.map((file, i) => {
        const url = URL.createObjectURL(file);
        objectUrlsRef.current.push(url);
        const { artist, title } = parseFilename(file.name);
        const art = makeLocalCover(title, tracks.length + i);
        const id = `local-${Date.now()}-${i}`;

        const probe = new Audio(url);
        const cleanupProbe = () => {
          probe.removeAttribute('src');
          probe.load();
        };
        probe.addEventListener(
          'loadedmetadata',
          () => {
            if (Number.isFinite(probe.duration) && probe.duration > 0) {
              setTracks((prev) =>
                prev.map((t) => (t.id === id ? { ...t, durationSec: Math.round(probe.duration) } : t)),
              );
            }
            cleanupProbe();
          },
          { once: true },
        );
        probe.addEventListener('error', cleanupProbe, { once: true });

        return {
          id,
          title,
          artist,
          album: 'Local Library',
          year: new Date().getFullYear(),
          durationSec: 180,
          coverUrl: art.coverUrl,
          accentHex: art.accentHex,
          secondaryHex: art.secondaryHex,
          backdropGradient: art.backdropGradient,
          source: 'local',
          audioUrl: url,
          lyrics: [],
          liked: false,
        };
      });

      setTracks((prev) => [...added, ...prev]);
      const first = added[0];
      resolveAbortRef.current?.abort();
      activeIdRef.current = first.id;
      setActiveId(first.id);
      setYtAudioFallbackId(null);
      setDirectAudioFailedId(null);
      setDesktopYtFailedId(null);
      setCurrentTime(0);
      if (startTrackPlayback(first, 0, true)) {
        setVideoPinnedManual(false);
        setIsPlaying(true);
      }
      showToast(`Added ${added.length} local track${added.length > 1 ? 's' : ''}`);
    },
    [tracks.length, handleUploadLocalVideo, showToast, startTrackPlayback],
  );

  const handleSearchArtistVideos = useCallback(
    async (query: string) => {
      setVideosLoading(true);
      try {
        const list = await searchMusicVideos(query);
        setMatchedVideos(list);
        if (list.length > 0) {
          setActiveVideo(list[0]);
          setVideoPinnedManual(true);
          updateSettings({ videoEnabled: true, alwaysUseFallbackScene: false });
        } else {
          showToast(`No music videos found for "${query}"`);
        }
      } catch {
        showToast('Video search unavailable offline');
      } finally {
        setVideosLoading(false);
      }
    },
    [updateSettings, showToast],
  );

  const handleToggleSaveVideo = useCallback(
    (video: VideoWallpaperItem) => {
      setSavedVideos((prev) => {
        const exists = prev.some((v) => v.id === video.id);
        showToast(exists ? `Removed "${video.title}" from saved videos` : `Saved "${video.title}" to video history`);
        return exists ? prev.filter((v) => v.id !== video.id) : [{ ...video, source: 'saved' }, ...prev];
      });
    },
    [showToast],
  );

  const handleAddBuiltinSticker = useCallback(
    (label: string, imageUrl: string) => {
      setStickers((prev) => [
        ...prev,
        {
          id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          label,
          imageUrl,
          xPct: 76 + (prev.length % 3) * 4,
          yPct: 24 + (prev.length % 4) * 8,
          size: 92,
          rotation: -6 + (prev.length % 4) * 5,
        },
      ]);
      updateSettings({ stickersEnabled: true });
      showToast(`Placed "${label}" sticker — drag to position`);
    },
    [updateSettings, showToast],
  );

  const handleUploadStickerPhoto = useCallback(
    async (file: File) => {
      try {
        const dataUrl = await createPhotoCutoutSticker(file);
        handleAddBuiltinSticker(file.name.replace(/\.[^.]+$/, ''), dataUrl);
      } catch {
        showToast('Could not process that image as a sticker');
      }
    },
    [handleAddBuiltinSticker, showToast],
  );

  const handleChangeEqBand = useCallback(
    (index: number, db: number) => {
      const next = [...settings.eqBands];
      next[index] = db;
      audioEngine.setEqBands(next);
      if (settings.eqBypass) {
        audioEngine.setEqBypass(false);
        updateSettings({ eqBands: next, eqBypass: false });
      } else {
        updateSettings({ eqBands: next });
      }
    },
    [settings.eqBands, settings.eqBypass, updateSettings],
  );

  const handleToggleEqBypass = useCallback(() => {
    const next = !settings.eqBypass;
    audioEngine.setEqBypass(next);
    updateSettings({ eqBypass: next });
  }, [settings.eqBypass, updateSettings]);

  const handleChangeEqPreamp = useCallback(
    (db: number) => {
      audioEngine.setPreamp(db);
      updateSettings({ eqPreamp: db });
    },
    [updateSettings],
  );

  const handleSelectFxPreset = useCallback(
    (preset: FxPreset) => {
      audioEngine.setEqBypass(false);
      const res = audioEngine.applyFxPreset(preset, true);
      updateSettings({
        fxPreset: preset,
        eqBands: res.eq,
        eqBypass: false,
        fxSpeed: res.speed,
        fxReverb: res.reverb,
        fxEcho: res.echo,
        fx8D: res.stereo8D,
      });
    },
    [updateSettings],
  );

  const handleChangeFineFx = useCallback(
    (patch: { fxSpeed?: number; fxReverb?: number; fxEcho?: number; fx8D?: boolean }) => {
      audioEngine.setFineFx({
        speed: patch.fxSpeed,
        reverb: patch.fxReverb,
        echo: patch.fxEcho,
        stereo8D: patch.fx8D,
      });
      updateSettings(patch);
    },
    [updateSettings],
  );

  const handleLoadedExternalLyrics = useCallback((trackId: string, lines: LyricLine[]) => {
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, lyrics: lines } : t)));
  }, []);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: activeTrack.title,
      artist: activeTrack.artist,
      album: activeTrack.album,
    });
    navigator.mediaSession.setActionHandler('play', () => {
      if (usingDesktopYtAudio) {
        if (loadedDesktopYtIdRef.current !== activeTrack.youtubeVideoId && activeTrack.youtubeVideoId) {
          const startSec = currentTimeRef.current || (settings.startAt15s && activeTrack.durationSec > 45 ? 15 : 0);
          loadedDesktopYtIdRef.current = activeTrack.youtubeVideoId;
          void desktopBridge.ytAudioLoad(activeTrack.youtubeVideoId, startSec, true);
        } else {
          void desktopBridge.ytAudioPlay();
        }
        setIsPlaying(true);
      } else if (usingYtAudioFallback) {
        ytStageRef.current?.play();
        setIsPlaying(true);
      } else {
        void audioEngine.play().then((ok) => setIsPlaying(ok));
      }
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      if (usingDesktopYtAudio) {
        void desktopBridge.ytAudioPause();
        audioEngine.setExternalTelemetry(null);
      } else if (usingYtAudioFallback) {
        ytStageRef.current?.pause();
      } else {
        audioEngine.pause();
      }
      setIsPlaying(false);
    });
    navigator.mediaSession.setActionHandler('previoustrack', handlePrev);
    navigator.mediaSession.setActionHandler('nexttrack', handleNext);
  }, [activeTrack, usingDesktopYtAudio, usingYtAudioFallback, settings.startAt15s, handlePrev, handleNext]);

  // Global hardware media keys from Electron
  useEffect(() => {
    if (isRemoteMode) return;
    return desktopBridge.onMediaKey((key) => {
      if (key === 'play-pause') handleTogglePlay();
      else if (key === 'next') handleNext();
      else if (key === 'prev') handlePrev();
      else if (key === 'stop') {
        audioEngine.stop();
        ytStageRef.current?.pause();
        if (isDesktop) {
          loadedDesktopYtIdRef.current = null;
          void desktopBridge.ytAudioStop();
        }
        audioEngine.setExternalTelemetry(null);
        setIsPlaying(false);
      }
    });
  }, [isRemoteMode, isDesktop, handleTogglePlay, handleNext, handlePrev]);

  const handlePlayPlaylist = useCallback(
    (playlist: UserPlaylist, startTrackId?: string) => {
      if (playlist.tracks.length === 0) return;
      const linkedTracks: Track[] = playlist.tracks.map((t) => ({ ...t, addedBy: 'playlist' }));
      setTracks(linkedTracks);
      const target = linkedTracks.find((t) => t.id === startTrackId) ?? linkedTracks[0];
      resolveAbortRef.current?.abort();
      activeIdRef.current = target.id;
      setActiveId(target.id);
      setYtAudioFallbackId(null);
      setDesktopYtFailedId(null);
      setCurrentTime(0);
      if (startTrackPlayback(target, 0, true)) {
        setVideoPinnedManual(false);
        setIsPlaying(true);
      } else {
        resolveAndPlayTrack(target, {
          autoPlay: true,
          toastText: `Loading "${target.title}" from ${playlist.name}…`,
        });
      }
      if (target.coverUrl) {
        void extractAlbumColors(target.coverUrl, `${target.artist}-${target.title}`).then((c) => {
          setTracks((prev) =>
            prev.map((t) =>
              t.id === target.id
                ? { ...t, accentHex: c.accentHex, secondaryHex: c.secondaryHex, backdropGradient: c.backdropGradient }
                : t,
            ),
          );
        });
      }
      if (target.youtubeVideoId || target.audioUrl || target.synth) {
        showToast(`Playing "${playlist.name}" (${playlist.tracks.length} tracks)`);
      }
    },
    [showToast, resolveAndPlayTrack, startTrackPlayback],
  );

  // Keyboard shortcuts: Standby consumes waking key, Escape closes single topmost layer, Space works with Settings open
  useEffect(() => {
    const blockingModalOpen =
      searchOpen ||
      Boolean(artistProfileTarget) ||
      videoSwitcherOpen ||
      queueDrawerOpen ||
      eqOpen ||
      playlistsOpen ||
      gridPickerOpen ||
      shortcutsOpen ||
      onboardingOpen;

    const onKeyDown = (e: KeyboardEvent) => {
      if (standbyActive) {
        e.preventDefault();
        lastActivityRef.current = Date.now();
        setStandbyActive(false);
        return;
      }

      if (e.key === 'Escape') {
        if (sourceMenuOpen) {
          setSourceMenuOpen(false);
        } else if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (artistProfileTarget) {
          setArtistProfileTarget(null);
        } else if (searchOpen) {
          setSearchOpen(false);
        } else if (videoSwitcherOpen) {
          setVideoSwitcherOpen(false);
        } else if (playlistsOpen) {
          setPlaylistsOpen(false);
        } else if (queueDrawerOpen) {
          setQueueDrawerOpen(false);
        } else if (gridPickerOpen) {
          setGridPickerOpen(false);
        } else if (eqOpen) {
          setEqOpen(false);
        } else if (onboardingOpen) {
          completeOnboarding();
        } else if (settingsOpen) {
          setSettingsOpen(false);
          setSettingsFocus(null);
        } else if (lyricsFullscreen) {
          setLyricsFullscreen(false);
        } else if (settings.lyricsEnabled) {
          updateSettings({ lyricsEnabled: false });
        } else if (settings.clearDesk) {
          updateSettings({ clearDesk: false });
        }
        return;
      }

      if (e.key === 'F11') {
        e.preventDefault();
        void desktopBridge.toggleFullscreen().then(setIsFullscreen);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
          e.preventDefault();
          const nextZoom = Math.round(Math.min(1.5, (settings.uiZoom ?? 1) + 0.05) * 100) / 100;
          updateSettings({ uiZoom: nextZoom });
          showToast(`Zoom ${Math.round(nextZoom * 100)}%`);
          return;
        }
        if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          const nextZoom = Math.round(Math.max(0.75, (settings.uiZoom ?? 1) - 0.05) * 100) / 100;
          updateSettings({ uiZoom: nextZoom });
          showToast(`Zoom ${Math.round(nextZoom * 100)}%`);
          return;
        }
        if (e.key === '0' || e.code === 'Numpad0') {
          e.preventDefault();
          updateSettings({ uiZoom: 1 });
          showToast('Zoom 100%');
          return;
        }
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (blockingModalOpen) return;

      if (e.key === ' ') {
        if (target && (target.tagName === 'BUTTON' || target.getAttribute('role') === 'button')) {
          return;
        }
        e.preventDefault();
        handleTogglePlay();
        return;
      }

      if (settingsOpen) return;

      const lower = e.key.toLowerCase();
      if (e.key === 'ArrowRight') {
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        handlePrev();
      } else if (e.key === ']') {
        handleSelectSkinIndex(currentSkinIndex + 1);
      } else if (e.key === '[') {
        handleSelectSkinIndex(currentSkinIndex - 1);
      } else if (lower === 't') {
        e.preventDefault();
        handleCycleTheme();
      } else if (lower === 'v') {
        e.preventDefault();
        setVideoSwitcherOpen((v) => !v);
      } else if (lower === 'p') {
        e.preventDefault();
        setPlaylistsOpen((v) => !v);
      } else if (lower === 'g') {
        e.preventDefault();
        setGridPickerOpen((v) => !v);
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (lower === 'l') {
        e.preventDefault();
        if (settings.skin === 'lyric-stage') {
          setLyricsFullscreen((v) => !v);
        } else {
          setLyricsFullscreen(false);
          updateSettings({ lyricsEnabled: !settings.lyricsEnabled });
        }
      } else if (lower === 'd') {
        e.preventDefault();
        updateSettings({ clearDesk: !settings.clearDesk });
      } else if (lower === 'm') {
        e.preventDefault();
        updateSettings({ muted: !settings.muted });
      } else if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    standbyActive,
    sourceMenuOpen,
    searchOpen,
    artistProfileTarget,
    settingsOpen,
    videoSwitcherOpen,
    queueDrawerOpen,
    eqOpen,
    playlistsOpen,
    gridPickerOpen,
    shortcutsOpen,
    onboardingOpen,
    lyricsFullscreen,
    handleTogglePlay,
    handleNext,
    handlePrev,
    handleSelectSkinIndex,
    handleCycleTheme,
    currentSkinIndex,
    settings.skin,
    settings.lyricsEnabled,
    settings.clearDesk,
    settings.muted,
    settings.uiZoom,
    updateSettings,
    showToast,
  ]);

  const activeOffsetMs = lyricOffsets[activeTrack.id] ?? 0;
  const activeLyricIdx = getActiveLyricIndex(activeTrack.lyrics, currentTime, activeOffsetMs);
  const activeLyricText = activeLyricIdx >= 0 ? activeTrack.lyrics[activeLyricIdx]?.text ?? null : null;

  // Beat-reactive energy provider: real Web Audio FFT on ALL tracks (including YouTube direct audio stream!)
  const getMetrics = useCallback(() => {
    if (usingYtAudioFallback) {
      if (!isPlaying) return { bass: 0, mid: 0, treble: 0, energy: 0, peak: false };
      const now = performance.now() / 1000;
      const beatCycle = (now * 2.15) % 1;
      const kick = Math.pow(Math.max(0, 1 - beatCycle * 3.2), 2.1);
      const mid = 0.25 + 0.22 * Math.sin(now * 3.4) * Math.sin(now * 1.7);
      const treble = 0.18 + 0.18 * Math.abs(Math.sin(now * 6.8));
      const bass = 0.22 + kick * 0.62;
      return {
        bass,
        mid: Math.max(0, mid),
        treble,
        energy: bass * 0.55 + Math.max(0, mid) * 0.3 + treble * 0.15,
        peak: beatCycle < 0.08,
      };
    }
    return audioEngine.getMetrics();
  }, [usingYtAudioFallback, isPlaying]);

  // Direct HTML5 <video> stream (local files, iTunes previews, and YouTube /api/video-stream on both Desktop & Web).
  // Uses zero extra Chromium processes and unlocks live pixel-sampled Ambilight + all 5 Video Motion FX.
  // If direct stream ever fails, ytWallpaperVideoId automatically falls back to <ElectronYouTubeWallpaper> (Desktop) or YouTubeStage (Web).
  const directBackdropVideo: VideoWallpaperItem | null = useMemo(() => {
    if (!settings.videoEnabled || settings.alwaysUseFallbackScene || !activeVideo) return null;
    if (failedVideoIds[activeVideo.id]) return null;
    if (activeVideo.videoUrl) return activeVideo;
    if (activeVideo.youtubeVideoId) {
      return {
        ...activeVideo,
        videoUrl: `/api/video-stream?v=${encodeURIComponent(activeVideo.youtubeVideoId)}`,
      };
    }
    return null;
  }, [settings.videoEnabled, settings.alwaysUseFallbackScene, activeVideo, failedVideoIds]);

  const isStaticVideoHint = useMemo(() => {
    const albumOrTitle = `${activeTrack.album} ${activeTrack.title} ${activeVideo?.title ?? ''}`.toLowerCase();
    return /\b(topic|official audio|audio only|provided to youtube|auto-generated)\b/i.test(albumOrTitle);
  }, [activeTrack.album, activeTrack.title, activeVideo?.title]);

  const handleBackdropVideoFailed = useCallback(() => {
    if (!activeVideo) return;
    const failedId = activeVideo.id;
    setFailedVideoIds((prev) => (prev[failedId] ? prev : { ...prev, [failedId]: true }));
    // If this is a YouTube video and its muted embed wallpaper hasn't failed, keep it active so YouTubeStage (muted) takes over seamlessly
    if (activeVideo.youtubeVideoId && !failedYtWallpaperIdsRef.current[failedId]) {
      return;
    }
    // If the user manually pinned this video, don't silently hijack their selection onto another clip
    if (videoPinnedManual) {
      showToast('This video stream is blocked in browser — try Desktop app or pick another video');
      return;
    }
    const nextCandidate = matchedVideos.find(
      (v) =>
        v.id !== failedId &&
        !(failedVideoIdsRef.current[v.id] && (!v.youtubeVideoId || failedYtWallpaperIdsRef.current[v.id])),
    );
    if (nextCandidate) {
      setActiveVideo(nextCandidate);
    } else {
      setActiveVideo(null);
    }
  }, [activeVideo, matchedVideos, videoPinnedManual, showToast]);

  // Engage muted YouTube wallpaper fallback only when direct /api/video-stream fails (and not paused/hidden)
  const ytWallpaperVideoId = useMemo(() => {
    if (usingYtAudioFallback || windowHidden) return null;
    if (settings.videoPauseOnAudioPause && !isPlaying) return null;
    if (!settings.videoEnabled || settings.alwaysUseFallbackScene || !activeVideo?.youtubeVideoId) {
      return null;
    }
    if (!failedVideoIds[activeVideo.id]) return null;
    if (failedYtWallpaperIds[activeVideo.id]) return null;
    return activeVideo.youtubeVideoId;
  }, [
    usingYtAudioFallback,
    windowHidden,
    settings.videoPauseOnAudioPause,
    isPlaying,
    settings.videoEnabled,
    settings.alwaysUseFallbackScene,
    activeVideo,
    failedVideoIds,
    failedYtWallpaperIds,
  ]);

  const activeYouTubeId = usingYtAudioFallback ? ytAudioFallbackId : ytWallpaperVideoId;
  const ytStageMode: 'track' | 'wallpaper' = usingYtAudioFallback ? 'track' : 'wallpaper';
  // In Electron Desktop, official YouTube clips can fall back to muted <webview>; Tauri/WebView2 uses direct stream / YouTubeStage
  const useElectronYtWallpaper = Boolean(desktopBridge.hasYtAudioEngine && !usingYtAudioFallback && ytWallpaperVideoId);
  const ytVideoVisible =
    Boolean(activeYouTubeId) &&
    settings.videoEnabled &&
    !settings.alwaysUseFallbackScene &&
    (!settings.videoPauseOnAudioPause || isPlaying);

  // Load YouTube storyboard color timeline only when using YT fallback stage
  useEffect(() => {
    if (!settings.edgeSyncToVideo || !settings.videoEnabled || !activeYouTubeId) {
      ytVideoTimelineRef.current = { videoId: '', data: null };
      return;
    }
    let cancelled = false;
    ytVideoTimelineRef.current = { videoId: activeYouTubeId, data: null };
    void loadYouTubeVideoTimeline(activeYouTubeId).then((data) => {
      if (!cancelled) {
        ytVideoTimelineRef.current = { videoId: activeYouTubeId, data };
      }
    });
    return () => {
      cancelled = true;
    };
  }, [settings.edgeSyncToVideo, settings.videoEnabled, activeYouTubeId]);

  const handleVideoElement = useCallback((el: HTMLVideoElement | null) => {
    liveVideoElRef.current = el;
    liveVideoCanvasRef.current = null;
    liveVideoSampleRef.current = { ts: 0, palette: null };
  }, []);

  const getVideoPalette = useCallback(() => {
    if (!settings.edgeSyncToVideo || !settings.videoEnabled || settings.alwaysUseFallbackScene) return null;

    // 1. Direct HTML5 <video> element (local MP4/WebM or /api/video-stream): sample live video pixels at ~3.5 Hz (smoothly blended by EdgeLightCanvas)
    const videoEl = liveVideoElRef.current;
    if (videoEl && !activeYouTubeId && !videoEl.paused && videoEl.crossOrigin === 'anonymous') {
      const now = performance.now();
      if (now - liveVideoSampleRef.current.ts > 280) {
        if (!liveVideoCanvasRef.current && typeof document !== 'undefined') {
          liveVideoCanvasRef.current = document.createElement('canvas');
        }
        liveVideoSampleRef.current = {
          ts: now,
          palette: sampleLiveVideoElement(videoEl, liveVideoCanvasRef.current),
        };
      }
      if (liveVideoSampleRef.current.palette) return liveVideoSampleRef.current.palette;
    }

    // 2. YouTube fallback stage: interpolate pre-sampled storyboard frames
    if (activeYouTubeId && ytVideoTimelineRef.current.videoId === activeYouTubeId && ytVideoTimelineRef.current.data) {
      const tSec = ytStageRef.current?.getCurrentTime() ?? currentTimeRef.current;
      return interpolateVideoPalette(
        ytVideoTimelineRef.current.data,
        tSec,
        activeTrack.durationSec || 180,
      );
    }

    return null;
  }, [settings.edgeSyncToVideo, settings.videoEnabled, settings.alwaysUseFallbackScene, activeYouTubeId, activeTrack.durationSec]);

  const handleUpdateDesktopSettings = useCallback(
    (patch: Partial<DesktopWindowSettings>) => {
      setDesktopSettings((prev) => ({ ...prev, ...patch }));
      void desktopBridge.updateSettings(patch).then((updated) => {
        setDesktopSettings(updated);
      });
    },
    [],
  );

  const handleToggleFullscreen = useCallback(() => {
    void desktopBridge.toggleFullscreen().then((fs) => setIsFullscreen(fs));
  }, []);

  // LAN Remote: Host info, state push & remote command execution (PC Host mode)
  const refreshLanInfo = useCallback(() => {
    void fetchLanInfo()
      .then((info) => {
        setLanInfo(info);
        setConnectedRemotesCount(info.connectedRemotes);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (isRemoteMode) return;
    refreshLanInfo();
  }, [isRemoteMode, refreshLanInfo]);

  const remoteCommandHandlersRef = useRef({
    isPlaying,
    handleTogglePlay,
    handleNext,
    handlePrev,
    handleSeek,
    selectAndPlay,
    handlePlayStreamingTrack,
    handlePlayNext,
    handleAddToQueue,
    handleRemoveTrackFromQueue: (_id: string) => {},
    handleClearQueue: () => {},
    handleShuffleQueue,
    handleToggleLike,
    handleToggleRepeat,
    handleToggleSmartShuffle: () => {},
    enqueueSmartPicks,
    updateSettings,
    handleChangeEqBand,
    handleSelectFxPreset,
    handleChangeFineFx,
    handlePlayPlaylist,
    handleImportAudioUrl,
    handleImportYouTubeUrl,
    playlists,
    settings,
  });

  useEffect(() => {
    if (isRemoteMode) return;
    return subscribeHostCommands({
      onMeta: (meta) => setConnectedRemotesCount(meta.connectedRemotes),
      onCommand: (cmd: LanCommand) => {
        const h = remoteCommandHandlersRef.current;
        const p = (cmd.payload ?? {}) as Record<string, unknown>;
        switch (cmd.type) {
          case 'togglePlay':
            h.handleTogglePlay();
            break;
          case 'play':
            if (!h.isPlaying) h.handleTogglePlay();
            break;
          case 'pause':
            if (h.isPlaying) h.handleTogglePlay();
            break;
          case 'next':
            h.handleNext();
            break;
          case 'prev':
            h.handlePrev();
            break;
          case 'seek':
            if (typeof p.time === 'number') h.handleSeek(p.time);
            break;
          case 'selectTrack':
            if (typeof p.id === 'string') h.selectAndPlay(p.id, true);
            break;
          case 'playStreamingTrack':
            if (p.track && typeof p.track === 'object') {
              const mode = p.mode === 'next' || p.mode === 'queue' ? p.mode : 'now';
              h.handlePlayStreamingTrack(p.track as Track, mode);
            }
            break;
          case 'playNext':
            if (typeof p.id === 'string') h.handlePlayNext(p.id);
            break;
          case 'addToQueue':
            if (typeof p.id === 'string') h.handleAddToQueue(p.id);
            break;
          case 'removeTrack':
            if (typeof p.id === 'string') h.handleRemoveTrackFromQueue(p.id);
            break;
          case 'clearQueue':
            h.handleClearQueue();
            break;
          case 'shuffleQueue':
            h.handleShuffleQueue();
            break;
          case 'toggleLike':
            h.handleToggleLike();
            break;
          case 'toggleRepeat':
            h.handleToggleRepeat();
            break;
          case 'toggleShuffle':
            h.updateSettings({ shuffle: !h.settings.shuffle });
            break;
          case 'toggleSmartShuffle':
            h.handleToggleSmartShuffle();
            break;
          case 'refreshSmartQueue':
            void h.enqueueSmartPicks({ force: true, replaceSmartTail: true });
            break;
          case 'setVolume':
            if (typeof p.volume === 'number') {
              const vol = Math.max(0, Math.min(1, p.volume));
              h.updateSettings({ volume: vol, muted: vol === 0 });
            }
            break;
          case 'toggleMute':
            h.updateSettings({ muted: !h.settings.muted });
            break;
          case 'updateSettings':
            if (p && typeof p === 'object') {
              h.updateSettings(p as Partial<PlayerSettings>);
            }
            break;
          case 'setEqBand':
            if (typeof p.index === 'number' && typeof p.db === 'number') {
              h.handleChangeEqBand(p.index, p.db);
            }
            break;
          case 'selectFxPreset':
            if (typeof p.preset === 'string') {
              h.handleSelectFxPreset(p.preset as FxPreset);
            }
            break;
          case 'setFineFx':
            h.handleChangeFineFx(p as { fxSpeed?: number; fxReverb?: number; fxEcho?: number; fx8D?: boolean });
            break;
          case 'playPlaylist': {
            const pl = h.playlists.find((x) => x.id === p.playlistId);
            if (pl) h.handlePlayPlaylist(pl, typeof p.trackId === 'string' ? p.trackId : undefined);
            break;
          }
          case 'enterStandby':
            audioEngine.pause();
            ytStageRef.current?.pause();
            if (desktopBridge.isElectron) void desktopBridge.ytAudioPause();
            audioEngine.setExternalTelemetry(null);
            setIsPlaying(false);
            setStandbyActive(true);
            break;
          case 'wakeStandby':
            setStandbyActive(false);
            break;
          case 'importAudioUrl':
            if (typeof p.url === 'string') h.handleImportAudioUrl(p.url);
            break;
          case 'importYouTubeUrl':
            if (typeof p.videoId === 'string') h.handleImportYouTubeUrl(p.videoId);
            break;
        }
      },
    });
  }, [isRemoteMode]);

  // Push compact host snapshot to connected Android/LAN remotes
  const lastRemotePushRef = useRef(0);
  useEffect(() => {
    if (isRemoteMode) return;
    const now = Date.now();
    const minGap = connectedRemotesCount > 0 ? 450 : 2500;
    const pushNow = () => {
      lastRemotePushRef.current = Date.now();
      const lightTracks = tracks.slice(0, 60).map((t) => ({ ...t, lyrics: [] }));
      const lightPlaylists = playlists.slice(0, 20).map((pl) => ({
        ...pl,
        tracks: pl.tracks.slice(0, 40).map((t) => ({ ...t, lyrics: [] })),
      }));
      void pushHostState({
        updatedAt: Date.now(),
        hostName: lanInfo?.hostname || 'Cadence PC',
        isPlaying,
        currentTime,
        tracks: lightTracks,
        activeId,
        smartLoading,
        standbyActive,
        activeLyric: activeLyricText || '',
        playlists: lightPlaylists,
        settings: {
          skin: settings.skin,
          theme: settings.theme,
          volume: settings.volume,
          muted: settings.muted,
          repeatMode: settings.repeatMode,
          shuffle: settings.shuffle,
          smartShuffle: settings.smartShuffle,
          lyricsEnabled: settings.lyricsEnabled,
          videoEnabled: settings.videoEnabled,
          fallbackScene: settings.fallbackScene,
          alwaysUseFallbackScene: settings.alwaysUseFallbackScene,
          fxPreset: settings.fxPreset,
          eqBypass: settings.eqBypass,
        },
      });
    };

    if (now - lastRemotePushRef.current >= minGap) {
      pushNow();
      return;
    }
    const timer = window.setTimeout(pushNow, minGap - (now - lastRemotePushRef.current));
    return () => window.clearTimeout(timer);
  }, [
    isRemoteMode,
    connectedRemotesCount,
    lanInfo?.hostname,
    isPlaying,
    Math.floor(currentTime),
    tracks,
    playlists,
    activeId,
    smartLoading,
    standbyActive,
    activeLyricText,
    settings.skin,
    settings.theme,
    settings.volume,
    settings.muted,
    settings.repeatMode,
    settings.shuffle,
    settings.smartShuffle,
    settings.lyricsEnabled,
    settings.videoEnabled,
    settings.fallbackScene,
    settings.alwaysUseFallbackScene,
    settings.fxPreset,
    settings.eqBypass,
  ]);

  // Remote Client mode (Phone / Tablet / Android APK): subscribe to PC host state
  useEffect(() => {
    if (!isRemoteMode || !connectedHostUrl) {
      setRemoteStatus('disconnected');
      return;
    }
    let cancelled = false;
    void fetchLanInfo(connectedHostUrl)
      .then((info) => {
        if (!cancelled) setConnectedHostName(info.hostname || 'Cadence PC');
      })
      .catch(() => {});

    const unsub = subscribeRemoteState(connectedHostUrl, {
      onState: (snap) => {
        setRemoteSnapshot(snap);
        if (snap.hostName) setConnectedHostName(snap.hostName);
      },
      onConnectionChange: (st) => setRemoteStatus(st),
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [isRemoteMode, connectedHostUrl]);

  const handleConnectToLanHost = useCallback(async (rawAddress: string) => {
    const normalized = normalizeLanUrl(rawAddress);
    const info = await fetchLanInfo(normalized);
    audioEngine.stop();
    ytStageRef.current?.pause();
    if (isDesktop) {
      loadedDesktopYtIdRef.current = null;
      void desktopBridge.ytAudioStop();
    }
    audioEngine.setExternalTelemetry(null);
    setIsPlaying(false);
    setActiveLanHost(normalized);
    const updated = saveRecentLanHost({
      url: normalized,
      hostname: info.hostname || 'Cadence PC',
      version: info.version,
      lastConnectedAt: Date.now(),
    });
    setRecentLanHosts(updated);
    setConnectedHostUrl(normalized);
    setConnectedHostName(info.hostname || 'Cadence PC');
    setLanModalOpen(false);
    showToast(`Connected to ${info.hostname || normalized}`);
  }, [isDesktop, showToast]);

  const handleDisconnectLanHost = useCallback(() => {
    setActiveLanHost('');
    setConnectedHostUrl('');
    setRemoteSnapshot(null);
    setRemoteStatus('disconnected');
    showToast('Disconnected from remote PC');
  }, [showToast]);

  const handleSendRemoteCommand = useCallback(
    (cmd: LanCommand) => {
      if (!connectedHostUrl) return;
      void sendRemoteCommand(connectedHostUrl, cmd);
    },
    [connectedHostUrl],
  );

  const handleRemoveTrackFromQueue = useCallback(
    (id: string) => {
      const removed = tracks.find((t) => t.id === id);
      const next = tracks.filter((t) => t.id !== id);
      setTracks(next);

      if (removed?.audioUrl && removed.audioUrl.startsWith('blob:')) {
        const stillUsed = next.some((t) => t.audioUrl === removed.audioUrl);
        if (!stillUsed) {
          URL.revokeObjectURL(removed.audioUrl);
          objectUrlsRef.current = objectUrlsRef.current.filter((u) => u !== removed.audioUrl);
        }
      }

      if (id === activeId) {
        if (next.length > 0) {
          selectAndPlay(next[0].id, isPlaying, next);
        } else {
          resolveAbortRef.current?.abort();
          audioEngine.stop();
          ytStageRef.current?.pause();
          if (isDesktop) {
            loadedDesktopYtIdRef.current = null;
            void desktopBridge.ytAudioStop();
          }
          audioEngine.setExternalTelemetry(null);
          activeIdRef.current = '';
          setActiveId('');
          setIsPlaying(false);
          setCurrentTime(0);
        }
      }
    },
    [tracks, activeId, isPlaying, selectAndPlay],
  );

  const handleClearQueue = useCallback(() => {
    resolveAbortRef.current?.abort();
    smartAbortRef.current?.abort();
    smartAbortRef.current = null;
    smartFetchInFlightRef.current = false;
    lastSmartSeedRef.current = '';
    lastRecordedTrackIdRef.current = '';
    playHistoryBackRef.current = [];
    sessionPlayedIdsRef.current.clear();
    recentArtistsRef.current = [];
    setSmartLoading(false);
    updateSettings({ smartShuffle: false });
    audioEngine.stop();
    ytStageRef.current?.pause();
    if (isDesktop) {
      loadedDesktopYtIdRef.current = null;
      void desktopBridge.ytAudioStop();
    }
    audioEngine.setExternalTelemetry(null);
    for (const u of objectUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    objectUrlsRef.current = [];
    activeIdRef.current = '';
    setTracks([]);
    setActiveId('');
    setIsPlaying(false);
    setCurrentTime(0);
    setActiveVideo(null);
    setMatchedVideos([]);
    setYtAudioFallbackId(null);
    setDesktopYtFailedId(null);
    showToast('Queue cleared & Smart Shuffle reset');
  }, [isDesktop, showToast, updateSettings]);

  const handleToggleSmartShuffle = useCallback(() => {
    const next = !settings.smartShuffle;
    updateSettings({ smartShuffle: next });
    lastSmartSeedRef.current = '';
    if (!next) {
      smartAbortRef.current?.abort();
      smartAbortRef.current = null;
      smartFetchInFlightRef.current = false;
      setSmartLoading(false);
      setTracks((prev) => {
        const curIdx = prev.findIndex((t) => t.id === activeIdRef.current);
        return prev.filter((t, idx) => idx <= curIdx || t.addedBy !== 'smart-shuffle');
      });
      showToast('Smart Shuffle off & reset');
      return;
    }
    showToast('Smart Shuffle on — matching current song vibe');
    const remaining = activeIndex >= 0 ? tracks.length - 1 - activeIndex : 0;
    if (hasTracks && isPlaying && remaining < 3) {
      void enqueueSmartPicks();
    }
  }, [settings.smartShuffle, updateSettings, showToast, activeIndex, tracks.length, hasTracks, isPlaying, enqueueSmartPicks]);

  const recentTracksFromHistory: Track[] = useMemo(() => {
    return listeningHistory.slice(0, 6).map((h) => ({
      id: h.trackId,
      title: h.title,
      artist: h.artist,
      album: h.album,
      year: new Date(h.playedAt).getFullYear(),
      durationSec: h.durationSec || 180,
      coverUrl: h.coverUrl,
      accentHex: '#38bdf8',
      secondaryHex: '#f59e0b',
      backdropGradient: ['#0c1220', '#0a0d16', '#06070b'],
      source: h.youtubeVideoId ? 'youtube' : 'library',
      youtubeVideoId: h.youtubeVideoId,
      lyrics: [],
      liked: h.liked,
    }));
  }, [listeningHistory]);

  const inlineLyricsActive =
    settings.skin !== 'lyric-stage' &&
    ((settings.lyricsEnabled && !lyricsFullscreen && !settings.clearDesk && hasTracks) ||
      (settingsOpen && settingsFocus === 'lyrics'));

  const previewLyricTrack: Track = useMemo(() => {
    if (activeTrack.lyrics.length > 0) return activeTrack;
    return {
      ...activeTrack,
      title: activeTrack.id === IDLE_TRACK.id ? 'Lyric style preview' : activeTrack.title,
      artist: activeTrack.id === IDLE_TRACK.id ? 'Cadence Studio' : activeTrack.artist,
      lyrics: PREVIEW_LYRIC_LINES,
    };
  }, [activeTrack]);

  const skinProps: SkinProps = {
    tracks,
    activeTrack,
    activeIndex,
    isPlaying,
    currentTime,
    settings,
    accentHex,
    clockColorHex,
    activeLyricText,
    inlineLyricsActive,
    settingsOpen,
    sourceMenuOpen,
    smartShuffle: settings.smartShuffle,
    smartLoading,
    onToggleSmartShuffle: handleToggleSmartShuffle,
    onRefreshSmartQueue: () => void enqueueSmartPicks({ force: true, replaceSmartTail: true }),
    onRemoveTrack: handleRemoveTrackFromQueue,
    onToggleSourceMenu: () => setSourceMenuOpen((v) => !v),
    onSelectSource: (src) => {
      updateSettings({ activeSource: src });
      setSourceMenuOpen(false);
      showToast(`Music source: ${src === 'all' ? 'Automatic' : src}`);
    },
    onCloseSourceMenu: () => setSourceMenuOpen(false),
    onOpenGrid: () => setGridPickerOpen((v) => !v),
    onSelectTrack: (id) => selectAndPlay(id, true),
    onSelectSkinIndex: handleSelectSkinIndex,
    onTogglePlay: handleTogglePlay,
    onPrev: handlePrev,
    onNext: handleNext,
    onSeek: handleSeek,
    onToggleLike: handleToggleLike,
    onToggleRepeat: handleToggleRepeat,
    onToggleShuffle: () => updateSettings({ shuffle: !settings.shuffle }),
    onToggleLyrics: () => {
      if (settings.skin === 'lyric-stage') {
        setLyricsFullscreen((v) => !v);
      } else {
        setLyricsFullscreen(false);
        updateSettings({ lyricsEnabled: !settings.lyricsEnabled });
      }
    },
    onToggleEq: () => setEqOpen((v) => !v),
    onToggleClearDesk: () => updateSettings({ clearDesk: !settings.clearDesk }),
    onChangeVolume: (v) => updateSettings({ volume: v, muted: v === 0 }),
    onToggleMute: () => updateSettings({ muted: !settings.muted }),
    onOpenQueue: () => setQueueDrawerOpen(true),
    onOpenSearch: () => setSearchOpen(true),
    onOpenSettings: () => setSettingsOpen(true),
    onShuffleQueue: handleShuffleQueue,
    onClearQueue: handleClearQueue,
    lyricOffsetMs: activeOffsetMs,
    lyricsColorHex,
    onChangeLyricsStyle: (s) => updateSettings({ lyricsStyle: s }),
    onNudgeLyricOffset: (delta) =>
      setLyricOffsets((prev) => ({ ...prev, [activeTrack.id]: (prev[activeTrack.id] ?? 0) + delta })),
    onResetLyricOffset: () => setLyricOffsets((prev) => ({ ...prev, [activeTrack.id]: 0 })),
    onLoadedExternalLyrics: handleLoadedExternalLyrics,
    onExpandFullscreenLyrics: () => {
      setLyricsFullscreen(true);
    },
  };

  const renderSkin = () => {
    switch (settings.skin) {
      case 'albums':
        return <AlbumsSkin {...skinProps} />;
      case 'arc':
        return <ArcSkin {...skinProps} />;
      case 'pearl':
        return <PearlSkin {...skinProps} />;
      case 'dial':
        return <DialSkin {...skinProps} />;
      case 'studio':
        return <StudioSkin {...skinProps} />;
      case 'spotlight':
        return <SpotlightSkin {...skinProps} />;
      case 'vision':
        return <VisionSkin {...skinProps} />;
      case 'tile':
        return <TileSkin {...skinProps} />;
      case 'showcase':
        return <ShowcaseSkin {...skinProps} />;
      case 'pocket':
        return <PocketSkin {...skinProps} />;
      case 'lyric-stage':
        return <LyricStageSkin {...skinProps} />;
    }
  };

  const currentSkinMeta = SKIN_META[currentSkinIndex] ?? SKIN_META[0];
  const currentThemeMeta = THEME_META[currentThemeIndex] ?? THEME_META[0];

  // Keep latest handlers synced into remoteCommandHandlersRef without resubscribing SSE
  remoteCommandHandlersRef.current = {
    isPlaying,
    handleTogglePlay,
    handleNext,
    handlePrev,
    handleSeek,
    selectAndPlay,
    handlePlayStreamingTrack,
    handlePlayNext,
    handleAddToQueue,
    handleRemoveTrackFromQueue,
    handleClearQueue,
    handleShuffleQueue,
    handleToggleLike,
    handleToggleRepeat,
    handleToggleSmartShuffle,
    enqueueSmartPicks,
    updateSettings,
    handleChangeEqBand,
    handleSelectFxPreset,
    handleChangeFineFx,
    handlePlayPlaylist,
    handleImportAudioUrl,
    handleImportYouTubeUrl,
    playlists,
    settings,
  };

  if (isRemoteMode) {
    const remoteActiveTrack =
      remoteSnapshot?.tracks?.find((t) => t.id === remoteSnapshot.activeId) ??
      remoteSnapshot?.tracks?.[0] ??
      IDLE_TRACK;
    const remoteAccent = remoteActiveTrack.accentHex || accentHex;
    return (
      <>
        <MobileRemoteView
          hostUrl={connectedHostUrl}
          hostName={connectedHostName}
          remoteStatus={remoteStatus}
          snapshot={remoteSnapshot}
          accentHex={remoteAccent}
          onSendCommand={handleSendRemoteCommand}
          onOpenConnect={() => setLanModalOpen(true)}
          onDisconnect={handleDisconnectLanHost}
        />
        <LanConnectModal
          open={lanModalOpen}
          accentHex={remoteAccent}
          isNativeApp={isNativeAndroid()}
          lanInfo={lanInfo}
          connectedHostUrl={connectedHostUrl}
          connectedHostName={connectedHostName}
          remoteStatus={remoteStatus}
          connectedRemotesCount={connectedRemotesCount}
          recentHosts={recentLanHosts}
          onConnectToHost={handleConnectToLanHost}
          onDisconnectHost={handleDisconnectLanHost}
          onRefreshLanInfo={refreshLanInfo}
          onClose={() => setLanModalOpen(false)}
        />
      </>
    );
  }

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-[#08090d]"
      onDragOver={(e) => {
        e.preventDefault();
        setGlobalDrag(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setGlobalDrag(false);
        if (e.dataTransfer.files.length > 0) {
          handleImportFiles(e.dataTransfer.files);
        }
      }}
    >
      <BackdropCanvas
        track={activeTrack}
        wallpaperStyle={settings.wallpaperStyle}
        fallbackScene={settings.fallbackScene}
        isPlaying={isPlaying}
        optimized={settings.optimizedMode}
        paused={windowHidden || (videoWallpaperCovering && settings.videoEnabled && !settings.alwaysUseFallbackScene)}
        getMetrics={getMetrics}
      />

      {/* Desktop Electron muted YouTube watch <webview> fallback (auto-unmounts when hidden to tray) */}
      {useElectronYtWallpaper && ytWallpaperVideoId && !windowHidden && (
        <ElectronYouTubeWallpaper
          videoId={ytWallpaperVideoId}
          visible={ytVideoVisible}
          isPlaying={!settings.videoPauseOnAudioPause || isPlaying}
          playbackRate={settings.fxSpeed}
          dim={settings.videoDim}
          blurPx={settings.videoBlur}
          syncTimeSec={
            activeTrack.youtubeVideoId && activeVideo?.youtubeVideoId === activeTrack.youtubeVideoId
              ? currentTime
              : undefined
          }
          onReadyChange={setVideoWallpaperCovering}
        />
      )}

      {/* Muted YouTube wallpaper fallback (browser mode) OR last-resort YT audio fallback */}
      {activeYouTubeId && !useElectronYtWallpaper && (
        <YouTubeStage
          ref={ytStageRef}
          videoId={activeYouTubeId}
          mode={ytStageMode}
          isPlaying={ytStageMode === 'wallpaper' ? !settings.videoPauseOnAudioPause || isPlaying : isPlaying}
          videoVisible={ytVideoVisible}
          volume={settings.volume}
          muted={ytStageMode === 'wallpaper' ? true : settings.muted}
          playbackRate={settings.fxSpeed}
          dim={settings.videoDim}
          blurPx={settings.videoBlur}
          startSec={
            ytStageMode === 'track'
              ? settings.startAt15s && activeTrack.durationSec > 45
                ? 15
                : 0
              : activeTrack.youtubeVideoId && activeVideo?.youtubeVideoId === activeTrack.youtubeVideoId
                ? Math.floor(currentTimeRef.current)
                : 0
          }
          onDuration={(dur) => {
            if (ytStageMode !== 'track') return;
            setTracks((prev) =>
              prev.map((t) => (t.id === activeTrack.id ? { ...t, durationSec: dur } : t)),
            );
          }}
          onEnded={() => {
            if (ytStageMode === 'track') handleTrackEnded();
          }}
          onUnavailable={() => {
            if (ytStageMode === 'wallpaper') {
              const failedId = activeVideo?.id;
              if (failedId) {
                setFailedYtWallpaperIds((prev) => (prev[failedId] ? prev : { ...prev, [failedId]: true }));
              }
              // Respect manually pinned video instead of silently jumping to an unofficial lyric upload
              if (videoPinnedManual) {
                showToast('Official video blocked from browser embed — use Desktop app or pick another video');
                return;
              }
              const nextCandidate = matchedVideos.find(
                (v) =>
                  v.id !== failedId &&
                  !(failedVideoIdsRef.current[v.id] && (!v.youtubeVideoId || failedYtWallpaperIdsRef.current[v.id])),
              );
              if (nextCandidate) {
                setActiveVideo(nextCandidate);
              } else {
                setActiveVideo(null);
                showToast('Video unavailable — using animated fallback scene');
              }
              return;
            }
            setYtAudioFallbackId(null);
            setIsPlaying(false);
            showToast('Video unavailable — using animated fallback scene');
          }}
          onError={(msg) => {
            if (ytStageMode !== 'track') return;
            setYtAudioFallbackId(null);
            setIsPlaying(false);
            showToast(msg);
          }}
        />
      )}

      {/* Primary Live Video Background: direct muted MP4 stream (zero captions, zero YT embed errors, live Ambilight & Motion FX!) */}
      {!activeYouTubeId && (
        <VideoBackdrop
          video={directBackdropVideo}
          enabled={settings.videoEnabled && !settings.alwaysUseFallbackScene}
          isPlaying={isPlaying}
          pauseOnAudioPause={settings.videoPauseOnAudioPause}
          windowHidden={windowHidden}
          dim={settings.videoDim}
          blurPx={settings.videoBlur}
          syncTimeSec={
            activeTrack.youtubeVideoId && directBackdropVideo?.youtubeVideoId === activeTrack.youtubeVideoId
              ? currentTime
              : undefined
          }
          playbackRate={settings.fxSpeed}
          accentHex={accentHex}
          secondaryHex={edgeSecondaryHex}
          videoFxMode={settings.videoFxMode}
          videoFxStyle={settings.videoFxStyle}
          isStaticHint={isStaticVideoHint}
          getMetrics={getMetrics}
          onVideoElement={handleVideoElement}
          onVideoReady={() => setVideoWallpaperCovering(true)}
          onVideoFailed={() => {
            setVideoWallpaperCovering(false);
            handleBackdropVideoFailed();
          }}
        />
      )}

      <EdgeLightCanvas
        enabled={settings.edgeLightEnabled}
        style={settings.edgeStyle}
        placement={settings.edgePlacement}
        thickness={settings.edgeThickness}
        intensity={settings.edgeIntensity}
        speed={settings.edgeSpeed}
        reactivity={settings.edgeReactivity}
        softness={settings.edgeSoftness}
        particleCount={settings.edgeParticles}
        particlesEnabled={settings.particlesEnabled}
        particleGlowSize={settings.particleGlowSize}
        primaryHex={edgePrimaryHex}
        secondaryHex={edgeSecondaryHex}
        isPlaying={isPlaying}
        previewActive={settingsOpen && settingsFocus === 'glow'}
        standbyCalm={standbyActive || (settingsOpen && settingsFocus === 'standby')}
        optimized={settings.optimizedMode}
        windowHidden={windowHidden}
        getMetrics={getMetrics}
        getVideoPalette={getVideoPalette}
      />

      {!settings.clearDesk && !standbyActive && (
        <StickersLayer
          enabled={settings.stickersEnabled}
          stickers={stickers}
          onUpdateSticker={(id, patch) =>
            setStickers((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
          }
          onRemoveSticker={(id) => setStickers((prev) => prev.filter((s) => s.id !== id))}
        />
      )}

      {!settings.clearDesk && !standbyActive && (
        <LiveDockBadge
          enabled={settings.dockBadgeEnabled}
          track={activeTrack}
          isPlaying={isPlaying}
          accentHex={accentHex}
          onTogglePlay={handleTogglePlay}
        />
      )}

      {/* Clean non-colliding top bar: shifts smoothly beside Settings Inspector Dock */}
      {!settings.clearDesk && !standbyActive && (
        <header
          className={`fixed top-3 left-4 sm:left-5 z-20 flex items-center justify-between gap-2 pointer-events-none transition-all duration-500 ease-out ${
            settingsOpen ? 'right-4 md:right-[416px]' : 'right-4 sm:right-5'
          }`}
        >
          <div className="pointer-events-auto glass-pill rounded-full px-2.5 sm:px-3 py-1.5 flex items-center gap-1.5 sm:gap-2 text-xs">
            <CadenceLogo className="h-4 w-4 shrink-0 text-white" accentHex={accentHex} />
            <span className="hidden sm:inline font-semibold tracking-tight text-white">Cadence</span>
            <span className="hidden sm:inline text-white/25">·</span>
            <button
              type="button"
              onClick={() => handleSelectSkinIndex(currentSkinIndex - 1)}
              aria-label="Previous player skin"
              title="Previous layout ([)"
              className="text-white/70 hover:text-white transition-colors"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="font-medium text-white/95 min-w-[60px] text-center">
              {currentSkinMeta.name}
            </span>
            <button
              type="button"
              onClick={() => handleSelectSkinIndex(currentSkinIndex + 1)}
              aria-label="Next player skin"
              title="Next layout (])"
              className="text-white/70 hover:text-white transition-colors"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 min-w-0 shrink">
            <button
              type="button"
              onClick={handleCycleTheme}
              title={`Theme: ${currentThemeMeta.name} (T)`}
              aria-label={`Current theme: ${currentThemeMeta.name}. Click to cycle theme`}
              className="glass-pill rounded-full px-2.5 py-1.5 flex items-center gap-1.5 text-xs text-white/85 hover:text-white transition-colors shrink-0"
            >
              <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />
              {!settingsOpen && <span className="hidden lg:inline">{currentThemeMeta.name}</span>}
            </button>

            <button
              type="button"
              onClick={() => setVideoSwitcherOpen(true)}
              title={`Live video wallpaper: ${settings.videoEnabled && !settings.alwaysUseFallbackScene ? 'On' : 'Off'} (V)`}
              aria-label="Open live video wallpaper switcher"
              className="glass-pill rounded-full px-2.5 py-1.5 flex items-center gap-1.5 text-xs text-white/85 hover:text-white transition-colors shrink-0"
            >
              <span
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: settings.videoEnabled && !settings.alwaysUseFallbackScene ? '#34d399' : 'rgba(255,255,255,0.28)' }}
              />
              <Film className="h-3.5 w-3.5 shrink-0" style={{ color: settings.videoEnabled && !settings.alwaysUseFallbackScene ? accentHex : undefined }} />
              {!settingsOpen && <span className="hidden sm:inline">{ui.videoWallpaper}</span>}
            </button>

            <button
              ref={playlistsBtnRef}
              type="button"
              onClick={() => setMiniLibraryOpen((v) => !v)}
              title="Library & Playlists (P for full manager)"
              aria-label="Open mini library playlists menu"
              aria-expanded={miniLibraryOpen}
              style={miniLibraryOpen ? { borderColor: `${accentHex}77` } : undefined}
              className="glass-pill rounded-full px-2.5 py-1.5 flex items-center gap-1.5 text-xs text-white/85 hover:text-white transition-colors shrink-0"
            >
              <Library className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />
              {!settingsOpen && <span className="hidden md:inline">Library</span>}
              {connectedAccounts.length > 0 && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" title="Account connected" />
              )}
            </button>

            {/* Always-visible clickable Queue & Up Next button */}
            <button
              type="button"
              onClick={() => setQueueDrawerOpen(true)}
              title={
                nextTrack
                  ? `Up next: ${nextTrack.title} — ${nextTrack.artist} (click to view full queue)`
                  : 'Open queue list'
              }
              aria-label="Open full queue list"
              className="glass-pill rounded-full px-2.5 py-1.5 flex items-center gap-1.5 text-xs text-white/85 hover:text-white transition-colors min-w-0 max-w-[180px]"
            >
              <ListMusic className="h-3.5 w-3.5 shrink-0" style={settings.smartShuffle ? { color: accentHex } : undefined} />
              {settingsOpen ? (
                tracks.length > 0 && <span className="font-mono-num text-[11px]">{tracks.length}</span>
              ) : nextTrack ? (
                <span className="hidden sm:inline truncate">
                  Next: <span className="text-white font-medium">{nextTrack.title}</span>
                </span>
              ) : (
                <span className="hidden sm:inline">
                  {ui.queue}
                  {tracks.length > 0 ? ` (${tracks.length})` : ''}
                </span>
              )}
              {!settingsOpen && nextTrack?.addedBy === 'smart-shuffle' && (
                <Sparkles className="h-3 w-3 shrink-0 opacity-80" style={{ color: accentHex }} />
              )}
            </button>

            {tracks.length > 0 && (
              <button
                type="button"
                onClick={handleClearQueue}
                title="Clear queue & reset Smart Shuffle"
                aria-label="Clear queue and reset Smart Shuffle"
                className="glass-pill rounded-full h-7 w-7 flex items-center justify-center text-white/75 hover:text-rose-300 transition-colors shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              title="Search music (/)"
              aria-label="Search music"
              className="glass-pill rounded-full px-2.5 py-1.5 flex items-center gap-1.5 text-xs text-white/85 hover:text-white transition-colors shrink-0"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              {!settingsOpen && <span className="hidden sm:inline">{ui.searchShort}</span>}
            </button>

            <button
              type="button"
              onClick={() => {
                refreshLanInfo();
                setLanModalOpen(true);
              }}
              title="Android / Phone Wi-Fi Remote"
              aria-label="Open Android and Wi-Fi Remote"
              className="glass-pill rounded-full h-7 px-2 flex items-center justify-center gap-1 text-white/80 hover:text-white transition-colors shrink-0"
            >
              <Wifi className="h-3.5 w-3.5" style={connectedRemotesCount > 0 ? { color: '#34d399' } : undefined} />
              {connectedRemotesCount > 0 && (
                <span className="text-[10px] font-mono-num text-emerald-300">{connectedRemotesCount}</span>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              title={isFullscreen ? 'Exit fullscreen (F11)' : 'Fullscreen (F11)'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="glass-pill rounded-full h-7 w-7 hidden sm:flex items-center justify-center text-white/80 hover:text-white transition-colors shrink-0"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              title="Settings"
              aria-label="Open settings"
              aria-expanded={settingsOpen}
              style={settingsOpen ? { borderColor: `${accentHex}88`, color: accentHex } : undefined}
              className="glass-pill rounded-full h-7 w-7 flex items-center justify-center text-white/80 hover:text-white transition-colors shrink-0"
            >
              <SettingsIcon className="h-3.5 w-3.5" />
            </button>

            {!settingsOpen && (
              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                title="Keyboard shortcuts (?)"
                aria-label="Open keyboard shortcuts and about"
                className="glass-pill rounded-full h-7 w-7 hidden sm:flex items-center justify-center text-white/75 hover:text-white transition-colors shrink-0"
              >
                <HelpCircle className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </header>
      )}

      {/* Main Live Stage Viewport — transitions dynamically to frame whatever the user is editing in Settings */}
      <div
        className={`stage-viewport relative z-10 h-full w-full ${
          settingsOpen ? 'md:pr-[404px]' : ''
        } ${
          settingsOpen && settingsFocus === 'glow'
            ? 'opacity-35 scale-[0.96] pointer-events-none'
            : settingsOpen && (settingsFocus === 'clock' || settingsFocus === 'standby')
              ? 'opacity-10 scale-[0.97] pointer-events-none'
              : 'opacity-100 scale-100'
        }`}
      >
        {settings.clearDesk ? (
          <div
            onClick={() => updateSettings({ clearDesk: false })}
            role="button"
            tabIndex={0}
            aria-label="Exit Clear Desk mode"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                updateSettings({ clearDesk: false });
              }
            }}
            className="relative z-10 h-full w-full flex flex-col items-center justify-center gap-4 cursor-pointer"
          >
            <SkinClock settings={settings} clockColorHex={clockColorHex} />
            <p className="text-xs text-white/50 tracking-wide">{ui.clearDeskActive}</p>
          </div>
        ) : !hasTracks ? (
          <EmptyStage
            accentHex={accentHex}
            hasHistory={listeningHistory.length > 0}
            smartLoading={smartLoading}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenAccounts={() => {
              setPlaylistsTab('accounts');
              setPlaylistsOpen(true);
            }}
            onImportFiles={handleImportFiles}
            onStartSmartRadio={() =>
              void enqueueSmartPicks({ force: true, autoPlayFirst: true, allowEmptyRadio: true })
            }
          >
            <SkinClock settings={settings} clockColorHex={clockColorHex} />
          </EmptyStage>
        ) : (
          <div key={settings.skin} className="skin-transition h-full w-full">
            {renderSkin()}
          </div>
        )}
      </div>

      {/* Dynamic Clock Live Preview Spotlight when editing Clock in Settings */}
      {settingsOpen && settingsFocus === 'clock' && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-0 md:right-[404px] z-20 flex flex-col items-center justify-center p-8 stage-viewport"
        >
          <div className="rounded-3xl border border-white/[0.08] bg-black/25 backdrop-blur-md px-10 py-8 flex flex-col items-center gap-4 max-w-[92%] shadow-2xl">
            <span className="text-[11px] font-medium text-white/55">
              Live clock preview · {settings.clockEnabled ? 'Visible' : 'Hidden'}
            </span>
            <div className={settings.clockEnabled ? 'opacity-100' : 'opacity-25'}>
              <SkinClock
                settings={{ ...settings, clockEnabled: true }}
                clockColorHex={clockColorHex}
              />
            </div>
          </div>
        </div>
      )}

      {/* Standby Screen (automatic idle timer when paused, or live preview inside Settings -> Standby) */}
      <StandbyScreen
        active={standbyActive || (settingsOpen && settingsFocus === 'standby')}
        style={settings.standbyStyle}
        settings={settings}
        clockColorHex={clockColorHex}
        accentHex={accentHex}
        secondaryHex={edgeSecondaryHex}
        lastTrack={hasTracks ? activeTrack : null}
        previewMode={settingsOpen && settingsFocus === 'standby' && !standbyActive}
        onWake={() => {
          lastActivityRef.current = Date.now();
          setStandbyActive(false);
        }}
        onResumePlay={
          hasTracks
            ? () => {
                lastActivityRef.current = Date.now();
                setStandbyActive(false);
                handleTogglePlay();
              }
            : undefined
        }
      />

      {/* Full Interactive Queue Drawer */}
      {queueDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={ui.continuePlaying}
          className="fixed inset-0 z-50 menu-backdrop flex items-end sm:items-center justify-center p-4"
          onClick={() => setQueueDrawerOpen(false)}
        >
          <div
            className="command-surface rounded-2xl w-full max-w-[440px] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end mb-1">
              <button
                type="button"
                onClick={() => setQueueDrawerOpen(false)}
                aria-label="Close queue"
                className="glass-btn h-7 w-7 rounded-full flex items-center justify-center text-white/80"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <QueueSidebar
              tracks={tracks}
              activeId={activeTrack.id}
              isPlaying={isPlaying}
              accentHex={accentHex}
              variant="drawer"
              source={settings.activeSource}
              language={settings.language}
              smartShuffle={settings.smartShuffle}
              smartLoading={smartLoading}
              onToggleSmartShuffle={handleToggleSmartShuffle}
              onRefreshSmartQueue={() => void enqueueSmartPicks({ force: true, replaceSmartTail: true })}
              onRemoveTrack={handleRemoveTrackFromQueue}
              onSelectTrack={(id) => {
                selectAndPlay(id, true);
                setQueueDrawerOpen(false);
              }}
              onShuffleQueue={handleShuffleQueue}
              onClearQueue={handleClearQueue}
              onOpenImport={() => {
                setQueueDrawerOpen(false);
                setSearchOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {/* M1 + M3: Live non-blocking In-Stage Desktop Lyrics floating over live video */}
      <InlineStageLyrics
        open={inlineLyricsActive}
        settingsOpen={settingsOpen}
        track={settingsOpen && settingsFocus === 'lyrics' ? previewLyricTrack : activeTrack}
        currentTime={settingsOpen && settingsFocus === 'lyrics' && !isPlaying ? 4.2 : currentTime}
        style={settings.lyricsStyle}
        showAlbum={settings.lyricsShowAlbum}
        offsetMs={activeOffsetMs}
        accentHex={lyricsColorHex}
        language={settings.language}
        onChangeStyle={(s) => updateSettings({ lyricsStyle: s })}
        onNudgeOffset={(delta) =>
          setLyricOffsets((prev) => ({ ...prev, [activeTrack.id]: (prev[activeTrack.id] ?? 0) + delta }))
        }
        onResetOffset={() => setLyricOffsets((prev) => ({ ...prev, [activeTrack.id]: 0 }))}
        onLoadedExternalLyrics={handleLoadedExternalLyrics}
        onSeek={handleSeek}
        onExpandFullscreen={() => setLyricsFullscreen(true)}
        onClose={() => updateSettings({ lyricsEnabled: false })}
      />

      {/* Fullscreen Lyrics Overlay (when expanded from InlineStageLyrics) */}
      <LyricsOverlay
        open={lyricsFullscreen && !settings.clearDesk && hasTracks && (settings.lyricsEnabled || settings.skin === 'lyric-stage')}
        track={activeTrack}
        currentTime={currentTime}
        style={settings.lyricsStyle}
        showAlbum={settings.lyricsShowAlbum}
        offsetMs={activeOffsetMs}
        accentHex={lyricsColorHex}
        language={settings.language}
        onChangeStyle={(s) => updateSettings({ lyricsStyle: s })}
        onToggleShowAlbum={() => updateSettings({ lyricsShowAlbum: !settings.lyricsShowAlbum })}
        onNudgeOffset={(delta) =>
          setLyricOffsets((prev) => ({ ...prev, [activeTrack.id]: (prev[activeTrack.id] ?? 0) + delta }))
        }
        onResetOffset={() => setLyricOffsets((prev) => ({ ...prev, [activeTrack.id]: 0 }))}
        onLoadedExternalLyrics={handleLoadedExternalLyrics}
        onSeek={handleSeek}
        onClose={() => setLyricsFullscreen(false)}
      />

      {/* M4: Centered 3x3 Floating Visual Quick-Picker Grid (Tracks / Layouts / Videos) */}
      <QuickGridPicker
        open={gridPickerOpen && !settings.clearDesk}
        tracks={tracks}
        activeTrackId={activeTrack.id}
        activeSkin={settings.skin}
        videos={matchedVideos}
        activeVideoId={activeVideo?.id ?? null}
        accentHex={accentHex}
        onSelectTrack={(id) => {
          selectAndPlay(id, true);
          setGridPickerOpen(false);
        }}
        onSelectSkin={(skin) => {
          updateSettings({ skin });
          setGridPickerOpen(false);
        }}
        onSelectVideo={(v) => {
          setFailedVideoIds((prev) => {
            if (!prev[v.id]) return prev;
            const next = { ...prev };
            delete next[v.id];
            return next;
          });
          setFailedYtWallpaperIds((prev) => {
            if (!prev[v.id]) return prev;
            const next = { ...prev };
            delete next[v.id];
            return next;
          });
          setActiveVideo(v);
          setVideoPinnedManual(true);
          updateSettings({ videoEnabled: true, alwaysUseFallbackScene: false });
          setGridPickerOpen(false);
          showToast(`Video: ${v.title}`);
        }}
        onClose={() => setGridPickerOpen(false)}
      />

      <EqPopover
        open={eqOpen && !settings.clearDesk}
        eqBands={settings.eqBands}
        eqBypass={settings.eqBypass}
        eqPreamp={settings.eqPreamp}
        dspActive={!usingYtAudioFallback}
        fxPreset={settings.fxPreset}
        fxSpeed={settings.fxSpeed}
        fxReverb={settings.fxReverb}
        fxEcho={settings.fxEcho}
        fx8D={settings.fx8D}
        accentHex={accentHex}
        onChangeBand={handleChangeEqBand}
        onToggleBypass={handleToggleEqBypass}
        onChangePreamp={handleChangeEqPreamp}
        onSelectPreset={handleSelectFxPreset}
        onChangeFineFx={handleChangeFineFx}
        onReset={() => {
          audioEngine.setPreamp(0);
          audioEngine.setEqBypass(false);
          updateSettings({ eqPreamp: 0, eqBypass: false });
          handleSelectFxPreset('flat');
        }}
        onClose={() => setEqOpen(false)}
      />

      <SearchModal
        open={searchOpen}
        tracks={tracks}
        recentTracks={recentTracksFromHistory}
        activeTrack={activeTrack}
        activeSource={settings.activeSource}
        accentHex={accentHex}
        onChangeSource={(src) => updateSettings({ activeSource: src })}
        onPlayNow={(id) => selectAndPlay(id, true)}
        onPlayNext={handlePlayNext}
        onAddToQueue={handleAddToQueue}
        onPlayStreamingTrack={handlePlayStreamingTrack}
        onImportAudioUrl={handleImportAudioUrl}
        onImportYouTubeUrl={handleImportYouTubeUrl}
        onImportFiles={handleImportFiles}
        onOpenArtist={handleOpenArtist}
        onClose={() => setSearchOpen(false)}
      />

      <ArtistProfileModal
        target={artistProfileTarget}
        accentHex={accentHex}
        onSelectArtist={setArtistProfileTarget}
        onPlayTrack={(track, mode) => {
          handlePlayStreamingTrack(track, mode);
          if (mode === 'now') setArtistProfileTarget(null);
        }}
        onPlayTrackList={handlePlayTrackList}
        onQueueTrackList={handleQueueTrackList}
        onClose={() => setArtistProfileTarget(null)}
      />

      <VideoSwitcherModal
        open={videoSwitcherOpen}
        videos={matchedVideos}
        savedVideos={savedVideos}
        activeVideo={activeVideo}
        videoEnabled={settings.videoEnabled && !settings.alwaysUseFallbackScene}
        accentHex={accentHex}
        loading={videosLoading}
        onSelectVideo={(v) => {
          setFailedVideoIds((prev) => {
            if (!prev[v.id]) return prev;
            const next = { ...prev };
            delete next[v.id];
            return next;
          });
          setFailedYtWallpaperIds((prev) => {
            if (!prev[v.id]) return prev;
            const next = { ...prev };
            delete next[v.id];
            return next;
          });
          setActiveVideo(v);
          setVideoPinnedManual(true);
          updateSettings({ videoEnabled: true, alwaysUseFallbackScene: false });
          showToast(`Video: ${v.title}`);
        }}
        onToggleSaveVideo={handleToggleSaveVideo}
        onRemoveSavedVideo={(id) => {
          setSavedVideos((prev) => prev.filter((v) => v.id !== id));
          showToast('Removed from saved video history');
        }}
        onSearchArtistVideos={handleSearchArtistVideos}
        onUploadLocalVideo={handleUploadLocalVideo}
        onReturnAutoMatch={() => {
          setVideoPinnedManual(false);
          updateSettings({ videoAutoMatch: true, videoEnabled: true, alwaysUseFallbackScene: false });
          showToast('Auto-matching video to active track');
        }}
        onToggleVideoEnabled={() => {
          const next = !(settings.videoEnabled && !settings.alwaysUseFallbackScene);
          updateSettings(next ? { videoEnabled: true, alwaysUseFallbackScene: false } : { videoEnabled: false });
          showToast(next ? 'Video wallpaper turned on' : 'Video wallpaper turned off');
        }}
        onClose={() => setVideoSwitcherOpen(false)}
      />

      <MiniLibraryPopover
        open={miniLibraryOpen}
        playlists={playlists}
        currentQueue={tracks}
        accentHex={accentHex}
        anchorRef={playlistsBtnRef}
        onPlayPlaylist={(pl) => handlePlayPlaylist(pl)}
        onSaveQueue={(name) => {
          setPlaylists((prev) => [
            {
              id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name,
              source: 'custom',
              createdAt: Date.now(),
              tracks,
            },
            ...prev,
          ]);
          showToast(`Saved queue as "${name}"`);
        }}
        onCreatePlaylist={(name) => {
          setPlaylists((prev) => [
            {
              id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name,
              source: 'custom',
              createdAt: Date.now(),
              tracks: hasTracks ? [activeTrack] : [],
            },
            ...prev,
          ]);
          showToast(`Created playlist "${name}"`);
        }}
        onOpenFullLibrary={(tab = 'playlists') => {
          setPlaylistsTab(tab);
          setPlaylistsOpen(true);
        }}
        onClose={() => setMiniLibraryOpen(false)}
      />

      <PlaylistsModal
        open={playlistsOpen}
        initialTab={playlistsTab}
        playlists={playlists}
        currentQueue={tracks}
        activeTrack={activeTrack}
        accentHex={accentHex}
        connectedAccounts={connectedAccounts}
        syncingAccounts={syncingAccounts}
        isDesktopApp={isDesktop}
        privateAuthStatus={privateAuthStatus}
        onSignInPrivateAccount={handleSignInPrivateAccount}
        onQuickConnectSession={handleQuickConnectSession}
        onOpenExternalUrl={(url) => void desktopBridge.openExternalUrl(url)}
        onStartGoogleBrowserOAuth={handleStartGoogleBrowserOAuth}
        onSignOutPrivateAccount={handleSignOutPrivateAccount}
        onSyncPrivateAccount={handleSyncPrivateAccount}
        onConnectAccount={handleConnectAccount}
        onDisconnectAccount={handleDisconnectAccount}
        onSyncAccount={(id) => handleSyncAccounts(id)}
        onToggleAccountAutoSync={handleToggleAccountAutoSync}
        onStartSpotifyOAuth={handleStartSpotifyOAuth}
        onCreatePlaylist={(name, list, source, sourceUrl) => {
          setPlaylists((prev) => [
            {
              id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name,
              source,
              sourceUrl,
              createdAt: Date.now(),
              tracks: list,
            },
            ...prev,
          ]);
        }}
        onDeletePlaylist={(id) => {
          setPlaylists((prev) => prev.filter((p) => p.id !== id));
          showToast('Deleted playlist');
        }}
        onPlayPlaylist={handlePlayPlaylist}
        onAddTrackToPlaylist={(plId, tr) => {
          setPlaylists((prev) =>
            prev.map((p) =>
              p.id === plId && !p.tracks.some((x) => x.id === tr.id)
                ? { ...p, tracks: [...p.tracks, tr] }
                : p,
            ),
          );
        }}
        onRemoveTrackFromPlaylist={(plId, trId) => {
          setPlaylists((prev) =>
            prev.map((p) => (p.id === plId ? { ...p, tracks: p.tracks.filter((x) => x.id !== trId) } : p)),
          );
        }}
        onToast={showToast}
        onClose={() => setPlaylistsOpen(false)}
      />

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        activeTrack={activeTrack}
        accentHex={accentHex}
        stickers={stickers}
        connectedAccounts={connectedAccounts}
        syncingAccounts={syncingAccounts}
        desktopSettings={desktopSettings}
        isDesktopApp={isDesktop}
        isFullscreen={isFullscreen}
        connectedRemotesCount={connectedRemotesCount}
        onFocusChange={setSettingsFocus}
        onUpdate={updateSettings}
        onUpdateDesktopSettings={handleUpdateDesktopSettings}
        onToggleFullscreen={handleToggleFullscreen}
        onOpenLanRemote={() => {
          refreshLanInfo();
          setLanModalOpen(true);
        }}
        onTogglePlatformLink={handleTogglePlatformLink}
        onOpenVideoSwitcher={() => setVideoSwitcherOpen(true)}
        onOpenPlaylists={(tab = 'playlists') => {
          setPlaylistsTab(tab);
          setPlaylistsOpen(true);
        }}
        onSyncAccounts={() => void handleSyncAccounts()}
        onEnterStandbyNow={() => {
          setSettingsOpen(false);
          setSettingsFocus(null);
          audioEngine.pause();
          ytStageRef.current?.pause();
          if (isDesktop) void desktopBridge.ytAudioPause();
          audioEngine.setExternalTelemetry(null);
          setIsPlaying(false);
          setStandbyActive(true);
        }}
        onReplayOnboarding={() => {
          setSettingsOpen(false);
          setOnboardingOpen(true);
        }}
        onAddBuiltinSticker={handleAddBuiltinSticker}
        onUploadStickerPhoto={handleUploadStickerPhoto}
        onClearStickers={() => {
          setStickers([]);
          showToast('Cleared all stickers');
        }}
        onResetAll={() => {
          setSettings(DEFAULT_SETTINGS);
          setVideoPinnedManual(false);
          audioEngine.setPreamp(0);
          audioEngine.setEqBypass(false);
          audioEngine.applyFxPreset('flat', true);
          showToast('Settings reset to defaults');
        }}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsFocus(null);
        }}
      />

      {/* Keyboard Shortcuts & About Cadence Modal (?) */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts and About Cadence"
          className="fixed inset-0 z-50 menu-backdrop flex items-center justify-center p-4"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="command-surface rounded-2xl w-full max-w-[520px] p-5 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <CadenceLogo className="h-6 w-6 text-white shrink-0" accentHex={accentHex} />
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    Cadence
                    <span
                      style={{ backgroundColor: `${accentHex}28`, color: accentHex }}
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    >
                      v2.2.0
                    </span>
                  </h2>
                  <p className="text-[11px] text-white/55">Ambient Desktop Music Player · Community Edition</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close shortcuts"
                className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/60 mb-2.5">
                <Keyboard className="h-3.5 w-3.5" style={{ color: accentHex }} />
                Keyboard Shortcuts
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2 text-xs">
                {[
                  { keys: ['Space'], label: 'Play / Pause' },
                  { keys: ['←', '→'], label: 'Previous / Next track' },
                  { keys: ['[', ']'], label: 'Switch player layout' },
                  { keys: ['T'], label: 'Cycle surface theme' },
                  { keys: ['V'], label: 'Live video switcher' },
                  { keys: ['G'], label: '3×3 quick visual grid' },
                  { keys: ['L'], label: 'Inline desktop lyrics' },
                  { keys: ['P'], label: 'Playlists & importer' },
                  { keys: ['D'], label: 'Clear desk clock mode' },
                  { keys: ['F11'], label: 'Toggle fullscreen' },
                  { keys: ['M'], label: 'Mute / Unmute' },
                  { keys: ['/'], label: 'Universal search' },
                  { keys: ['Esc'], label: 'Close overlay / panel' },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-2 py-1 border-b border-white/[0.06]">
                    <span className="text-white/75">{row.label}</span>
                    <span className="flex items-center gap-1 shrink-0">
                      {row.keys.map((k) => (
                        <kbd key={k} className="kbd-cap">
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="text-[11px] text-white/50 flex items-center justify-between pt-1">
              <span>MIT License · Built for desktop & fullscreen screens</span>
              <button
                type="button"
                onClick={() => {
                  setShortcutsOpen(false);
                  setOnboardingOpen(true);
                }}
                style={{ color: accentHex }}
                className="font-semibold hover:underline"
              >
                Replay Setup Guide
              </button>
            </div>
          </div>
        </div>
      )}

      {/* First-Run Interactive Onboarding Tutorial */}
      <OnboardingModal
        open={onboardingOpen}
        settings={settings}
        accentHex={accentHex}
        onUpdate={updateSettings}
        onTogglePlatformLink={handleTogglePlatformLink}
        onFinish={completeOnboarding}
      />

      <LanConnectModal
        open={lanModalOpen}
        accentHex={accentHex}
        isNativeApp={false}
        lanInfo={lanInfo}
        connectedHostUrl={connectedHostUrl}
        connectedHostName={connectedHostName}
        remoteStatus={remoteStatus}
        connectedRemotesCount={connectedRemotesCount}
        recentHosts={recentLanHosts}
        onConnectToHost={handleConnectToLanHost}
        onDisconnectHost={handleDisconnectLanHost}
        onRefreshLanInfo={refreshLanInfo}
        onClose={() => setLanModalOpen(false)}
      />

      {/* Non-blocking live Toast Feedback */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-6 right-6 ${
            settingsOpen ? 'md:right-[416px]' : ''
          } z-50 glass-pill rounded-full px-4 py-2 text-xs font-medium text-white shadow-2xl pointer-events-none transition-all duration-300`}
        >
          {toastMsg}
        </div>
      )}

      {globalDrag && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center pointer-events-none">
          <div
            style={{ borderColor: accentHex }}
            className="rounded-3xl border-2 border-dashed px-12 py-10 text-center"
          >
            <div className="text-xl font-bold text-white">Drop audio or MP4/WebM video</div>
            <div className="text-xs text-white/65 mt-1">Audio plays immediately · Video becomes live wallpaper</div>
          </div>
        </div>
      )}
    </main>
  );
}

export default App;
