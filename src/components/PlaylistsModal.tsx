import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FolderUp,
  KeyRound,
  Link2,
  ListMusic,
  Loader2,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Unlink,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { IDLE_TRACK, MusicSource, Track, UserPlaylist } from '../types';
import { deterministicPalette } from '../utils/colorExtract';
import { formatTime } from '../utils/lrc';
import { PlatformIcon } from './BrandIcons';

export interface AccountSummary {
  id: string;
  platform: 'spotify' | 'youtube' | 'deezer';
  handle: string;
  displayName: string;
  avatarUrl?: string;
  lastSyncedAt?: number;
  autoSync: boolean;
}

interface Props {
  open: boolean;
  initialTab?: 'playlists' | 'accounts';
  playlists: UserPlaylist[];
  currentQueue: Track[];
  activeTrack: Track;
  accentHex: string;
  connectedAccounts: AccountSummary[];
  syncingAccounts: boolean;
  isDesktopApp?: boolean;
  privateAuthStatus?: {
    youtube?: { connected: boolean; displayName?: string };
    spotify?: { connected: boolean; displayName?: string };
    googleOAuthBuiltIn?: boolean;
  };
  onSignInPrivateAccount?: (provider: 'youtube' | 'spotify') => Promise<void>;
  onQuickConnectSession?: (provider: 'youtube' | 'spotify', raw: string) => Promise<void>;
  onOpenExternalUrl?: (url: string) => void;
  onStartGoogleBrowserOAuth?: (clientId?: string, clientSecret?: string) => Promise<void>;
  onSignOutPrivateAccount?: (provider: 'youtube' | 'spotify') => Promise<void>;
  onSyncPrivateAccount?: (provider: 'youtube' | 'spotify') => Promise<void>;
  onConnectAccount: (platform: 'spotify' | 'youtube' | 'deezer', handle: string) => Promise<void>;
  onDisconnectAccount: (accountId: string) => void;
  onSyncAccount: (accountId?: string) => Promise<void>;
  onToggleAccountAutoSync: (accountId: string) => void;
  onStartSpotifyOAuth: (clientId: string) => void;
  onCreatePlaylist: (name: string, tracks: Track[], source: UserPlaylist['source'], sourceUrl?: string) => void;
  onDeletePlaylist: (id: string) => void;
  onPlayPlaylist: (playlist: UserPlaylist, startTrackId?: string) => void;
  onAddTrackToPlaylist: (playlistId: string, track: Track) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

function playlistSourceToIcon(source: UserPlaylist['source']): MusicSource {
  if (source === 'youtube' || source === 'spotify' || source === 'deezer') return source;
  if (source === 'file') return 'local';
  return 'all';
}

function formatSyncTime(ts?: number): string {
  if (!ts) return 'Not synced yet';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Synced just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Synced ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Synced ${hrs}h ago`;
  return `Synced ${new Date(ts).toLocaleDateString()}`;
}

function extractTakeoutYouTubeIds(raw: string): string[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headerIdx = lines.findIndex((l) => /^video\s*id\b/i.test(l.replace(/^"|"$/g, '')));
  if (headerIdx === -1) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const firstCol = lines[i].split(',')[0]?.replace(/^"|"$/g, '').trim() ?? '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(firstCol) && !seen.has(firstCol)) {
      seen.add(firstCol);
      ids.push(firstCol);
    }
  }
  return ids.slice(0, 60);
}

function parsePlaylistText(raw: string, filename: string): Track[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#EXTM3U'));

  const parsed: Track[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('#EXTINF:')) {
      const label = line.split(',').slice(1).join(',').trim();
      if (!label) continue;
      const parts = label.split(/\s+[-–—]\s+/);
      const artist = parts.length >= 2 ? parts[0].trim() : 'Imported';
      const title = parts.length >= 2 ? parts.slice(1).join(' - ').trim() : label;
      const pal = deterministicPalette(`${artist}-${title}`);
      parsed.push({
        id: `imp-${Date.now()}-${i}`,
        title,
        artist,
        album: filename,
        year: new Date().getFullYear(),
        durationSec: 180,
        coverUrl: '',
        accentHex: pal.accentHex,
        secondaryHex: pal.secondaryHex,
        backdropGradient: pal.backdropGradient,
        source: 'library',
        lyrics: [],
      });
    } else if (!line.startsWith('#') && !/^https?:\/\//i.test(line) && !/^[a-z]:\\/i.test(line)) {
      const commaParts = line.includes(',') && !line.includes(' - ') ? line.split(',') : null;
      const dashParts = line.split(/\s+[-–—]\s+/);
      let artist = 'Imported';
      let title = line;
      if (commaParts && commaParts.length >= 2) {
        title = commaParts[0].replace(/^"|"$/g, '').trim();
        artist = commaParts[1].replace(/^"|"$/g, '').trim();
      } else if (dashParts.length >= 2) {
        artist = dashParts[0].trim();
        title = dashParts.slice(1).join(' - ').trim();
      }
      if (!title || title.toLowerCase() === 'title' || title.toLowerCase() === 'track name') continue;
      const pal = deterministicPalette(`${artist}-${title}`);
      parsed.push({
        id: `imp-${Date.now()}-${i}`,
        title,
        artist,
        album: filename,
        year: new Date().getFullYear(),
        durationSec: 180,
        coverUrl: '',
        accentHex: pal.accentHex,
        secondaryHex: pal.secondaryHex,
        backdropGradient: pal.backdropGradient,
        source: 'library',
        lyrics: [],
      });
    }
  }
  return parsed.slice(0, 80);
}

const PLATFORM_FORM_META: Array<{
  id: 'youtube' | 'deezer' | 'spotify';
  name: string;
  description: string;
  placeholder: string;
}> = [
  {
    id: 'youtube',
    name: 'YouTube & YouTube Music',
    description: 'Pulls all public playlists from your channel automatically.',
    placeholder: '@handle or youtube.com/@username',
  },
  {
    id: 'deezer',
    name: 'Deezer',
    description: 'Syncs all your playlists and Loved Tracks automatically.',
    placeholder: 'Username, profile ID, or deezer.com/profile/…',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    description: 'Syncs public playlists from your Spotify profile.',
    placeholder: 'Username or open.spotify.com/user/…',
  },
];

export function PlaylistsModal({
  open,
  initialTab = 'playlists',
  playlists,
  currentQueue,
  activeTrack,
  accentHex,
  connectedAccounts,
  syncingAccounts,
  isDesktopApp = false,
  privateAuthStatus,
  onSignInPrivateAccount,
  onQuickConnectSession,
  onOpenExternalUrl,
  onStartGoogleBrowserOAuth,
  onSignOutPrivateAccount,
  onSyncPrivateAccount,
  onConnectAccount,
  onDisconnectAccount,
  onSyncAccount,
  onToggleAccountAutoSync,
  onStartSpotifyOAuth,
  onCreatePlaylist,
  onDeletePlaylist,
  onPlayPlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onToast,
  onClose,
}: Props) {
  const [tab, setTab] = useState<'playlists' | 'accounts'>(initialTab);
  const [selectedId, setSelectedId] = useState<string | null>(playlists[0]?.id ?? null);
  const [newName, setNewName] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Connected accounts state
  const [handles, setHandles] = useState<Record<'youtube' | 'deezer' | 'spotify', string>>({
    youtube: '',
    deezer: '',
    spotify: '',
  });
  const [connectingPlatform, setConnectingPlatform] = useState<'youtube' | 'deezer' | 'spotify' | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [oauthOpen, setOauthOpen] = useState(false);
  const [spotifyClientId, setSpotifyClientId] = useState('');
  const [quickConnectProvider, setQuickConnectProvider] = useState<'youtube' | 'spotify' | null>(null);
  const [quickSessionInput, setQuickSessionInput] = useState('');
  const [googleOauthOpen, setGoogleOauthOpen] = useState(false);
  const [googleClientId, setGoogleClientId] = useState(() => {
    try {
      return localStorage.getItem('cadence.google.clientId') ?? '';
    } catch {
      return '';
    }
  });
  const [googleClientSecret, setGoogleClientSecret] = useState(() => {
    try {
      return localStorage.getItem('cadence.google.clientSecret') ?? '';
    } catch {
      return '';
    }
  });
  const [copiedGoogleRedirect, setCopiedGoogleRedirect] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [privateBusy, setPrivateBusy] = useState<'youtube' | 'spotify' | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setImportError(null);
      setAccountError(null);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const isIdle = activeTrack.id === IDLE_TRACK.id;
  const selected = playlists.find((p) => p.id === selectedId) ?? playlists[0] ?? null;
  const redirectUri = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = importUrl.trim();
    if (!url) return;
    setImporting(true);
    setImportError(null);
    try {
      const res = await fetch(`/api/import-playlist?url=${encodeURIComponent(url)}`);
      const data = (await res.json()) as {
        name?: string;
        source?: 'youtube' | 'spotify' | 'deezer';
        tracks?: Array<{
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
        error?: string;
      };
      if (!res.ok || !data.tracks || data.tracks.length === 0) {
        throw new Error(data.error || 'No tracks found — make sure the playlist is Public or Unlisted');
      }

      const mapped: Track[] = data.tracks.map((t) => {
        const pal = deterministicPalette(`${t.artist}-${t.title}`);
        return {
          ...t,
          accentHex: pal.accentHex,
          secondaryHex: pal.secondaryHex,
          backdropGradient: pal.backdropGradient,
          lyrics: [],
        };
      });

      const plName = data.name || 'Imported Playlist';
      onCreatePlaylist(plName, mapped, data.source ?? 'youtube', url);
      setImportUrl('');
      onToast(`Imported "${plName}" (${mapped.length} tracks)`);
    } catch (err) {
      setImportError((err as Error).message || 'Could not import playlist');
    } finally {
      setImporting(false);
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const baseName = file.name.replace(/\.[^.]+$/, '');

      // Native Google Takeout YouTube playlist CSV support (works for 100% private playlists with zero OAuth!)
      const takeoutIds = extractTakeoutYouTubeIds(text);
      if (takeoutIds.length > 0) {
        setImporting(true);
        try {
          const res = await fetch(`/api/resolve-video-ids?ids=${encodeURIComponent(takeoutIds.join(','))}`);
          const data = (await res.json().catch(() => ({}))) as { tracks?: Array<Track> };
          const resolved: Track[] = (data.tracks ?? []).map((t) => {
            const pal = deterministicPalette(`${t.artist}-${t.title}`);
            return {
              ...t,
              album: baseName,
              accentHex: pal.accentHex,
              secondaryHex: pal.secondaryHex,
              backdropGradient: pal.backdropGradient,
              lyrics: [],
            };
          });
          if (resolved.length > 0) {
            onCreatePlaylist(baseName, resolved, 'youtube');
            setImportError(null);
            onToast(`Imported private YouTube Takeout "${baseName}" (${resolved.length} tracks)`);
            return;
          }
        } finally {
          setImporting(false);
        }
      }

      const tracks = parsePlaylistText(text, baseName);
      if (tracks.length === 0) {
        setImportError('No tracks detected in file. Use M3U, M3U8, Google Takeout YouTube CSV, or "Artist - Title" lines.');
        return;
      }
      onCreatePlaylist(baseName, tracks, 'file');
      setImportError(null);
      onToast(`Imported "${baseName}" (${tracks.length} tracks)`);
    } catch {
      setImportError('Could not read playlist file');
    }
  };

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed, isIdle ? [] : [activeTrack], 'custom');
    setNewName('');
    onToast(`Created playlist "${trimmed}"`);
  };

  const handleConnectSubmit = async (platform: 'youtube' | 'deezer' | 'spotify', e: React.FormEvent) => {
    e.preventDefault();
    const value = handles[platform].trim();
    if (!value) return;
    setConnectingPlatform(platform);
    setAccountError(null);
    try {
      await onConnectAccount(platform, value);
      setHandles((prev) => ({ ...prev, [platform]: '' }));
    } catch (err) {
      setAccountError((err as Error).message || `Could not connect ${platform} account`);
    } finally {
      setConnectingPlatform(null);
    }
  };

  const handleCopyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedRedirect(true);
      onToast('Copied Redirect URI');
      window.setTimeout(() => setCopiedRedirect(false), 1800);
    } catch {
      onToast('Copy failed — select the URI manually');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Playlists and connected accounts"
      className="fixed inset-0 z-50 menu-backdrop flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="command-surface rounded-3xl w-full max-w-[860px] max-h-[86vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with 2-tab switch */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="inline-flex items-center rounded-xl bg-white/[0.05] border border-white/[0.08] p-1"
              role="tablist"
              aria-label="Library view"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'playlists'}
                onClick={() => setTab('playlists')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 transition ${
                  tab === 'playlists'
                    ? 'bg-white/12 text-white shadow-sm'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <ListMusic className="h-3.5 w-3.5" style={tab === 'playlists' ? { color: accentHex } : undefined} />
                Playlists
                <span className="font-mono-num text-[10px] text-white/45">{playlists.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'accounts'}
                onClick={() => setTab('accounts')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 transition ${
                  tab === 'accounts'
                    ? 'bg-white/12 text-white shadow-sm'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" style={tab === 'accounts' ? { color: accentHex } : undefined} />
                Connected accounts
                {connectedAccounts.length > 0 && (
                  <span className="font-mono-num text-[10px] text-white/55">{connectedAccounts.length}</span>
                )}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlists"
            className="h-8 w-8 rounded-full border border-white/10 bg-white/[0.05] hover:bg-white/12 flex items-center justify-center text-white/75 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {tab === 'playlists' ? (
          <>
            {/* Minimal Import Bar */}
            <div className="px-5 py-3 bg-white/[0.02] border-b border-white/[0.08] flex flex-col gap-2">
              <form onSubmit={handleImportUrl} className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[240px] flex items-center gap-2 rounded-xl bg-white/[0.05] border border-white/10 focus-within:border-white/25 px-3 py-2 transition">
                  <Link2 className="h-3.5 w-3.5 text-white/45 shrink-0" />
                  <input
                    type="url"
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                    placeholder="Paste Spotify, YouTube / YT Music, or Deezer playlist URL…"
                    aria-label="Paste playlist URL"
                    className="flex-1 bg-transparent text-xs text-white placeholder:text-white/45 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={importing || !importUrl.trim()}
                  style={{ backgroundColor: accentHex, color: '#061018' }}
                  className="rounded-xl px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 transition hover:brightness-110 disabled:opacity-45"
                >
                  {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  {importing ? 'Importing…' : 'Import'}
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/10 px-3 py-2 text-xs font-medium text-white/85 flex items-center gap-1.5 transition"
                >
                  <FolderUp className="h-3.5 w-3.5 text-white/65" /> M3U / CSV
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".m3u,.m3u8,.txt,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFile(f);
                    e.target.value = '';
                  }}
                />
              </form>
              {importError && <div className="text-[11px] text-rose-300 px-1">{importError}</div>}
            </div>

            {/* Two-column body: Playlist shelf (left) + Selected tracks (right) */}
            <div className="flex-1 grid grid-cols-1 md:grid-cols-[260px_1fr] min-h-0 overflow-hidden">
              {/* Left shelf */}
              <div className="border-b md:border-b-0 md:border-r border-white/[0.08] p-4 flex flex-col gap-3 overflow-y-auto">
                <button
                  type="button"
                  disabled={currentQueue.length === 0}
                  onClick={() => {
                    const name = `Queue (${new Date().toLocaleDateString()})`;
                    onCreatePlaylist(name, currentQueue, 'custom');
                    onToast(`Saved current queue as "${name}"`);
                  }}
                  className="rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/10 px-3 py-2 text-xs font-medium text-white flex items-center justify-center gap-1.5 transition disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" style={{ color: accentHex }} />
                  Save current queue ({currentQueue.length})
                </button>

                <form onSubmit={handleCreateCustom} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="New playlist name…"
                    aria-label="New playlist name"
                    className="flex-1 min-w-0 rounded-xl bg-white/[0.05] border border-white/10 focus:border-white/25 px-3 py-1.5 text-xs text-white placeholder:text-white/40 focus:outline-none transition"
                  />
                  <button
                    type="submit"
                    disabled={!newName.trim()}
                    aria-label="Create playlist"
                    className="h-8 w-8 rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/12 flex items-center justify-center text-white/85 shrink-0 transition disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </form>

                <div className="flex flex-col gap-1">
                  {playlists.length === 0 ? (
                    <div className="text-center text-xs text-white/50 py-8 px-2">
                      No playlists yet. Paste a link above or{' '}
                      <button
                        type="button"
                        onClick={() => setTab('accounts')}
                        style={{ color: accentHex }}
                        className="underline underline-offset-2 hover:brightness-110"
                      >
                        connect an account
                      </button>
                      .
                    </div>
                  ) : (
                    playlists.map((pl) => {
                      const active = selected?.id === pl.id;
                      return (
                        <div
                          key={pl.id}
                          style={
                            active
                              ? { borderColor: `${accentHex}55`, backgroundColor: 'rgba(255,255,255,0.08)' }
                              : undefined
                          }
                          className={`group rounded-xl border px-2.5 py-2 flex items-center justify-between gap-2 transition ${
                            active
                              ? ''
                              : 'border-transparent hover:bg-white/[0.05]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedId(pl.id)}
                            className="min-w-0 flex-1 text-left flex items-center gap-2.5"
                          >
                            <PlatformIcon source={playlistSourceToIcon(pl.source)} className="h-5 w-5 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-white truncate">{pl.name}</div>
                              <div className="text-[11px] text-white/50 capitalize">
                                {pl.source} · <span className="font-mono-num">{pl.tracks.length}</span>
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePlaylist(pl.id)}
                            aria-label={`Delete ${pl.name}`}
                            className="h-7 w-7 rounded-full flex items-center justify-center text-white/40 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-rose-300 hover:bg-rose-500/15 shrink-0 transition"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right detail panel */}
              <div className="p-4 flex flex-col gap-3 overflow-y-auto">
                {!selected ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-white/50 py-12 px-4">
                    <ListMusic className="h-7 w-7 mb-2.5 opacity-35" />
                    <p className="text-sm font-medium text-white/90">Select or import a playlist</p>
                    <p className="mt-1 max-w-xs text-white/50">
                      Connect a personal account to auto-sync your playlists, or paste any public link above.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                      <div className="min-w-0">
                        <div className="text-base font-semibold text-white truncate">{selected.name}</div>
                        <div className="text-[11px] text-white/55 capitalize">
                          {selected.source} · <span className="font-mono-num">{selected.tracks.length}</span>{' '}
                          {selected.tracks.length === 1 ? 'track' : 'tracks'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isIdle}
                          title={isIdle ? 'Play a song first to add it' : `Add "${activeTrack.title}"`}
                          onClick={() => {
                            if (isIdle) return;
                            onAddTrackToPlaylist(selected.id, activeTrack);
                            onToast(`Added "${activeTrack.title}" to ${selected.name}`);
                          }}
                          className="rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/10 px-3 py-1.5 text-xs font-medium text-white/85 flex items-center gap-1 transition disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add current song
                        </button>
                        <button
                          type="button"
                          disabled={selected.tracks.length === 0}
                          onClick={() => {
                            onPlayPlaylist(selected);
                            onClose();
                          }}
                          style={{ backgroundColor: accentHex, color: '#061018' }}
                          className="rounded-xl px-4 py-1.5 text-xs font-semibold flex items-center gap-1.5 transition hover:brightness-110 disabled:opacity-40"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" /> Play all
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      {selected.tracks.length === 0 ? (
                        <div className="text-center text-xs text-white/45 py-10">
                          This playlist is empty.
                        </div>
                      ) : (
                        selected.tracks.map((t, idx) => (
                          <div
                            key={`${t.id}-${idx}`}
                            className="group flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 hover:bg-white/[0.06] transition"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onPlayPlaylist(selected, t.id);
                                onClose();
                              }}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left"
                            >
                              <span className="w-5 text-[11px] font-mono-num text-white/40 text-right shrink-0">
                                {idx + 1}
                              </span>
                              {t.coverUrl ? (
                                <img
                                  src={t.coverUrl}
                                  alt={t.title}
                                  className="h-9 w-9 rounded-lg object-cover shrink-0 border border-white/10"
                                />
                              ) : (
                                <div className="h-9 w-9 rounded-lg bg-white/[0.06] border border-white/10 flex items-center justify-center text-white/45 shrink-0">
                                  <Music2 className="h-4 w-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-white truncate">{t.title}</div>
                                <div className="text-[11px] text-white/55 truncate">{t.artist}</div>
                              </div>
                            </button>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] font-mono-num text-white/45">
                                {formatTime(t.durationSec)}
                              </span>
                              <button
                                type="button"
                                onClick={() => onRemoveTrackFromPlaylist(selected.id, t.id)}
                                aria-label={`Remove ${t.title} from playlist`}
                                className="h-7 w-7 rounded-full flex items-center justify-center text-white/40 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-rose-300 hover:bg-rose-500/15 transition"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </>
        ) : (
          /* Connected Accounts Tab */
          <div className="flex-1 overflow-y-auto p-5 space-y-6">
            {/* Connected accounts list */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-white/90">Connected accounts</h3>
                  <p className="text-[11px] text-white/50">
                    Playlists stay synced in your library and load straight into the queue.
                  </p>
                </div>
                {connectedAccounts.length > 0 && (
                  <button
                    type="button"
                    disabled={syncingAccounts}
                    onClick={() => void onSyncAccount()}
                    className="rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/10 px-3 py-1.5 text-xs font-medium text-white/85 flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingAccounts ? 'animate-spin' : ''}`} />
                    {syncingAccounts ? 'Syncing…' : 'Sync all'}
                  </button>
                )}
              </div>

              {connectedAccounts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/12 bg-white/[0.02] px-4 py-6 text-center text-xs text-white/50">
                  No accounts connected yet. Link YouTube, Deezer, or Spotify below to sync your playlists automatically.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5">
                  {connectedAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="rounded-2xl border border-white/[0.09] bg-white/[0.03] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          {acc.avatarUrl ? (
                            <img
                              src={acc.avatarUrl}
                              alt={acc.displayName}
                              className="h-9 w-9 rounded-full object-cover border border-white/15"
                            />
                          ) : (
                            <PlatformIcon source={acc.platform} className="h-8 w-8" />
                          )}
                          {acc.avatarUrl && (
                            <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-[#0c0f18] p-0.5">
                              <PlatformIcon source={acc.platform} className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{acc.displayName}</div>
                          <div className="text-[11px] text-white/50 truncate">
                            {acc.handle} · {formatSyncTime(acc.lastSyncedAt)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-2 text-[11px] text-white/70 cursor-pointer select-none">
                          <span>Auto-sync on launch</span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={acc.autoSync}
                            onClick={() => onToggleAccountAutoSync(acc.id)}
                            style={acc.autoSync ? { backgroundColor: accentHex } : undefined}
                            className={`relative h-5 w-9 rounded-full transition-colors ${
                              acc.autoSync ? '' : 'bg-white/15'
                            }`}
                          >
                            <span
                              className={`block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                                acc.autoSync ? 'translate-x-[18px]' : 'translate-x-[3px]'
                              }`}
                            />
                          </button>
                        </label>

                        <button
                          type="button"
                          disabled={syncingAccounts}
                          onClick={() => void onSyncAccount(acc.id)}
                          className="rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white/85 flex items-center gap-1.5 transition disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 ${syncingAccounts ? 'animate-spin' : ''}`} />
                          Sync now
                        </button>

                        <button
                          type="button"
                          onClick={() => onDisconnectAccount(acc.id)}
                          aria-label={`Disconnect ${acc.displayName}`}
                          className="rounded-lg border border-white/10 bg-white/[0.03] hover:bg-rose-500/15 hover:border-rose-400/30 hover:text-rose-200 px-2.5 py-1.5 text-[11px] font-medium text-white/65 flex items-center gap-1 transition"
                        >
                          <Unlink className="h-3 w-3" />
                          Disconnect
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Connect a new account */}
            <section className="space-y-3">
              {/* 1-Click Private Personal Account Sign-In (No public/unlisted playlist requirement!) */}
              {onSignInPrivateAccount && (
                <div className="rounded-2xl border border-white/[0.12] bg-white/[0.04] p-4 space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold text-white">
                      Personal sign-in (private playlists &amp; Liked Music)
                    </h3>
                    <p className="text-[11px] text-white/55 mt-0.5">
                      No API keys, no Client ID, and your playlists stay 100% private (no need to make them public or unlisted).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(['youtube', 'spotify'] as const).map((provider) => {
                      const status = privateAuthStatus?.[provider];
                      const connected = Boolean(status?.connected);
                      const busy = privateBusy === provider;
                      const label = provider === 'youtube' ? 'YouTube Music' : 'Spotify';
                      const isYt = provider === 'youtube';
                      return (
                        <div
                          key={provider}
                          className="rounded-xl border border-white/[0.09] bg-black/25 p-3 flex flex-col gap-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <PlatformIcon source={provider} className="h-5 w-5 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white truncate">{label}</div>
                                <div className="text-[10px] text-white/50 truncate">
                                  {connected
                                    ? status?.displayName || 'Signed in (private access)'
                                    : isYt
                                      ? privateAuthStatus?.googleOAuthBuiltIn
                                        ? '1-click Google sign-in (private + Liked)'
                                        : 'Quick connect (private + Liked)'
                                      : isDesktopApp
                                        ? '1-click sign-in (private + Liked)'
                                        : 'Quick connect (private + Liked)'}
                                </div>
                              </div>
                            </div>
                            {connected && (
                              <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" title="Connected" />
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {connected ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy || syncingAccounts}
                                  onClick={async () => {
                                    if (!onSyncPrivateAccount) return;
                                    setPrivateBusy(provider);
                                    setAccountError(null);
                                    try {
                                      await onSyncPrivateAccount(provider);
                                    } catch (err) {
                                      setAccountError((err as Error).message || `Could not sync ${label}`);
                                    } finally {
                                      setPrivateBusy(null);
                                    }
                                  }}
                                  style={{ backgroundColor: accentHex, color: '#061018' }}
                                  className="flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition hover:brightness-110 disabled:opacity-45"
                                >
                                  <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                                  {busy ? 'Syncing…' : 'Sync private'}
                                </button>
                                {onSignOutPrivateAccount && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={async () => {
                                      setPrivateBusy(provider);
                                      try {
                                        await onSignOutPrivateAccount(provider);
                                      } finally {
                                        setPrivateBusy(null);
                                      }
                                    }}
                                    className="rounded-lg border border-white/12 bg-white/[0.05] hover:bg-rose-500/15 hover:text-rose-200 px-2.5 py-1.5 text-[11px] font-medium text-white/75 transition"
                                  >
                                    Sign out
                                  </button>
                                )}
                              </>
                            ) : isYt && privateAuthStatus?.googleOAuthBuiltIn && onStartGoogleBrowserOAuth ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setPrivateBusy('youtube');
                                  setAccountError(null);
                                  setQuickConnectProvider(null);
                                  setGoogleOauthOpen(false);
                                  try {
                                    await onStartGoogleBrowserOAuth();
                                  } catch (err) {
                                    setAccountError((err as Error).message || 'Could not complete Google sign-in');
                                  } finally {
                                    setPrivateBusy(null);
                                  }
                                }}
                                style={{ backgroundColor: accentHex, color: '#061018' }}
                                className="w-full rounded-lg px-3 py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition hover:brightness-110 disabled:opacity-45"
                              >
                                {busy ? (
                                  <>
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Waiting for Google…
                                  </>
                                ) : (
                                  <>Sign in with Google</>
                                )}
                              </button>
                            ) : isYt || !isDesktopApp ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setQuickSessionInput('');
                                  setAccountError(null);
                                  setQuickConnectProvider((cur) => (cur === provider ? null : provider));
                                  setGoogleOauthOpen(false);
                                }}
                                style={{ backgroundColor: accentHex, color: '#061018' }}
                                className="w-full rounded-lg px-3 py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition hover:brightness-110 disabled:opacity-45"
                              >
                                {busy ? (
                                  <>
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Connecting…
                                  </>
                                ) : (
                                  <>Quick Connect {label}</>
                                )}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setPrivateBusy(provider);
                                  setAccountError(null);
                                  try {
                                    await onSignInPrivateAccount(provider);
                                  } catch (err) {
                                    setAccountError((err as Error).message || `Could not sign in to ${label}`);
                                  } finally {
                                    setPrivateBusy(null);
                                  }
                                }}
                                style={{ backgroundColor: accentHex, color: '#061018' }}
                                className="w-full rounded-lg px-3 py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition hover:brightness-110 disabled:opacity-45"
                              >
                                {busy ? (
                                  <>
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Waiting for sign-in…
                                  </>
                                ) : (
                                  <>Sign in to {label}</>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {quickConnectProvider && onQuickConnectSession && (
                    <div className="rounded-xl bg-black/30 border border-white/[0.1] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11.5px] font-semibold text-white">
                          Quick Connect {quickConnectProvider === 'youtube' ? 'YouTube Music' : 'Spotify'} (No API keys)
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const url =
                              quickConnectProvider === 'youtube'
                                ? 'https://music.youtube.com'
                                : 'https://open.spotify.com';
                            if (onOpenExternalUrl) onOpenExternalUrl(url);
                            else window.open(url, '_blank', 'noopener,noreferrer');
                          }}
                          className="rounded-lg border border-white/12 bg-white/[0.06] hover:bg-white/12 px-2.5 py-1 text-[11px] font-medium text-white/85 flex items-center gap-1 transition shrink-0"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open {quickConnectProvider === 'youtube' ? 'music.youtube.com' : 'open.spotify.com'}
                        </button>
                      </div>
                      <ol className="text-[11px] text-white/65 space-y-1 list-decimal list-inside leading-relaxed">
                        <li>
                          Open{' '}
                          <strong className="text-white/90">
                            {quickConnectProvider === 'youtube' ? 'music.youtube.com' : 'open.spotify.com'}
                          </strong>{' '}
                          in Chrome/Edge (signed in), press <code className="px-1 py-0.5 rounded bg-white/10 text-white">F12</code> →{' '}
                          <strong className="text-white/90">Network</strong>.
                        </li>
                        <li>
                          Right-click any request (e.g. <code className="px-1 py-0.5 rounded bg-white/10 text-white">browse</code>) →{' '}
                          <strong className="text-white/90">Copy → Copy as cURL</strong> (or copy the{' '}
                          <code className="px-1 py-0.5 rounded bg-white/10 text-white">
                            {quickConnectProvider === 'youtube' ? 'Cookie' : 'sp_dc'}
                          </code>{' '}
                          header) and paste below.
                        </li>
                      </ol>
                      <textarea
                        rows={2}
                        value={quickSessionInput}
                        onChange={(e) => setQuickSessionInput(e.target.value)}
                        placeholder={
                          quickConnectProvider === 'youtube'
                            ? 'Paste Copy as cURL or Cookie header from music.youtube.com…'
                            : 'Paste Copy as cURL or sp_dc cookie from open.spotify.com…'
                        }
                        aria-label="Paste browser session"
                        className="w-full rounded-xl bg-white/[0.05] border border-white/10 focus:border-white/25 px-3 py-2 text-[11px] font-mono-num text-white placeholder:font-sans placeholder:text-white/40 focus:outline-none transition resize-none"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {quickConnectProvider === 'youtube' && onStartGoogleBrowserOAuth ? (
                          <button
                            type="button"
                            onClick={() => setGoogleOauthOpen((v) => !v)}
                            className="text-[10.5px] text-white/45 hover:text-white/75 underline underline-offset-2 transition"
                          >
                            {googleOauthOpen ? 'Hide Google Cloud OAuth' : 'Advanced: Google Cloud OAuth'}
                          </button>
                        ) : (
                          <span className="text-[10.5px] text-white/45">
                            Encrypted locally on your device. Never leaves localhost.
                          </span>
                        )}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={privateBusy === quickConnectProvider}
                            onClick={async () => {
                              const prov = quickConnectProvider;
                              setAccountError(null);
                              try {
                                const clip = (await navigator.clipboard.readText()).trim();
                                if (!clip) {
                                  setAccountError('Clipboard is empty — copy a request as cURL first.');
                                  return;
                                }
                                setQuickSessionInput(clip);
                                setPrivateBusy(prov);
                                await onQuickConnectSession(prov, clip);
                                setQuickSessionInput('');
                                setQuickConnectProvider(null);
                              } catch (err) {
                                setAccountError((err as Error).message || `Could not connect ${prov}`);
                              } finally {
                                setPrivateBusy(null);
                              }
                            }}
                            className="rounded-xl border border-white/15 bg-white/[0.08] hover:bg-white/[0.15] px-3 py-1.5 text-xs font-medium text-white transition disabled:opacity-45"
                          >
                            Paste &amp; Connect
                          </button>
                          <button
                            type="button"
                            disabled={privateBusy === quickConnectProvider || !quickSessionInput.trim()}
                            onClick={async () => {
                              const prov = quickConnectProvider;
                              setPrivateBusy(prov);
                              setAccountError(null);
                              try {
                                await onQuickConnectSession(prov, quickSessionInput);
                                setQuickSessionInput('');
                                setQuickConnectProvider(null);
                              } catch (err) {
                                setAccountError((err as Error).message || `Could not connect ${prov}`);
                              } finally {
                                setPrivateBusy(null);
                              }
                            }}
                            style={{ backgroundColor: accentHex, color: '#061018' }}
                            className="rounded-xl px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 transition hover:brightness-110 disabled:opacity-45 shrink-0"
                          >
                            {privateBusy === quickConnectProvider ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Connecting &amp; syncing…
                              </>
                            ) : (
                              <>Connect &amp; Sync</>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {googleOauthOpen && onStartGoogleBrowserOAuth && (
                    <div className="rounded-xl bg-black/30 border border-white/[0.09] p-3.5 space-y-2.5">
                      <div className="text-[11px] text-white/70 leading-relaxed">
                        Google requires Desktop/Web OAuth via your system browser (Chrome/Edge). Enable{' '}
                        <strong className="text-white">YouTube Data API v3</strong> in Google Cloud Console and add this
                        Redirect URI:
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 min-w-0 truncate rounded-lg bg-white/[0.05] border border-white/10 px-2.5 py-1.5 text-[11px] font-mono-num text-white/85">
                          {`${typeof window !== 'undefined' ? window.location.origin.replace('localhost', '127.0.0.1') : 'http://127.0.0.1:4173'}/api/auth/youtube/callback`}
                        </code>
                        <button
                          type="button"
                          onClick={async () => {
                            const uri = `${window.location.origin.replace('localhost', '127.0.0.1')}/api/auth/youtube/callback`;
                            try {
                              await navigator.clipboard.writeText(uri);
                              setCopiedGoogleRedirect(true);
                              onToast('Copied Google Redirect URI');
                              window.setTimeout(() => setCopiedGoogleRedirect(false), 1800);
                            } catch {
                              onToast('Copy failed — select URI manually');
                            }
                          }}
                          className="rounded-lg border border-white/10 bg-white/[0.06] hover:bg-white/12 px-2.5 py-1.5 text-[11px] font-medium text-white/85 flex items-center gap-1 shrink-0 transition"
                        >
                          {copiedGoogleRedirect ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> Copy
                            </>
                          )}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={googleClientId}
                          onChange={(e) => {
                            setGoogleClientId(e.target.value);
                            try {
                              localStorage.setItem('cadence.google.clientId', e.target.value);
                            } catch {}
                          }}
                          placeholder="Google OAuth Client ID"
                          aria-label="Google OAuth Client ID"
                          className="rounded-xl bg-white/[0.05] border border-white/10 focus:border-white/25 px-3 py-2 text-xs font-mono-num text-white placeholder:font-sans placeholder:text-white/40 focus:outline-none transition"
                        />
                        <input
                          type="password"
                          value={googleClientSecret}
                          onChange={(e) => {
                            setGoogleClientSecret(e.target.value);
                            try {
                              localStorage.setItem('cadence.google.clientSecret', e.target.value);
                            } catch {}
                          }}
                          placeholder="Client Secret (optional for PKCE)"
                          aria-label="Google OAuth Client Secret"
                          className="rounded-xl bg-white/[0.05] border border-white/10 focus:border-white/25 px-3 py-2 text-xs font-mono-num text-white placeholder:font-sans placeholder:text-white/40 focus:outline-none transition"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-[10px] text-white/45">
                          Or export private playlists via takeout.google.com and drop the CSV under Playlists → M3U / CSV.
                        </span>
                        <button
                          type="button"
                          disabled={privateBusy === 'youtube' || !googleClientId.trim()}
                          onClick={async () => {
                            setPrivateBusy('youtube');
                            setAccountError(null);
                            try {
                              await onStartGoogleBrowserOAuth(googleClientId.trim(), googleClientSecret.trim() || undefined);
                              setGoogleOauthOpen(false);
                            } catch (err) {
                              setAccountError((err as Error).message || 'Could not complete Google sign-in');
                            } finally {
                              setPrivateBusy(null);
                            }
                          }}
                          style={{ backgroundColor: accentHex, color: '#061018' }}
                          className="rounded-xl px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 transition hover:brightness-110 disabled:opacity-45 shrink-0"
                        >
                          {privateBusy === 'youtube' ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Waiting for Google…
                            </>
                          ) : (
                            <>Open Google Sign-In in Browser</>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold text-white/90">Public profile sync</h3>
                <p className="text-[11px] text-white/50">
                  Or enter a public handle/URL to pull public playlists without signing in.
                </p>
              </div>

              {accountError && (
                <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
                  {accountError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3">
                {PLATFORM_FORM_META.map((plat) => {
                  const busy = connectingPlatform === plat.id;
                  const val = handles[plat.id];
                  return (
                    <div
                      key={plat.id}
                      className="rounded-2xl border border-white/[0.09] bg-white/[0.03] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <PlatformIcon source={plat.id} className="h-6 w-6 shrink-0" />
                          <div>
                            <div className="text-xs font-semibold text-white">{plat.name}</div>
                            <div className="text-[11px] text-white/50">{plat.description}</div>
                          </div>
                        </div>
                      </div>

                      <form
                        onSubmit={(e) => void handleConnectSubmit(plat.id, e)}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => setHandles((prev) => ({ ...prev, [plat.id]: e.target.value }))}
                          placeholder={plat.placeholder}
                          aria-label={`${plat.name} handle or profile URL`}
                          className="flex-1 min-w-[220px] rounded-xl bg-white/[0.05] border border-white/10 focus:border-white/25 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none transition"
                        />
                        <button
                          type="submit"
                          disabled={busy || !val.trim()}
                          style={{ backgroundColor: accentHex, color: '#061018' }}
                          className="rounded-xl px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 transition hover:brightness-110 disabled:opacity-45"
                        >
                          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                          {busy ? 'Connecting…' : 'Connect & sync'}
                        </button>
                      </form>

                      {/* Collapsible Spotify OAuth 2.0 PKCE section */}
                      {plat.id === 'spotify' && (
                        <div className="pt-2 border-t border-white/[0.07]">
                          <button
                            type="button"
                            aria-expanded={oauthOpen}
                            onClick={() => setOauthOpen((v) => !v)}
                            className="w-full flex items-center justify-between text-left text-[11px] font-medium text-white/70 hover:text-white transition"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <KeyRound className="h-3.5 w-3.5 text-white/50" />
                              Connect private playlists &amp; Liked Songs (Spotify OAuth)
                            </span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 text-white/50 transition-transform ${
                                oauthOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {oauthOpen && (
                            <div className="mt-3 space-y-3 rounded-xl bg-black/25 border border-white/[0.07] p-3.5">
                              <div className="space-y-1">
                                <div className="text-[11px] text-white/60">
                                  Add this Redirect URI in your Spotify Developer Dashboard app settings:
                                </div>
                                <div className="flex items-center gap-2">
                                  <code className="flex-1 min-w-0 truncate rounded-lg bg-white/[0.05] border border-white/10 px-2.5 py-1.5 text-[11px] font-mono-num text-white/85">
                                    {redirectUri}
                                  </code>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyRedirect()}
                                    className="rounded-lg border border-white/10 bg-white/[0.06] hover:bg-white/12 px-2.5 py-1.5 text-[11px] font-medium text-white/85 flex items-center gap-1 shrink-0 transition"
                                  >
                                    {copiedRedirect ? (
                                      <>
                                        <Check className="h-3 w-3 text-emerald-400" /> Copied
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" /> Copy
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={spotifyClientId}
                                  onChange={(e) => setSpotifyClientId(e.target.value)}
                                  placeholder="Spotify App Client ID"
                                  aria-label="Spotify App Client ID"
                                  className="flex-1 min-w-[200px] rounded-xl bg-white/[0.05] border border-white/10 focus:border-white/25 px-3 py-2 text-xs font-mono-num text-white placeholder:font-sans placeholder:text-white/40 focus:outline-none transition"
                                />
                                <button
                                  type="button"
                                  disabled={!spotifyClientId.trim()}
                                  onClick={() => onStartSpotifyOAuth(spotifyClientId.trim())}
                                  style={{ backgroundColor: '#1db954', color: '#05150a' }}
                                  className="rounded-xl px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 transition hover:brightness-110 disabled:opacity-45"
                                >
                                  Authorize Spotify
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
