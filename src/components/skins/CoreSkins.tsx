import { ChevronLeft, ChevronRight, Music2 } from 'lucide-react';
import { LyricLine, LyricStyle, MusicSource, PlayerSettings, SKIN_META, Track } from '../../types';
import { getStrings } from '../../utils/i18n';
import { formatTime } from '../../utils/lrc';
import { ControlsBar, QuickActionCluster } from '../ControlsBar';
import { DesktopClock } from '../DesktopClock';
import { QueueSidebar } from '../QueueSidebar';

export interface SkinProps {
  tracks: Track[];
  activeTrack: Track;
  activeIndex: number;
  isPlaying: boolean;
  currentTime: number;
  settings: PlayerSettings;
  accentHex: string;
  clockColorHex: string;
  activeLyricText: string | null;
  inlineLyricsActive: boolean;
  settingsOpen?: boolean;
  sourceMenuOpen: boolean;
  onToggleSourceMenu: () => void;
  onSelectSource: (source: MusicSource) => void;
  onCloseSourceMenu: () => void;
  onOpenGrid: () => void;
  onSelectTrack: (id: string) => void;
  onSelectSkinIndex: (idx: number) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleLike: () => void;
  onToggleRepeat: () => void;
  onToggleShuffle: () => void;
  onToggleLyrics: () => void;
  onToggleEq: () => void;
  onToggleClearDesk: () => void;
  onChangeVolume: (v: number) => void;
  onToggleMute: () => void;
  onOpenQueue: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onShuffleQueue: () => void;
  onClearQueue?: () => void;
  smartShuffle?: boolean;
  smartLoading?: boolean;
  onToggleSmartShuffle?: () => void;
  onRefreshSmartQueue?: () => void;
  onRemoveTrack?: (id: string) => void;
  lyricOffsetMs?: number;
  lyricsColorHex?: string;
  onChangeLyricsStyle?: (style: LyricStyle) => void;
  onNudgeLyricOffset?: (deltaMs: number) => void;
  onResetLyricOffset?: () => void;
  onLoadedExternalLyrics?: (trackId: string, lines: LyricLine[]) => void;
  onExpandFullscreenLyrics?: () => void;
}

export function CoverArt({
  track,
  alt,
  className = 'h-full w-full object-cover',
  iconClassName = 'h-7 w-7',
}: {
  track: Track;
  alt: string;
  className?: string;
  iconClassName?: string;
}) {
  if (track.coverUrl) {
    return <img src={track.coverUrl} alt={alt} className={className} />;
  }
  return (
    <div
      aria-label={alt}
      style={{
        background: `linear-gradient(135deg, ${track.accentHex}38, ${track.secondaryHex}24 55%, rgba(12,15,24,0.92))`,
      }}
      className={`${className} flex items-center justify-center text-white/45`}
    >
      <Music2 className={iconClassName} />
    </div>
  );
}

export function SkinDots({
  activeSkin,
  accentHex,
  onSelectSkinIndex,
}: {
  activeSkin: string;
  accentHex: string;
  onSelectSkinIndex: (i: number) => void;
}) {
  return (
    <div className="flex items-center gap-1.5" role="tablist" aria-label="Switch player layout">
      {SKIN_META.map((s, idx) => {
        const active = s.id === activeSkin;
        return (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={`Switch to ${s.name} player`}
            title={`${s.name} — ${s.subtitle}`}
            onClick={() => onSelectSkinIndex(idx)}
            style={active ? { backgroundColor: accentHex } : undefined}
            className={`h-1.5 rounded-full transition-all duration-300 ${
              active ? 'w-5' : 'w-1.5 bg-white/35 hover:bg-white/65'
            }`}
          />
        );
      })}
    </div>
  );
}

export function SkinClock({
  settings,
  clockColorHex,
  align = 'center',
  compact = false,
}: {
  settings: PlayerSettings;
  clockColorHex: string;
  align?: 'center' | 'right' | 'left';
  compact?: boolean;
}) {
  const ui = getStrings(settings.language);
  return (
    <DesktopClock
      enabled={settings.clockEnabled}
      use24h={settings.clock24h}
      showDate={settings.clockShowDate}
      showSeconds={settings.clockShowSeconds}
      fontStyle={settings.clockFont}
      sizePx={settings.clockSize}
      opacity={settings.clockOpacity}
      glassPill={settings.clockGlassPill}
      positionOverride={settings.clockPosition}
      colorHex={clockColorHex}
      locale={ui.locale}
      align={align}
      compact={compact}
    />
  );
}

/** Shared compact bottom transport dock shown when inline lyrics replace a skin's custom chrome */
export function LyricsBottomDock(props: SkinProps) {
  const { tracks, activeTrack, activeIndex, currentTime, settings, accentHex } = props;
  return (
    <div className="flex flex-col items-center gap-2 shrink-0 relative z-20">
      <div className="w-full max-w-[740px] flex items-center justify-between px-2">
        <SkinDots
          activeSkin={settings.skin}
          accentHex={accentHex}
          onSelectSkinIndex={props.onSelectSkinIndex}
        />
        <QuickActionCluster
          queueCount={tracks.length}
          nextTrackTitle={tracks.length > 1 ? tracks[(activeIndex + 1) % tracks.length]?.title : undefined}
          onOpenGrid={props.onOpenGrid}
          onOpenQueue={props.onOpenQueue}
          onOpenSearch={props.onOpenSearch}
          onOpenSettings={props.onOpenSettings}
        />
      </div>
      <ControlsBar
        track={activeTrack}
        isPlaying={props.isPlaying}
        currentTime={currentTime}
        settings={settings}
        accentHex={accentHex}
        variant="full-pill"
        onTogglePlay={props.onTogglePlay}
        onPrev={props.onPrev}
        onNext={props.onNext}
        onSeek={props.onSeek}
        onToggleLike={props.onToggleLike}
        onToggleRepeat={props.onToggleRepeat}
        onToggleShuffle={props.onToggleShuffle}
        smartShuffle={props.smartShuffle}
        onToggleSmartShuffle={props.onToggleSmartShuffle}
        onToggleLyrics={props.onToggleLyrics}
        onToggleEq={props.onToggleEq}
        onToggleClearDesk={props.onToggleClearDesk}
        onChangeVolume={props.onChangeVolume}
        onToggleMute={props.onToggleMute}
        sourceMenuOpen={props.sourceMenuOpen}
        onToggleSourceMenu={props.onToggleSourceMenu}
        onSelectSource={props.onSelectSource}
        onCloseSourceMenu={props.onCloseSourceMenu}
        onOpenSearch={props.onOpenSearch}
        onOpenSettings={props.onOpenSettings}
      />
    </div>
  );
}

export function getVisibleOffsets(len: number, maxRadius: number): number[] {
  if (len <= 1 || maxRadius <= 0) return [0];
  if (len === 2) return [0, 1];
  if (len === 3) return [-1, 0, 1];
  if (len === 4) {
    return maxRadius >= 2 ? [-1, 0, 1, 2] : [-1, 0, 1];
  }
  const radius = Math.min(maxRadius, Math.floor((len - 1) / 2));
  const out: number[] = [];
  for (let i = -radius; i <= radius; i++) {
    out.push(i);
  }
  return out;
}

/** S01 — Albums: 3D Cover Flow stack + left floating glass queue + bottom glass pill */
export function AlbumsSkin(props: SkinProps) {
  const { tracks, activeTrack, activeIndex, settings, accentHex, clockColorHex } = props;
  const visibleOffsets = getVisibleOffsets(tracks.length, 2);

  const getTrackAt = (offset: number) => {
    if (tracks.length === 0) return activeTrack;
    const idx = ((activeIndex + offset) % tracks.length + tracks.length) % tracks.length;
    return tracks[idx];
  };

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-9 pt-14 sm:pt-12 pb-5">
      <div className="w-full">
        <SkinClock settings={settings} clockColorHex={clockColorHex} compact={props.inlineLyricsActive} />
      </div>

      {/* Middle stage: Left floating queue + Center 3D Cover Flow */}
      <div className="relative flex-1 flex items-center justify-center my-1 min-h-0">
        {!props.settingsOpen && (
          <div
            aria-hidden={props.inlineLyricsActive || undefined}
            className={`hidden 2xl:block absolute left-0 top-1/2 -translate-y-1/2 z-20 transition-all duration-300 ${
              props.inlineLyricsActive ? 'opacity-0 pointer-events-none select-none' : 'opacity-100'
            }`}
          >
            <QueueSidebar
              tracks={tracks}
              activeId={activeTrack.id}
              isPlaying={props.isPlaying}
              accentHex={accentHex}
              variant="floating-glass"
              source={settings.activeSource}
              language={settings.language}
              smartShuffle={props.smartShuffle}
              smartLoading={props.smartLoading}
              onSelectTrack={props.onSelectTrack}
              onShuffleQueue={props.onShuffleQueue}
              onClearQueue={props.onClearQueue}
              onOpenImport={props.onOpenSearch}
              onToggleSmartShuffle={props.onToggleSmartShuffle}
              onRefreshSmartQueue={props.onRefreshSmartQueue}
              onRemoveTrack={props.onRemoveTrack}
              onExpandQueue={props.onOpenQueue}
            />
          </div>
        )}

        <div
          aria-hidden={props.inlineLyricsActive || undefined}
          className={`relative flex items-center justify-center w-full max-w-[780px] h-[250px] sm:h-[315px] overflow-visible transition-all duration-300 ${
            props.inlineLyricsActive ? 'opacity-0 scale-95 pointer-events-none select-none' : 'opacity-100 scale-100'
          }`}
          style={{ perspective: '1200px' }}
        >
          {/* Ambient Liquid Glass floor underglow beneath center cover */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-5 h-12 w-64 sm:w-80 rounded-full blur-2xl opacity-55 transition-colors duration-700"
            style={{ background: `radial-gradient(ellipse at center, ${accentHex}75 0%, transparent 72%)` }}
          />
          {visibleOffsets.map((offset) => {
            const t = getTrackAt(offset);
            const abs = Math.abs(offset);
            const isCenter = offset === 0;
            const translateX = offset * 134;
            const translateZ = isCenter ? 70 : -abs * 75;
            const rotateY = offset * -24;
            const scale = isCenter ? 1.03 : abs === 1 ? 0.85 : 0.7;
            const opacity = isCenter ? 1 : abs === 1 ? 0.86 : 0.6;

            return (
              <button
                key={`${offset}-${t.id}`}
                type="button"
                onClick={() => (isCenter ? props.onTogglePlay() : props.onSelectTrack(t.id))}
                aria-label={isCenter ? `${t.title} by ${t.artist} (toggle play)` : `Select ${t.title} by ${t.artist}`}
                style={{
                  transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                  zIndex: 10 - abs,
                  opacity,
                  borderColor: isCenter ? `${accentHex}88` : 'rgba(255,255,255,0.16)',
                  boxShadow: isCenter
                    ? `0 24px 60px rgba(0,0,0,0.65), 0 0 32px ${accentHex}38`
                    : '0 16px 36px rgba(0,0,0,0.52)',
                }}
                className={`absolute w-[184px] sm:w-[224px] rounded-[22px] overflow-hidden border bg-[#10131c]/85 backdrop-blur-xl transition-all duration-500 ease-out text-left group ${
                  abs === 2 ? 'hidden sm:block' : ''
                }`}
              >
                <div className="relative aspect-square w-full overflow-hidden">
                  <CoverArt
                    track={t}
                    alt={`${t.title} cover`}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                </div>
                <div className="px-3.5 py-2.5 text-center bg-black/50 backdrop-blur-md">
                  <div className="text-xs sm:text-sm font-semibold text-white truncate">{t.title}</div>
                  <div className="text-[11px] text-white/65 truncate">{t.artist}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom control stack */}
      <div className="flex flex-col items-center gap-2.5">
        <div className="w-full max-w-[740px] flex items-center justify-between px-2">
          <SkinDots
            activeSkin={settings.skin}
            accentHex={accentHex}
            onSelectSkinIndex={props.onSelectSkinIndex}
          />
          <QuickActionCluster
            queueCount={tracks.length}
            nextTrackTitle={tracks.length > 1 ? tracks[(activeIndex + 1) % tracks.length]?.title : undefined}
            onOpenGrid={props.onOpenGrid}
            onOpenQueue={props.onOpenQueue}
            onOpenSearch={props.onOpenSearch}
            onOpenSettings={props.onOpenSettings}
          />
        </div>
        <ControlsBar
          track={activeTrack}
          isPlaying={props.isPlaying}
          currentTime={props.currentTime}
          settings={settings}
          accentHex={accentHex}
          variant="full-pill"
          onTogglePlay={props.onTogglePlay}
          onPrev={props.onPrev}
          onNext={props.onNext}
          onSeek={props.onSeek}
          onToggleLike={props.onToggleLike}
          onToggleRepeat={props.onToggleRepeat}
          onToggleShuffle={props.onToggleShuffle}
          smartShuffle={props.smartShuffle}
          onToggleSmartShuffle={props.onToggleSmartShuffle}
          onToggleLyrics={props.onToggleLyrics}
          onToggleEq={props.onToggleEq}
          onToggleClearDesk={props.onToggleClearDesk}
          onChangeVolume={props.onChangeVolume}
          onToggleMute={props.onToggleMute}
          sourceMenuOpen={props.sourceMenuOpen}
          onToggleSourceMenu={props.onToggleSourceMenu}
          onSelectSource={props.onSelectSource}
          onCloseSourceMenu={props.onCloseSourceMenu}
          onOpenSearch={props.onOpenSearch}
          onOpenSettings={props.onOpenSettings}
        />
      </div>
    </div>
  );
}

/** S02 — Arc: Fanned 5-card strip + curved horizon progress arc + solid accent Pause button */
export function ArcSkin(props: SkinProps) {
  const { tracks, activeTrack, activeIndex, currentTime, settings, accentHex, clockColorHex } = props;
  const pct = activeTrack.durationSec > 0 ? Math.min(1, currentTime / activeTrack.durationSec) : 0;
  const offsets = getVisibleOffsets(tracks.length, 2);

  const getTrackAt = (offset: number) =>
    tracks[((activeIndex + offset) % tracks.length + tracks.length) % tracks.length] ?? activeTrack;

  const arcLen = 530;

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-9 pt-14 sm:pt-12 pb-5">
      <div className="w-full">
        <SkinClock settings={settings} clockColorHex={clockColorHex} compact={props.inlineLyricsActive} />
      </div>

      <div className="relative flex-1 flex flex-col items-center justify-end pb-2 min-h-0">
        {!props.settingsOpen && (
          <div
            aria-hidden={props.inlineLyricsActive || undefined}
            className={`hidden 2xl:block absolute left-0 top-1/2 -translate-y-1/2 z-20 transition-all duration-300 ${
              props.inlineLyricsActive ? 'opacity-0 pointer-events-none select-none' : 'opacity-100'
            }`}
          >
            <QueueSidebar
              tracks={tracks}
              activeId={activeTrack.id}
              isPlaying={props.isPlaying}
              accentHex={accentHex}
              variant="floating-glass"
              source={settings.activeSource}
              language={settings.language}
              smartShuffle={props.smartShuffle}
              smartLoading={props.smartLoading}
              onSelectTrack={props.onSelectTrack}
              onShuffleQueue={props.onShuffleQueue}
              onClearQueue={props.onClearQueue}
              onOpenImport={props.onOpenSearch}
              onToggleSmartShuffle={props.onToggleSmartShuffle}
              onRefreshSmartQueue={props.onRefreshSmartQueue}
              onRemoveTrack={props.onRemoveTrack}
              onExpandQueue={props.onOpenQueue}
            />
          </div>
        )}

        <div
          aria-hidden={props.inlineLyricsActive || undefined}
          className={`flex flex-col items-center w-full transition-all duration-300 ${
            props.inlineLyricsActive ? 'opacity-0 scale-95 pointer-events-none select-none' : 'opacity-100 scale-100'
          }`}
        >
          <div
            className="relative flex items-end justify-center gap-2.5 sm:gap-4 mb-2"
            style={{ perspective: '1000px' }}
          >
            {offsets.map((offset) => {
              const t = getTrackAt(offset);
              const abs = Math.abs(offset);
              const isCenter = offset === 0;
              return (
                <button
                  key={`${offset}-${t.id}`}
                  type="button"
                  onClick={() => (isCenter ? props.onTogglePlay() : props.onSelectTrack(t.id))}
                  title={`${t.title} — ${t.artist}`}
                  style={{
                    transform: `translateY(${abs * 14}px) rotateY(${offset * -16}deg) scale(${isCenter ? 1.05 : 0.86 - abs * 0.05})`,
                    borderColor: isCenter ? `${accentHex}99` : 'rgba(255,255,255,0.14)',
                  }}
                  className={`rounded-2xl overflow-hidden border shadow-2xl transition-all duration-400 shrink-0 ${
                    isCenter
                      ? 'w-36 h-36 sm:w-44 sm:h-44 z-10'
                      : abs === 1
                        ? 'w-20 h-20 sm:w-30 sm:h-30 opacity-78 hover:opacity-100'
                        : 'hidden sm:block w-24 h-24 opacity-65 hover:opacity-100'
                  }`}
                >
                  <CoverArt track={t} alt={t.title} />
                </button>
              );
            })}
          </div>

          <div className="relative w-full max-w-[580px] h-14">
            <svg viewBox="0 0 560 64" className="w-full h-full overflow-visible">
              <path d="M 24 44 Q 280 4 536 44" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="4" strokeLinecap="round" />
              <path
                d="M 24 44 Q 280 4 536 44"
                fill="none"
                stroke={accentHex}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={arcLen}
                strokeDashoffset={arcLen * (1 - pct)}
                style={{ filter: `drop-shadow(0 0 10px ${accentHex})` }}
              />
            </svg>
            <input
              type="range"
              aria-label="Seek curved progress"
              min={0}
              max={activeTrack.durationSec || 1}
              step={0.5}
              value={currentTime}
              onChange={(e) => props.onSeek(Number(e.target.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            <span className="absolute left-3 bottom-0 text-[11px] font-mono-num text-white/70">{formatTime(currentTime)}</span>
            <span className="absolute right-3 bottom-0 text-[11px] font-mono-num text-white/70">{formatTime(activeTrack.durationSec)}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2 shrink-0 relative z-20">
        <div className="w-full max-w-[580px] flex items-center justify-between gap-2 px-2">
          <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
          {!props.inlineLyricsActive && (
            <div className="text-center min-w-0 px-1">
              <div className="text-sm sm:text-lg font-bold text-white leading-tight truncate">{activeTrack.title}</div>
              <div className="text-xs text-white/65 truncate">{activeTrack.artist} · {activeTrack.album}</div>
            </div>
          )}
          <QuickActionCluster
            queueCount={tracks.length}
            nextTrackTitle={tracks.length > 1 ? tracks[(activeIndex + 1) % tracks.length]?.title : undefined}
            onOpenGrid={props.onOpenGrid}
            onOpenQueue={props.onOpenQueue}
            onOpenSearch={props.onOpenSearch}
            onOpenSettings={props.onOpenSettings}
          />
        </div>
        <ControlsBar
          track={activeTrack}
          isPlaying={props.isPlaying}
          currentTime={currentTime}
          settings={settings}
          accentHex={accentHex}
          variant="minimal-row"
          onTogglePlay={props.onTogglePlay}
          onPrev={props.onPrev}
          onNext={props.onNext}
          onSeek={props.onSeek}
          onToggleLike={props.onToggleLike}
          onToggleRepeat={props.onToggleRepeat}
          onToggleShuffle={props.onToggleShuffle}
          smartShuffle={props.smartShuffle}
          onToggleSmartShuffle={props.onToggleSmartShuffle}
          onToggleLyrics={props.onToggleLyrics}
          onToggleEq={props.onToggleEq}
          onToggleClearDesk={props.onToggleClearDesk}
          onChangeVolume={props.onChangeVolume}
          onToggleMute={props.onToggleMute}
          sourceMenuOpen={props.sourceMenuOpen}
          onToggleSourceMenu={props.onToggleSourceMenu}
          onSelectSource={props.onSelectSource}
          onCloseSourceMenu={props.onCloseSourceMenu}
          onOpenSearch={props.onOpenSearch}
          onOpenSettings={props.onOpenSettings}
        />
      </div>
    </div>
  );
}

/** S03 — Pearl: Flat 7-cover horizontal gallery, title above center art, clean linear scrub */
export function PearlSkin(props: SkinProps) {
  const { tracks, activeTrack, activeIndex, currentTime, settings, accentHex, clockColorHex } = props;
  const pct = activeTrack.durationSec > 0 ? Math.min(100, (currentTime / activeTrack.durationSec) * 100) : 0;
  const offsets = getVisibleOffsets(tracks.length, 3);

  const getTrackAt = (offset: number) =>
    tracks[((activeIndex + offset) % tracks.length + tracks.length) % tracks.length] ?? activeTrack;

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-9 pt-14 sm:pt-12 pb-5">
      <div className="flex flex-col items-center gap-1.5 w-full">
        <SkinClock settings={settings} clockColorHex={clockColorHex} compact />
        <div
          aria-hidden={props.inlineLyricsActive || undefined}
          className={`text-center transition-all duration-300 ${
            props.inlineLyricsActive ? 'opacity-0 pointer-events-none select-none' : 'opacity-100'
          }`}
        >
          <h1 className="text-lg sm:text-xl font-semibold text-white tracking-tight">{activeTrack.title}</h1>
          <p className="text-xs sm:text-sm text-white/65">{activeTrack.artist}</p>
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center min-h-0">
        {!props.settingsOpen && (
          <div
            aria-hidden={props.inlineLyricsActive || undefined}
            className={`hidden 2xl:block absolute left-0 top-1/2 -translate-y-1/2 z-20 transition-all duration-300 ${
              props.inlineLyricsActive ? 'opacity-0 pointer-events-none select-none' : 'opacity-100'
            }`}
          >
            <QueueSidebar
              tracks={tracks}
              activeId={activeTrack.id}
              isPlaying={props.isPlaying}
              accentHex={accentHex}
              variant="floating-glass"
              source={settings.activeSource}
              language={settings.language}
              smartShuffle={props.smartShuffle}
              smartLoading={props.smartLoading}
              onSelectTrack={props.onSelectTrack}
              onShuffleQueue={props.onShuffleQueue}
              onClearQueue={props.onClearQueue}
              onOpenImport={props.onOpenSearch}
              onToggleSmartShuffle={props.onToggleSmartShuffle}
              onRefreshSmartQueue={props.onRefreshSmartQueue}
              onRemoveTrack={props.onRemoveTrack}
              onExpandQueue={props.onOpenQueue}
            />
          </div>
        )}

        <div
          aria-hidden={props.inlineLyricsActive || undefined}
          className={`flex items-center justify-center gap-2.5 sm:gap-3.5 max-w-full overflow-hidden px-2 transition-all duration-300 ${
            props.inlineLyricsActive ? 'opacity-0 scale-95 pointer-events-none select-none' : 'opacity-100 scale-100'
          }`}
        >
          {offsets.map((offset) => {
            const t = getTrackAt(offset);
            const abs = Math.abs(offset);
            const isCenter = offset === 0;
            const sizeClass = isCenter
              ? 'w-44 h-44 sm:w-52 sm:h-52'
              : abs === 1
                ? 'w-20 h-20 sm:w-32 sm:h-32'
                : abs === 2
                  ? 'hidden sm:block w-24 h-24'
                  : 'hidden md:block w-20 h-20';
            return (
              <button
                key={`${offset}-${t.id}`}
                type="button"
                title={`${t.title} — ${t.artist}`}
                onClick={() => (isCenter ? props.onTogglePlay() : props.onSelectTrack(t.id))}
                style={{ borderColor: isCenter ? accentHex : 'rgba(255,255,255,0.12)' }}
                className={`${sizeClass} rounded-2xl overflow-hidden border transition-all duration-300 shrink-0 ${
                  isCenter ? 'shadow-2xl scale-100' : 'opacity-72 hover:opacity-100'
                }`}
              >
                <CoverArt track={t} alt={t.title} />
              </button>
            );
          })}
        </div>
      </div>

      <div className={`flex flex-col items-center w-full max-w-[580px] mx-auto shrink-0 relative z-20 ${props.inlineLyricsActive ? 'gap-1.5' : 'gap-2.5'}`}>
        <div className="w-full flex items-center justify-between">
          <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
          <QuickActionCluster
            queueCount={tracks.length}
            nextTrackTitle={tracks.length > 1 ? tracks[(activeIndex + 1) % tracks.length]?.title : undefined}
            onOpenGrid={props.onOpenGrid}
            onOpenQueue={props.onOpenQueue}
            onOpenSearch={props.onOpenSearch}
            onOpenSettings={props.onOpenSettings}
          />
        </div>
        <div className="w-full flex items-center gap-3">
          <span className="text-[11px] font-mono-num text-white/65 w-10 text-right">{formatTime(currentTime)}</span>
          <div className="relative flex-1 h-2 flex items-center">
            <div className="w-full h-1 rounded-full bg-white/18 overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: accentHex }} />
            </div>
            <input
              type="range"
              aria-label="Seek track"
              min={0}
              max={activeTrack.durationSec || 1}
              step={0.5}
              value={currentTime}
              onChange={(e) => props.onSeek(Number(e.target.value))}
              className="absolute inset-0 w-full opacity-0 cursor-pointer"
            />
          </div>
          <span className="text-[11px] font-mono-num text-white/65 w-10">{formatTime(activeTrack.durationSec)}</span>
        </div>
        <ControlsBar
          track={activeTrack}
          isPlaying={props.isPlaying}
          currentTime={currentTime}
          settings={settings}
          accentHex={accentHex}
          variant="minimal-row"
          onTogglePlay={props.onTogglePlay}
          onPrev={props.onPrev}
          onNext={props.onNext}
          onSeek={props.onSeek}
          onToggleLike={props.onToggleLike}
          onToggleRepeat={props.onToggleRepeat}
          onToggleShuffle={props.onToggleShuffle}
          smartShuffle={props.smartShuffle}
          onToggleSmartShuffle={props.onToggleSmartShuffle}
          onToggleLyrics={props.onToggleLyrics}
          onToggleEq={props.onToggleEq}
          onToggleClearDesk={props.onToggleClearDesk}
          onChangeVolume={props.onChangeVolume}
          onToggleMute={props.onToggleMute}
          sourceMenuOpen={props.sourceMenuOpen}
          onToggleSourceMenu={props.onToggleSourceMenu}
          onSelectSource={props.onSelectSource}
          onCloseSourceMenu={props.onCloseSourceMenu}
          onOpenSearch={props.onOpenSearch}
          onOpenSettings={props.onOpenSettings}
        />
      </div>
    </div>
  );
}

/** S04 — Dial: Centered circular vinyl dial with progress ring + interactive seek + right radial orbit */
export function DialSkin(props: SkinProps) {
  const { tracks, activeTrack, activeIndex, currentTime, settings, accentHex, clockColorHex } = props;
  const pct = activeTrack.durationSec > 0 ? Math.min(1, currentTime / activeTrack.durationSec) : 0;
  const r = 128;
  const circumference = 2 * Math.PI * r;
  const orbitTracks = tracks.slice(0, 6);

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-9 pt-14 sm:pt-12 pb-5">
      <div className="w-full">
        <SkinClock settings={settings} clockColorHex={clockColorHex} compact />
      </div>

      <div className="relative flex-1 flex items-center justify-center min-h-0">
        {!props.settingsOpen && (
          <div
            aria-hidden={props.inlineLyricsActive || undefined}
            className={`hidden 2xl:block absolute left-0 top-1/2 -translate-y-1/2 z-20 transition-all duration-300 ${
              props.inlineLyricsActive ? 'opacity-0 pointer-events-none select-none' : 'opacity-100'
            }`}
          >
            <QueueSidebar
              tracks={tracks}
              activeId={activeTrack.id}
              isPlaying={props.isPlaying}
              accentHex={accentHex}
              variant="floating-glass"
              source={settings.activeSource}
              language={settings.language}
              smartShuffle={props.smartShuffle}
              smartLoading={props.smartLoading}
              onSelectTrack={props.onSelectTrack}
              onShuffleQueue={props.onShuffleQueue}
              onClearQueue={props.onClearQueue}
              onOpenImport={props.onOpenSearch}
              onToggleSmartShuffle={props.onToggleSmartShuffle}
              onRefreshSmartQueue={props.onRefreshSmartQueue}
              onRemoveTrack={props.onRemoveTrack}
              onExpandQueue={props.onOpenQueue}
            />
          </div>
        )}

        <div
          aria-hidden={props.inlineLyricsActive || undefined}
          className={`relative flex items-center justify-center transition-all duration-300 ${
            props.inlineLyricsActive ? 'opacity-0 scale-95 pointer-events-none select-none' : 'opacity-100 scale-100'
          }`}
        >
          <div className="flex flex-col items-center gap-3">
            <div className="relative w-[250px] h-[250px] sm:w-[292px] sm:h-[292px] flex items-center justify-center">
              <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 280 280">
                <circle cx="140" cy="140" r={r} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="4.5" />
                <circle
                  cx="140"
                  cy="140"
                  r={r}
                  fill="none"
                  stroke={accentHex}
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={circumference * (1 - pct)}
                  style={{ filter: `drop-shadow(0 0 12px ${accentHex})` }}
                />
              </svg>

              <button
                type="button"
                onClick={props.onTogglePlay}
                aria-label={props.isPlaying ? 'Pause dial playback' : 'Play dial playback'}
                className="relative w-[214px] h-[214px] sm:w-[250px] sm:h-[250px] rounded-full overflow-hidden shadow-2xl border border-white/22 group"
              >
                <CoverArt
                  track={activeTrack}
                  alt={activeTrack.title}
                  iconClassName="h-10 w-10"
                  className={`h-full w-full object-cover transition-transform duration-700 ${
                    props.isPlaying ? 'scale-105' : 'scale-100'
                  }`}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/25 to-transparent" />
                <div className="absolute inset-x-8 bottom-8 text-center">
                  <div className="text-sm font-bold text-white truncate">{activeTrack.title}</div>
                  <div className="text-xs text-white/75 truncate">{activeTrack.artist}</div>
                  <div className="mt-1 text-[11px] font-mono-num" style={{ color: accentHex }}>
                    {formatTime(currentTime)} / {formatTime(activeTrack.durationSec)}
                  </div>
                </div>
              </button>
            </div>

            {/* Interactive Dial seek scrubber */}
            <div className="w-[230px] sm:w-[270px] flex items-center gap-2">
              <div className="relative flex-1 h-2 flex items-center">
                <div className="w-full h-1 rounded-full bg-white/18 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${pct * 100}%`, backgroundColor: accentHex }} />
                </div>
                <input
                  type="range"
                  aria-label="Seek dial track position"
                  min={0}
                  max={activeTrack.durationSec || 1}
                  step={0.5}
                  value={currentTime}
                  onChange={(e) => props.onSeek(Number(e.target.value))}
                  className="absolute inset-0 w-full opacity-0 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Radial orbit of album thumbnails to the right (desktop/tablet) */}
          <div className="hidden md:flex flex-col gap-2 ml-5">
            {orbitTracks.map((t, idx) => {
              const angleOffset = (idx - (orbitTracks.length - 1) / 2) * 14;
              const xPush = Math.abs(idx - (orbitTracks.length - 1) / 2) * -10;
              const isActive = t.id === activeTrack.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => props.onSelectTrack(t.id)}
                  style={{
                    transform: `translateX(${xPush}px) rotate(${angleOffset * 0.22}deg)`,
                    borderColor: isActive ? accentHex : 'rgba(255,255,255,0.14)',
                  }}
                  className={`flex items-center gap-2.5 rounded-xl border px-2 py-1.5 backdrop-blur-md transition-all hover:translate-x-2 ${
                    isActive ? 'bg-white/16 shadow-lg' : 'bg-black/40 hover:bg-white/10'
                  }`}
                >
                  <CoverArt track={t} alt={t.title} className="w-8 h-8 rounded-lg object-cover shrink-0" iconClassName="h-4 w-4" />
                  <div className="text-left pr-2 max-w-[125px]">
                    <div className="text-xs font-semibold text-white truncate">{t.album}</div>
                    <div className="text-[10px] text-white/60 truncate">{t.artist}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2.5">
        <div className="w-full max-w-[620px] flex items-center justify-between px-2">
          <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
          <QuickActionCluster
            queueCount={tracks.length}
            nextTrackTitle={tracks.length > 1 ? tracks[(activeIndex + 1) % tracks.length]?.title : undefined}
            onOpenGrid={props.onOpenGrid}
            onOpenQueue={props.onOpenQueue}
            onOpenSearch={props.onOpenSearch}
            onOpenSettings={props.onOpenSettings}
          />
        </div>
        <ControlsBar
          track={activeTrack}
          isPlaying={props.isPlaying}
          currentTime={currentTime}
          settings={settings}
          accentHex={accentHex}
          variant="compact-dial"
          onTogglePlay={props.onTogglePlay}
          onPrev={props.onPrev}
          onNext={props.onNext}
          onSeek={props.onSeek}
          onToggleLike={props.onToggleLike}
          onToggleRepeat={props.onToggleRepeat}
          onToggleShuffle={props.onToggleShuffle}
          smartShuffle={props.smartShuffle}
          onToggleSmartShuffle={props.onToggleSmartShuffle}
          onToggleLyrics={props.onToggleLyrics}
          onToggleEq={props.onToggleEq}
          onToggleClearDesk={props.onToggleClearDesk}
          onChangeVolume={props.onChangeVolume}
          onToggleMute={props.onToggleMute}
          sourceMenuOpen={props.sourceMenuOpen}
          onToggleSourceMenu={props.onToggleSourceMenu}
          onSelectSource={props.onSelectSource}
          onCloseSourceMenu={props.onCloseSourceMenu}
          onOpenSearch={props.onOpenSearch}
          onOpenSettings={props.onOpenSettings}
        />
      </div>
    </div>
  );
}

/** S05 — Studio: Left-of-center 5-cover flat strip + solid dark opaque right numbered queue panel */
export function StudioSkin(props: SkinProps) {
  const { tracks, activeTrack, activeIndex, currentTime, settings, accentHex, clockColorHex } = props;
  const pct = activeTrack.durationSec > 0 ? Math.min(100, (currentTime / activeTrack.durationSec) * 100) : 0;
  const offsets = getVisibleOffsets(tracks.length, 2);
  const getTrackAt = (offset: number) =>
    tracks[((activeIndex + offset) % tracks.length + tracks.length) % tracks.length] ?? activeTrack;

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-9 pt-14 sm:pt-12 pb-5">
      <div className="w-full">
        <SkinClock settings={settings} clockColorHex={clockColorHex} compact />
      </div>

      <div
        aria-hidden={props.inlineLyricsActive || undefined}
        className={`flex-1 grid grid-cols-1 ${
          props.settingsOpen ? '' : 'lg:grid-cols-[1fr_320px]'
        } gap-6 items-center max-w-[1220px] w-full mx-auto min-h-0 transition-all duration-300 ${
          props.inlineLyricsActive ? 'opacity-0 pointer-events-none select-none' : 'opacity-100'
        }`}
      >
        <div className="flex flex-col items-center gap-3.5">
          <div className="flex items-center justify-center gap-3">
            {offsets.map((offset) => {
              const t = getTrackAt(offset);
              const abs = Math.abs(offset);
              const isCenter = offset === 0;
              return (
                <button
                  key={`${offset}-${t.id}`}
                  type="button"
                  title={`${t.title} — ${t.artist}`}
                  onClick={() => (isCenter ? props.onTogglePlay() : props.onSelectTrack(t.id))}
                  style={{ borderColor: isCenter ? accentHex : 'rgba(255,255,255,0.14)' }}
                  className={`rounded-2xl overflow-hidden border transition-all duration-300 shrink-0 ${
                    isCenter
                      ? 'w-44 h-44 sm:w-52 sm:h-52 shadow-2xl'
                      : abs === 1
                        ? 'w-20 h-20 sm:w-28 sm:h-28 opacity-80 hover:opacity-100'
                        : 'hidden sm:block w-20 h-20 opacity-60 hover:opacity-95'
                  }`}
                >
                  <CoverArt track={t} alt={t.title} />
                </button>
              );
            })}
          </div>

          <div className="text-center">
            <div className="text-lg font-bold text-white">{activeTrack.title}</div>
            <div className="text-xs text-white/65">{activeTrack.artist}</div>
          </div>

          <div className="w-full max-w-[520px] flex items-center gap-3">
            <span className="text-[11px] font-mono-num text-white/65 w-10 text-right">{formatTime(currentTime)}</span>
            <div className="relative flex-1 h-2 flex items-center">
              <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: accentHex }} />
              </div>
              <input
                type="range"
                aria-label="Seek studio playback"
                min={0}
                max={activeTrack.durationSec || 1}
                step={0.5}
                value={currentTime}
                onChange={(e) => props.onSeek(Number(e.target.value))}
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>
            <span className="text-[11px] font-mono-num text-white/65 w-10">{formatTime(activeTrack.durationSec)}</span>
          </div>

          <div className="w-full max-w-[520px] flex items-center justify-between">
            <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
            <QuickActionCluster
              queueCount={tracks.length}
              nextTrackTitle={tracks.length > 1 ? tracks[(activeIndex + 1) % tracks.length]?.title : undefined}
              onOpenGrid={props.onOpenGrid}
              onOpenQueue={props.onOpenQueue}
              onOpenSearch={props.onOpenSearch}
              onOpenSettings={props.onOpenSettings}
            />
          </div>

          <ControlsBar
            track={activeTrack}
            isPlaying={props.isPlaying}
            currentTime={currentTime}
            settings={settings}
            accentHex={accentHex}
            variant="minimal-row"
            onTogglePlay={props.onTogglePlay}
            onPrev={props.onPrev}
            onNext={props.onNext}
            onSeek={props.onSeek}
            onToggleLike={props.onToggleLike}
            onToggleRepeat={props.onToggleRepeat}
            onToggleShuffle={props.onToggleShuffle}
            smartShuffle={props.smartShuffle}
            onToggleSmartShuffle={props.onToggleSmartShuffle}
            onToggleLyrics={props.onToggleLyrics}
            onToggleEq={props.onToggleEq}
            onToggleClearDesk={props.onToggleClearDesk}
            onChangeVolume={props.onChangeVolume}
            onToggleMute={props.onToggleMute}
            sourceMenuOpen={props.sourceMenuOpen}
            onToggleSourceMenu={props.onToggleSourceMenu}
            onSelectSource={props.onSelectSource}
            onCloseSourceMenu={props.onCloseSourceMenu}
            onOpenSearch={props.onOpenSearch}
            onOpenSettings={props.onOpenSettings}
          />
        </div>

        {!props.settingsOpen && (
          <div className="hidden lg:block">
            <QueueSidebar
              tracks={tracks}
              activeId={activeTrack.id}
              isPlaying={props.isPlaying}
              accentHex={accentHex}
              variant="opaque-right"
              source={settings.activeSource}
              language={settings.language}
              smartShuffle={props.smartShuffle}
              smartLoading={props.smartLoading}
              onSelectTrack={props.onSelectTrack}
              onShuffleQueue={props.onShuffleQueue}
              onClearQueue={props.onClearQueue}
              onOpenImport={props.onOpenSearch}
              onToggleSmartShuffle={props.onToggleSmartShuffle}
              onRefreshSmartQueue={props.onRefreshSmartQueue}
              onRemoveTrack={props.onRemoveTrack}
              onExpandQueue={props.onOpenQueue}
            />
          </div>
        )}
      </div>

      {props.inlineLyricsActive ? (
        <LyricsBottomDock {...props} />
      ) : (
        <div className="flex items-center justify-center gap-3 text-[11px] text-white/55">
          <button
            type="button"
            onClick={() => props.onSelectSkinIndex((4 - 1 + SKIN_META.length) % SKIN_META.length)}
            className="hover:text-white flex items-center gap-1"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Dial
          </button>
          <span>Studio · Control Room</span>
          <button
            type="button"
            onClick={() => props.onSelectSkinIndex((4 + 1) % SKIN_META.length)}
            className="hover:text-white flex items-center gap-1"
          >
            Spotlight <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
