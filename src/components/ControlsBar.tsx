import {
  Heart,
  LayoutGrid,
  ListMusic,
  MessageSquareQuote,
  Moon,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRef } from 'react';
import { MusicSource, PlayerSettings, Track } from '../types';
import { formatTime } from '../utils/lrc';
import { PlatformIcon, SOURCE_BRAND_HEX } from './BrandIcons';
import { SourcePopover } from './SourcePopover';

interface Props {
  track: Track;
  isPlaying: boolean;
  currentTime: number;
  settings: PlayerSettings;
  accentHex: string;
  variant: 'full-pill' | 'minimal-row' | 'compact-dial' | 'spatial-pill';
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleLike: () => void;
  onToggleRepeat: () => void;
  onToggleShuffle: () => void;
  smartShuffle?: boolean;
  onToggleSmartShuffle?: () => void;
  onToggleLyrics: () => void;
  onToggleEq: () => void;
  onToggleClearDesk: () => void;
  onChangeVolume: (v: number) => void;
  onToggleMute: () => void;
  sourceMenuOpen?: boolean;
  onToggleSourceMenu?: () => void;
  onSelectSource?: (source: MusicSource) => void;
  onCloseSourceMenu?: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

export function isEqModified(settings: PlayerSettings): boolean {
  return (
    settings.fxPreset !== 'flat' ||
    Math.abs(settings.fxSpeed - 1) > 0.005 ||
    settings.fxReverb > 0.01 ||
    settings.fxEcho > 0.01 ||
    settings.fx8D ||
    settings.eqBands.some((b) => b !== 0)
  );
}

export function ControlsBar({
  track,
  isPlaying,
  currentTime,
  settings,
  accentHex,
  variant,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleLike,
  onToggleRepeat,
  onToggleShuffle,
  smartShuffle = false,
  onToggleSmartShuffle,
  onToggleLyrics,
  onToggleEq,
  onToggleClearDesk,
  onChangeVolume,
  onToggleMute,
  sourceMenuOpen = false,
  onToggleSourceMenu,
  onSelectSource,
  onCloseSourceMenu,
  onOpenSearch,
}: Props) {
  const progressPct = track.durationSec > 0 ? Math.min(100, (currentTime / track.durationSec) * 100) : 0;
  const eqActive = isEqModified(settings);
  const sourceBtnRef = useRef<HTMLButtonElement | null>(null);

  if (variant === 'full-pill') {
    return (
      <div className="glass-pill rounded-3xl sm:rounded-full px-3 sm:px-3.5 py-2 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 w-full max-w-[740px]">
        {/* Mobile-clean top row: mini cover + track info + seek */}
        <div className="flex items-center gap-2.5 flex-1 min-w-0 sm:order-2 sm:px-2 sm:border-l sm:border-r sm:border-white/12">
          {track.coverUrl ? (
            <img
              src={track.coverUrl}
              alt={track.title}
              className="h-8 w-8 rounded-md object-cover shrink-0 shadow"
            />
          ) : (
            <div className="h-8 w-8 rounded-md bg-white/10 flex items-center justify-center shrink-0 text-white/60">
              <Music2 className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white truncate">{track.title}</span>
              <span className="text-[10px] font-mono-num text-white/60 shrink-0">
                {formatTime(currentTime)} / {formatTime(track.durationSec)}
              </span>
            </div>
            <div className="text-[11px] text-white/60 truncate mb-1">
              {track.artist} — {track.album}
            </div>
            <div className="relative h-1.5 flex items-center">
              <div className="w-full h-1 rounded-full bg-white/18 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-150"
                  style={{ width: `${progressPct}%`, backgroundColor: accentHex }}
                />
              </div>
              <input
                type="range"
                aria-label="Seek track position"
                min={0}
                max={track.durationSec || 1}
                step={0.5}
                value={currentTime}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Transport & Utilities row (splits neatly on mobile, flanks center on desktop) */}
        <div className="flex items-center justify-between sm:contents">
          {/* Left: Source + Transport */}
          <div className="relative flex items-center gap-1 shrink-0 sm:order-1">
            {onSelectSource && onCloseSourceMenu && (
              <SourcePopover
                open={sourceMenuOpen}
                activeSource={settings.activeSource}
                accentHex={accentHex}
                anchorRef={sourceBtnRef}
                onSelectSource={onSelectSource}
                onOpenSearch={() => {
                  onCloseSourceMenu();
                  onOpenSearch();
                }}
                onClose={onCloseSourceMenu}
              />
            )}
            <button
              ref={sourceBtnRef}
              type="button"
              onClick={onToggleSourceMenu ?? onOpenSearch}
              aria-label="Select music source"
              aria-expanded={sourceMenuOpen}
              title="Select music source (Spotify, YouTube Music, Apple, SoundCloud, Local)"
              style={{
                backgroundColor: `${SOURCE_BRAND_HEX[settings.activeSource]}22`,
                borderColor: `${SOURCE_BRAND_HEX[settings.activeSource]}77`,
                boxShadow: `0 0 14px ${SOURCE_BRAND_HEX[settings.activeSource]}33`,
              }}
              className="h-8 w-8 rounded-full border flex items-center justify-center shrink-0 hover:scale-105 transition"
            >
              <PlatformIcon source={settings.activeSource} className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous track"
              title="Previous track (Left)"
              className="h-8 w-8 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition"
            >
              <SkipBack className="h-4 w-4 fill-current" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              className="h-9 w-9 rounded-full flex items-center justify-center text-white hover:bg-white/14 transition"
            >
              {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              title="Next track (Right)"
              className="h-8 w-8 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition"
            >
              <SkipForward className="h-4 w-4 fill-current" />
            </button>
            <button
              type="button"
              onClick={onToggleRepeat}
              aria-label={`Repeat mode: ${settings.repeatMode}`}
              title={`Repeat: ${settings.repeatMode}`}
              aria-pressed={settings.repeatMode !== 'off'}
              style={settings.repeatMode !== 'off' ? { color: accentHex } : undefined}
              className={`h-7 w-7 rounded-full hidden sm:flex items-center justify-center transition ${
                settings.repeatMode !== 'off' ? '' : 'text-white/45 hover:text-white/80'
              }`}
            >
              {settings.repeatMode === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
            </button>
            {onToggleSmartShuffle && (
              <button
                type="button"
                onClick={onToggleSmartShuffle}
                aria-label={smartShuffle ? 'Disable Smart Shuffle' : 'Enable Smart Shuffle'}
                title="Smart Shuffle: auto-queue songs matching your taste"
                aria-pressed={smartShuffle}
                style={smartShuffle ? { color: accentHex } : undefined}
                className={`h-7 w-7 rounded-full hidden sm:flex items-center justify-center transition ${
                  smartShuffle ? 'bg-white/14' : 'text-white/45 hover:text-white/80'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Right: Utilities + Volume */}
          <div className="flex items-center gap-0.5 shrink-0 sm:order-3">
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={track.liked ? 'Unlike track' : 'Like track'}
              title={track.liked ? 'Unlike' : 'Like'}
              aria-pressed={Boolean(track.liked)}
              className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
                track.liked ? 'text-rose-400' : 'text-white/70 hover:text-white'
              }`}
            >
              <Heart className={`h-4 w-4 ${track.liked ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onToggleLyrics}
              aria-label="Toggle synced lyrics"
              title="Synced lyrics (L)"
              aria-pressed={settings.lyricsEnabled}
              style={settings.lyricsEnabled ? { color: accentHex } : undefined}
              className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
                settings.lyricsEnabled ? 'bg-white/14' : 'text-white/70 hover:text-white'
              }`}
            >
              <MessageSquareQuote className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleEq}
              aria-label="Open 10-band EQ and Sound FX"
              title="10-Band EQ & Sound FX"
              aria-pressed={eqActive}
              style={eqActive ? { color: accentHex } : undefined}
              className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
                eqActive ? 'bg-white/14' : 'text-white/70 hover:text-white'
              }`}
            >
              <Sliders className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleClearDesk}
              aria-label="Clear desk mode"
              title="Clear Desk (D)"
              className="h-8 w-8 rounded-full flex items-center justify-center text-white/70 hover:text-white transition"
            >
              <Moon className="h-4 w-4" />
            </button>
            <div className="hidden md:flex items-center gap-1.5 pl-1">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={settings.muted ? 'Unmute' : 'Mute'}
                title={settings.muted ? 'Unmute (M)' : 'Mute (M)'}
                className="h-7 w-7 rounded-full flex items-center justify-center text-white/70 hover:text-white transition"
              >
                {settings.muted || settings.volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.02}
                value={settings.muted ? 0 : settings.volume}
                onChange={(e) => onChangeVolume(Number(e.target.value))}
                className="cadence-range w-14"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Minimal open row (Arc, Pearl, Studio), Compact Dial (Dial), or Spatial Pill (Vision)
  const isPill = variant === 'spatial-pill';
  const solidPlay = variant === 'minimal-row' || variant === 'spatial-pill';

  return (
    <div
      className={`relative flex flex-wrap items-center justify-center gap-1.5 sm:gap-2.5 max-w-full ${
        isPill ? 'glass-pill rounded-full px-3 sm:px-4 py-1.5' : 'px-1 py-1'
      }`}
    >
      {onSelectSource && onCloseSourceMenu && (
        <SourcePopover
          open={sourceMenuOpen}
          activeSource={settings.activeSource}
          accentHex={accentHex}
          anchorRef={sourceBtnRef}
          onSelectSource={onSelectSource}
          onOpenSearch={() => {
            onCloseSourceMenu();
            onOpenSearch();
          }}
          onClose={onCloseSourceMenu}
        />
      )}
      <button
        ref={sourceBtnRef}
        type="button"
        onClick={onToggleSourceMenu ?? onOpenSearch}
        aria-label="Select music source"
        aria-expanded={sourceMenuOpen}
        title="Select music source"
        style={{
          borderColor: `${SOURCE_BRAND_HEX[settings.activeSource]}66`,
          boxShadow: `0 0 12px ${SOURCE_BRAND_HEX[settings.activeSource]}2b`,
        }}
        className="h-8 w-8 rounded-full border bg-white/[0.05] flex items-center justify-center hover:scale-105 transition"
      >
        <PlatformIcon source={settings.activeSource} className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onToggleShuffle}
        aria-label="Toggle shuffle"
        title="Shuffle"
        aria-pressed={settings.shuffle}
        style={settings.shuffle ? { color: accentHex } : undefined}
        className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
          settings.shuffle ? 'bg-white/12' : 'text-white/60 hover:text-white'
        }`}
      >
        <Shuffle className="h-4 w-4" />
      </button>
      {onToggleSmartShuffle && (
        <button
          type="button"
          onClick={onToggleSmartShuffle}
          aria-label={smartShuffle ? 'Disable Smart Shuffle' : 'Enable Smart Shuffle'}
          title="Smart Shuffle: auto-queue songs matching your taste"
          aria-pressed={smartShuffle}
          style={smartShuffle ? { color: accentHex } : undefined}
          className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
            smartShuffle ? 'bg-white/12' : 'text-white/60 hover:text-white'
          }`}
        >
          <Sparkles className="h-4 w-4" />
        </button>
      )}
      <button
        type="button"
        onClick={onToggleLike}
        aria-label={track.liked ? 'Unlike track' : 'Like track'}
        title={track.liked ? 'Unlike' : 'Like'}
        className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
          track.liked ? 'text-rose-400' : 'text-white/65 hover:text-white'
        }`}
      >
        <Heart className={`h-4 w-4 ${track.liked ? 'fill-current' : ''}`} />
      </button>

      <div className="flex items-center gap-1.5 px-0.5">
        <button
          type="button"
          onClick={onPrev}
          aria-label="Previous track"
          title="Previous track (Left)"
          className="h-8 w-8 sm:h-9 sm:w-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition"
        >
          <SkipBack className="h-4 w-4 fill-current" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          style={
            solidPlay
              ? { backgroundColor: isPill ? '#ffffff' : accentHex, color: '#08090d' }
              : undefined
          }
          className={`h-10 w-10 sm:h-11 sm:w-11 flex items-center justify-center shadow-lg transition hover:scale-105 ${
            variant === 'compact-dial'
              ? 'rounded-2xl bg-white/15 border border-white/20 text-white'
              : 'rounded-full'
          }`}
        >
          {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
        </button>
        <button
          type="button"
          onClick={onNext}
          aria-label="Next track"
          title="Next track (Right)"
          className="h-8 w-8 sm:h-9 sm:w-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition"
        >
          <SkipForward className="h-4 w-4 fill-current" />
        </button>
      </div>

      <button
        type="button"
        onClick={onToggleRepeat}
        aria-label={`Repeat mode: ${settings.repeatMode}`}
        title={`Repeat: ${settings.repeatMode}`}
        aria-pressed={settings.repeatMode !== 'off'}
        style={settings.repeatMode !== 'off' ? { color: accentHex } : undefined}
        className="h-8 w-8 rounded-full hidden sm:flex items-center justify-center text-white/60 hover:text-white transition"
      >
        {settings.repeatMode === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
      </button>
      <button
        type="button"
        onClick={onToggleLyrics}
        aria-label="Toggle synced lyrics"
        title="Synced lyrics (L)"
        aria-pressed={settings.lyricsEnabled}
        style={settings.lyricsEnabled ? { color: accentHex } : undefined}
        className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
          settings.lyricsEnabled ? 'bg-white/14' : 'text-white/70 hover:text-white'
        }`}
      >
        <MessageSquareQuote className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onToggleEq}
        aria-label="Open 10-band EQ and Sound FX"
        title="10-Band EQ & Sound FX"
        aria-pressed={eqActive}
        style={eqActive ? { color: accentHex } : undefined}
        className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
          eqActive ? 'bg-white/14' : 'text-white/70 hover:text-white'
        }`}
      >
        <Sliders className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onToggleClearDesk}
        aria-label="Clear desk mode"
        title="Clear Desk (D)"
        className="h-8 w-8 rounded-full flex items-center justify-center text-white/70 hover:text-white transition"
      >
        <Moon className="h-4 w-4" />
      </button>
      <div className="hidden md:flex items-center gap-1.5 pl-0.5">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={settings.muted ? 'Unmute' : 'Mute'}
          title={settings.muted ? 'Unmute (M)' : 'Mute (M)'}
          className="h-7 w-7 rounded-full flex items-center justify-center text-white/70 hover:text-white transition"
        >
          {settings.muted || settings.volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
        <input
          type="range"
          aria-label="Volume"
          min={0}
          max={1}
          step={0.02}
          value={settings.muted ? 0 : settings.volume}
          onChange={(e) => onChangeVolume(Number(e.target.value))}
          className="cadence-range w-14"
        />
      </div>
    </div>
  );
}

/** Deduplicated action cluster: 3x3 Quick Grid, Queue drawer, Search, Settings */
export function QuickActionCluster({
  queueCount,
  nextTrackTitle,
  onOpenGrid,
  onOpenQueue,
  onOpenSearch,
  onOpenSettings,
}: {
  queueCount?: number;
  nextTrackTitle?: string;
  onOpenGrid: () => void;
  onOpenQueue: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}) {
  const hasQueue = typeof queueCount === 'number' && queueCount > 0;
  const queueTitle = nextTrackTitle
    ? `Queue (${queueCount ?? 0}) · Up next: ${nextTrackTitle}`
    : hasQueue
      ? `Open queue (${queueCount} ${queueCount === 1 ? 'song' : 'songs'})`
      : 'Continue Playing queue';

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onOpenGrid}
        aria-label="Open 3x3 visual quick picker"
        title="3×3 Quick Picker (G)"
        className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/85 hover:text-white"
      >
        <LayoutGrid className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onOpenQueue}
        aria-label={hasQueue ? `Open queue (${queueCount} tracks)` : 'Open queue'}
        title={queueTitle}
        className={`glass-btn h-8 rounded-full flex items-center justify-center text-white/85 hover:text-white transition ${
          hasQueue ? 'px-2.5 gap-1.5' : 'w-8'
        }`}
      >
        <ListMusic className="h-3.5 w-3.5 shrink-0" />
        {hasQueue && (
          <span className="text-[11px] font-mono-num font-semibold leading-none text-white/90">
            {queueCount}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search tracks and add folders"
        title="Search & Local Folders (/)"
        className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/85 hover:text-white"
      >
        <Search className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label="Open player settings"
        title="Settings"
        className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/85 hover:text-white"
      >
        <Settings className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
