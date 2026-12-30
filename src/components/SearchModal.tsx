import {
  Check,
  ChevronDown,
  FolderOpen,
  ListPlus,
  Loader2,
  Music2,
  Play,
  Plus,
  Search,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MusicSource, Track } from '../types';
import { formatTime } from '../utils/lrc';
import {
  ArtistSummary,
  parseDirectStreamUrl,
  searchStreamingCatalogWithArtists,
} from '../utils/streamingSearch';
import { PlatformIcon } from './BrandIcons';

interface Props {
  open: boolean;
  tracks: Track[];
  recentTracks?: Track[];
  activeTrack?: Track;
  activeSource: MusicSource;
  accentHex: string;
  onChangeSource: (src: MusicSource) => void;
  onPlayNow: (id: string) => void;
  onPlayNext: (id: string) => void;
  onAddToQueue: (id: string) => void;
  onPlayStreamingTrack: (track: Track, mode: 'now' | 'next' | 'queue') => void;
  onImportAudioUrl: (url: string) => void;
  onImportYouTubeUrl: (videoId: string) => void;
  onImportFiles: (files: FileList | File[]) => void;
  onOpenArtist?: (target: { name: string; id?: string; source?: string }) => void;
  onClose: () => void;
}

const SOURCE_OPTIONS: Array<{ id: MusicSource; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'deezer', label: 'Deezer' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'apple', label: 'Apple Music' },
  { id: 'soundcloud', label: 'SoundCloud' },
  { id: 'local', label: 'Local' },
];

const SOURCE_LABEL_MAP: Record<MusicSource, string> = {
  all: 'Catalog',
  youtube: 'YouTube',
  deezer: 'Deezer',
  spotify: 'Spotify',
  apple: 'Apple Music',
  soundcloud: 'SoundCloud',
  amazon: 'Amazon',
  local: 'Local',
  library: 'Library',
};

interface ResultEntry {
  key: string;
  kind: 'remote' | 'local';
  section: 'results' | 'library' | 'recent';
  track: Track;
}

export function SearchModal({
  open,
  tracks,
  recentTracks = [],
  activeTrack,
  activeSource,
  accentHex,
  onChangeSource,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onPlayStreamingTrack,
  onImportAudioUrl,
  onImportYouTubeUrl,
  onImportFiles,
  onOpenArtist,
  onClose,
}: Props) {
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const [remoteResults, setRemoteResults] = useState<Track[]>([]);
  const [remoteArtists, setRemoteArtists] = useState<ArtistSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceMenuRef = useRef<HTMLDivElement | null>(null);
  const dragDepthRef = useRef(0);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const addedTimerRef = useRef<number | null>(null);

  const flashAdded = (id: string) => {
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    setJustAddedId(id);
    addedTimerRef.current = window.setTimeout(() => {
      addedTimerRef.current = null;
      setJustAddedId((cur) => (cur === id ? null : cur));
    }, 1400);
  };

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  // Reset transient state when modal opens/closes
  useEffect(() => {
    if (!open) {
      setSourceMenuOpen(false);
      setDragging(false);
      dragDepthRef.current = 0;
      return;
    }
    setActiveIndex(0);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // Close source dropdown on outside click
  useEffect(() => {
    if (!sourceMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (sourceMenuRef.current && !sourceMenuRef.current.contains(e.target as Node)) {
        setSourceMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [sourceMenuOpen]);

  // Live debounced catalog search
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2 || activeSource === 'local') {
      setRemoteResults([]);
      setRemoteArtists([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    const parsed = parseDirectStreamUrl(trimmed);
    if (parsed.isDirectAudio || parsed.youtubeVideoId) {
      setRemoteResults([]);
      setRemoteArtists([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await searchStreamingCatalogWithArtists(trimmed, activeSource, ctrl.signal);
        setRemoteResults(res.tracks);
        setRemoteArtists(res.artists);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError('Live catalog unavailable offline. Showing local library matches.');
          setRemoteResults([]);
          setRemoteArtists([]);
        }
      } finally {
        setSearching(false);
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, activeSource, open]);

  const trimmedQuery = query.trim();
  const q = trimmedQuery.toLowerCase();
  const parsedUrl = useMemo(() => parseDirectStreamUrl(trimmedQuery), [trimmedQuery]);
  const hasDirectUrl = Boolean(parsedUrl.youtubeVideoId || parsedUrl.isDirectAudio);

  const realTracks = useMemo(
    () => tracks.filter((t) => t.id !== '__idle__'),
    [tracks],
  );

  const realRecentTracks = useMemo(
    () => recentTracks.filter((t) => t.id !== '__idle__').slice(0, 5),
    [recentTracks],
  );

  const entries = useMemo<ResultEntry[]>(() => {
    if (!q) {
      if (realRecentTracks.length > 0) {
        return realRecentTracks.map((track) => ({
          key: `recent-${track.id}`,
          kind: 'local',
          section: 'recent',
          track,
        }));
      }
      return [];
    }

    if (hasDirectUrl) return [];

    const list: ResultEntry[] = [];
    const seenIds = new Set<string>();

    if (activeSource !== 'local' && q.length >= 2) {
      for (const track of remoteResults) {
        if (seenIds.has(track.id)) continue;
        seenIds.add(track.id);
        list.push({
          key: `remote-${track.id}`,
          kind: 'remote',
          section: 'results',
          track,
        });
      }
    }

    for (const track of realTracks) {
      if (seenIds.has(track.id)) continue;
      if (
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.album.toLowerCase().includes(q)
      ) {
        seenIds.add(track.id);
        list.push({
          key: `local-${track.id}`,
          kind: 'local',
          section: 'library',
          track,
        });
      }
    }

    return list;
  }, [q, hasDirectUrl, activeSource, remoteResults, realTracks, realRecentTracks]);

  // Keep activeIndex in bounds whenever result list changes
  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, activeSource, entries.length]);

  // Scroll keyboard-highlighted row into view
  useEffect(() => {
    const el = rowRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const handlePlayEntry = (entry: ResultEntry) => {
    if (entry.kind === 'remote') {
      onPlayStreamingTrack(entry.track, 'now');
    } else {
      const inLibrary = tracks.some((t) => t.id === entry.track.id);
      if (inLibrary) {
        onPlayNow(entry.track.id);
      } else {
        onPlayStreamingTrack(entry.track, 'now');
      }
    }
    onClose();
  };

  const handleQueueEntry = (entry: ResultEntry, mode: 'next' | 'queue') => {
    if (entry.kind === 'remote' || !tracks.some((t) => t.id === entry.track.id)) {
      onPlayStreamingTrack(entry.track, mode);
    } else if (mode === 'next') {
      onPlayNext(entry.track.id);
    } else {
      onAddToQueue(entry.track.id);
    }
    flashAdded(`${mode}-${entry.key}`);
  };

  const handleTriggerDirectUrl = () => {
    if (parsedUrl.youtubeVideoId) {
      onImportYouTubeUrl(parsedUrl.youtubeVideoId);
      onClose();
      return;
    }
    if (parsedUrl.isDirectAudio) {
      onImportAudioUrl(trimmedQuery);
      onClose();
    }
  };

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (sourceMenuOpen) {
        setSourceMenuOpen(false);
        inputRef.current?.focus();
      } else {
        onClose();
      }
      return;
    }

    if (sourceMenuOpen) return;

    if (e.key === 'ArrowDown') {
      if (entries.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex((cur) => (cur + 1) % entries.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      if (entries.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex((cur) => (cur - 1 + entries.length) % entries.length);
      return;
    }

    if (e.key === 'Enter') {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'BUTTON') return;
      if (hasDirectUrl) {
        e.preventDefault();
        e.stopPropagation();
        handleTriggerDirectUrl();
        return;
      }
      const selected = entries[activeIndex];
      if (selected) {
        e.preventDefault();
        e.stopPropagation();
        handlePlayEntry(selected);
      }
    }
  };

  // Native capture keydown listener so navigation and Escape work even if focus leaves the input
  useEffect(() => {
    if (!open) return;
    const onWindowKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, [open]);

  if (!open) return null;

  const activeSourceOption =
    SOURCE_OPTIONS.find((s) => s.id === activeSource) ?? {
      id: activeSource,
      label: SOURCE_LABEL_MAP[activeSource] ?? 'All',
    };

  const showArtistChip = Boolean(activeTrack && activeTrack.id !== '__idle__' && !q);

  const remoteEntries = entries.filter((e) => e.section === 'results');
  const libraryEntries = entries.filter((e) => e.section === 'library');
  const recentEntries = entries.filter((e) => e.section === 'recent');

  const renderRow = (entry: ResultEntry, flatIndex: number) => {
    const { track } = entry;
    const isSelected = flatIndex === activeIndex;
    const sourceLabel = SOURCE_LABEL_MAP[track.source] ?? 'Catalog';
    const nextKey = `next-${entry.key}`;
    const queueKey = `queue-${entry.key}`;

    return (
      <div
        key={entry.key}
        ref={(node) => {
          rowRefs.current[flatIndex] = node;
        }}
        role="option"
        aria-selected={isSelected}
        onMouseEnter={() => setActiveIndex(flatIndex)}
        onClick={() => handlePlayEntry(entry)}
        className={`group h-[52px] px-2.5 rounded-xl flex items-center gap-3 cursor-pointer transition-colors ${
          isSelected ? 'bg-white/[0.1]' : 'hover:bg-white/[0.06]'
        }`}
      >
        {/* 40px Artwork */}
        <div className="relative h-10 w-10 rounded-lg overflow-hidden bg-white/[0.07] shrink-0 flex items-center justify-center">
          {track.coverUrl ? (
            <img
              src={track.coverUrl}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <Music2 className="h-4 w-4 text-white/40" />
          )}
        </div>

        {/* Track info */}
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-white truncate leading-tight">
            {track.title}
          </div>
          <div className="text-[11px] text-white/55 truncate mt-0.5 leading-tight">
            {onOpenArtist ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenArtist({ name: track.artist });
                }}
                className="hover:text-white hover:underline transition-colors text-left"
                title={`Open ${track.artist} profile`}
              >
                {track.artist}
              </button>
            ) : (
              <span>{track.artist}</span>
            )}
            {track.durationSec > 0 && (
              <>
                <span className="mx-1.5 text-white/30">·</span>
                <span className="font-mono-num">{formatTime(track.durationSec)}</span>
              </>
            )}
          </div>
        </div>

        {/* Quiet metadata + hover/focus actions (consistent layout on hover & keyboard selection) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden sm:inline text-[11px] text-white/38 pr-0.5">
            {sourceLabel}
          </span>

          <div
            className={`flex items-center gap-1 transition-opacity ${
              isSelected
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleQueueEntry(entry, 'next');
              }}
              title="Play next"
              aria-label={`Play ${track.title} next`}
              className="h-7 w-7 rounded-lg flex items-center justify-center text-white/65 hover:text-white hover:bg-white/12 transition-colors"
            >
              {justAddedId === nextKey ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <ListPlus className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleQueueEntry(entry, 'queue');
              }}
              title="Add to queue"
              aria-label={`Add ${track.title} to queue`}
              className="h-7 w-7 rounded-lg flex items-center justify-center text-white/65 hover:text-white hover:bg-white/12 transition-colors"
            >
              {justAddedId === queueKey ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search music"
      className="fixed inset-0 z-50 menu-backdrop flex items-start justify-center pt-[10vh] px-4 pb-6"
      onClick={onClose}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className="command-surface relative rounded-2xl w-full max-w-[560px] max-h-[78vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragDepthRef.current += 1;
          setDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragDepthRef.current = 0;
          setDragging(false);
          if (e.dataTransfer.files.length > 0) {
            onImportFiles(e.dataTransfer.files);
          }
        }}
      >
        {/* Top Search Bar (52px) */}
        <div className="h-[52px] px-4 border-b border-white/[0.08] flex items-center gap-2.5 shrink-0">
          {searching ? (
            <Loader2 className="h-4 w-4 animate-spin text-white/55 shrink-0" />
          ) : (
            <Search className="h-4 w-4 text-white/50 shrink-0" />
          )}

          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs, artists, or paste a link"
            aria-label="Search songs, artists, or paste a link"
            className="flex-1 min-w-0 bg-transparent text-[14px] text-white placeholder:text-white/40 focus:outline-none"
          />

          {query.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="h-6 w-6 rounded-md flex items-center justify-center text-white/40 hover:text-white/80 hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Compact Source Selector Dropdown */}
          <div ref={sourceMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setSourceMenuOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={sourceMenuOpen}
              aria-label={`Search source: ${activeSourceOption.label}`}
              className="h-7 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.09] flex items-center gap-1.5 text-[11px] font-medium text-white/80 transition-colors"
            >
              <PlatformIcon source={activeSourceOption.id} className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[74px] truncate">{activeSourceOption.label}</span>
              <ChevronDown className="h-3 w-3 text-white/45 shrink-0" />
            </button>

            {sourceMenuOpen && (
              <div
                role="listbox"
                aria-label="Select music source"
                className="absolute right-0 top-full mt-1.5 w-44 rounded-xl bg-[#11141e]/98 backdrop-blur-2xl border border-white/[0.12] shadow-2xl p-1 z-20"
              >
                {SOURCE_OPTIONS.map((opt) => {
                  const selected = opt.id === activeSource;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChangeSource(opt.id);
                        setSourceMenuOpen(false);
                        inputRef.current?.focus();
                      }}
                      className={`w-full h-8 px-2 rounded-lg flex items-center justify-between gap-2 text-left text-[12px] transition-colors ${
                        selected
                          ? 'bg-white/[0.1] text-white font-medium'
                          : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <PlatformIcon source={opt.id} className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upload local audio icon button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import local audio files"
            aria-label="Import local audio files"
            className="h-7 w-7 rounded-lg flex items-center justify-center text-white/55 hover:text-white hover:bg-white/[0.09] transition-colors shrink-0"
          >
            <FolderOpen className="h-4 w-4" />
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

          {/* Esc keycap close button */}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="kbd-cap hover:bg-white/16 transition-colors shrink-0 cursor-pointer"
          >
            Esc
          </button>
        </div>

        {/* Direct URL Action Row (only when YouTube or direct audio URL is pasted) */}
        {hasDirectUrl && (
          <div className="px-3 pt-3 pb-1 shrink-0">
            <button
              type="button"
              onClick={handleTriggerDirectUrl}
              className="w-full h-[52px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.12] border border-white/[0.1] flex items-center justify-between gap-3 text-left transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: `${accentHex}24`, color: accentHex }}
                >
                  <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-white truncate">
                    {parsedUrl.youtubeVideoId ? 'Play YouTube track' : 'Stream audio link'}
                  </div>
                  <div className="text-[11px] text-white/50 truncate font-mono-num">
                    {parsedUrl.youtubeVideoId
                      ? `youtube.com · ${parsedUrl.youtubeVideoId}`
                      : trimmedQuery}
                  </div>
                </div>
              </div>
              <span className="kbd-cap shrink-0">Enter</span>
            </button>
          </div>
        )}

        {/* Scrollable Body */}
        <div
          role="listbox"
          aria-label="Search results"
          className="flex-1 overflow-y-auto px-2 py-2"
        >
          {/* Empty query state */}
          {!q && (
            <div className="flex flex-col gap-2">
              {showArtistChip && activeTrack && (
                <div className="px-2 pt-1 pb-0.5 flex items-center gap-2 flex-wrap">
                  {onOpenArtist && (
                    <button
                      type="button"
                      onClick={() => onOpenArtist({ name: activeTrack.artist })}
                      className="h-7 px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-[12px] text-white/90 hover:text-white flex items-center gap-1.5 transition-colors"
                    >
                      <User className="h-3.5 w-3.5" style={{ color: accentHex }} />
                      <span>{activeTrack.artist} profile</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuery(activeTrack.artist)}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[12px] text-white/75 hover:text-white transition-colors"
                  >
                    More by {activeTrack.artist}
                  </button>
                </div>
              )}

              {recentEntries.length > 0 ? (
                <div>
                  <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium text-white/40">
                    Recent
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {recentEntries.map((entry, idx) => renderRow(entry, idx))}
                  </div>
                </div>
              ) : (
                <div className="py-10 text-center text-[12px] text-white/42">
                  Type to search across streaming catalogs or local tracks.
                </div>
              )}
            </div>
          )}

          {/* Active query results */}
          {q && !hasDirectUrl && (
            <div className="flex flex-col gap-3">
              {searchError && (
                <div className="px-2.5 pt-1 text-[11px] text-amber-300/80">{searchError}</div>
              )}

              {searching && remoteArtists.length === 0 && remoteEntries.length === 0 && libraryEntries.length === 0 && (
                <div className="py-10 text-center text-[12px] text-white/45">
                  Searching catalog...
                </div>
              )}

              {onOpenArtist && remoteArtists.length > 0 && (
                <div>
                  <div className="px-2.5 pt-0.5 pb-1.5 text-[11px] font-medium text-white/40">
                    Artists
                  </div>
                  <div className="flex flex-col gap-1">
                    {remoteArtists.slice(0, 3).map((artist) => (
                      <button
                        key={`${artist.source}-${artist.id}`}
                        type="button"
                        onClick={() =>
                          onOpenArtist({
                            name: artist.name,
                            id: artist.id,
                            source: artist.source,
                          })
                        }
                        className="w-full h-[52px] px-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] flex items-center justify-between gap-3 text-left transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-10 w-10 rounded-full overflow-hidden bg-white/[0.08] shrink-0 flex items-center justify-center border border-white/[0.1]">
                            {artist.imageUrl ? (
                              <img
                                src={artist.imageUrl}
                                alt={artist.name}
                                className="h-full w-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <User className="h-4 w-4 text-white/45" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-white truncate leading-tight">
                              {artist.name}
                            </div>
                            <div className="text-[11px] text-white/50 truncate mt-0.5 leading-tight">
                              Artist
                              {artist.fans > 0 && ` · ${artist.fans.toLocaleString()} listeners`}
                              {artist.albumsCount && artist.albumsCount > 0
                                ? ` · ${artist.albumsCount} releases`
                                : ''}
                            </div>
                          </div>
                        </div>
                        <span
                          className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white/[0.08] shrink-0"
                          style={{ color: accentHex }}
                        >
                          Profile
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {remoteEntries.length > 0 && (
                <div>
                  <div className="px-2.5 pt-0.5 pb-1.5 text-[11px] font-medium text-white/40">
                    Streaming
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {remoteEntries.map((entry, idx) => renderRow(entry, idx))}
                  </div>
                </div>
              )}

              {libraryEntries.length > 0 && (
                <div>
                  <div className="px-2.5 pt-0.5 pb-1.5 text-[11px] font-medium text-white/40">
                    In library
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {libraryEntries.map((entry, idx) =>
                      renderRow(entry, remoteEntries.length + idx),
                    )}
                  </div>
                </div>
              )}

              {!searching && entries.length === 0 && (
                <div className="py-10 text-center text-[12px] text-white/45">
                  No matches for &ldquo;{trimmedQuery}&rdquo;.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quiet Footer Hint */}
        <div className="h-9 px-4 border-t border-white/[0.07] flex items-center justify-between text-[11px] text-white/40 shrink-0">
          <span>↑↓ Navigate · Enter Play · Drop MP3/FLAC anywhere</span>
        </div>

        {/* Minimal Drag-and-Drop Overlay (visible only while actively dragging over modal) */}
        {dragging && (
          <div className="absolute inset-0 z-30 bg-[#080a10]/90 backdrop-blur-xl flex flex-col items-center justify-center gap-2.5 pointer-events-none">
            <div
              className="h-11 w-11 rounded-2xl flex items-center justify-center border border-white/15 bg-white/[0.07]"
              style={{ color: accentHex }}
            >
              <Upload className="h-5 w-5" />
            </div>
            <div className="text-[13px] font-medium text-white">Drop audio files to import</div>
            <div className="text-[11px] text-white/45">MP3, FLAC, WAV, OGG, M4A</div>
          </div>
        )}
      </div>
    </div>
  );
}
