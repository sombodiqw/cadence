import { Pause, Play } from 'lucide-react';
import { Track } from '../types';

interface Props {
  enabled: boolean;
  track: Track;
  isPlaying: boolean;
  accentHex: string;
  onTogglePlay: () => void;
}

/**
 * Live singing Dock / System Tray widget ("Even the Dock sings"):
 * circular album art enclosed in a beat-reactive glowing ring.
 */
export function LiveDockBadge({ enabled, track, isPlaying, accentHex, onTogglePlay }: Props) {
  if (!enabled || !track.coverUrl || track.id === '__idle__') return null;

  return (
    <button
      type="button"
      onClick={onTogglePlay}
      aria-label={isPlaying ? `Pause ${track.title} from Dock badge` : `Play ${track.title} from Dock badge`}
      title={`${track.title} — ${track.artist}`}
      style={{
        boxShadow: isPlaying
          ? `0 0 0 2.5px ${accentHex}, 0 0 24px ${accentHex}88, 0 12px 28px rgba(0,0,0,0.6)`
          : '0 0 0 1.5px rgba(255,255,255,0.25), 0 10px 24px rgba(0,0,0,0.55)',
      }}
      className="fixed bottom-5 left-5 z-30 hidden lg:flex h-12 w-12 rounded-2xl overflow-hidden items-center justify-center bg-[#0d1018] group transition-all duration-300 hover:scale-108"
    >
      <img
        src={track.coverUrl}
        alt={track.title}
        decoding="async"
        className={`h-full w-full object-cover opacity-100 [image-rendering:-webkit-optimize-contrast] transition-transform duration-700 ${
          isPlaying ? 'scale-110' : 'scale-100'
        }`}
      />
      <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
        {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
      </span>
    </button>
  );
}
