import {
  FolderUp,
  Link2,
  ListMusic,
  Loader2,
  Play,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { MusicSource, Track, UserPlaylist } from '../types';
import { deterministicPalette } from '../utils/colorExtract';
import { formatTime } from '../utils/lrc';
import { PlatformIcon } from './BrandIcons';

function playlistSourceToIcon(source: UserPlaylist['source']): MusicSource {
  if (source === 'youtube' || source === 'spotify' || source === 'deezer') return source;
  if (source === 'file') return 'local';
  return 'all';
}

interface Props {
  open: boolean;
  playlists: UserPlaylist[];
  currentQueue: Track[];
  activeTrack: Track;
  accentHex: string;
  onCreatePlaylist: (name: string, tracks: Track[], source: UserPlaylist['source'], sourceUrl?: string) => void;
  onDeletePlaylist: (id: string) => void;
  onPlayPlaylist: (playlist: UserPlaylist, startTrackId?: string) => void;
  onAddTrackToPlaylist: (playlistId: string, track: Track) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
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
      // Plain text or CSV "Artist - Title" or "Title,Artist"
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

export function PlaylistsModal({
  open,
  playlists,
  currentQueue,
  activeTrack,
  accentHex,
  onCreatePlaylist,
  onDeletePlaylist,
  onPlayPlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onToast,
  onClose,
}: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(playlists[0]?.id ?? null);
  const [newName, setNewName] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const selected = playlists.find((p) => p.id === selectedId) ?? playlists[0] ?? null;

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
      const tracks = parsePlaylistText(text, baseName);
      if (tracks.length === 0) {
        setImportError('No tracks detected in file. Use M3U, M3U8, CSV, or "Artist - Title" lines.');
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
    onCreatePlaylist(trimmed, [activeTrack], 'custom');
    setNewName('');
    onToast(`Created playlist "${trimmed}"`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Playlists and account playlist importer"
      className="fixed inset-0 z-50 bg-black/62 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="glass-panel rounded-3xl w-full max-w-[840px] max-h-[86vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/12">
          <div className="flex items-center gap-2.5">
            <ListMusic className="h-4 w-4" style={{ color: accentHex }} />
            <div>
              <h2 className="text-sm font-bold text-white">Your Playlists & Account Import</h2>
              <p className="text-[11px] text-white/60">
                Create playlists or import straight from YouTube, YouTube Music, Spotify, Deezer, or M3U/CSV
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlists"
            className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Account Playlist Importer Bar */}
        <div className="px-5 py-3.5 bg-white/[0.03] border-b border-white/10 flex flex-col gap-2">
          <form onSubmit={handleImportUrl} className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[240px] flex items-center gap-2 rounded-full bg-white/8 border border-white/16 px-3.5 py-2">
              <Link2 className="h-3.5 w-3.5 text-white/55 shrink-0" />
              <input
                type="url"
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder="Paste Spotify, YouTube / YT Music, or Deezer playlist link…"
                aria-label="Paste playlist link from Spotify, YouTube, or Deezer"
                className="flex-1 bg-transparent text-xs text-white placeholder:text-white/50 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={importing || !importUrl.trim()}
              style={{ backgroundColor: accentHex, color: '#06131c' }}
              className="rounded-full px-4 py-2 text-xs font-bold flex items-center gap-1.5 shadow disabled:opacity-50"
            >
              {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              {importing ? 'Importing…' : 'Import Link'}
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="glass-btn rounded-full px-3.5 py-2 text-xs text-white/90 flex items-center gap-1.5"
            >
              <FolderUp className="h-3.5 w-3.5" /> Import M3U / CSV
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
          {importError && <div className="text-[11px] text-rose-300 px-2">{importError}</div>}
        </div>

        {/* Two-column body: Playlist shelf (left) + Selected tracks (right) */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-[260px_1fr] min-h-0 overflow-hidden">
          {/* Left shelf */}
          <div className="border-b md:border-b-0 md:border-r border-white/10 p-4 flex flex-col gap-3 overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                const name = `My Queue (${new Date().toLocaleDateString()})`;
                onCreatePlaylist(name, currentQueue, 'custom');
                onToast(`Saved current queue as "${name}"`);
              }}
              className="glass-btn rounded-2xl px-3 py-2 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
            >
              <Save className="h-3.5 w-3.5" style={{ color: accentHex }} />
              Save Current Queue ({currentQueue.length})
            </button>

            <form onSubmit={handleCreateCustom} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="New playlist name…"
                aria-label="New playlist name"
                className="flex-1 min-w-0 rounded-xl bg-white/8 border border-white/14 px-3 py-1.5 text-xs text-white placeholder:text-white/45 focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Create playlist"
                className="glass-btn h-8 w-8 rounded-xl flex items-center justify-center text-white shrink-0"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>

            <div className="flex flex-col gap-1.5">
              {playlists.length === 0 ? (
                <div className="text-center text-xs text-white/50 py-6">
                  No playlists yet. Paste a Spotify/YouTube link above or save your queue!
                </div>
              ) : (
                playlists.map((pl) => {
                  const active = selected?.id === pl.id;
                  return (
                    <div
                      key={pl.id}
                      style={active ? { borderColor: accentHex, backgroundColor: `${accentHex}1e` } : undefined}
                      className="rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-white/10 transition"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(pl.id)}
                        className="min-w-0 flex-1 text-left flex items-center gap-2.5"
                      >
                        <PlatformIcon source={playlistSourceToIcon(pl.source)} className="h-5 w-5 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{pl.name}</div>
                          <div className="text-[10px] text-white/55 capitalize">
                            {pl.source} · {pl.tracks.length} tracks
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePlaylist(pl.id)}
                        aria-label={`Delete ${pl.name}`}
                        className="h-7 w-7 rounded-full flex items-center justify-center text-white/45 hover:text-rose-300 hover:bg-rose-500/15 shrink-0"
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
              <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-white/55 py-12">
                <ListMusic className="h-8 w-8 mb-2 opacity-40" />
                <p className="text-sm font-semibold text-white">Select or import a playlist</p>
                <p className="mt-1 max-w-sm">
                  Paste any public Spotify, YouTube, YouTube Music, or Deezer playlist URL above to import all tracks and play them with live music videos.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                  <div className="min-w-0">
                    <div className="text-base font-bold text-white truncate">{selected.name}</div>
                    <div className="text-[11px] text-white/60 capitalize">
                      {selected.source} · {selected.tracks.length} track{selected.tracks.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onAddTrackToPlaylist(selected.id, activeTrack);
                        onToast(`Added "${activeTrack.title}" to ${selected.name}`);
                      }}
                      className="glass-btn rounded-full px-3 py-1.5 text-xs text-white/90 flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Current Song
                    </button>
                    <button
                      type="button"
                      disabled={selected.tracks.length === 0}
                      onClick={() => {
                        onPlayPlaylist(selected);
                        onClose();
                      }}
                      style={{ backgroundColor: accentHex, color: '#06131c' }}
                      className="rounded-full px-4 py-1.5 text-xs font-bold flex items-center gap-1.5 shadow disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" /> Play All
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  {selected.tracks.map((t, idx) => (
                    <div
                      key={`${t.id}-${idx}`}
                      className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 hover:bg-white/8 transition"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onPlayPlaylist(selected, t.id);
                          onClose();
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <span className="w-5 text-[11px] font-mono-num text-white/45 text-right shrink-0">
                          {idx + 1}
                        </span>
                        {t.coverUrl ? (
                          <img src={t.coverUrl} alt={t.title} className="h-9 w-9 rounded-lg object-cover shrink-0" />
                        ) : (
                          <div
                            style={{ backgroundColor: `${t.accentHex}38` }}
                            className="h-9 w-9 rounded-lg flex items-center justify-center text-white/75 shrink-0"
                          >
                            <ListMusic className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{t.title}</div>
                          <div className="text-[11px] text-white/60 truncate">{t.artist}</div>
                        </div>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono-num text-white/50">{formatTime(t.durationSec)}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveTrackFromPlaylist(selected.id, t.id)}
                          aria-label={`Remove ${t.title} from playlist`}
                          className="h-7 w-7 rounded-full flex items-center justify-center text-white/45 hover:text-rose-300 hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
