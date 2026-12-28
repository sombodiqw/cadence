import { ChevronLeft, ChevronRight, Film, HelpCircle, Keyboard, ListMusic, Library, Palette, Search, Settings as SettingsIcon, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from './audio/AudioEngine';
import { BackdropCanvas } from './components/BackdropCanvas';
import { CadenceLogo } from './components/BrandIcons';
import { EdgeLightCanvas } from './components/EdgeLightCanvas';
import { EmptyStage } from './components/EmptyStage';
import { EqPopover } from './components/EqPopover';
import { InlineStageLyrics } from './components/InlineStageLyrics';
import { LiveDockBadge } from './components/LiveDockBadge';
import { LyricsOverlay } from './components/LyricsOverlay';
import { OnboardingModal } from './components/OnboardingModal';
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
  PocketSkin,
  ShowcaseSkin,
  SpotlightSkin,
  TileSkin,
  VisionSkin,
} from './components/skins/SpatialAndCornerSkins';
import {
  DEFAULT_SETTINGS,
  DesktopSticker,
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
import { extractAlbumColors } from './utils/colorExtract';
import { getStrings } from './utils/i18n';
import { makeLocalCover } from './utils/localCover';
import { getActiveLyricIndex } from './utils/lrc';
import {
  ListeningHistoryEntry,
  fetchSmartNextTracks,
  loadListeningHistory,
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<SettingsFocusTarget>(null);
  const [standbyActive, setStandbyActive] = useState(false);
  const [videoSwitcherOpen, setVideoSwitcherOpen] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [playlistsOpen, setPlaylistsOpen] = useState(false);
  const [playlistsTab, setPlaylistsTab] = useState<'playlists' | 'accounts'>('playlists');
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const [gridPickerOpen, setGridPickerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(() => {
    try {
      return localStorage.getItem(ONBOARDED_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [lyricsFullscreen, setLyricsFullscreen] = useState(false);
  const [globalDrag, setGlobalDrag] = useState(false);

  // Toast feedback state
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Live video wallpaper state
  const [matchedVideos, setMatchedVideos] = useState<VideoWallpaperItem[]>([]);
  const [activeVideo, setActiveVideo] = useState<VideoWallpaperItem | null>(null);
  const [videoPinnedManual, setVideoPinnedManual] = useState(false);
  const [videosLoading, setVideosLoading] = useState(false);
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
  const lastSmartSeedRef = useRef<string>('');
  const lastActivityRef = useRef<number>(Date.now());
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const resolveAbortRef = useRef<AbortController | null>(null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const lastRecordedTrackIdRef = useRef<string>('');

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
  const isYouTubeTrack = Boolean(activeTrack.youtubeVideoId);
  const nextTrack: Track | null = useMemo(() => {
    if (tracks.length <= 1 || activeIndex < 0) return null;
    if (activeIndex + 1 < tracks.length) return tracks[activeIndex + 1];
    if (settings.repeatMode === 'all') return tracks[0];
    return null;
  }, [tracks, activeIndex, settings.repeatMode]);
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

  // Auto-fetch real music video wallpaper for the active track
  useEffect(() => {
    if (!hasTracks || activeTrack.id === IDLE_TRACK.id) {
      setActiveVideo(null);
      setMatchedVideos([]);
      return;
    }
    if (!settings.videoEnabled || !settings.videoAutoMatch || videoPinnedManual) return;

    // If the active track itself is a full YouTube track, its own synced live video IS the background!
    if (activeTrack.youtubeVideoId) {
      const ownVideo: VideoWallpaperItem = {
        id: `ytv-${activeTrack.youtubeVideoId}`,
        title: activeTrack.title,
        artist: activeTrack.artist,
        youtubeVideoId: activeTrack.youtubeVideoId,
        posterUrl: activeTrack.coverUrl,
        source: 'music-video',
      };
      setActiveVideo(ownVideo);
      setMatchedVideos((prev) =>
        prev.some((v) => v.youtubeVideoId === activeTrack.youtubeVideoId) ? prev : [ownVideo, ...prev.slice(0, 8)],
      );
      return;
    }

    const ctrl = new AbortController();
    const query = `${activeTrack.artist} ${activeTrack.title}`;
    setVideosLoading(true);
    void searchMusicVideos(query, ctrl.signal)
      .then((list) => {
        if (ctrl.signal.aborted) return;
        setMatchedVideos(list);
        setActiveVideo(list.length > 0 ? list[0] : null);
      })
      .catch(() => {
        // Offline fallback gracefully uses BackdropCanvas
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setVideosLoading(false);
      });

    return () => ctrl.abort();
  }, [hasTracks, activeTrack.id, activeTrack.artist, activeTrack.title, activeTrack.youtubeVideoId, activeTrack.coverUrl, settings.videoEnabled, settings.videoAutoMatch, videoPinnedManual]);

  // Hydrate AudioEngine cleanly once on mount (instance stores fine FX before AudioContext exists)
  useEffect(() => {
    audioEngine.setVolume(settings.volume, settings.muted);
    audioEngine.setEqBands(settings.eqBands);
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
      setIsPlaying(false);
      showToast(msg);
    });
    if (hasTracks && !activeTrack.youtubeVideoId && (activeTrack.audioUrl || activeTrack.synth)) {
      audioEngine.loadTrack(activeTrack, settings.startAt15s ? 15 : 0, false);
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
    setListeningHistory((prev) => recordTrackPlay(prev, activeTrack));
  }, [isPlaying, hasTracks, activeTrack]);

  // Smart Shuffle: automatically link taste-matched next songs into the queue without user adding them
  const enqueueSmartPicks = useCallback(
    async (options?: { force?: boolean; autoPlayFirst?: boolean; replaceSmartTail?: boolean }) => {
      if (smartFetchInFlightRef.current) return;
      smartFetchInFlightRef.current = true;
      setSmartLoading(true);
      try {
        const seedTrack = hasTracks && activeTrack.id !== IDLE_TRACK.id ? activeTrack : null;
        const existingIds = tracks.map((t) => t.id);
        const picks = await fetchSmartNextTracks({
          currentTrack: seedTrack,
          history: listeningHistory,
          existingQueueIds: existingIds,
          limit: 5,
        });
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
          if (first.youtubeVideoId) {
            audioEngine.pause();
            setVideoPinnedManual(false);
            setIsPlaying(true);
          } else if (first.audioUrl) {
            ytStageRef.current?.pause();
            audioEngine.loadTrack(first, 0, true);
            setIsPlaying(true);
          }
          showToast(`Smart Shuffle playing "${first.title}"`);
        } else if (options?.force) {
          showToast(`Linked ${picks.length} Smart Shuffle songs into queue`);
        }
      } catch {
        lastSmartSeedRef.current = '';
        if (options?.force) showToast('Smart Shuffle unavailable offline');
      } finally {
        smartFetchInFlightRef.current = false;
        setSmartLoading(false);
      }
    },
    [hasTracks, activeTrack, tracks, listeningHistory, showToast],
  );

  useEffect(() => {
    if (!settings.smartShuffle || !hasTracks || activeTrack.id === IDLE_TRACK.id) return;
    const remaining = activeIndex >= 0 ? tracks.length - 1 - activeIndex : 0;
    const seedKey = `${activeTrack.id}:${tracks.length}`;
    if (remaining < 3 && !smartFetchInFlightRef.current && lastSmartSeedRef.current !== seedKey) {
      lastSmartSeedRef.current = seedKey;
      void enqueueSmartPicks();
    }
  }, [settings.smartShuffle, hasTracks, activeTrack.id, activeIndex, tracks.length, enqueueSmartPicks]);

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
            const res = await syncAccountPlaylists(acct);
            syncedPlaylistCount += res.playlists.length;
            setPlaylists((prev) => mergeSyncedPlaylists(prev, res.playlists));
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
    [connectedAccounts, showToast],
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
        setPlaylists((prev) => mergeSyncedPlaylists(prev, res.playlists));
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
      setConnectedAccounts((prev) => prev.filter((a) => a.id !== accountId));
      showToast('Account disconnected');
    },
    [showToast],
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

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      if (activeTrack.youtubeVideoId && ytStageRef.current) {
        setCurrentTime(ytStageRef.current.getCurrentTime());
      } else {
        setCurrentTime(audioEngine.getCurrentTime());
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [isPlaying, activeTrack.youtubeVideoId]);

  const resolveAndPlayTrack = useCallback(
    (track: Track, options?: { autoPlay?: boolean; toastText?: string }) => {
      const autoPlay = options?.autoPlay ?? true;
      resolveAbortRef.current?.abort();
      const ctrl = new AbortController();
      resolveAbortRef.current = ctrl;

      audioEngine.pause();
      ytStageRef.current?.pause();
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
              setVideoPinnedManual(false);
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
    [showToast],
  );

  const selectAndPlay = useCallback(
    (id: string, autoPlay = true, trackList?: Track[]) => {
      const sourceTracks = trackList ?? tracks;
      const nextTrack = sourceTracks.find((t) => t.id === id);
      if (!nextTrack) return;
      resolveAbortRef.current?.abort();
      activeIdRef.current = id;
      setActiveId(id);
      const startSec = settings.startAt15s && nextTrack.durationSec > 45 ? 15 : 0;
      setCurrentTime(startSec);
      if (nextTrack.youtubeVideoId) {
        audioEngine.pause();
        setVideoPinnedManual(false);
        setIsPlaying(autoPlay);
      } else if (!nextTrack.audioUrl && !nextTrack.synth) {
        // Imported playlist track (e.g. Spotify/M3U) without a resolved video yet -> auto-resolve on demand
        resolveAndPlayTrack(nextTrack, { autoPlay });
      } else {
        ytStageRef.current?.pause();
        audioEngine.loadTrack(nextTrack, startSec, autoPlay);
        setIsPlaying(autoPlay);
      }
    },
    [tracks, settings.startAt15s, resolveAndPlayTrack],
  );

  const pickNextIndex = useCallback((): number => {
    if (tracks.length <= 1) return 0;
    if (settings.shuffle) {
      let idx = activeIndex;
      while (idx === activeIndex) {
        idx = Math.floor(Math.random() * tracks.length);
      }
      return idx;
    }
    return (activeIndex + 1) % tracks.length;
  }, [tracks.length, settings.shuffle, activeIndex]);

  // Manual Next always advances (even in repeatMode: 'one')
  const handleNext = useCallback(() => {
    if (tracks.length === 0) return;
    selectAndPlay(tracks[pickNextIndex()].id, true);
  }, [tracks, pickNextIndex, selectAndPlay]);

  const handlePrev = useCallback(() => {
    if (tracks.length === 0) return;
    const elapsed = isYouTubeTrack
      ? ytStageRef.current?.getCurrentTime() ?? currentTimeRef.current
      : audioEngine.getCurrentTime();
    if (elapsed > 4) {
      if (isYouTubeTrack) {
        ytStageRef.current?.seek(0);
      } else {
        audioEngine.seek(0);
      }
      setCurrentTime(0);
      return;
    }
    const prevIdx = (activeIndex - 1 + tracks.length) % tracks.length;
    selectAndPlay(tracks[prevIdx].id, true);
  }, [tracks, activeIndex, selectAndPlay, isYouTubeTrack]);

  const handleTrackEnded = useCallback(() => {
    if (settings.repeatMode === 'one') {
      if (isYouTubeTrack) {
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
    if (settings.repeatMode === 'off' && !settings.shuffle && activeIndex === tracks.length - 1) {
      if (settings.smartShuffle) {
        void enqueueSmartPicks({ autoPlayFirst: true });
        return;
      }
      audioEngine.pause();
      ytStageRef.current?.pause();
      setIsPlaying(false);
      return;
    }
    if (tracks.length > 0) {
      selectAndPlay(tracks[pickNextIndex()].id, true);
    }
  }, [settings.repeatMode, settings.shuffle, settings.smartShuffle, activeIndex, tracks, pickNextIndex, selectAndPlay, isYouTubeTrack, enqueueSmartPicks]);

  // Auto-end handler for AudioEngine
  useEffect(() => {
    audioEngine.setOnEnded(handleTrackEnded);
  }, [handleTrackEnded]);

  const handleTogglePlay = useCallback(() => {
    if (!hasTracks) {
      if (listeningHistory.length > 0 && settings.smartShuffle) {
        void enqueueSmartPicks({ force: true, autoPlayFirst: true });
      } else {
        setSearchOpen(true);
      }
      return;
    }
    if (isYouTubeTrack) {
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
      setIsPlaying(true);
      void audioEngine.play().then((ok) => {
        if (!ok) setIsPlaying(false);
      });
    }
  }, [hasTracks, listeningHistory.length, settings.smartShuffle, enqueueSmartPicks, isPlaying, isYouTubeTrack]);

  const handleSeek = useCallback(
    (sec: number) => {
      if (isYouTubeTrack) {
        ytStageRef.current?.seek(sec);
      } else {
        audioEngine.seek(sec);
      }
      setCurrentTime(sec);
    },
    [isYouTubeTrack],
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
        setCurrentTime(0);
        if (track.youtubeVideoId) {
          audioEngine.pause();
          setVideoPinnedManual(false);
          setIsPlaying(true);
        } else if (!track.audioUrl && !track.synth) {
          resolveAndPlayTrack(track, { autoPlay: true });
        } else {
          ytStageRef.current?.pause();
          audioEngine.loadTrack(track, 0, true);
          setIsPlaying(true);
        }
      } else if (mode === 'next') {
        showToast(`Playing next: ${track.title}`);
      } else {
        showToast(`Added to queue: ${track.title}`);
      }
    },
    [activeId, showToast, resolveAndPlayTrack],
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
      setActiveId(id);
      audioEngine.loadTrack(newTrack, 0, true);
      setIsPlaying(true);
      showToast(`Streaming: ${title}`);
    },
    [tracks.length, showToast],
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
      updateSettings({ videoEnabled: true });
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
      setActiveId(first.id);
      audioEngine.loadTrack(first, 0, true);
      setIsPlaying(true);
      showToast(`Added ${added.length} local track${added.length > 1 ? 's' : ''}`);
    },
    [tracks.length, handleUploadLocalVideo, showToast],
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
          updateSettings({ videoEnabled: true });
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
      updateSettings({ eqBands: next });
    },
    [settings.eqBands, updateSettings],
  );

  const handleSelectFxPreset = useCallback(
    (preset: FxPreset) => {
      const res = audioEngine.applyFxPreset(preset, true);
      updateSettings({
        fxPreset: preset,
        eqBands: res.eq,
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
      if (isYouTubeTrack) {
        ytStageRef.current?.play();
        setIsPlaying(true);
      } else {
        void audioEngine.play().then((ok) => setIsPlaying(ok));
      }
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      if (isYouTubeTrack) {
        ytStageRef.current?.pause();
      } else {
        audioEngine.pause();
      }
      setIsPlaying(false);
    });
    navigator.mediaSession.setActionHandler('previoustrack', handlePrev);
    navigator.mediaSession.setActionHandler('nexttrack', handleNext);
  }, [activeTrack, isYouTubeTrack, handlePrev, handleNext]);

  const handlePlayPlaylist = useCallback(
    (playlist: UserPlaylist, startTrackId?: string) => {
      if (playlist.tracks.length === 0) return;
      const linkedTracks: Track[] = playlist.tracks.map((t) => ({ ...t, addedBy: 'playlist' }));
      setTracks(linkedTracks);
      const target = linkedTracks.find((t) => t.id === startTrackId) ?? linkedTracks[0];
      resolveAbortRef.current?.abort();
      activeIdRef.current = target.id;
      setActiveId(target.id);
      setCurrentTime(0);
      if (target.youtubeVideoId) {
        audioEngine.pause();
        setVideoPinnedManual(false);
        setIsPlaying(true);
      } else if (target.audioUrl || target.synth) {
        ytStageRef.current?.pause();
        audioEngine.loadTrack(target, 0, true);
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
    [showToast, resolveAndPlayTrack],
  );

  // Keyboard shortcuts: Standby consumes waking key, Escape closes single topmost layer, Space works with Settings open
  useEffect(() => {
    const blockingModalOpen =
      searchOpen ||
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
          try {
            localStorage.setItem(ONBOARDED_KEY, '1');
          } catch {
            // ignore
          }
          setOnboardingOpen(false);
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
        setLyricsFullscreen(false);
        updateSettings({ lyricsEnabled: !settings.lyricsEnabled });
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
    settings.lyricsEnabled,
    settings.clearDesk,
    settings.muted,
    updateSettings,
  ]);

  const activeOffsetMs = lyricOffsets[activeTrack.id] ?? 0;
  const activeLyricIdx = getActiveLyricIndex(activeTrack.lyrics, currentTime, activeOffsetMs);
  const activeLyricText = activeLyricIdx >= 0 ? activeTrack.lyrics[activeLyricIdx]?.text ?? null : null;

  // Beat-reactive energy provider: live Web Audio FFT for audioEngine tracks + rhythmic musical pulse for YouTube full-track mode
  const getMetrics = useCallback(() => {
    if (isYouTubeTrack) {
      if (!isPlaying) return { bass: 0, mid: 0, treble: 0, energy: 0, peak: false };
      const now = performance.now() / 1000;
      const beatCycle = (now * 2.15) % 1; // ~129 BPM trap/electronic groove pulse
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
  }, [isYouTubeTrack, isPlaying]);

  // Determine which video renders in the live background
  const activeYouTubeId = isYouTubeTrack
    ? activeTrack.youtubeVideoId!
    : settings.videoEnabled && activeVideo?.youtubeVideoId
      ? activeVideo.youtubeVideoId
      : null;

  const ytStageMode: 'track' | 'wallpaper' = isYouTubeTrack ? 'track' : 'wallpaper';
  const ytVideoVisible =
    settings.videoEnabled && (!settings.videoPauseOnAudioPause || isPlaying);

  // Load YouTube storyboard color timeline whenever a music video is active & video-light sync is on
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
    liveVideoSampleRef.current = { ts: 0, palette: null };
  }, []);

  const getVideoPalette = useCallback(() => {
    if (!settings.edgeSyncToVideo || !settings.videoEnabled) return null;

    // 1. Direct HTML5 <video> element (local MP4/WebM): sample real live video pixels at ~10 FPS
    const videoEl = liveVideoElRef.current;
    if (videoEl && !activeYouTubeId && !videoEl.paused) {
      const now = performance.now();
      if (now - liveVideoSampleRef.current.ts > 95) {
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

    // 2. YouTube music video: interpolate pre-sampled storyboard frames at exact live playback second
    if (activeYouTubeId && ytVideoTimelineRef.current.videoId === activeYouTubeId && ytVideoTimelineRef.current.data) {
      const tSec = ytStageRef.current?.getCurrentTime() ?? currentTimeRef.current;
      return interpolateVideoPalette(
        ytVideoTimelineRef.current.data,
        tSec,
        activeTrack.durationSec || 180,
      );
    }

    return null;
  }, [settings.edgeSyncToVideo, settings.videoEnabled, activeYouTubeId, activeTrack.durationSec]);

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
          audioEngine.pause();
          ytStageRef.current?.pause();
          activeIdRef.current = '';
          setActiveId('');
          setIsPlaying(false);
          setCurrentTime(0);
        }
      }
    },
    [tracks, activeId, isPlaying, selectAndPlay],
  );

  const handleToggleSmartShuffle = useCallback(() => {
    const next = !settings.smartShuffle;
    updateSettings({ smartShuffle: next });
    showToast(next ? 'Smart Shuffle on — auto-queuing similar songs' : 'Smart Shuffle off');
    if (next) {
      lastSmartSeedRef.current = '';
      const remaining = activeIndex >= 0 ? tracks.length - 1 - activeIndex : 0;
      if (hasTracks && remaining < 3) {
        void enqueueSmartPicks();
      }
    }
  }, [settings.smartShuffle, updateSettings, showToast, activeIndex, tracks.length, hasTracks, enqueueSmartPicks]);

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
    (settings.lyricsEnabled && !lyricsFullscreen && !settings.clearDesk && hasTracks) ||
    (settingsOpen && settingsFocus === 'lyrics');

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
      setLyricsFullscreen(false);
      updateSettings({ lyricsEnabled: !settings.lyricsEnabled });
    },
    onToggleEq: () => setEqOpen((v) => !v),
    onToggleClearDesk: () => updateSettings({ clearDesk: !settings.clearDesk }),
    onChangeVolume: (v) => updateSettings({ volume: v, muted: v === 0 }),
    onToggleMute: () => updateSettings({ muted: !settings.muted }),
    onOpenQueue: () => setQueueDrawerOpen(true),
    onOpenSearch: () => setSearchOpen(true),
    onOpenSettings: () => setSettingsOpen(true),
    onShuffleQueue: handleShuffleQueue,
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
    }
  };

  const currentSkinMeta = SKIN_META[currentSkinIndex] ?? SKIN_META[0];
  const currentThemeMeta = THEME_META[currentThemeIndex] ?? THEME_META[0];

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
        wallpaperStyle={settings.wallpaperStyle === 'video' ? 'cinema' : settings.wallpaperStyle}
        isPlaying={isPlaying}
        optimized={settings.optimizedMode}
        getMetrics={getMetrics}
      />

      {/* Real Live Music-Video Background: YouTube full-track/official video OR local/MP4 video */}
      <YouTubeStage
        ref={ytStageRef}
        videoId={activeYouTubeId}
        mode={ytStageMode}
        isPlaying={isPlaying}
        videoVisible={ytVideoVisible}
        volume={settings.volume}
        muted={settings.muted}
        playbackRate={settings.fxSpeed}
        dim={settings.videoDim}
        blurPx={settings.videoBlur}
        startSec={settings.startAt15s && activeTrack.durationSec > 45 ? 15 : 0}
        onDuration={(dur) => {
          if (isYouTubeTrack) {
            setTracks((prev) =>
              prev.map((t) => (t.id === activeTrack.id ? { ...t, durationSec: dur } : t)),
            );
          }
        }}
        onEnded={handleTrackEnded}
        onError={(msg) => {
          setIsPlaying(false);
          showToast(msg);
        }}
      />

      {!activeYouTubeId && (
        <VideoBackdrop
          video={activeVideo}
          enabled={settings.videoEnabled}
          isPlaying={isPlaying}
          pauseOnAudioPause={settings.videoPauseOnAudioPause}
          dim={settings.videoDim}
          blurPx={settings.videoBlur}
          onVideoElement={handleVideoElement}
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
              title={`Live video wallpaper: ${settings.videoEnabled ? 'On' : 'Off'} (V)`}
              aria-label="Open live video wallpaper switcher"
              className="glass-pill rounded-full px-2.5 py-1.5 flex items-center gap-1.5 text-xs text-white/85 hover:text-white transition-colors shrink-0"
            >
              <span
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: settings.videoEnabled ? '#34d399' : 'rgba(255,255,255,0.28)' }}
              />
              <Film className="h-3.5 w-3.5 shrink-0" style={{ color: settings.videoEnabled ? accentHex : undefined }} />
              {!settingsOpen && <span className="hidden sm:inline">{ui.videoWallpaper}</span>}
            </button>

            <button
              type="button"
              onClick={() => {
                setPlaylistsTab('playlists');
                setPlaylistsOpen(true);
              }}
              title="Playlists & Connected Accounts (P)"
              aria-label="Open playlists and connected accounts"
              className="glass-pill rounded-full px-2.5 py-1.5 flex items-center gap-1.5 text-xs text-white/85 hover:text-white transition-colors shrink-0"
            >
              <Library className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />
              {!settingsOpen && <span className="hidden md:inline">Playlists</span>}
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
            onStartSmartRadio={() => void enqueueSmartPicks({ force: true, autoPlayFirst: true })}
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
        open={settings.lyricsEnabled && lyricsFullscreen && !settings.clearDesk && hasTracks}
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
          setActiveVideo(v);
          setVideoPinnedManual(true);
          updateSettings({ videoEnabled: true });
          setGridPickerOpen(false);
          showToast(`Video: ${v.title}`);
        }}
        onClose={() => setGridPickerOpen(false)}
      />

      <EqPopover
        open={eqOpen && !settings.clearDesk}
        eqBands={settings.eqBands}
        fxPreset={settings.fxPreset}
        fxSpeed={settings.fxSpeed}
        fxReverb={settings.fxReverb}
        fxEcho={settings.fxEcho}
        fx8D={settings.fx8D}
        accentHex={accentHex}
        onChangeBand={handleChangeEqBand}
        onSelectPreset={handleSelectFxPreset}
        onChangeFineFx={handleChangeFineFx}
        onReset={() => handleSelectFxPreset('flat')}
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
        onClose={() => setSearchOpen(false)}
      />

      <VideoSwitcherModal
        open={videoSwitcherOpen}
        videos={matchedVideos}
        savedVideos={savedVideos}
        activeVideo={activeVideo}
        videoEnabled={settings.videoEnabled}
        accentHex={accentHex}
        loading={videosLoading}
        onSelectVideo={(v) => {
          setActiveVideo(v);
          setVideoPinnedManual(true);
          updateSettings({ videoEnabled: true });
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
          updateSettings({ videoAutoMatch: true, videoEnabled: true });
          showToast('Auto-matching video to active track');
        }}
        onToggleVideoEnabled={() => {
          const next = !settings.videoEnabled;
          updateSettings({ videoEnabled: next });
          showToast(next ? 'Video wallpaper turned on' : 'Video wallpaper turned off');
        }}
        onClose={() => setVideoSwitcherOpen(false)}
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
        onFocusChange={setSettingsFocus}
        onUpdate={updateSettings}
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
                      v1.1.0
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
        onFinish={(nextAction) => {
          try {
            localStorage.setItem(ONBOARDED_KEY, '1');
          } catch {
            // ignore
          }
          setOnboardingOpen(false);
          if (nextAction === 'search') setSearchOpen(true);
          if (nextAction === 'playlists') setPlaylistsOpen(true);
        }}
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
