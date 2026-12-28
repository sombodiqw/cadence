import { FolderPlus, Shuffle } from 'lucide-react';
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
  onSelectTrack: (id: string) => void;
  onShuffleQueue: () => void;
  onOpenImport: () => void;
}

export function QueueSidebar({
  tracks,
  activeId,
  isPlaying,
  accentHex,
  variant,
  source,
  language = 'en',
  onSelectTrack,
  onShuffleQueue,
  onOpenImport,
}: Props) {
  const ui = getStrings(language);
  const isOpaque = variant === 'opaque-right' || variant === 'bento';
  const isDrawer = variant === 'drawer';

  const containerStyle: React.CSSProperties =
    variant === 'spatial-left'
      ? { transform: 'perspective(1100px) rotateY(14deg)' }
      : variant === 'floating-glass'
        ? { transform: 'perspective(1100px) rotateY(8deg)' }
        : {};

  return (
    <aside
      aria-label={ui.continuePlaying}
      style={containerStyle}
      className={`flex flex-col transition-all duration-300 ${
        isDrawer
          ? 'w-full max-h-[70vh]'
          : isOpaque
            ? 'rounded-2xl bg-[#0d1017]/90 backdrop-blur-xl border border-white/10 p-3.5 shadow-2xl max-h-[420px]'
            : variant === 'spatial-left'
              ? 'glass-panel rounded-3xl p-3.5 w-[250px] max-h-[390px]'
              : 'w-[248px] max-h-[360px] p-1'
      }`}
    >
      <div className="flex items-center justify-between gap-2 px-2 pb-2.5 shrink-0">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white/95 truncate">{ui.continuePlaying}</div>
          <div className="text-[11px] text-white/60 truncate">
            {ui.upNext} · {formatSourceLabel(source)}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onShuffleQueue}
            aria-label="Shuffle queue"
            title="Shuffle queue"
            className="h-7 w-7 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/12 transition"
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenImport}
            aria-label="Import local audio files"
            title="Add local music"
            className="h-7 w-7 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/12 transition"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {tracks.length === 0 ? (
        <button
          type="button"
          onClick={onOpenImport}
          className="mt-2 rounded-xl border border-dashed border-white/20 py-8 px-4 text-center text-xs text-white/70 hover:border-white/40 hover:text-white transition"
        >
          Drop a music folder or click to add local songs
        </button>
      ) : (
        <ul
          className={`flex flex-col gap-1 overflow-y-auto pr-0.5 pb-4 ${
            isDrawer ? '' : 'no-scrollbar queue-fade-mask'
          }`}
          role="list"
        >
          {tracks.map((track, idx) => {
            const active = track.id === activeId;
            return (
              <li key={track.id}>
                <button
                  type="button"
                  onClick={() => onSelectTrack(track.id)}
                  aria-current={active ? 'true' : undefined}
                  style={
                    active
                      ? {
                          background: `linear-gradient(125deg, ${accentHex}38, rgba(255,255,255,0.14))`,
                          borderColor: `${accentHex}88`,
                        }
                      : undefined
                  }
                  className={`group w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-all ${
                    active
                      ? 'border shadow-lg backdrop-blur-md'
                      : 'border border-transparent hover:bg-white/8'
                  }`}
                >
                  {(isOpaque || isDrawer) && (
                    <span className="w-4 text-[11px] font-mono-num text-white/50 text-right shrink-0">
                      {idx + 1}
                    </span>
                  )}
                  <img
                    src={track.coverUrl}
                    alt={`${track.album} cover`}
                    className="h-9 w-9 rounded-lg object-cover shrink-0 shadow-md"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-semibold truncate ${
                        active ? 'text-white' : 'text-white/85 group-hover:text-white'
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className="text-[11px] text-white/60 truncate">{track.artist}</div>
                  </div>
                  {active && isPlaying ? (
                    <div className="flex items-end gap-[2px] h-3.5 shrink-0 pr-1" aria-label="Playing">
                      <span
                        className="w-[2.5px] h-full rounded-full eq-bar-1 origin-bottom"
                        style={{ backgroundColor: accentHex }}
                      />
                      <span
                        className="w-[2.5px] h-full rounded-full eq-bar-2 origin-bottom"
                        style={{ backgroundColor: accentHex }}
                      />
                      <span
                        className="w-[2.5px] h-full rounded-full eq-bar-3 origin-bottom"
                        style={{ backgroundColor: accentHex }}
                      />
                    </div>
                  ) : isOpaque || isDrawer ? (
                    <span className="text-[11px] font-mono-num text-white/50 shrink-0">
                      {formatTime(track.durationSec)}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
