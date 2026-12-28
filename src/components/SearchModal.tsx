import {
  Check,
  ExternalLink,
  FolderOpen,
  Globe,
  Link2,
  ListPlus,
  Loader2,
  Play,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MusicSource, STREAMING_PLATFORMS, Track } from '../types';
import { formatTime } from '../utils/lrc';
import { parseDirectStreamUrl, searchStreamingCatalog } from '../utils/streamingSearch';
import { PlatformIcon } from './BrandIcons';

interface Props {
  open: boolean;
  tracks: Track[];
  activeTrack?: Track;
  activeSource: MusicSource;
  linkedPlatforms: Record<'spotify' | 'youtube' | 'apple' | 'soundcloud' | 'amazon', boolean>;
  accentHex: string;
  onChangeSource: (src: MusicSource) => void;
  onTogglePlatformLink: (id: 'spotify' | 'youtube' | 'apple' | 'soundcloud' | 'amazon') => void;
  onPlayNow: (id: string) => void;
  onPlayNext: (id: string) => void;
  onAddToQueue: (id: string) => void;
  onPlayStreamingTrack: (track: Track, mode: 'now' | 'next' | 'queue') => void;
  onImportAudioUrl: (url: string) => void;
  onImportYouTubeUrl: (videoId: string) => void;
  onImportFiles: (files: FileList | File[]) => void;
  onClose: () => void;
}

const SOURCE_TABS: Array<{ id: MusicSource; label: string }> = [
  { id: 'all', label: 'All Music' },
  { id: 'youtube', label: 'YouTube (Full)' },
  { id: 'deezer', label: 'Deezer' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'apple', label: 'Apple Music' },
  { id: 'soundcloud', label: 'SoundCloud' },
  { id: 'amazon', label: 'Amazon Music' },
  { id: 'local', label: 'Local / Library' },
];

export function SearchModal({
  open,
  tracks,
  activeTrack,
  activeSource,
  linkedPlatforms,
  accentHex,
  onChangeSource,
  onTogglePlatformLink,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onPlayStreamingTrack,
  onImportAudioUrl,
  onImportYouTubeUrl,
  onImportFiles,
  onClose,
}: Props) {
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const [remoteResults, setRemoteResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const flashAdded = (id: string) => {
    setJustAddedId(id);
    window.setTimeout(() => setJustAddedId((cur) => (cur === id ? null : cur)), 1400);
  };

  // Live universal catalog search (debounced) across streaming catalog
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2 || activeSource === 'local') {
      setRemoteResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    const parsed = parseDirectStreamUrl(trimmed);
    if (parsed.isDirectAudio || parsed.youtubeVideoId) {
      setRemoteResults([]);
      setSearching(false);
      return;
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await searchStreamingCatalog(trimmed, activeSource, ctrl.signal);
        setRemoteResults(res);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError('Live catalog unavailable offline — showing local library matches.');
          setRemoteResults([]);
        }
      } finally {
        setSearching(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, activeSource, open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const parsedUrl = parseDirectStreamUrl(query);
  const localMatches = tracks.filter(
    (t) =>
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.artist.toLowerCase().includes(q) ||
      t.album.toLowerCase().includes(q),
  );

  const enabledPlatforms = STREAMING_PLATFORMS.filter((p) => linkedPlatforms[p.id]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Universal streaming search and library"
      className="fixed inset-0 z-50 bg-black/62 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="glass-panel rounded-3xl w-full max-w-[740px] max-h-[86vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search header */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/12">
          <Search className="h-4 w-4 text-white/60 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any song or artist (e.g. Aerozen, Ursaru, trap romanesc…) or paste YouTube / audio URL…"
            aria-label="Search across all streaming platforms"
            className="flex-1 bg-transparent text-sm text-white placeholder:text-white/50 focus:outline-none"
          />
          {searching && <Loader2 className="h-4 w-4 animate-spin text-white/60 shrink-0" />}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Source filter tabs */}
        <div className="flex flex-wrap items-center gap-1.5 px-5 py-2.5 border-b border-white/10">
          {SOURCE_TABS.map((src) => {
            const active = src.id === activeSource;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => onChangeSource(src.id)}
                style={active ? { backgroundColor: accentHex, color: '#06131c' } : undefined}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active ? 'shadow' : 'glass-btn text-white/75 hover:text-white'
                }`}
              >
                {src.label}
              </button>
            );
          })}
        </div>

        {/* Linked Streaming Platforms Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 bg-white/[0.03] border-b border-white/10">
          <div className="flex items-center gap-1.5 text-[11px] text-white/60">
            <Link2 className="h-3.5 w-3.5" />
            <span>Linked Platforms ({enabledPlatforms.length}/5):</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {STREAMING_PLATFORMS.map((p) => {
              const linked = linkedPlatforms[p.id];
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onTogglePlatformLink(p.id)}
                  aria-pressed={linked}
                  style={
                    linked
                      ? { borderColor: `${p.brandHex}88`, backgroundColor: `${p.brandHex}22`, color: '#ffffff' }
                      : undefined
                  }
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border flex items-center gap-1.5 transition ${
                    linked ? '' : 'border-white/12 text-white/45 hover:text-white/75 opacity-60'
                  }`}
                >
                  <PlatformIcon source={p.id} className="h-3.5 w-3.5 shrink-0" />
                  {p.name}
                  {linked && <Check className="h-2.5 w-2.5 opacity-80" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Direct YouTube or audio URL banner */}
        {parsedUrl.youtubeVideoId && (
          <div className="mx-5 mt-3 rounded-2xl border border-emerald-400/40 bg-emerald-500/12 p-3 flex items-center justify-between gap-3">
            <div className="text-xs text-white truncate">
              YouTube full track + live video detected ({parsedUrl.youtubeVideoId})
            </div>
            <button
              type="button"
              onClick={() => {
                onImportYouTubeUrl(parsedUrl.youtubeVideoId!);
                onClose();
              }}
              style={{ backgroundColor: accentHex, color: '#06131c' }}
              className="rounded-full px-3.5 py-1 text-xs font-bold shrink-0"
            >
              Play Full Video
            </button>
          </div>
        )}

        {parsedUrl.isDirectAudio && (
          <div className="mx-5 mt-3 rounded-2xl border border-sky-400/40 bg-sky-500/12 p-3 flex items-center justify-between gap-3">
            <div className="text-xs text-white truncate">Direct audio stream detected: {query.trim()}</div>
            <button
              type="button"
              onClick={() => {
                onImportAudioUrl(query.trim());
                onClose();
              }}
              style={{ backgroundColor: accentHex, color: '#06131c' }}
              className="rounded-full px-3.5 py-1 text-xs font-bold shrink-0"
            >
              Stream Now
            </button>
          </div>
        )}

        {/* Quick artist drill-down chip (Video #3: in-place artist catalog search) */}
        {activeTrack && !query.trim() && (
          <div className="flex items-center gap-2 px-5 pt-2.5">
            <span className="text-[11px] text-white/50">Quick drill-down:</span>
            <button
              type="button"
              onClick={() => setQuery(activeTrack.artist)}
              style={{ borderColor: `${accentHex}55`, color: accentHex }}
              className="rounded-full border bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-semibold hover:bg-white/10 transition"
            >
              More by {activeTrack.artist}
            </button>
          </div>
        )}

        {/* Scrollable results area */}
        <div className="flex-1 overflow-y-auto px-5 py-3 flex flex-col gap-4">
          {/* Quick deep-link search launch across all linked streaming platforms */}
          {q.length >= 2 && enabledPlatforms.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-white/50 flex items-center gap-1 mr-1">
                <Globe className="h-3 w-3" /> Open search in:
              </span>
              {enabledPlatforms.map((p) => (
                <a
                  key={p.id}
                  href={p.searchUrl(query.trim())}
                  target="_blank"
                  rel="noreferrer"
                  className="glass-btn rounded-full px-2.5 py-1 text-[11px] text-white/85 hover:text-white inline-flex items-center gap-1.5"
                >
                  <PlatformIcon source={p.id} className="h-3.5 w-3.5 shrink-0" />
                  {p.name}
                  <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                </a>
              ))}
            </div>
          )}

          {/* Live Global Streaming Catalog Results */}
          {activeSource !== 'local' && q.length >= 2 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
                  Live Streaming Results {remoteResults.length > 0 ? `(${remoteResults.length})` : ''}
                </span>
                <span className="text-[10px] text-white/55">
                  Full-length YouTube tracks with synced live official video + Deezer & Apple RO
                </span>
              </div>

              {searchError && <div className="text-xs text-amber-300/80 mb-2">{searchError}</div>}

              {searching && remoteResults.length === 0 ? (
                <div className="py-6 text-center text-xs text-white/55">Searching global music catalog…</div>
              ) : remoteResults.length === 0 && !searching ? (
                <div className="py-4 text-center text-xs text-white/50">
                  No catalog tracks returned for &ldquo;{query}&rdquo;.
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  {remoteResults.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 hover:bg-white/10 transition"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onPlayStreamingTrack(t, 'now');
                          onClose();
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <img
                          src={t.coverUrl}
                          alt={t.title}
                          className="h-11 w-11 rounded-lg object-cover shrink-0 shadow"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-white truncate">{t.title}</span>
                            {t.youtubeVideoId ? (
                              <span
                                style={{ backgroundColor: `${accentHex}28`, color: accentHex }}
                                className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase shrink-0"
                              >
                                Full · {formatTime(t.durationSec)}
                              </span>
                            ) : (
                              <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-white/12 text-white/75 shrink-0">
                                {t.source === 'deezer' ? 'Deezer 30s' : 'Apple 30s'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-white/60 truncate">
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                setQuery(t.artist);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.stopPropagation();
                                  setQuery(t.artist);
                                }
                              }}
                              className="hover:text-white hover:underline cursor-pointer"
                            >
                              {t.artist}
                            </span>{' '}
                            · {t.album} ({t.year})
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onPlayStreamingTrack(t, 'next');
                            flashAdded(`next-${t.id}`);
                          }}
                          title="Play Next"
                          aria-label={`Play ${t.title} next`}
                          className="glass-btn h-7 w-7 rounded-full flex items-center justify-center text-white/80 hover:text-white"
                        >
                          {justAddedId === `next-${t.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <ListPlus className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onPlayStreamingTrack(t, 'queue');
                            flashAdded(`q-${t.id}`);
                          }}
                          title="Add to Queue"
                          aria-label={`Add ${t.title} to queue`}
                          className="glass-btn h-7 w-7 rounded-full flex items-center justify-center text-white/80 hover:text-white"
                        >
                          {justAddedId === `q-${t.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onPlayStreamingTrack(t, 'now');
                            onClose();
                          }}
                          aria-label={`Play ${t.title}`}
                          style={{ backgroundColor: accentHex, color: '#06131c' }}
                          className="h-7 w-7 rounded-full flex items-center justify-center shadow"
                        >
                          <Play className="h-3 w-3 fill-current ml-0.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Local file drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files.length > 0) {
                onImportFiles(e.dataTransfer.files);
              }
            }}
            style={dragging ? { borderColor: accentHex, backgroundColor: `${accentHex}18` } : undefined}
            className="rounded-2xl border border-dashed border-white/22 p-3.5 flex flex-wrap items-center justify-between gap-3 transition"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-white/10 flex items-center justify-center text-white/80">
                <Upload className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-white">Drop local audio files or folder</div>
                <div className="text-[11px] text-white/55">MP3, WAV, FLAC, OGG, M4A · Full-length offline playback</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="glass-btn rounded-full px-3.5 py-1.5 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Add Local Files
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onImportFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </div>

          {/* Local / Queue matches */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2">
              In Your Queue & Library ({localMatches.length})
            </div>
            {localMatches.length === 0 ? (
              <div className="py-4 text-center text-xs text-white/50">
                No local tracks match &ldquo;{query}&rdquo;.
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {localMatches.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 hover:bg-white/8 transition"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onPlayNow(t.id);
                        onClose();
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <img src={t.coverUrl} alt={t.title} className="h-10 w-10 rounded-lg object-cover shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{t.title}</div>
                        <div className="text-[11px] text-white/55 truncate">
                          {t.artist} · {t.album}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono-num text-white/50">{formatTime(t.durationSec)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          onPlayNext(t.id);
                          flashAdded(`lnext-${t.id}`);
                        }}
                        aria-label={`Play ${t.title} next`}
                        title="Play Next"
                        className="glass-btn h-7 w-7 rounded-full flex items-center justify-center text-white/80 hover:text-white"
                      >
                        {justAddedId === `lnext-${t.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <ListPlus className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onAddToQueue(t.id);
                          flashAdded(`lq-${t.id}`);
                        }}
                        aria-label={`Add ${t.title} to end of queue`}
                        title="Add to Queue"
                        className="glass-btn h-7 w-7 rounded-full flex items-center justify-center text-white/80 hover:text-white"
                      >
                        {justAddedId === `lq-${t.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onPlayNow(t.id);
                          onClose();
                        }}
                        aria-label={`Play ${t.title}`}
                        className="h-7 w-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white"
                      >
                        <Play className="h-3 w-3 fill-current ml-0.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
