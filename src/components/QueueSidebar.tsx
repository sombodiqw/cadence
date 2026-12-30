import {
  ChevronRight,
  FolderPlus,
  Loader2,
  Music2,
  RefreshCw,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AppLanguage, MusicSource, Track } from '../types';
import { formatSourceLabel, getStrings } from '../utils/i18n';
import { formatTime } from '../utils/lrc';

interface Props {
  tracks: Track[];
  activeId: string;
  isPlaying: boolean;
  accentHex: string;
  variant: 'floating-glass' | 'opaque-right' | 'bento' | 'spatial-left' | 'drawer';
  source: MusicSource;
  language?: AppLanguage;
  smartShuffle?: boolean;
  smartLoading?: boolean;
  onSelectTrack: (id: string) => void;
  onShuffleQueue: () => void;
  onClearQueue?: () => void;
  onOpenImport: () => void;
  onToggleSmartShuffle?: () => void;
  onRefreshSmartQueue?: () => void;
  onRemoveTrack?: (id: string) => void;
  onExpandQueue?: () => void;
}

export function QueueSidebar({
  tracks,
  activeId,
  isPlaying,
  accentHex,
  variant,
  source,
  language = 'en',
  smartShuffle = false,
  smartLoading = false,
  onSelectTrack,
  onShuffleQueue,
  onClearQueue,
  onOpenImport,
  onToggleSmartShuffle,
  onRefreshSmartQueue,
  onRemoveTrack,
  onExpandQueue,
}: Props) {
  const ui = getStrings(language);
  const isOpaque = variant === 'opaque-right' || variant === 'bento';
  const isDrawer = variant === 'drawer';

  const activeIndex = tracks.findIndex((t) => t.id === activeId);
  const activeTrack = activeIndex >= 0 ? tracks[activeIndex] : null;
  const upNextTracks = activeIndex >= 0 ? tracks.slice(activeIndex + 1) : tracks;
  const earlierTracks = activeIndex > 0 ? tracks.slice(0, activeIndex) : [];
  const smartCount = tracks.filter((t) => t.addedBy === 'smart-shuffle').length;

  const containerStyle: React.CSSProperties =
    variant === 'spatial-left'
      ? { transform: 'perspective(1100px) rotateY(14deg)' }
      : variant === 'floating-glass'
        ? { transform: 'perspective(1100px) rotateY(8deg)' }
        : {};

  const renderTrackRow = (track: Track, displayIndex: number, showIndex: boolean) => {
    const active = track.id === activeId;
    const isSmart = track.addedBy === 'smart-shuffle';

    return (
      <li key={track.id} className="group relative flex items-center">
        <div
          style={
            active
              ? {
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  borderColor: `${accentHex}55`,
                }
              : undefined
          }
          className={`w-full flex items-center gap-2 rounded-xl border transition-colors ${
            active
              ? 'border-white/15'
              : 'border-transparent hover:bg-white/[0.06] hover:border-white/[0.06]'
          }`}
        >
          <button
            type="button"
            onClick={() => onSelectTrack(track.id)}
            aria-current={active ? 'true' : undefined}
            className="flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-2 text-left"
          >
            {showIndex && (
              <span className="w-4 text-[11px] font-mono-num text-white/45 text-right shrink-0">
                {displayIndex}
              </span>
            )}
            <div className="relative h-9 w-9 rounded-lg overflow-hidden shrink-0 bg-white/[0.06] border border-white/10">
              {track.coverUrl ? (
                <img
                  src={track.coverUrl}
                  alt={`${track.album} cover`}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full flex items-center justify-center text-white/40">
                  <Music2 className="h-4 w-4" />
                </div>
              )}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 ring-1 ring-inset rounded-lg"
                  style={{ boxShadow: `inset 0 0 0 1.5px ${accentHex}` }}
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`text-xs font-medium truncate ${
                    active ? 'text-white' : 'text-white/85 group-hover:text-white'
                  }`}
                >
                  {track.title}
                </span>
                {isSmart && (
                  <span
                    title="Auto-linked by Smart Shuffle"
                    style={{ color: accentHex, borderColor: `${accentHex}38`, backgroundColor: `${accentHex}14` }}
                    className="inline-flex items-center gap-0.5 rounded-full border px-1.5 py-[1px] text-[9px] font-medium shrink-0 leading-tight"
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    Smart
                  </span>
                )}
              </div>
              <div className="text-[11px] text-white/55 truncate">{track.artist}</div>
            </div>

            {active && isPlaying ? (
              <div className="flex items-end gap-[2px] h-3.5 shrink-0 pr-0.5" aria-label="Playing">
                <span
                  className="w-[2px] h-full rounded-full eq-bar-1 origin-bottom"
                  style={{ backgroundColor: accentHex }}
                />
                <span
                  className="w-[2px] h-full rounded-full eq-bar-2 origin-bottom"
                  style={{ backgroundColor: accentHex }}
                />
                <span
                  className="w-[2px] h-full rounded-full eq-bar-3 origin-bottom"
                  style={{ backgroundColor: accentHex }}
                />
              </div>
            ) : isOpaque || isDrawer ? (
              <span className="text-[11px] font-mono-num text-white/45 shrink-0">
                {formatTime(track.durationSec)}
              </span>
            ) : null}
          </button>

          {onRemoveTrack && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveTrack(track.id);
              }}
              aria-label={`Remove ${track.title} from queue`}
              title="Remove from queue"
              className={`mr-1.5 h-6 w-6 rounded-full flex items-center justify-center focus-visible:opacity-100 hover:text-white hover:bg-white/12 transition shrink-0 ${
                isDrawer
                  ? 'text-white/65 opacity-55 hover:opacity-100'
                  : 'text-white/40 opacity-0 group-hover:opacity-100'
              }`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <aside
      aria-label={ui.continuePlaying}
      style={containerStyle}
      className={`flex flex-col transition-all duration-300 ${
        isDrawer
          ? 'w-full max-h-[72vh]'
          : isOpaque
            ? 'rounded-2xl bg-[#0d1017]/90 backdrop-blur-xl border border-white/10 p-3.5 shadow-2xl max-h-[420px]'
            : variant === 'spatial-left'
              ? 'glass-panel rounded-3xl p-3.5 w-[256px] max-h-[396px]'
              : 'w-[252px] max-h-[364px] p-1'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-1.5 px-2 pb-2.5 shrink-0">
        {!isDrawer && onExpandQueue ? (
          <button
            type="button"
            onClick={onExpandQueue}
            aria-label={`Open full queue (${tracks.length} tracks)`}
            title="View full queue"
            className="min-w-0 flex-1 text-left group/hdr rounded-lg -mx-1 px-1 py-0.5 hover:bg-white/[0.06] transition"
          >
            <div className="flex items-center gap-1 text-[13px] font-semibold text-white/95 truncate">
              <span className="truncate">{ui.queue}</span>
              <ChevronRight className="h-3.5 w-3.5 text-white/45 group-hover/hdr:text-white/85 group-hover/hdr:translate-x-0.5 transition shrink-0" />
            </div>
            <div className="text-[11px] text-white/55 truncate">
              {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {formatSourceLabel(source)}
            </div>
          </button>
        ) : (
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white/95 truncate">
              {isDrawer ? ui.continuePlaying : ui.queue}
            </div>
            <div className="text-[11px] text-white/55 truncate">
              {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {formatSourceLabel(source)}
              {smartCount > 0 ? ` · ${smartCount} smart` : ''}
            </div>
          </div>
        )}

        <div className="flex items-center gap-0.5 shrink-0">
          {!isDrawer && onToggleSmartShuffle && (
            <button
              type="button"
              onClick={onToggleSmartShuffle}
              aria-label={smartShuffle ? 'Disable Smart Shuffle' : 'Enable Smart Shuffle'}
              aria-pressed={smartShuffle}
              title={smartShuffle ? 'Smart Shuffle on' : 'Smart Shuffle off'}
              style={
                smartShuffle
                  ? { color: accentHex, backgroundColor: `${accentHex}1c`, borderColor: `${accentHex}44` }
                  : undefined
              }
              className={`h-7 w-7 rounded-full border flex items-center justify-center transition ${
                smartShuffle
                  ? ''
                  : 'border-transparent text-white/65 hover:text-white hover:bg-white/10'
              }`}
            >
              {smartLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onShuffleQueue}
            aria-label="Shuffle queue"
            title="Shuffle queue"
            className="h-7 w-7 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          {onClearQueue && (
            <button
              type="button"
              onClick={onClearQueue}
              disabled={tracks.length === 0}
              aria-label="Clear queue and reset Smart Shuffle"
              title="Clear queue & reset Smart Shuffle"
              className="h-7 w-7 rounded-full flex items-center justify-center text-white/65 hover:text-rose-300 hover:bg-white/10 transition disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenImport}
            aria-label="Add music to queue"
            title="Add music"
            className="h-7 w-7 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Smart Shuffle control strip in drawer mode */}
      {isDrawer && (onToggleSmartShuffle || onRefreshSmartQueue) && (
        <div className="mx-1 mb-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: smartShuffle ? accentHex : 'rgba(255,255,255,0.45)' }}
            />
            <div className="min-w-0">
              <div className="text-xs font-medium text-white/90 truncate">Smart Shuffle</div>
              <div className="text-[11px] text-white/50 truncate">
                {smartLoading
                  ? 'Finding matching songs…'
                  : smartShuffle
                    ? smartCount > 0
                      ? `${smartCount} smart ${smartCount === 1 ? 'pick' : 'picks'} queued`
                      : 'Auto-links similar songs'
                    : 'Off — queued tracks only'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onRefreshSmartQueue && (
              <button
                type="button"
                disabled={smartLoading}
                onClick={onRefreshSmartQueue}
                title="Refresh Smart Shuffle picks"
                className="rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/85 flex items-center gap-1.5 transition disabled:opacity-50"
              >
                {smartLoading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                Refresh picks
              </button>
            )}
            {onToggleSmartShuffle && (
              <button
                type="button"
                role="switch"
                aria-checked={smartShuffle}
                aria-label="Toggle Smart Shuffle"
                onClick={onToggleSmartShuffle}
                style={smartShuffle ? { backgroundColor: accentHex } : undefined}
                className={`relative h-5 w-9 rounded-full transition-colors ${
                  smartShuffle ? '' : 'bg-white/15'
                }`}
              >
                <span
                  className={`block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                    smartShuffle ? 'translate-x-[18px]' : 'translate-x-[3px]'
                  }`}
                />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Body */}
      {tracks.length === 0 ? (
        <button
          type="button"
          onClick={onOpenImport}
          className="mt-1 rounded-xl border border-dashed border-white/15 py-8 px-4 text-center text-xs text-white/65 hover:border-white/30 hover:text-white transition"
        >
          Queue is empty — search songs or add local audio
        </button>
      ) : isDrawer ? (
        <div className="flex-1 overflow-y-auto pr-0.5 pb-2 space-y-4">
          {activeTrack && (
            <section aria-label={ui.nowPlaying}>
              <div className="px-2.5 pb-1.5 text-[11px] font-medium text-white/50">
                {ui.nowPlaying}
              </div>
              <ul className="flex flex-col gap-0.5" role="list">
                {renderTrackRow(activeTrack, activeIndex + 1, false)}
              </ul>
            </section>
          )}

          {upNextTracks.length > 0 && (
            <section aria-label={ui.upNext}>
              <div className="px-2.5 pb-1.5 flex items-center justify-between text-[11px] font-medium text-white/50">
                <span>{ui.upNext}</span>
                <span className="font-mono-num text-white/40">{upNextTracks.length}</span>
              </div>
              <ul className="flex flex-col gap-0.5" role="list">
                {upNextTracks.map((t, i) => renderTrackRow(t, i + 1, true))}
              </ul>
            </section>
          )}

          {earlierTracks.length > 0 && (
            <section aria-label="Earlier in queue">
              <div className="px-2.5 pb-1.5 flex items-center justify-between text-[11px] font-medium text-white/45 border-t border-white/[0.07] pt-3">
                <span>Earlier in queue</span>
                <span className="font-mono-num text-white/35">{earlierTracks.length}</span>
              </div>
              <ul className="flex flex-col gap-0.5" role="list">
                {earlierTracks.map((t, i) => renderTrackRow(t, i + 1, true))}
              </ul>
            </section>
          )}
        </div>
      ) : (
        <>
          <ul
            className="flex flex-col gap-0.5 overflow-y-auto pr-0.5 pb-3 no-scrollbar queue-fade-mask"
            role="list"
          >
            {tracks.map((track, idx) => renderTrackRow(track, idx + 1, isOpaque))}
          </ul>
          {onExpandQueue && (
            <button
              type="button"
              onClick={onExpandQueue}
              className="mt-1 pt-2 border-t border-white/[0.08] px-2 flex items-center justify-between text-[11px] font-medium text-white/60 hover:text-white transition shrink-0"
            >
              <span>View all {tracks.length} songs</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </>
      )}
    </aside>
  );
}
