import {
  ArrowLeft,
  Check,
  Disc3,
  ListPlus,
  Loader2,
  Music2,
  Play,
  Plus,
  Shuffle,
  User,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Track } from '../types';
import { formatTime } from '../utils/lrc';
import {
  AlbumTracklistData,
  ArtistProfileData,
  ArtistRelease,
  ArtistSummary,
  fetchAlbumTracklist,
  fetchArtistProfile,
} from '../utils/streamingSearch';

export interface ArtistProfileTarget {
  name: string;
  id?: string;
  source?: string;
}

interface Props {
  target: ArtistProfileTarget | null;
  accentHex: string;
  onSelectArtist: (next: ArtistProfileTarget) => void;
  onPlayTrack: (track: Track, mode: 'now' | 'next' | 'queue') => void;
  onPlayTrackList: (tracks: Track[], options?: { shuffle?: boolean; label?: string }) => void;
  onQueueTrackList: (tracks: Track[], label?: string) => void;
  onClose: () => void;
}

type ProfileTab = 'songs' | 'albums' | 'eps' | 'singles' | 'feats';

function formatFans(fans: number): string {
  if (!fans || fans <= 0) return '';
  if (fans >= 1_000_000) return `${(fans / 1_000_000).toFixed(1).replace(/\.0$/, '')}M listeners`;
  if (fans >= 1_000) return `${(fans / 1_000).toFixed(1).replace(/\.0$/, '')}K listeners`;
  return `${fans.toLocaleString()} listeners`;
}

export function ArtistProfileModal({
  target,
  accentHex,
  onSelectArtist,
  onPlayTrack,
  onPlayTrackList,
  onQueueTrackList,
  onClose,
}: Props) {
  const [profile, setProfile] = useState<ArtistProfileData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ProfileTab>('songs');
  const [selectedRelease, setSelectedRelease] = useState<ArtistRelease | null>(null);
  const [albumData, setAlbumData] = useState<AlbumTracklistData | null>(null);
  const [albumLoading, setAlbumLoading] = useState(false);
  const [albumError, setAlbumError] = useState<string | null>(null);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [history, setHistory] = useState<ArtistProfileTarget[]>([]);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const addedTimerRef = useRef<number | null>(null);

  const flashAdded = (key: string) => {
    if (addedTimerRef.current !== null) window.clearTimeout(addedTimerRef.current);
    setJustAddedId(key);
    addedTimerRef.current = window.setTimeout(() => {
      addedTimerRef.current = null;
      setJustAddedId((cur) => (cur === key ? null : cur));
    }, 1400);
  };

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) window.clearTimeout(addedTimerRef.current);
    };
  }, []);

  // Fetch artist profile whenever target changes
  useEffect(() => {
    if (!target) {
      setProfile(null);
      setSelectedRelease(null);
      setAlbumData(null);
      setError(null);
      setHistory([]);
      return;
    }

    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setAvatarFailed(false);
    setSelectedRelease(null);
    setAlbumData(null);
    setTab('songs');

    fetchArtistProfile(target, ctrl.signal)
      .then((data) => {
        if (ctrl.signal.aborted) return;
        setProfile(data);
        if (data.topTracks.length === 0) {
          if (data.albums.length > 0) setTab('albums');
          else if (data.eps.length > 0) setTab('eps');
          else if (data.singles.length > 0) setTab('singles');
          else if (data.feats.length > 0) setTab('feats');
        }
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError') return;
        setError((err as Error).message || 'Could not load artist profile');
        setProfile(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => ctrl.abort();
  }, [target]);

  // Fetch album/EP/single tracklist when a release card is clicked
  useEffect(() => {
    if (!selectedRelease) {
      setAlbumData(null);
      setAlbumError(null);
      return;
    }
    const ctrl = new AbortController();
    setAlbumLoading(true);
    setAlbumError(null);

    fetchAlbumTracklist(selectedRelease.id, selectedRelease.source, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setAlbumData(data);
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setAlbumError((err as Error).message || 'Could not load tracklist');
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setAlbumLoading(false);
      });

    return () => ctrl.abort();
  }, [selectedRelease]);

  const tabs = useMemo(
    () => [
      { id: 'songs' as const, label: 'Songs', count: profile?.topTracks.length ?? 0 },
      { id: 'albums' as const, label: 'Albums', count: profile?.albums.length ?? 0 },
      { id: 'eps' as const, label: 'EPs', count: profile?.eps.length ?? 0 },
      { id: 'singles' as const, label: 'Singles', count: profile?.singles.length ?? 0 },
      { id: 'feats' as const, label: 'Feats', count: profile?.feats.length ?? 0 },
    ],
    [profile],
  );

  if (!target) return null;

  const handleOpenRelated = (related: ArtistSummary) => {
    if (target) {
      setHistory((prev) => [...prev.slice(-8), target]);
    }
    onSelectArtist({ name: related.name, id: related.id, source: related.source });
  };

  const handleBack = () => {
    if (selectedRelease) {
      setSelectedRelease(null);
      return;
    }
    if (history.length > 0) {
      const prev = history[history.length - 1];
      setHistory((h) => h.slice(0, -1));
      onSelectArtist(prev);
    }
  };

  const renderTrackRow = (track: Track, idx: number, showIndex = true) => {
    const nextKey = `next-${track.id}`;
    const queueKey = `queue-${track.id}`;
    return (
      <div
        key={`${track.id}-${idx}`}
        onClick={() => onPlayTrack(track, 'now')}
        className="group h-[52px] px-2.5 rounded-xl flex items-center gap-3 cursor-pointer hover:bg-white/[0.08] transition-colors"
      >
        {showIndex && (
          <span className="w-5 text-right text-[11px] font-mono-num text-white/35 group-hover:text-white/75 shrink-0">
            {idx + 1}
          </span>
        )}
        <div className="relative h-10 w-10 rounded-lg overflow-hidden bg-white/[0.07] shrink-0 flex items-center justify-center">
          {track.coverUrl ? (
            <img src={track.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <Music2 className="h-4 w-4 text-white/40" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-white truncate leading-tight">
            {track.title}
          </div>
          <div className="text-[11px] text-white/50 truncate mt-0.5 leading-tight">
            <span>{track.artist}</span>
            {track.album && track.album !== track.title && (
              <>
                <span className="mx-1.5 text-white/28">·</span>
                <span>{track.album}</span>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {track.durationSec > 0 && (
            <span className="text-[11px] font-mono-num text-white/40 pr-1">
              {formatTime(track.durationSec)}
            </span>
          )}
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPlayTrack(track, 'next');
                flashAdded(nextKey);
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
                onPlayTrack(track, 'queue');
                flashAdded(queueKey);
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

  const renderReleaseGrid = (items: ArtistRelease[], emptyLabel: string) => {
    if (items.length === 0) {
      return (
        <div className="py-12 text-center text-[12px] text-white/45">{emptyLabel}</div>
      );
    }
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 p-1">
        {items.map((rel) => (
          <button
            key={rel.id}
            type="button"
            onClick={() => setSelectedRelease(rel)}
            className="group text-left rounded-xl p-2 bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.06] hover:border-white/[0.14] transition-all flex flex-col gap-2"
          >
            <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-white/[0.06] flex items-center justify-center">
              {rel.coverUrl ? (
                <img
                  src={rel.coverUrl}
                  alt={rel.title}
                  className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  loading="lazy"
                />
              ) : (
                <Disc3 className="h-8 w-8 text-white/30" />
              )}
              <div
                className="absolute right-2 bottom-2 h-8 w-8 rounded-full flex items-center justify-center shadow-lg opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all"
                style={{ backgroundColor: accentHex, color: '#05070d' }}
              >
                <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium text-white truncate leading-snug">
                {rel.title}
              </div>
              <div className="text-[11px] text-white/45 truncate mt-0.5">
                {rel.year}
                <span className="mx-1 text-white/25">·</span>
                <span className="uppercase text-[10px] tracking-wide">{rel.recordType}</span>
              </div>
            </div>
          </button>
        ))}
      </div>
    );
  };

  const artistName = profile?.artist.name ?? target.name;
  const fallbackArtwork =
    profile?.albums[0]?.coverUrl ||
    profile?.eps[0]?.coverUrl ||
    profile?.singles[0]?.coverUrl ||
    profile?.topTracks[0]?.coverUrl ||
    '';
  const artistImage = (!avatarFailed && profile?.artist.imageUrl) || fallbackArtwork;
  const fanLabel = profile ? formatFans(profile.artist.fans) : '';
  const totalReleases = profile
    ? profile.albums.length + profile.eps.length + profile.singles.length
    : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${artistName} artist profile`}
      className="fixed inset-0 z-50 menu-backdrop flex items-start justify-center pt-[6vh] px-4 pb-6"
      onClick={onClose}
    >
      <div
        className="command-surface relative rounded-2xl w-full max-w-[740px] max-h-[86vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Hero Banner Header */}
        <div className="relative px-5 pt-5 pb-4 border-b border-white/[0.08] shrink-0 overflow-hidden">
          {artistImage && (
            <>
              <img
                src={artistImage}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-40 scale-105 blur-[2px]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090c14] via-[#090c14]/75 to-[#090c14]/35" />
            </>
          )}
          <div className="relative flex items-center justify-between gap-3">
            <div className="flex items-center gap-4 min-w-0">
              {(selectedRelease || history.length > 0) && (
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="Go back"
                  className="h-8 w-8 rounded-lg bg-black/40 hover:bg-black/60 backdrop-blur-md border border-white/[0.14] flex items-center justify-center text-white/85 hover:text-white transition-colors shrink-0"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}

              <div className="h-20 w-20 rounded-full overflow-hidden bg-white/[0.1] ring-2 ring-white/20 flex items-center justify-center shrink-0 shadow-2xl">
                {artistImage ? (
                  <img
                    src={artistImage}
                    alt={artistName}
                    onError={() => setAvatarFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <User className="h-8 w-8 text-white/50" />
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/60">
                    Artist Profile
                  </span>
                  {profile?.artist.genre && (
                    <span className="text-[10px] text-white/50">· {profile.artist.genre}</span>
                  )}
                </div>
                <h2 className="text-[24px] font-bold text-white truncate leading-tight drop-shadow">
                  {artistName}
                </h2>
                <div className="text-[12px] text-white/70 truncate mt-0.5 flex items-center gap-2">
                  {fanLabel && <span>{fanLabel}</span>}
                  {fanLabel && totalReleases > 0 && <span className="text-white/35">·</span>}
                  {totalReleases > 0 && (
                    <span>
                      {profile?.albums.length ?? 0} albums · {profile?.eps.length ?? 0} EPs ·{' '}
                      {profile?.singles.length ?? 0} singles
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {profile && profile.topTracks.length > 0 && !selectedRelease && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onPlayTrackList(profile.topTracks, {
                        shuffle: false,
                        label: `${artistName} — Top Songs`,
                      })
                    }
                    className="h-8 px-3 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-opacity hover:opacity-90"
                    style={{ backgroundColor: accentHex, color: '#05070d' }}
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Play</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onPlayTrackList(profile.topTracks, {
                        shuffle: true,
                        label: `${artistName} — Shuffled`,
                      })
                    }
                    title="Shuffle top songs"
                    aria-label="Shuffle top songs"
                    className="h-8 w-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] flex items-center justify-center text-white/80 hover:text-white transition-colors"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close artist profile"
                className="h-8 w-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] flex items-center justify-center text-white/65 hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Section Tabs (hidden while viewing a specific release tracklist) */}
          {!selectedRelease && profile && (
            <div className="relative mt-4 flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {tabs.map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`h-7 px-3 rounded-lg text-[12px] font-medium flex items-center gap-1.5 shrink-0 transition-colors ${
                      active
                        ? 'bg-white/[0.14] text-white border border-white/[0.16]'
                        : 'bg-white/[0.04] text-white/60 hover:text-white hover:bg-white/[0.08] border border-transparent'
                    }`}
                  >
                    <span>{t.label}</span>
                    <span className="text-[10.5px] font-mono-num text-white/45">{t.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {loading && (
            <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-white/55">
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: accentHex }} />
              <span className="text-[12.5px]">Loading {target.name} discography…</span>
            </div>
          )}

          {!loading && error && (
            <div className="py-14 text-center text-[13px] text-amber-300/85">{error}</div>
          )}

          {/* Release Drill-Down View (Album / EP / Single Tracklist) */}
          {!loading && !error && selectedRelease && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-4 p-2 rounded-xl bg-white/[0.04] border border-white/[0.07]">
                <div className="h-24 w-24 rounded-xl overflow-hidden bg-white/[0.06] shrink-0 shadow-lg flex items-center justify-center">
                  {selectedRelease.coverUrl ? (
                    <img
                      src={selectedRelease.coverUrl}
                      alt={selectedRelease.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Disc3 className="h-8 w-8 text-white/30" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
                    {selectedRelease.recordType} · {selectedRelease.year}
                  </div>
                  <div className="text-[18px] font-semibold text-white truncate mt-0.5">
                    {selectedRelease.title}
                  </div>
                  <div className="text-[12px] text-white/55 mt-0.5">
                    {selectedRelease.artist}
                    {albumData && ` · ${albumData.tracks.length} tracks`}
                  </div>
                  {albumData && albumData.tracks.length > 0 && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onPlayTrackList(albumData.tracks, {
                            shuffle: false,
                            label: selectedRelease.title,
                          })
                        }
                        className="h-7 px-3 rounded-lg text-[11.5px] font-semibold flex items-center gap-1.5"
                        style={{ backgroundColor: accentHex, color: '#05070d' }}
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>Play all</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onQueueTrackList(albumData.tracks, selectedRelease.title)}
                        className="h-7 px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[11.5px] text-white/80 hover:text-white flex items-center gap-1.5 transition-colors"
                      >
                        <ListPlus className="h-3.5 w-3.5" />
                        <span>Queue all</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {albumLoading && (
                <div className="py-10 flex items-center justify-center gap-2 text-[12px] text-white/50">
                  <Loader2 className="h-4 w-4 animate-spin" style={{ color: accentHex }} />
                  <span>Loading tracks…</span>
                </div>
              )}

              {!albumLoading && albumError && (
                <div className="py-8 text-center text-[12px] text-amber-300/80">{albumError}</div>
              )}

              {!albumLoading && albumData && (
                <div className="flex flex-col gap-0.5">
                  {albumData.tracks.map((t, i) => renderTrackRow(t, i, true))}
                </div>
              )}
            </div>
          )}

          {/* Main Artist Profile Tabs */}
          {!loading && !error && !selectedRelease && profile && (
            <>
              {tab === 'songs' && (
                <div className="flex flex-col gap-4">
                  {profile.topTracks.length > 0 ? (
                    <div className="flex flex-col gap-0.5">
                      {profile.topTracks.map((t, i) => renderTrackRow(t, i, true))}
                    </div>
                  ) : (
                    <div className="py-10 text-center text-[12px] text-white/45">
                      No top songs listed. Check Albums, EPs, Singles, or Feats.
                    </div>
                  )}

                  {profile.relatedArtists.length > 0 && (
                    <div className="pt-2 border-t border-white/[0.07]">
                      <div className="px-2 pb-2 flex items-center gap-1.5 text-[11px] font-medium text-white/45">
                        <Users className="h-3.5 w-3.5" />
                        <span>Similar Artists</span>
                      </div>
                      <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {profile.relatedArtists.map((rel) => (
                          <button
                            key={rel.id}
                            type="button"
                            onClick={() => handleOpenRelated(rel)}
                            className="shrink-0 flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] transition-colors"
                          >
                            <div className="h-6 w-6 rounded-full overflow-hidden bg-white/[0.08] shrink-0 flex items-center justify-center">
                              {rel.imageUrl ? (
                                <img
                                  src={rel.imageUrl}
                                  alt={rel.name}
                                  className="h-full w-full object-cover"
                                  loading="lazy"
                                />
                              ) : (
                                <User className="h-3 w-3 text-white/40" />
                              )}
                            </div>
                            <span className="text-[12px] text-white/85 whitespace-nowrap">
                              {rel.name}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'albums' &&
                renderReleaseGrid(profile.albums, `No albums found for ${artistName}.`)}

              {tab === 'eps' && renderReleaseGrid(profile.eps, `No EPs found for ${artistName}.`)}

              {tab === 'singles' &&
                renderReleaseGrid(profile.singles, `No singles found for ${artistName}.`)}

              {tab === 'feats' &&
                (profile.feats.length > 0 ? (
                  <div className="flex flex-col gap-0.5">
                    {profile.feats.map((t, i) => renderTrackRow(t, i, false))}
                  </div>
                ) : (
                  <div className="py-12 text-center text-[12px] text-white/45">
                    No featured appearances found for {artistName}.
                  </div>
                ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
