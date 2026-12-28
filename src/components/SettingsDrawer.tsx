import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Film,
  Globe,
  ListMusic,
  MessageSquareQuote,
  Palette,
  Search,
  Sparkles,
  Sticker,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
  AppLanguage,
  CLOCK_FONT_META,
  ClockPosition,
  DesktopSticker,
  EDGE_LIGHT_META,
  EdgeLightStyle,
  EdgePlacement,
  LANGUAGE_META,
  LYRIC_STYLES,
  PlayerSettings,
  SKIN_META,
  STREAMING_PLATFORMS,
  THEME_META,
  Track,
  WallpaperStyle,
} from '../types';
import { getStrings } from '../utils/i18n';
import { PlatformIcon } from './BrandIcons';
import { ColorPickerRow } from './ColorPickerRow';
import { BUILTIN_STICKERS } from './StickersLayer';

interface Props {
  open: boolean;
  settings: PlayerSettings;
  activeTrack: Track;
  accentHex: string;
  stickers: DesktopSticker[];
  onUpdate: (patch: Partial<PlayerSettings>) => void;
  onTogglePlatformLink: (id: 'spotify' | 'youtube' | 'apple' | 'soundcloud' | 'amazon') => void;
  onOpenVideoSwitcher: () => void;
  onOpenPlaylists: () => void;
  onReplayOnboarding?: () => void;
  onAddBuiltinSticker: (label: string, imageUrl: string) => void;
  onUploadStickerPhoto: (file: File) => void;
  onClearStickers: () => void;
  onResetAll: () => void;
  onClose: () => void;
}

type SectionId = 'appearance' | 'glow' | 'video-clock' | 'lyrics-extras' | 'accounts';

const POPULAR_EDGE_STYLES: EdgeLightStyle[] = [
  'ambient',
  'pulse',
  'aurora',
  'sparkles',
  'snakes',
  'fire',
  'snow',
  'hearts',
];

const EDGE_PLACEMENTS: EdgePlacement[] = ['all', 'top', 'bottom', 'sides', 'corners'];
const WALLPAPERS: WallpaperStyle[] = ['video', 'cinema', 'nebula', 'prism', 'minimal'];
const CLOCK_POSITIONS: ClockPosition[] = ['auto', 'center', 'right', 'left'];

function SwitchRow({
  label,
  hint,
  checked,
  accentHex,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  accentHex: string;
  onChange: (val: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-white">{label}</div>
        {hint && <div className="text-[11px] text-white/55">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        style={{ backgroundColor: checked ? accentHex : 'rgba(255,255,255,0.16)' }}
        className="relative h-6 w-11 rounded-full transition-colors shrink-0 p-0.5"
      >
        <span
          className={`block h-5 w-5 rounded-full bg-white shadow-md transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

function SliderRow({
  label,
  valueLabel,
  min,
  max,
  step = 1,
  value,
  onChange,
}: {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-white/80 font-medium">{label}</span>
        <span className="font-mono-num text-[11px] text-white/75">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="cadence-range w-full"
      />
    </label>
  );
}

export function SettingsDrawer({
  open,
  settings,
  activeTrack,
  accentHex,
  stickers,
  onUpdate,
  onTogglePlatformLink,
  onOpenVideoSwitcher,
  onOpenPlaylists,
  onReplayOnboarding,
  onAddBuiltinSticker,
  onUploadStickerPhoto,
  onClearStickers,
  onResetAll,
  onClose,
}: Props) {
  const [section, setSection] = useState<SectionId>('appearance');
  const [filter, setFilter] = useState('');
  const [showAllGlows, setShowAllGlows] = useState(false);
  const [showAdvancedColors, setShowAdvancedColors] = useState(false);
  const stickerInputRef = useRef<HTMLInputElement | null>(null);
  const ui = getStrings(settings.language);

  if (!open) return null;

  const sections: Array<{ id: SectionId; label: string; icon: React.ReactNode; keywords: string }> = [
    { id: 'appearance', label: 'Look & Themes', icon: <Palette className="h-4 w-4" />, keywords: 'theme glass layout skin color album vibe' },
    { id: 'glow', label: 'Glow & Particles', icon: <Sparkles className="h-4 w-4" />, keywords: 'edge light glow particles bokeh speed reactivity fire snow' },
    { id: 'video-clock', label: 'Video & Clock', icon: <Clock className="h-4 w-4" />, keywords: 'video wallpaper clock glass font seconds date 24h' },
    { id: 'lyrics-extras', label: 'Lyrics & Stickers', icon: <MessageSquareQuote className="h-4 w-4" />, keywords: 'lyrics stickers dock icon album cover' },
    { id: 'accounts', label: 'Accounts & App', icon: <Globe className="h-4 w-4" />, keywords: 'spotify youtube apple soundcloud amazon playlist import language optimized' },
  ];

  const q = filter.trim().toLowerCase();
  const visibleSections = q
    ? sections.filter((s) => s.label.toLowerCase().includes(q) || s.keywords.includes(q))
    : sections;

  const activeSection: SectionId =
    visibleSections.some((s) => s.id === section) ? section : visibleSections[0]?.id ?? 'appearance';

  const quickVibes: Array<{ name: string; desc: string; patch: Partial<PlayerSettings> }> = [
    {
      name: 'Liquid Cinema',
      desc: 'Glass + Live Video + Glowing Bokeh',
      patch: {
        theme: 'liquid-glass',
        videoEnabled: true,
        edgeLightEnabled: true,
        edgeStyle: 'ambient',
        particlesEnabled: true,
        edgeParticles: 55,
        particleGlowSize: 1.35,
        clockFont: 'glass',
        optimizedMode: false,
      },
    },
    {
      name: 'Party Glow',
      desc: 'Neon + High Beat Snap + Sparks',
      patch: {
        theme: 'neon-midnight',
        edgeLightEnabled: true,
        edgeStyle: 'pulse',
        edgeIntensity: 1.35,
        edgeReactivity: 2.0,
        particlesEnabled: true,
        edgeParticles: 80,
        particleGlowSize: 1.65,
        optimizedMode: false,
      },
    },
    {
      name: 'Calm Focus',
      desc: 'Minimal Matte + Soft Breathing',
      patch: {
        theme: 'minimal-matte',
        videoEnabled: false,
        wallpaperStyle: 'minimal',
        edgeLightEnabled: true,
        edgeStyle: 'breathing',
        particlesEnabled: false,
        clockFont: 'condensed',
      },
    },
    {
      name: 'Battery Saver',
      desc: 'Low GPU + 30fps Optimized',
      patch: {
        optimizedMode: true,
        videoEnabled: false,
        particlesEnabled: false,
        edgeIntensity: 0.75,
      },
    },
  ];

  const glowList = showAllGlows
    ? EDGE_LIGHT_META
    : EDGE_LIGHT_META.filter((e) => POPULAR_EDGE_STYLES.includes(e.id));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ui.settings}
      className="fixed inset-0 z-50 bg-black/58 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="glass-panel rounded-[28px] w-full max-w-[820px] max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar with quick search */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/12">
          <div>
            <h2 className="text-base font-bold text-white">{ui.settings}</h2>
            <p className="text-[11px] text-white/60">Everything organized into 5 simple panels</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-full bg-white/8 border border-white/14 px-3 py-1.5 w-44 sm:w-56">
              <Search className="h-3.5 w-3.5 text-white/55 shrink-0" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Find a setting…"
                aria-label="Filter settings"
                className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder:text-white/45 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/85"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Clean 2-column layout: 5-item left rail + spacious right content */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-[210px_1fr] min-h-0 overflow-hidden">
          {/* Left Navigation Rail */}
          <nav
            aria-label="Settings categories"
            className="flex md:flex-col gap-1 p-3 border-b md:border-b-0 md:border-r border-white/10 overflow-x-auto md:overflow-y-auto shrink-0"
          >
            {visibleSections.map((s) => {
              const active = s.id === activeSection;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id)}
                  aria-pressed={active}
                  style={active ? { backgroundColor: `${accentHex}28`, borderColor: `${accentHex}88`, color: '#ffffff' } : undefined}
                  className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition text-left ${
                    active ? 'shadow' : 'border-transparent text-white/70 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <span style={active ? { color: accentHex } : undefined}>{s.icon}</span>
                  <span>{s.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Panel */}
          <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5 text-xs">
            {activeSection === 'appearance' && (
              <>
                {/* 1-Click Quick Vibes */}
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2">
                    1-Click Quick Presets
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {quickVibes.map((v) => (
                      <button
                        key={v.name}
                        type="button"
                        onClick={() => onUpdate(v.patch)}
                        className="rounded-2xl border border-white/14 bg-white/[0.05] hover:bg-white/12 p-3 text-left transition"
                      >
                        <div className="font-bold text-white">{v.name}</div>
                        <div className="text-[10px] text-white/55 mt-0.5">{v.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 6 Themes */}
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2">
                    Surface Theme
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {THEME_META.map((th) => {
                      const active = settings.theme === th.id;
                      return (
                        <button
                          key={th.id}
                          type="button"
                          onClick={() => onUpdate({ theme: th.id })}
                          style={active ? { borderColor: accentHex, backgroundColor: `${accentHex}22` } : undefined}
                          className="rounded-2xl border border-white/12 bg-white/[0.04] p-2.5 text-left flex items-center gap-2.5 hover:bg-white/10 transition"
                        >
                          <span
                            className="h-6 w-6 rounded-lg border border-white/25 shrink-0"
                            style={{ background: `linear-gradient(135deg, ${th.preview[0]}, ${th.preview[1]})` }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-white truncate">{th.name}</div>
                          </div>
                          {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 10 Player Layouts */}
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2">
                    Player Layout (10 Skins)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {SKIN_META.map((s) => {
                      const active = settings.skin === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onUpdate({ skin: s.id })}
                          style={active ? { borderColor: accentHex, backgroundColor: `${accentHex}26`, color: '#ffffff' } : undefined}
                          className="rounded-xl border border-white/12 bg-white/[0.04] py-2 px-2 text-center font-semibold text-white/75 hover:bg-white/10 transition"
                        >
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Colors (Album Color default + expandable per-layer overrides) */}
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-4">
                  <ColorPickerRow
                    label="Main Accent Color"
                    value={settings.accentColorChoice}
                    track={activeTrack}
                    onChange={(c) => onUpdate({ accentColorChoice: c })}
                  />

                  <button
                    type="button"
                    onClick={() => setShowAdvancedColors((v) => !v)}
                    className="flex items-center justify-between text-[11px] font-semibold text-white/65 hover:text-white pt-1 border-t border-white/10"
                  >
                    <span>Customize Edge, Clock & Lyrics Colors Individually</span>
                    {showAdvancedColors ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>

                  {showAdvancedColors && (
                    <div className="flex flex-col gap-4 pt-1">
                      <ColorPickerRow
                        label="Edge Glow Primary"
                        value={settings.edgeColorChoice}
                        track={activeTrack}
                        onChange={(c) => onUpdate({ edgeColorChoice: c })}
                      />
                      <ColorPickerRow
                        label="Edge Glow Secondary"
                        value={settings.edgeSecondaryChoice}
                        track={activeTrack}
                        onChange={(c) => onUpdate({ edgeSecondaryChoice: c })}
                      />
                      <ColorPickerRow
                        label="Clock Tint"
                        value={settings.clockColorChoice}
                        track={activeTrack}
                        onChange={(c) => onUpdate({ clockColorChoice: c })}
                      />
                      <ColorPickerRow
                        label="Lyrics Highlight"
                        value={settings.lyricsColorChoice}
                        track={activeTrack}
                        onChange={(c) => onUpdate({ lyricsColorChoice: c })}
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {activeSection === 'glow' && (
              <>
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-3">
                  <SwitchRow
                    label="Screen Edge Glow"
                    hint="Beat-reactive perimeter lighting matching the playing track"
                    checked={settings.edgeLightEnabled}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ edgeLightEnabled: v })}
                  />
                  <div className="border-t border-white/10" />
                  <SwitchRow
                    label="Glowing Bokeh Particles"
                    hint="Luminous floating light orbs that pulse with the beat"
                    checked={settings.particlesEnabled}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ particlesEnabled: v })}
                  />
                </div>

                {/* Glow Styles */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
                      Glow Style ({showAllGlows ? 'All 22' : 'Popular 8'})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllGlows((v) => !v)}
                      style={{ color: accentHex }}
                      className="text-[11px] font-semibold hover:underline"
                    >
                      {showAllGlows ? 'Show fewer' : 'Show all 22 effects'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {glowList.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdate({ edgeStyle: item.id })}
                        style={
                          settings.edgeStyle === item.id
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}26`, color: '#ffffff' }
                            : undefined
                        }
                        className="rounded-xl border border-white/12 bg-white/[0.04] py-2 px-2 text-[11px] font-medium text-white/78 hover:bg-white/10 truncate"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Placement */}
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2">
                    Edge Placement
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {EDGE_PLACEMENTS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onUpdate({ edgePlacement: p })}
                        style={
                          settings.edgePlacement === p
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}24`, color: '#ffffff' }
                            : undefined
                        }
                        className="rounded-xl border border-white/12 bg-white/[0.04] py-1.5 capitalize text-[11px] text-white/75 hover:bg-white/10"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Clean 2-column sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl border border-white/12 bg-white/[0.04] p-4">
                  <SliderRow
                    label="Glow Intensity"
                    valueLabel={`${Math.round(settings.edgeIntensity * 100)}%`}
                    min={0.3}
                    max={1.6}
                    step={0.05}
                    value={settings.edgeIntensity}
                    onChange={(v) => onUpdate({ edgeIntensity: v })}
                  />
                  <SliderRow
                    label="Beat Snap (Reactivity)"
                    valueLabel={`${settings.edgeReactivity.toFixed(2)}×`}
                    min={0.2}
                    max={2.5}
                    step={0.05}
                    value={settings.edgeReactivity}
                    onChange={(v) => onUpdate({ edgeReactivity: v })}
                  />
                  <SliderRow
                    label="Animation Speed"
                    valueLabel={`${settings.edgeSpeed.toFixed(2)}×`}
                    min={0.4}
                    max={3.0}
                    step={0.05}
                    value={settings.edgeSpeed}
                    onChange={(v) => onUpdate({ edgeSpeed: v })}
                  />
                  <SliderRow
                    label="Glow Softness"
                    valueLabel={`${settings.edgeSoftness}px`}
                    min={8}
                    max={72}
                    value={settings.edgeSoftness}
                    onChange={(v) => onUpdate({ edgeSoftness: v })}
                  />
                  <SliderRow
                    label="Particle Count"
                    valueLabel={`${settings.edgeParticles}`}
                    min={0}
                    max={100}
                    step={5}
                    value={settings.edgeParticles}
                    onChange={(v) => onUpdate({ edgeParticles: v })}
                  />
                  <SliderRow
                    label="Particle Glow Size"
                    valueLabel={`${settings.particleGlowSize.toFixed(2)}×`}
                    min={0.6}
                    max={2.2}
                    step={0.05}
                    value={settings.particleGlowSize}
                    onChange={(v) => onUpdate({ particleGlowSize: v })}
                  />
                </div>
              </>
            )}

            {activeSection === 'video-clock' && (
              <>
                {/* Video Section */}
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Film className="h-4 w-4" style={{ color: accentHex }} /> Live Music-Video Background
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenVideoSwitcher();
                      }}
                      style={{ backgroundColor: accentHex, color: '#06131c' }}
                      className="rounded-full px-3 py-1 text-[11px] font-bold shadow"
                    >
                      Switch Video / Upload MP4
                    </button>
                  </div>
                  <SwitchRow
                    label="Enable Live Video Wallpaper"
                    checked={settings.videoEnabled}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ videoEnabled: v })}
                  />
                  <SwitchRow
                    label="Melt video away when paused"
                    checked={settings.videoPauseOnAudioPause}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ videoPauseOnAudioPause: v })}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <SliderRow
                      label="Readability Dim"
                      valueLabel={`${Math.round(settings.videoDim * 100)}%`}
                      min={0.15}
                      max={0.85}
                      step={0.05}
                      value={settings.videoDim}
                      onChange={(v) => onUpdate({ videoDim: v })}
                    />
                    <SliderRow
                      label="Soft Blur"
                      valueLabel={`${settings.videoBlur}px`}
                      min={0}
                      max={16}
                      value={settings.videoBlur}
                      onChange={(v) => onUpdate({ videoBlur: v })}
                    />
                  </div>
                  <div className="pt-2 border-t border-white/10">
                    <div className="text-[11px] text-white/55 mb-2">Ambient Backdrop (when video is off)</div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {WALLPAPERS.map((wp) => (
                        <button
                          key={wp}
                          type="button"
                          onClick={() => onUpdate({ wallpaperStyle: wp, videoEnabled: wp === 'video' })}
                          style={
                            settings.wallpaperStyle === wp
                              ? { borderColor: accentHex, backgroundColor: `${accentHex}24`, color: '#ffffff' }
                              : undefined
                          }
                          className="rounded-xl border border-white/12 bg-white/[0.04] py-1.5 capitalize text-[11px] text-white/75"
                        >
                          {wp}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Clock Section */}
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-4">
                  <SwitchRow
                    label="Show Desktop Clock"
                    checked={settings.clockEnabled}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ clockEnabled: v })}
                  />

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {CLOCK_FONT_META.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onUpdate({ clockFont: f.id })}
                        style={
                          settings.clockFont === f.id
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}24`, color: '#ffffff' }
                            : undefined
                        }
                        className="rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-2 text-left hover:bg-white/10"
                      >
                        <div className="font-semibold text-white">{f.label}</div>
                        <div className="text-[10px] text-white/55 truncate">{f.note}</div>
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <SliderRow
                      label="Clock Size"
                      valueLabel={`${settings.clockSize}px`}
                      min={64}
                      max={168}
                      value={settings.clockSize}
                      onChange={(v) => onUpdate({ clockSize: v })}
                    />
                    <SliderRow
                      label="Clock Opacity"
                      valueLabel={`${Math.round(settings.clockOpacity * 100)}%`}
                      min={0.25}
                      max={1}
                      step={0.05}
                      value={settings.clockOpacity}
                      onChange={(v) => onUpdate({ clockOpacity: v })}
                    />
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {CLOCK_POSITIONS.map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => onUpdate({ clockPosition: pos })}
                        style={
                          settings.clockPosition === pos
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}24`, color: '#ffffff' }
                            : undefined
                        }
                        className="rounded-xl border border-white/12 bg-white/[0.04] py-1.5 capitalize text-[11px] text-white/75"
                      >
                        {pos}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-x-6 gap-y-2 pt-1">
                    <SwitchRow label="Glass Pill Frame" checked={settings.clockGlassPill} accentHex={accentHex} onChange={(v) => onUpdate({ clockGlassPill: v })} />
                    <SwitchRow label="Show Date" checked={settings.clockShowDate} accentHex={accentHex} onChange={(v) => onUpdate({ clockShowDate: v })} />
                    <SwitchRow label="Show Seconds" checked={settings.clockShowSeconds} accentHex={accentHex} onChange={(v) => onUpdate({ clockShowSeconds: v })} />
                    <SwitchRow label="24-Hour Clock" checked={settings.clock24h} accentHex={accentHex} onChange={(v) => onUpdate({ clock24h: v })} />
                  </div>
                </div>
              </>
            )}

            {activeSection === 'lyrics-extras' && (
              <>
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-3">
                  <SwitchRow
                    label="Synced Lyrics Overlay"
                    checked={settings.lyricsEnabled}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ lyricsEnabled: v })}
                  />
                  <SwitchRow
                    label="Show Album Cover Beside Lyrics"
                    checked={settings.lyricsShowAlbum}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ lyricsShowAlbum: v })}
                  />
                  <SwitchRow
                    label="Live Dock Icon Ring"
                    hint="Bottom-left album cover widget"
                    checked={settings.dockBadgeEnabled}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ dockBadgeEnabled: v })}
                  />
                  <div className="pt-2 border-t border-white/10">
                    <div className="text-[11px] text-white/55 mb-2">Lyric Animation Style (14 Styles)</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {LYRIC_STYLES.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onUpdate({ lyricsStyle: s.id })}
                          style={
                            settings.lyricsStyle === s.id
                              ? { borderColor: accentHex, backgroundColor: `${accentHex}24`, color: '#ffffff' }
                              : undefined
                          }
                          className="rounded-xl border border-white/12 bg-white/[0.04] py-1.5 text-[11px] text-white/75"
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Desktop Stickers */}
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white flex items-center gap-1.5">
                      <Sticker className="h-4 w-4" style={{ color: accentHex }} /> Desktop Stickers ({stickers.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => stickerInputRef.current?.click()}
                      style={{ backgroundColor: accentHex, color: '#06131c' }}
                      className="rounded-full px-3 py-1 text-[11px] font-bold flex items-center gap-1 shadow"
                    >
                      <Upload className="h-3 w-3" /> Photo Cutout
                    </button>
                    <input
                      ref={stickerInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onUploadStickerPhoto(f);
                        e.target.value = '';
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {BUILTIN_STICKERS.map((st) => (
                      <button
                        key={st.label}
                        type="button"
                        onClick={() => onAddBuiltinSticker(st.label, st.imageUrl)}
                        className="rounded-xl border border-white/12 bg-white/[0.04] p-2 flex flex-col items-center gap-1 hover:bg-white/12 transition"
                      >
                        <img src={st.imageUrl} alt={st.label} className="h-9 w-9 object-contain" />
                        <span className="text-[10px] text-white/75">{st.label}</span>
                      </button>
                    ))}
                  </div>
                  {stickers.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearStickers}
                      className="rounded-xl border border-rose-400/35 bg-rose-500/10 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                    >
                      Clear Placed Stickers
                    </button>
                  )}
                </div>
              </>
            )}

            {activeSection === 'accounts' && (
              <>
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-white">Your Playlists & Account Import</div>
                      <div className="text-[11px] text-white/55">
                        Import playlists from Spotify, YouTube / YT Music, Deezer, or M3U/CSV files
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPlaylists();
                      }}
                      style={{ backgroundColor: accentHex, color: '#06131c' }}
                      className="rounded-full px-3.5 py-1.5 text-xs font-bold flex items-center gap-1.5 shadow"
                    >
                      <ListMusic className="h-3.5 w-3.5" /> Open Playlists
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-white/10">
                    {STREAMING_PLATFORMS.map((p) => (
                      <div key={p.id} className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] px-2.5 py-1.5 border border-white/[0.06]">
                        <PlatformIcon source={p.id} className="h-5 w-5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <SwitchRow
                            label={p.name}
                            checked={settings.linkedPlatforms[p.id]}
                            accentHex={p.brandHex}
                            onChange={() => onTogglePlatformLink(p.id)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Language */}
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-3">
                  <div className="font-bold text-white">Language</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {LANGUAGE_META.map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => onUpdate({ language: lang.id as AppLanguage })}
                        style={
                          settings.language === lang.id
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}24`, color: '#ffffff' }
                            : undefined
                        }
                        className="rounded-xl border border-white/12 bg-white/[0.04] py-1.5 text-[11px] text-white/75 hover:bg-white/10"
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Performance & Playback */}
                <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col gap-3">
                  <SwitchRow
                    label="Start every song at 0:15"
                    hint="Skip slow intros automatically"
                    checked={settings.startAt15s}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ startAt15s: v })}
                  />
                  <SwitchRow
                    label="Optimized Mode (Battery Saver)"
                    hint="Caps canvas to 30fps and halves glowing particles"
                    checked={settings.optimizedMode}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ optimizedMode: v })}
                  />
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-white/60 pt-2 border-t border-white/10">
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">Space</kbd> Play</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">←</kbd><kbd className="kbd-cap">→</kbd> Track</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">[</kbd><kbd className="kbd-cap">]</kbd> Skin</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">T</kbd> Theme</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">V</kbd> Video</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">G</kbd> 3×3 Grid</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">P</kbd> Playlists</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">L</kbd> Lyrics</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">D</kbd> Desk</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">/</kbd> Search</span>
                    <span className="inline-flex items-center gap-1"><kbd className="kbd-cap">?</kbd> Help</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {onReplayOnboarding && (
                      <button
                        type="button"
                        onClick={onReplayOnboarding}
                        className="rounded-xl border border-white/16 bg-white/[0.06] py-2 text-xs font-semibold text-white/90 hover:bg-white/14 transition"
                      >
                        Replay Setup Guide
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onResetAll}
                      className="rounded-xl border border-rose-400/35 bg-rose-500/10 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition"
                    >
                      Reset All Settings
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
