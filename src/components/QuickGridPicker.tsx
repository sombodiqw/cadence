import {
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Film,
  LayoutGrid,
  Music2,
  Play,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PlayerSkin, SKIN_META, Track, VideoWallpaperItem } from '../types';
import { formatSourceLabel } from '../utils/i18n';

export type QuickGridTab = 'tracks' | 'layouts' | 'videos';

export interface QuickGridPickerProps {
  open: boolean;
  initialTab?: QuickGridTab;
  tracks: Track[];
  activeTrackId: string;
  isPlaying?: boolean;
  activeSkin: PlayerSkin;
  videos: VideoWallpaperItem[];
  activeVideoId?: string | null;
  accentHex: string;
  onSelectTrack: (trackId: string) => void;
  onSelectSkin: (skin: PlayerSkin) => void;
  onSelectVideo: (video: VideoWallpaperItem) => void;
  onOpenVideoSwitcher?: () => void;
  onClose: () => void;
}

const TABS: Array<{ id: QuickGridTab; label: string; Icon: typeof Disc3 }> = [
  { id: 'tracks', label: 'Tracks', Icon: Disc3 },
  { id: 'layouts', label: 'Layouts', Icon: LayoutGrid },
  { id: 'videos', label: 'Videos', Icon: Film },
];

const PAGE_SIZE = 9;

function LayoutMiniPreview({ skin, accentHex, active }: { skin: PlayerSkin; accentHex: string; active: boolean }) {
  const accent = active ? accentHex : 'rgba(255,255,255,0.68)';
  const soft = active ? `${accentHex}38` : 'rgba(255,255,255,0.14)';

  switch (skin) {
    case 'albums':
      return (
        <div className="flex items-center justify-center gap-1.5 h-12 w-full">
          <div className="h-6 w-5 rounded bg-white/15 -rotate-6" />
          <div className="h-9 w-9 rounded-lg border" style={{ backgroundColor: soft, borderColor: accent }} />
          <div className="h-6 w-5 rounded bg-white/15 rotate-6" />
        </div>
      );
    case 'arc':
      return (
        <div className="flex items-end justify-center gap-1 h-12 w-full pb-1">
          <div className="h-5 w-4 rounded bg-white/15 -rotate-12 translate-y-1" />
          <div className="h-7 w-7 rounded-md border" style={{ backgroundColor: soft, borderColor: accent }} />
          <div className="h-5 w-4 rounded bg-white/15 rotate-12 translate-y-1" />
        </div>
      );
    case 'pearl':
      return (
        <div className="flex items-center justify-center gap-1 h-12 w-full">
          <div className="h-6 w-6 rounded-md bg-white/12" />
          <div className="h-8 w-8 rounded-md border" style={{ backgroundColor: soft, borderColor: accent }} />
          <div className="h-6 w-6 rounded-md bg-white/12" />
        </div>
      );
    case 'dial':
      return (
        <div className="flex items-center justify-center h-12 w-full">
          <div
            className="h-10 w-10 rounded-full border-2 flex items-center justify-center"
            style={{ backgroundColor: soft, borderColor: accent }}
          >
            <div className="h-2.5 w-2.5 rounded-full bg-white/80" />
          </div>
        </div>
      );
    case 'studio':
      return (
        <div className="flex items-center justify-center gap-1.5 h-12 w-full px-2">
          <div className="h-9 w-9 rounded-md border shrink-0" style={{ backgroundColor: soft, borderColor: accent }} />
          <div className="flex flex-col gap-1 flex-1">
            <div className="h-1.5 rounded-full bg-white/40 w-full" />
            <div className="h-1.5 rounded-full bg-white/25 w-4/5" />
            <div className="h-1.5 rounded-full bg-white/20 w-3/5" />
          </div>
        </div>
      );
    case 'spotlight':
      return (
        <div className="grid grid-cols-3 gap-1 h-11 w-16 mx-auto">
          <div className="col-span-2 row-span-2 rounded-md border" style={{ backgroundColor: soft, borderColor: accent }} />
          <div className="rounded bg-white/18" />
          <div className="rounded bg-white/12" />
        </div>
      );
    case 'vision':
      return (
        <div className="flex items-center justify-center gap-1 h-12 w-full px-1">
          <div className="h-7 w-4 rounded-md bg-white/14" />
          <div className="h-9 w-9 rounded-xl border" style={{ backgroundColor: soft, borderColor: accent }} />
          <div className="h-7 w-4 rounded-md bg-white/14" />
        </div>
      );
    case 'tile':
      return (
        <div className="relative h-11 w-16 mx-auto rounded-lg border border-white/15 bg-white/[0.04]">
          <div
            className="absolute bottom-1 left-1 h-5 w-7 rounded border"
            style={{ backgroundColor: soft, borderColor: accent }}
          />
        </div>
      );
    case 'showcase':
      return (
        <div className="relative h-11 w-16 mx-auto rounded-lg border border-white/15 bg-white/[0.04]">
          <div
            className="absolute bottom-1 inset-x-1 h-4 rounded border"
            style={{ backgroundColor: soft, borderColor: accent }}
          />
        </div>
      );
    case 'pocket':
      return (
        <div className="flex items-end justify-center h-12 w-full pb-1.5">
          <div
            className="h-4 w-14 rounded-full border"
            style={{ backgroundColor: soft, borderColor: accent }}
          />
        </div>
      );
    case 'lyric-stage':
      return (
        <div className="flex items-center justify-center gap-2 h-12 w-full px-1">
          <div
            className="h-8 w-8 rounded-lg border shrink-0"
            style={{ backgroundColor: soft, borderColor: accent }}
          />
          <div className="flex flex-col gap-1 flex-1 max-w-[36px]">
            <div className="h-1.5 w-full rounded-full" style={{ backgroundColor: accent }} />
            <div className="h-1 w-4/5 rounded-full bg-white/30" />
            <div className="h-1 w-3/5 rounded-full bg-white/20" />
          </div>
        </div>
      );
  }
}

export function QuickGridPicker({
  open,
  initialTab = 'tracks',
  tracks,
  activeTrackId,
  isPlaying = false,
  activeSkin,
  videos,
  activeVideoId = null,
  accentHex,
  onSelectTrack,
  onSelectSkin,
  onSelectVideo,
  onOpenVideoSwitcher,
  onClose,
}: QuickGridPickerProps) {
  const [tab, setTab] = useState<QuickGridTab>(initialTab);
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setPage(0);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onClose]);

  const uniqueVideos = useMemo(() => {
    const seen = new Set<string>();
    return videos.filter((v) => {
      if (seen.has(v.id)) return false;
      seen.add(v.id);
      return true;
    });
  }, [videos]);

  if (!open) return null;

  const totalItems =
    tab === 'tracks' ? tracks.length : tab === 'layouts' ? SKIN_META.length : uniqueVideos.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * PAGE_SIZE;

  const pagedTracks = tracks.slice(start, start + PAGE_SIZE);
  const pagedSkins = SKIN_META.slice(start, start + PAGE_SIZE);
  const pagedVideos = uniqueVideos.slice(start, start + PAGE_SIZE);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick visual selector"
      onClick={onClose}
      className="fixed inset-0 z-50 menu-backdrop flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="command-surface rounded-2xl w-full max-w-[520px] p-3.5 sm:p-4"
      >
        {/* Top pill tab bar + close */}
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div
            role="tablist"
            aria-label="Quick picker category"
            className="glass-pill rounded-full p-1 flex items-center gap-1"
          >
            {TABS.map(({ id, label, Icon }) => {
              const selected = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setTab(id);
                    setPage(0);
                  }}
                  style={selected ? { backgroundColor: accentHex, color: '#06131c' } : undefined}
                  className={`rounded-full px-3 py-1 text-xs font-semibold flex items-center gap-1.5 transition ${
                    selected ? 'shadow' : 'text-white/75 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick picker"
            className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3x3 Frosted Glass Visual Tile Grid */}
        {tab === 'tracks' && (
          <>
            {pagedTracks.length === 0 ? (
              <div className="rounded-2xl border border-white/14 bg-white/[0.05] py-12 px-4 text-center flex flex-col items-center gap-2.5">
                <Music2 className="h-7 w-7 text-white/40" />
                <div className="text-xs text-white/70">No tracks in your queue yet.</div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {pagedTracks.map((track) => {
                  const active = track.id === activeTrackId;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      title={`${track.title} — ${track.artist} (${formatSourceLabel(track.source)})`}
                      onClick={() => {
                        onSelectTrack(track.id);
                        onClose();
                      }}
                      style={
                        active
                          ? { borderColor: accentHex, boxShadow: `0 0 22px ${accentHex}40` }
                          : undefined
                      }
                      className="group relative aspect-square rounded-2xl overflow-hidden border border-white/18 bg-white/[0.06] text-left transition hover:scale-[1.02] hover:border-white/40"
                    >
                      {track.coverUrl ? (
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center bg-white/[0.05] text-white/40">
                          <Music2 className="h-7 w-7" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/10" />

                      <div className="absolute top-2 right-2">
                        {active ? (
                          <span
                            style={{ backgroundColor: accentHex, color: '#06131c' }}
                            className="h-6 w-6 rounded-full flex items-center justify-center shadow"
                          >
                            {isPlaying ? (
                              <span className="flex items-end gap-[2px] h-2.5">
                                <span className="w-[2px] h-full bg-current rounded-full eq-bar-1" />
                                <span className="w-[2px] h-full bg-current rounded-full eq-bar-2" />
                                <span className="w-[2px] h-full bg-current rounded-full eq-bar-3" />
                              </span>
                            ) : (
                              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                            )}
                          </span>
                        ) : (
                          <span className="h-6 w-6 rounded-full bg-black/50 backdrop-blur-md border border-white/20 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition">
                            <Play className="h-3 w-3 fill-current ml-0.5" />
                          </span>
                        )}
                      </div>

                      <div className="absolute inset-x-0 bottom-0 p-2">
                        <div className="text-[11px] sm:text-xs font-semibold text-white truncate leading-tight">
                          {track.title}
                        </div>
                        <div className="text-[10px] text-white/65 truncate">{track.artist}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === 'layouts' && (
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            {pagedSkins.map((skin) => {
              const active = skin.id === activeSkin;
              return (
                <button
                  key={skin.id}
                  type="button"
                  onClick={() => {
                    onSelectSkin(skin.id);
                    onClose();
                  }}
                  style={
                    active
                      ? { borderColor: accentHex, boxShadow: `0 0 22px ${accentHex}38` }
                      : undefined
                  }
                  className={`group relative aspect-square rounded-2xl border p-2.5 flex flex-col justify-between text-left backdrop-blur-xl transition hover:scale-[1.02] ${
                    active
                      ? 'bg-white/[0.14]'
                      : 'border-white/16 bg-white/[0.06] hover:bg-white/[0.12] hover:border-white/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] sm:text-xs font-semibold text-white truncate">
                      {skin.name}
                    </span>
                    {active && (
                      <Check
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: accentHex }}
                      />
                    )}
                  </div>

                  <LayoutMiniPreview skin={skin.id} accentHex={accentHex} active={active} />

                  <div className="text-[10px] text-white/55 truncate">
                    {skin.subtitle.split('·')[0].trim()}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {tab === 'videos' && (
          <>
            {pagedVideos.length === 0 ? (
              <div className="rounded-2xl border border-white/14 bg-white/[0.05] py-12 px-4 text-center flex flex-col items-center gap-3">
                <Film className="h-7 w-7 text-white/40" />
                <div className="text-xs text-white/70">No live videos loaded yet.</div>
                {onOpenVideoSwitcher && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenVideoSwitcher();
                    }}
                    style={{ backgroundColor: accentHex, color: '#06131c' }}
                    className="rounded-full px-4 py-1.5 text-xs font-bold shadow"
                  >
                    Browse Music Videos
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {pagedVideos.map((video) => {
                  const active = video.id === activeVideoId;
                  return (
                    <button
                      key={video.id}
                      type="button"
                      onClick={() => {
                        onSelectVideo(video);
                        onClose();
                      }}
                      style={
                        active
                          ? { borderColor: accentHex, boxShadow: `0 0 22px ${accentHex}40` }
                          : undefined
                      }
                      className="group relative aspect-square rounded-2xl overflow-hidden border border-white/18 bg-white/[0.06] text-left transition hover:scale-[1.02] hover:border-white/40"
                    >
                      {video.posterUrl ? (
                        <img
                          src={video.posterUrl}
                          alt={video.title}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center bg-white/[0.05] text-white/40">
                          <Film className="h-7 w-7" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/10" />

                      {active && (
                        <span
                          style={{ backgroundColor: accentHex, color: '#06131c' }}
                          className="absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-bold shadow"
                        >
                          Live
                        </span>
                      )}

                      <div className="absolute inset-x-0 bottom-0 p-2">
                        <div className="text-[11px] sm:text-xs font-semibold text-white truncate leading-tight">
                          {video.title}
                        </div>
                        <div className="text-[10px] text-white/65 truncate">{video.artist}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Subtle footer pagination when a category has > 9 items */}
        {totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between text-[11px] text-white/60">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              aria-label="Previous page"
              className="glass-btn h-7 w-7 rounded-full flex items-center justify-center text-white/80 disabled:opacity-35 disabled:pointer-events-none"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono-num">
              {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              aria-label="Next page"
              className="glass-btn h-7 w-7 rounded-full flex items-center justify-center text-white/80 disabled:opacity-35 disabled:pointer-events-none"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
