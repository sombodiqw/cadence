import { useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  ListMusic,
  MessageSquareQuote,
  Moon,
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
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getStrings } from '../../utils/i18n';
import { formatTime } from '../../utils/lrc';
import { PlatformIcon } from '../BrandIcons';
import { ControlsBar, QuickActionCluster } from '../ControlsBar';
import { QueueSidebar } from '../QueueSidebar';
import { CoverArt, SkinClock, SkinDots, SkinProps } from './CoreSkins';

/** S06 — Spotlight: Bento dashboard (NOW PLAYING serif hero + Albums grid + right Queue & Mini Player + mobile controls) */
export function SpotlightSkin(props: SkinProps) {
  const { tracks, activeTrack, currentTime, settings, accentHex, clockColorHex } = props;
  const ui = getStrings(settings.language);
  const pct = activeTrack.durationSec > 0 ? Math.min(100, (currentTime / activeTrack.durationSec) * 100) : 0;

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-9 pt-14 sm:pt-12 pb-4">
      <div className="w-full">
        <SkinClock settings={settings} clockColorHex={clockColorHex} compact />
      </div>

      <div
        className={`flex-1 grid grid-cols-1 ${
          props.settingsOpen ? '' : 'lg:grid-cols-[1.55fr_0.95fr]'
        } gap-4 max-w-[1160px] w-full mx-auto items-center min-h-0 transition-all duration-300 ${
          props.inlineLyricsActive ? 'opacity-15 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="flex flex-col gap-3.5 min-w-0">
          <div className="glass-panel rounded-3xl overflow-hidden grid grid-cols-1 sm:grid-cols-[1.2fr_0.85fr] min-h-[195px]">
            <div className="p-5 sm:p-6 flex flex-col justify-between min-w-0">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/60">
                  {ui.nowPlaying}
                </div>
                <h1 className="font-editorial text-3xl sm:text-5xl text-white leading-none mt-1.5 truncate">
                  {activeTrack.title}
                </h1>
                <div className="flex flex-wrap items-center gap-2 mt-2.5">
                  <span className="rounded-full bg-white/12 border border-white/14 px-3 py-1 text-xs text-white/95">
                    {activeTrack.artist}
                  </span>
                  <span className="rounded-full bg-white/8 border border-white/12 px-3 py-1 text-xs text-white/70">
                    {activeTrack.album}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2.5 mt-4">
                <button
                  type="button"
                  onClick={props.onTogglePlay}
                  style={{ backgroundColor: accentHex, color: '#08090d' }}
                  className="rounded-full px-5 py-2 text-xs font-bold flex items-center gap-1.5 shadow-lg hover:brightness-110 transition"
                >
                  {props.isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                  {props.isPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={props.onToggleLike}
                  aria-label={activeTrack.liked ? 'Unlike track' : 'Like track'}
                  className={`h-9 w-9 rounded-full border border-white/15 flex items-center justify-center transition ${
                    activeTrack.liked ? 'text-rose-400 bg-rose-500/15' : 'text-white/75 hover:bg-white/10'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${activeTrack.liked ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>
            <div className="relative hidden sm:block overflow-hidden">
              <CoverArt track={activeTrack} alt={activeTrack.title} iconClassName="h-10 w-10" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#10131d] via-transparent to-transparent" />
            </div>
          </div>

          <div className="glass-panel rounded-3xl p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-white/85">Albums</span>
              <div className="flex items-center gap-3">
                <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
                <QuickActionCluster
                  queueCount={tracks.length}
                  nextTrackTitle={tracks.length > 1 ? tracks[(props.activeIndex + 1) % tracks.length]?.title : undefined}
                  onOpenGrid={props.onOpenGrid}
                  onOpenQueue={props.onOpenQueue}
                  onOpenSearch={props.onOpenSearch}
                  onOpenSettings={props.onOpenSettings}
                />
              </div>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              {tracks.slice(0, 5).map((t) => {
                const active = t.id === activeTrack.id;
                return (
                  <button key={t.id} type="button" onClick={() => props.onSelectTrack(t.id)} className="text-left group">
                    <div
                      style={{ borderColor: active ? accentHex : 'rgba(255,255,255,0.12)' }}
                      className="aspect-square rounded-xl overflow-hidden border mb-1.5"
                    >
                      <CoverArt
                        track={t}
                        alt={t.album}
                        className="h-full w-full object-cover group-hover:scale-105 transition"
                      />
                    </div>
                    <div className="text-xs font-medium text-white truncate">{t.album}</div>
                    <div className="text-[10px] text-white/55">{t.year} · Album</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right column: Continue Playing + Mini Player card */}
        {!props.settingsOpen && (
          <div className="hidden lg:flex flex-col gap-3.5">
          <QueueSidebar
            tracks={tracks}
            activeId={activeTrack.id}
            isPlaying={props.isPlaying}
            accentHex={accentHex}
            variant="bento"
            source={settings.activeSource}
            language={settings.language}
            smartShuffle={props.smartShuffle}
            smartLoading={props.smartLoading}
            onSelectTrack={props.onSelectTrack}
            onShuffleQueue={props.onShuffleQueue}
            onOpenImport={props.onOpenSearch}
            onToggleSmartShuffle={props.onToggleSmartShuffle}
            onRefreshSmartQueue={props.onRefreshSmartQueue}
            onRemoveTrack={props.onRemoveTrack}
            onExpandQueue={props.onOpenQueue}
          />
          <div className="rounded-2xl bg-[#0d1017]/92 backdrop-blur-xl border border-white/12 p-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{activeTrack.title}</div>
                <div className="text-xs text-white/60 truncate">{activeTrack.artist}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={props.onToggleMute}
                  aria-label={settings.muted ? 'Unmute' : 'Mute'}
                  title={settings.muted ? 'Unmute (M)' : 'Mute (M)'}
                  className="text-white/65 hover:text-white"
                >
                  {settings.muted || settings.volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={props.onToggleLyrics}
                  aria-label="Toggle lyrics"
                  title="Lyrics (L)"
                  style={settings.lyricsEnabled ? { color: accentHex } : undefined}
                  className="text-white/65 hover:text-white"
                >
                  <MessageSquareQuote className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 mb-3">
              <span className="text-[10px] font-mono-num text-white/60">{formatTime(currentTime)}</span>
              <div className="relative flex-1 h-2 flex items-center">
                <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: accentHex }} />
                </div>
                <input
                  type="range"
                  aria-label="Seek mini player"
                  min={0}
                  max={activeTrack.durationSec || 1}
                  step={0.5}
                  value={currentTime}
                  onChange={(e) => props.onSeek(Number(e.target.value))}
                  className="absolute inset-0 w-full opacity-0 cursor-pointer"
                />
              </div>
              <span className="text-[10px] font-mono-num text-white/60">{formatTime(activeTrack.durationSec)}</span>
            </div>
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={props.onToggleShuffle}
                aria-label="Shuffle"
                aria-pressed={settings.shuffle}
                style={settings.shuffle ? { color: accentHex } : undefined}
                className="text-white/60 hover:text-white"
              >
                <Shuffle className="h-3.5 w-3.5" />
              </button>
              <div className="flex items-center gap-2">
                <button type="button" onClick={props.onPrev} aria-label="Previous" className="text-white/80 hover:text-white">
                  <SkipBack className="h-4 w-4 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={props.onTogglePlay}
                  aria-label={props.isPlaying ? 'Pause' : 'Play'}
                  style={{ backgroundColor: accentHex, color: '#08090d' }}
                  className="h-9 w-9 rounded-full flex items-center justify-center shadow"
                >
                  {props.isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
                </button>
                <button type="button" onClick={props.onNext} aria-label="Next" className="text-white/80 hover:text-white">
                  <SkipForward className="h-4 w-4 fill-current" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={props.onToggleRepeat}
                  aria-label={`Repeat: ${settings.repeatMode}`}
                  style={settings.repeatMode !== 'off' ? { color: accentHex } : undefined}
                  className="text-white/60 hover:text-white"
                >
                  {settings.repeatMode === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
                </button>
                <button type="button" onClick={props.onToggleEq} aria-label="EQ" className="text-white/60 hover:text-white">
                  <Sliders className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
          </div>
        )}
      </div>

      {/* Mobile & Tablet (< lg) or when Settings Inspector collapses the side column */}
      <div className={`flex ${props.settingsOpen ? '' : 'lg:hidden'} justify-center pt-2`}>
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
    </div>
  );
}

/** S07 — Vision: 3D spatial triptych (angled Queue + Artist Hub + angled Now Playing + floating pill) */
export function VisionSkin(props: SkinProps) {
  const { tracks, activeTrack, currentTime, settings, accentHex, clockColorHex } = props;
  const ui = getStrings(settings.language);
  const pct = activeTrack.durationSec > 0 ? Math.min(100, (currentTime / activeTrack.durationSec) * 100) : 0;

  const sameArtistTracks = tracks.filter((t) => t.artist.toLowerCase() === activeTrack.artist.toLowerCase());
  const popularList = sameArtistTracks.length >= 2 ? sameArtistTracks.slice(0, 4) : tracks.slice(0, 4);
  const popularHeading = sameArtistTracks.length >= 2 ? `Popular by ${activeTrack.artist}` : 'Up Next in Queue';

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-8 pt-14 sm:pt-12 pb-4">
      <div className="w-full">
        <SkinClock settings={settings} clockColorHex={clockColorHex} compact />
      </div>

      <div
        className={`flex-1 flex items-center justify-center gap-5 max-w-[1260px] w-full mx-auto min-h-0 transition-all duration-300 ${
          props.inlineLyricsActive ? 'opacity-15 pointer-events-none' : 'opacity-100'
        }`}
      >
        {!props.settingsOpen && (
          <div className="hidden xl:block shrink-0">
            <QueueSidebar
              tracks={tracks}
              activeId={activeTrack.id}
              isPlaying={props.isPlaying}
              accentHex={accentHex}
              variant="spatial-left"
              source={settings.activeSource}
              language={settings.language}
              smartShuffle={props.smartShuffle}
              smartLoading={props.smartLoading}
              onSelectTrack={props.onSelectTrack}
              onShuffleQueue={props.onShuffleQueue}
              onOpenImport={props.onOpenSearch}
              onToggleSmartShuffle={props.onToggleSmartShuffle}
              onRefreshSmartQueue={props.onRefreshSmartQueue}
              onRemoveTrack={props.onRemoveTrack}
              onExpandQueue={props.onOpenQueue}
            />
          </div>
        )}

        <div className="glass-panel rounded-[28px] p-5 flex-1 max-w-[560px] flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium" style={{ color: accentHex }}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Artist
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight truncate mt-0.5">
                {activeTrack.artist}
              </h1>
              <p className="text-xs text-white/65 mt-0.5">Playing &ldquo;{activeTrack.title}&rdquo;</p>
              <div className="flex items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={props.onTogglePlay}
                  aria-label={props.isPlaying ? 'Pause' : 'Play'}
                  style={{ backgroundColor: accentHex, color: '#06131c' }}
                  className="h-9 w-9 rounded-full flex items-center justify-center shadow-lg"
                >
                  {props.isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
                </button>
                <button
                  type="button"
                  onClick={props.onToggleLike}
                  aria-label={activeTrack.liked ? 'Unlike track' : 'Like track'}
                  className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80"
                >
                  <Heart className={`h-3.5 w-3.5 ${activeTrack.liked ? 'fill-rose-400 text-rose-400' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={props.onOpenSearch}
                  aria-label="Search"
                  className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <CoverArt
              track={activeTrack}
              alt={activeTrack.artist}
              className="h-24 w-24 rounded-2xl object-cover shadow-xl border border-white/15 shrink-0"
              iconClassName="h-8 w-8"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2 truncate">
                {popularHeading}
              </div>
              <div className="flex flex-col gap-1.5">
                {popularList.map((t, idx) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => props.onSelectTrack(t.id)}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                      t.id === activeTrack.id ? 'bg-white/12 text-white font-semibold' : 'text-white/80 hover:bg-white/6'
                    }`}
                  >
                    <span className="truncate">
                      <span className="text-white/45 mr-2 font-mono-num">{idx + 1}</span>
                      {t.title}
                    </span>
                    <span className="text-[10px] font-mono-num text-white/50 shrink-0">{formatTime(t.durationSec)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2">Albums</div>
              <div className="flex flex-col gap-1.5">
                {popularList.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => props.onSelectTrack(t.id)}
                    className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-white/6 transition"
                  >
                    <CoverArt
                      track={t}
                      alt={t.album}
                      className="h-7 w-7 rounded-md object-cover shrink-0"
                      iconClassName="h-3.5 w-3.5"
                    />
                    <div className="min-w-0">
                      <div className="text-xs text-white/90 truncate">{t.album}</div>
                      <div className="text-[10px] text-white/55">{t.year}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {!props.settingsOpen && (
          <div
            style={{ transform: 'perspective(1100px) rotateY(-14deg)' }}
            className="hidden lg:flex glass-panel rounded-[28px] p-4 w-[240px] flex-col gap-3 shrink-0"
          >
            <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/60">{ui.nowPlaying}</div>
            <CoverArt
              track={activeTrack}
              alt={activeTrack.title}
              className="w-full aspect-square rounded-2xl object-cover shadow-xl"
              iconClassName="h-9 w-9"
            />
            <div>
              <div className="text-sm font-bold text-white truncate">{activeTrack.title}</div>
              <div className="text-xs text-white/65 truncate">{activeTrack.artist}</div>
            </div>
            <div>
              <div className="relative h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: accentHex }} />
                <input
                  type="range"
                  aria-label="Seek spatial now playing"
                  min={0}
                  max={activeTrack.durationSec || 1}
                  step={0.5}
                  value={currentTime}
                  onChange={(e) => props.onSeek(Number(e.target.value))}
                  className="absolute inset-0 w-full opacity-0 cursor-pointer"
                />
              </div>
              <div className="flex justify-between text-[10px] font-mono-num text-white/55 mt-1">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(activeTrack.durationSec)}</span>
              </div>
            </div>
            <div className="flex items-center justify-between text-white/65 pt-1 border-t border-white/10">
              <PlatformIcon source={settings.activeSource} className="h-4 w-4" />
              <div className="flex items-center gap-2.5">
                <button type="button" onClick={props.onToggleLike} aria-label={activeTrack.liked ? 'Unlike track' : 'Like track'}>
                  <Heart className={`h-4 w-4 ${activeTrack.liked ? 'fill-rose-400 text-rose-400' : ''}`} />
                </button>
                <button type="button" onClick={props.onToggleMute} aria-label={settings.muted ? 'Unmute' : 'Mute'}>
                  {settings.muted || settings.volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col items-center gap-2">
        <div className="flex items-center gap-4">
          <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
          <QuickActionCluster
            queueCount={tracks.length}
            nextTrackTitle={tracks.length > 1 ? tracks[(props.activeIndex + 1) % tracks.length]?.title : undefined}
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
          variant="spatial-pill"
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

/** S08 — Tile: Full-bleed backdrop + clock + bottom-right square glass widget with inline lyrics */
export function TileSkin(props: SkinProps) {
  const { activeTrack, currentTime, settings, accentHex, clockColorHex, activeLyricText } = props;
  const pct = activeTrack.durationSec > 0 ? Math.min(100, (currentTime / activeTrack.durationSec) * 100) : 0;
  const remaining = Math.max(0, activeTrack.durationSec - currentTime);

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-5 sm:px-10 pt-16 pb-6 sm:pb-10">
      <div className="flex items-center justify-between">
        <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
        <QuickActionCluster
          queueCount={props.tracks.length}
          nextTrackTitle={props.tracks.length > 1 ? props.tracks[(props.activeIndex + 1) % props.tracks.length]?.title : undefined}
          onOpenGrid={props.onOpenGrid}
          onOpenQueue={props.onOpenQueue}
          onOpenSearch={props.onOpenSearch}
          onOpenSettings={props.onOpenSettings}
        />
      </div>

      <div className="w-full flex flex-col gap-5">
        <SkinClock settings={settings} clockColorHex={clockColorHex} align="right" compact />

        <div
          className={`self-end glass-panel rounded-[26px] p-3.5 w-[290px] sm:w-[318px] flex flex-col gap-3 transition-all duration-300 ${
            props.inlineLyricsActive ? 'opacity-15 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">{activeTrack.title}</div>
              <div className="text-[11px] text-white/65 truncate">{activeTrack.artist}</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={props.onToggleLyrics}
                aria-label="Toggle full lyrics"
                style={settings.lyricsEnabled ? { color: accentHex } : undefined}
                className="text-white/70 hover:text-white"
              >
                <MessageSquareQuote className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={props.onToggleEq} aria-label="Open EQ" className="text-white/70 hover:text-white">
                <Sliders className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={props.onToggleLike} aria-label="Like" className="text-white/70 hover:text-white">
                <Heart className={`h-3.5 w-3.5 ${activeTrack.liked ? 'fill-rose-400 text-rose-400' : ''}`} />
              </button>
              <button type="button" onClick={props.onToggleClearDesk} aria-label="Clear desk" className="text-white/70 hover:text-white">
                <Moon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="relative aspect-square w-full rounded-2xl overflow-hidden shadow-xl">
            <CoverArt track={activeTrack} alt={activeTrack.title} iconClassName="h-10 w-10" />
            <div className="absolute inset-0 bg-black/38 flex items-center justify-center p-5 text-center">
              <p className="text-xl sm:text-2xl font-extrabold uppercase tracking-tight text-white leading-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)]">
                {activeLyricText ?? activeTrack.title}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono-num text-white/65">{formatTime(currentTime)}</span>
              <div className="relative flex-1 h-1.5 rounded-full bg-white/18 overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: accentHex }} />
                <input
                  type="range"
                  aria-label="Seek tile playback"
                  min={0}
                  max={activeTrack.durationSec || 1}
                  step={0.5}
                  value={currentTime}
                  onChange={(e) => props.onSeek(Number(e.target.value))}
                  className="absolute inset-0 w-full opacity-0 cursor-pointer"
                />
              </div>
              <span className="text-[10px] font-mono-num text-white/65">-{formatTime(remaining)}</span>
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <button
                type="button"
                onClick={props.onToggleMute}
                aria-label={settings.muted ? 'Unmute' : 'Mute'}
                className="text-white/65 hover:text-white"
              >
                {settings.muted || settings.volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <div className="flex items-center gap-4">
                <button type="button" onClick={props.onPrev} aria-label="Previous" className="text-white/85 hover:text-white">
                  <SkipBack className="h-4 w-4 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={props.onTogglePlay}
                  aria-label={props.isPlaying ? 'Pause' : 'Play'}
                  className="h-10 w-10 rounded-full bg-white text-[#08090d] flex items-center justify-center shadow hover:scale-105 transition"
                >
                  {props.isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
                </button>
                <button type="button" onClick={props.onNext} aria-label="Next" className="text-white/85 hover:text-white">
                  <SkipForward className="h-4 w-4 fill-current" />
                </button>
              </div>
              <button type="button" onClick={props.onOpenQueue} aria-label="Open queue" className="text-white/65 hover:text-white">
                <ListMusic className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** S09 — Showcase: Bottom-right accent-bordered banner card + collapsible handle + clock */
export function ShowcaseSkin(props: SkinProps) {
  const { activeTrack, currentTime, settings, accentHex, clockColorHex } = props;
  const ui = getStrings(settings.language);
  const [collapsed, setCollapsed] = useState(false);
  const pct = activeTrack.durationSec > 0 ? Math.min(100, (currentTime / activeTrack.durationSec) * 100) : 0;

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-5 sm:px-10 pt-16 pb-6 sm:pb-10">
      <div className="flex items-center justify-between">
        <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
        <QuickActionCluster
          queueCount={props.tracks.length}
          nextTrackTitle={props.tracks.length > 1 ? props.tracks[(props.activeIndex + 1) % props.tracks.length]?.title : undefined}
          onOpenGrid={props.onOpenGrid}
          onOpenQueue={props.onOpenQueue}
          onOpenSearch={props.onOpenSearch}
          onOpenSettings={props.onOpenSettings}
        />
      </div>

      <div className="w-full flex flex-col gap-5">
        <SkinClock settings={settings} clockColorHex={clockColorHex} align="right" compact />

        <div
          className={`self-end flex items-center transition-all duration-300 ${
            props.inlineLyricsActive ? 'opacity-15 pointer-events-none' : 'opacity-100'
          }`}
        >
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand showcase card' : 'Collapse showcase card'}
            className="glass-btn h-12 w-7 rounded-l-xl border-r-0 flex items-center justify-center text-white/75 hover:text-white"
          >
            {collapsed ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>

          {!collapsed ? (
            <div
              style={{ borderColor: `${accentHex}88`, boxShadow: `0 20px 52px rgba(0,0,0,0.6), 0 0 28px ${accentHex}26` }}
              className="glass-panel rounded-3xl w-[312px] sm:w-[348px] overflow-hidden border"
            >
              <div className="relative h-36 w-full overflow-hidden">
                <CoverArt track={activeTrack} alt={activeTrack.title} iconClassName="h-9 w-9" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0d1018] via-black/20 to-transparent" />
              </div>

              <div className="p-4 pt-2 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: accentHex }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accentHex }} />
                      {ui.nowPlaying}
                    </div>
                    <div className="text-base font-bold text-white truncate mt-0.5">{activeTrack.title}</div>
                    <div className="text-xs text-white/65 truncate">{activeTrack.artist}</div>
                  </div>
                  <button
                    type="button"
                    onClick={props.onOpenQueue}
                    aria-label="Open queue"
                    className="glass-btn h-9 w-9 rounded-full flex items-center justify-center shrink-0"
                    style={{ color: accentHex }}
                  >
                    <ListMusic className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono-num text-white/60">{formatTime(currentTime)}</span>
                  <div className="relative flex-1 h-1.5 rounded-full bg-white/16 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: accentHex }} />
                    <input
                      type="range"
                      aria-label="Seek showcase playback"
                      min={0}
                      max={activeTrack.durationSec || 1}
                      step={0.5}
                      value={currentTime}
                      onChange={(e) => props.onSeek(Number(e.target.value))}
                      className="absolute inset-0 w-full opacity-0 cursor-pointer"
                    />
                  </div>
                  <span className="text-[10px] font-mono-num text-white/60">{formatTime(activeTrack.durationSec)}</span>
                </div>

                <div className="flex items-center justify-between px-2">
                  <button
                    type="button"
                    onClick={props.onToggleShuffle}
                    aria-label="Shuffle"
                    aria-pressed={settings.shuffle}
                    style={settings.shuffle ? { color: accentHex } : undefined}
                    className="text-white/65 hover:text-white"
                  >
                    <Shuffle className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={props.onPrev} aria-label="Previous" className="text-white/85 hover:text-white">
                    <SkipBack className="h-4 w-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={props.onTogglePlay}
                    aria-label={props.isPlaying ? 'Pause' : 'Play'}
                    className="h-11 w-11 rounded-full bg-white text-[#08090d] flex items-center justify-center shadow-lg hover:scale-105 transition"
                  >
                    {props.isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
                  </button>
                  <button type="button" onClick={props.onNext} aria-label="Next" className="text-white/85 hover:text-white">
                    <SkipForward className="h-4 w-4 fill-current" />
                  </button>
                  <button type="button" onClick={props.onToggleLike} aria-label="Like" className="text-white/65 hover:text-white">
                    <Heart className={`h-4 w-4 ${activeTrack.liked ? 'fill-rose-400 text-rose-400' : ''}`} />
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-white/10 text-white/65">
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={props.onToggleRepeat} aria-label={`Repeat: ${settings.repeatMode}`} style={settings.repeatMode !== 'off' ? { color: accentHex } : undefined} className="hover:text-white">
                      {settings.repeatMode === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
                    </button>
                    <button type="button" onClick={props.onToggleLyrics} aria-label="Lyrics" className="hover:text-white">
                      <MessageSquareQuote className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={props.onToggleEq} aria-label="EQ" className="hover:text-white">
                      <Sliders className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={props.onToggleClearDesk} aria-label="Clear desk" className="hover:text-white">
                      <Moon className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={props.onToggleMute} aria-label={settings.muted ? 'Unmute' : 'Mute'} className="hover:text-white">
                      {settings.muted || settings.volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <span className="text-[10px] font-mono-num text-white/45 truncate max-w-[120px]">{activeTrack.album}</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="glass-panel rounded-r-2xl px-3 py-3 flex items-center gap-2.5">
              <CoverArt track={activeTrack} alt={activeTrack.title} className="h-10 w-10 rounded-lg object-cover shrink-0" iconClassName="h-4 w-4" />
              <button
                type="button"
                onClick={props.onTogglePlay}
                aria-label={props.isPlaying ? 'Pause' : 'Play'}
                className="h-9 w-9 rounded-full bg-white text-[#08090d] flex items-center justify-center"
              >
                {props.isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** S10 — Pocket: Ultra-compact floating Liquid Glass mini pill letting live video shine edge-to-edge */
export function PocketSkin(props: SkinProps) {
  const { activeTrack, currentTime, settings, accentHex, clockColorHex } = props;
  const pct = activeTrack.durationSec > 0 ? Math.min(100, (currentTime / activeTrack.durationSec) * 100) : 0;

  return (
    <div className="relative z-10 h-full w-full flex flex-col justify-between px-4 sm:px-10 pt-14 sm:pt-12 pb-5">
      <div className="w-full">
        <SkinClock settings={settings} clockColorHex={clockColorHex} compact />
      </div>

      <div className="flex flex-col items-center gap-2.5">
        <div
          className={`glass-pill rounded-full px-3.5 py-2 flex items-center gap-2.5 sm:gap-3 w-full max-w-[540px] transition-all duration-300 ${
            props.inlineLyricsActive ? 'opacity-15 pointer-events-none' : 'opacity-100'
          }`}
        >
          <CoverArt
            track={activeTrack}
            alt={activeTrack.title}
            className="h-10 w-10 rounded-full object-cover shrink-0 shadow-lg border border-white/25"
            iconClassName="h-4 w-4"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white truncate">{activeTrack.title}</span>
              <span className="text-[10px] font-mono-num text-white/55 shrink-0">
                {formatTime(currentTime)} / {formatTime(activeTrack.durationSec)}
              </span>
            </div>
            <div className="text-[11px] text-white/60 truncate mb-1">{activeTrack.artist}</div>
            <div className="relative h-1 rounded-full bg-white/18 overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: accentHex }} />
              <input
                type="range"
                aria-label="Seek pocket player"
                min={0}
                max={activeTrack.durationSec || 1}
                step={0.5}
                value={currentTime}
                onChange={(e) => props.onSeek(Number(e.target.value))}
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>
          </div>
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <button type="button" onClick={props.onPrev} aria-label="Previous" className="h-7 w-7 rounded-full flex items-center justify-center text-white/80 hover:bg-white/10">
              <SkipBack className="h-3.5 w-3.5 fill-current" />
            </button>
            <button
              type="button"
              onClick={props.onTogglePlay}
              aria-label={props.isPlaying ? 'Pause' : 'Play'}
              style={{ backgroundColor: accentHex, color: '#06131c' }}
              className="h-9 w-9 rounded-full flex items-center justify-center shadow hover:scale-105 transition"
            >
              {props.isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
            </button>
            <button type="button" onClick={props.onNext} aria-label="Next" className="h-7 w-7 rounded-full flex items-center justify-center text-white/80 hover:bg-white/10">
              <SkipForward className="h-3.5 w-3.5 fill-current" />
            </button>
            <button type="button" onClick={props.onToggleEq} aria-label="EQ" className="hidden sm:flex h-7 w-7 rounded-full items-center justify-center text-white/70 hover:text-white">
              <Sliders className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={props.onToggleLyrics} aria-label="Lyrics" className="h-7 w-7 rounded-full flex items-center justify-center text-white/70 hover:text-white">
              <MessageSquareQuote className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={props.onOpenQueue} aria-label="Queue" className="h-7 w-7 rounded-full flex items-center justify-center text-white/70 hover:text-white">
              <ListMusic className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={props.onOpenSettings} aria-label="Settings" className="h-7 w-7 rounded-full flex items-center justify-center text-white/70 hover:text-white">
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <SkinDots activeSkin={settings.skin} accentHex={accentHex} onSelectSkinIndex={props.onSelectSkinIndex} />
      </div>
    </div>
  );
}
