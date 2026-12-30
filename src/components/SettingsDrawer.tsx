import {
  Check,
  ChevronDown,
  Clock,
  Film,
  Link2,
  ListMusic,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  AppLanguage,
  CLOCK_FONT_META,
  ClockPosition,
  DEFAULT_DESKTOP_SETTINGS,
  DesktopSticker,
  DesktopWindowSettings,
  EDGE_LIGHT_META,
  EdgeLightStyle,
  EdgePlacement,
  FALLBACK_SCENE_META,
  LANGUAGE_META,
  LYRIC_STYLES,
  PlayerSettings,
  SKIN_META,
  STREAMING_PLATFORMS,
  SettingsFocusTarget,
  StandbyStyle,
  THEME_META,
  Track,
  VIDEO_FX_META,
  VideoFxMode,
  WallpaperStyle,
} from '../types';
import { getStrings } from '../utils/i18n';
import { PlatformIcon } from './BrandIcons';
import { ColorPickerRow } from './ColorPickerRow';
import { BUILTIN_STICKERS } from './StickersLayer';

export interface ConnectedAccountSummary {
  id: string;
  platform: 'spotify' | 'youtube' | 'deezer';
  handle: string;
  displayName: string;
  avatarUrl?: string;
  lastSyncedAt?: number;
}

interface Props {
  open: boolean;
  settings: PlayerSettings;
  activeTrack: Track;
  accentHex: string;
  stickers: DesktopSticker[];
  connectedAccounts: ConnectedAccountSummary[];
  syncingAccounts: boolean;
  desktopSettings?: DesktopWindowSettings;
  isDesktopApp?: boolean;
  isFullscreen?: boolean;
  connectedRemotesCount?: number;
  onFocusChange: (target: SettingsFocusTarget) => void;
  onUpdate: (patch: Partial<PlayerSettings>) => void;
  onUpdateDesktopSettings?: (patch: Partial<DesktopWindowSettings>) => void;
  onToggleFullscreen?: () => void;
  onOpenLanRemote?: () => void;
  onTogglePlatformLink: (id: 'spotify' | 'youtube' | 'apple' | 'soundcloud' | 'amazon') => void;
  onOpenVideoSwitcher: () => void;
  onOpenPlaylists: (initialTab?: 'playlists' | 'accounts') => void;
  onSyncAccounts: () => void;
  onEnterStandbyNow: () => void;
  onReplayOnboarding?: () => void;
  onAddBuiltinSticker: (label: string, imageUrl: string) => void;
  onUploadStickerPhoto: (file: File) => void;
  onClearStickers: () => void;
  onResetAll: () => void;
  onClose: () => void;
}

type TabId = 'look' | 'glow' | 'clock' | 'media' | 'standby' | 'app';
type ActiveFocus = Exclude<SettingsFocusTarget, null>;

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
const STANDBY_TIMEOUTS = [1, 2, 5, 10, 15, 30] as const;

const STANDBY_STYLES: Array<{ id: StandbyStyle; label: string; note: string }> = [
  { id: 'clock', label: 'Clock', note: 'Large quiet timepiece over the track aura' },
  { id: 'minimal', label: 'Minimal', note: 'Subtle track line on calm dark glass' },
  { id: 'ambient-orb', label: 'Ambient orb', note: 'Slow breathing light field with soft time' },
];

const QUICK_PRESETS: Array<{ name: string; desc: string; patch: Partial<PlayerSettings> }> = [
  {
    name: 'Liquid Cinema',
    desc: 'Glass, live video and bokeh',
    patch: {
      theme: 'liquid-glass',
      videoEnabled: true,
      wallpaperStyle: 'video',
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
    desc: 'Neon rim and fast beat snap',
    patch: {
      theme: 'neon-midnight',
      wallpaperStyle: 'video',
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
    desc: 'Matte surface and soft breath',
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
    desc: '30 fps canvas, lower GPU use',
    patch: {
      optimizedMode: true,
      videoEnabled: false,
      particlesEnabled: false,
      edgeIntensity: 0.75,
    },
  },
];

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Space'], label: 'Play or pause' },
  { keys: ['←', '→'], label: 'Previous or next track' },
  { keys: ['[', ']'], label: 'Switch player layout' },
  { keys: ['T'], label: 'Cycle theme' },
  { keys: ['V'], label: 'Video switcher' },
  { keys: ['G'], label: '3×3 visual grid' },
  { keys: ['P'], label: 'Playlists' },
  { keys: ['L'], label: 'Lyrics overlay' },
  { keys: ['D'], label: 'Clear desk' },
  { keys: ['F11'], label: 'Toggle fullscreen' },
  { keys: ['/'], label: 'Search' },
  { keys: ['?'], label: 'Shortcuts' },
];

const TAB_TO_DEFAULT_FOCUS: Record<TabId, ActiveFocus> = {
  look: 'look',
  glow: 'glow',
  clock: 'clock',
  media: 'video',
  standby: 'standby',
  app: 'playback',
};

const FOCUS_LABELS: Record<ActiveFocus, string> = {
  look: 'Look',
  glow: 'Edge glow',
  clock: 'Clock',
  video: 'Video',
  lyrics: 'Lyrics',
  standby: 'Standby',
  playback: 'Playback',
  accounts: 'Accounts',
};

const PLATFORM_NAMES: Record<ConnectedAccountSummary['platform'], string> = {
  spotify: 'Spotify',
  youtube: 'YouTube Music',
  deezer: 'Deezer',
};

function formatSyncTime(ts?: number): string {
  if (!ts) return 'Not synced yet';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Synced just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Synced ${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `Synced ${diffDay}d ago`;
}

function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2">
      <span className="text-[12px] font-medium text-white/55">{children}</span>
      {right}
    </div>
  );
}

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
        <div className="text-[13px] font-medium text-white/90 leading-snug">{label}</div>
        {hint && <div className="text-[11px] text-white/50 mt-0.5 leading-snug">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        style={{ backgroundColor: checked ? accentHex : 'rgba(255,255,255,0.14)' }}
        className="relative h-6 w-10 rounded-full transition-colors duration-150 shrink-0 p-0.5"
      >
        <span
          className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
            checked ? 'translate-x-4' : 'translate-x-0'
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
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="text-white/80 font-medium">{label}</span>
        <span className="font-mono-num text-[11px] text-white/50">{valueLabel}</span>
      </div>
      <input
        type="range"
        aria-label={label}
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

function Disclosure({
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  title: string;
  meta?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="shrink-0 rounded-[14px] border border-white/[0.08] bg-white/[0.025] overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13px] font-medium text-white/85 hover:bg-white/[0.04] transition-colors"
      >
        <span className="truncate">{title}</span>
        <span className="flex items-center gap-2 shrink-0">
          {meta && <span className="text-[11px] font-mono-num text-white/45">{meta}</span>}
          <ChevronDown
            className={`h-4 w-4 text-white/45 transition-transform duration-150 ${
              open ? 'rotate-180' : 'rotate-0'
            }`}
            strokeWidth={1.75}
          />
        </span>
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 pt-3 border-t border-white/[0.08] flex flex-col gap-3">
          {children}
        </div>
      )}
    </div>
  );
}

export function SettingsDrawer({
  open,
  settings,
  activeTrack,
  accentHex,
  stickers,
  connectedAccounts,
  syncingAccounts,
  desktopSettings = DEFAULT_DESKTOP_SETTINGS,
  isDesktopApp = false,
  isFullscreen = false,
  connectedRemotesCount = 0,
  onFocusChange,
  onUpdate,
  onUpdateDesktopSettings,
  onToggleFullscreen,
  onOpenLanRemote,
  onTogglePlatformLink,
  onOpenVideoSwitcher,
  onOpenPlaylists,
  onSyncAccounts,
  onEnterStandbyNow,
  onReplayOnboarding,
  onAddBuiltinSticker,
  onUploadStickerPhoto,
  onClearStickers,
  onResetAll,
  onClose,
}: Props) {
  const [tab, setTab] = useState<TabId>('look');
  const [liveFocus, setLiveFocus] = useState<ActiveFocus>('look');
  const [filter, setFilter] = useState('');

  // Collapsible disclosure states
  const [openLayerColors, setOpenLayerColors] = useState(false);
  const [openStickers, setOpenStickers] = useState(false);
  const [openAllGlows, setOpenAllGlows] = useState(false);
  const [openGlowTuning, setOpenGlowTuning] = useState(false);
  const [openLyricStyles, setOpenLyricStyles] = useState(false);
  const [openPlatformLinks, setOpenPlatformLinks] = useState(false);
  const [openLanguage, setOpenLanguage] = useState(false);
  const [openShortcuts, setOpenShortcuts] = useState(false);

  const stickerInputRef = useRef<HTMLInputElement | null>(null);
  const onFocusChangeRef = useRef(onFocusChange);
  onFocusChangeRef.current = onFocusChange;
  const wasOpenRef = useRef(false);

  const ui = getStrings(settings.language);

  const tabs: Array<{ id: TabId; label: string; icon: ReactNode; keywords: string }> = [
    {
      id: 'look',
      label: 'Look',
      icon: <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />,
      keywords:
        'look theme glass obsidian frosted neon velvet matte layout skin albums arc pearl dial studio spotlight vision tile showcase pocket lyrics lyric-stage color accent tint sticker photo preset vibe zoom scale size',
    },
    {
      id: 'glow',
      label: 'Glow',
      icon: <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />,
      keywords:
        'glow edge light perimeter particles bokeh speed reactivity softness intensity placement corners sides fire snow hearts aurora snakes lava prism matrix orbit breathing sparkles rain confetti laser',
    },
    {
      id: 'clock',
      label: 'Clock',
      icon: <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />,
      keywords:
        'clock time timepiece font glass condensed serif mono rounded outline size opacity position center left right date seconds 24h pill',
    },
    {
      id: 'media',
      label: 'Media',
      icon: <Film className="h-3.5 w-3.5" strokeWidth={1.75} />,
      keywords:
        'media video wallpaper mp4 dim blur ambient cinema nebula prism minimal pause lyrics synced album fisheye spread karaoke typewriter neon echo glitch wave spotlight flip subtitles fallback light beams spotlights aurora waves halo parallax effect basic motion',
    },
    {
      id: 'standby',
      label: 'Standby',
      icon: <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />,
      keywords: 'standby idle screensaver sleep timer timeout clock minimal ambient orb',
    },
    {
      id: 'app',
      label: 'App',
      icon: <Sliders className="h-3.5 w-3.5" strokeWidth={1.75} />,
      keywords:
        'app accounts connect spotify youtube apple soundcloud amazon deezer sync playlist smart shuffle playback start 15s battery saver optimized dock badge icon language english shortcuts keyboard onboarding reset windows startup minimized tray fullscreen always on top awake media keys android phone tablet wifi lan remote',
    },
  ];

  const q = filter.trim().toLowerCase();
  const visibleTabs = q
    ? tabs.filter((t) => t.label.toLowerCase().includes(q) || t.keywords.includes(q))
    : tabs;

  const activeTab: TabId = visibleTabs.some((t) => t.id === tab) ? tab : visibleTabs[0]?.id ?? 'look';

  // Keep liveFocus aligned whenever search switches the visible tab
  useEffect(() => {
    if (!open) return;
    const expected = TAB_TO_DEFAULT_FOCUS[activeTab];
    setLiveFocus((prev) => {
      if (activeTab === 'media' && (prev === 'video' || prev === 'lyrics')) return prev;
      if (activeTab === 'app' && (prev === 'playback' || prev === 'accounts')) return prev;
      return expected;
    });
  }, [activeTab, open]);

  // Notify parent of focus target on open/change/close/unmount
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      onFocusChangeRef.current(liveFocus);
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      onFocusChangeRef.current(null);
    }
  }, [open, liveFocus]);

  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        onFocusChangeRef.current(null);
      }
    };
  }, []);

  if (!open) return null;

  const selectTab = (next: TabId) => {
    setTab(next);
    setLiveFocus(TAB_TO_DEFAULT_FOCUS[next]);
  };

  // Auto-open relevant disclosures when filtering by their keywords
  const showLayerColors =
    openLayerColors || (q.length > 0 && /(edge|clock|lyrics|tint|layer|color)/.test(q));
  const showStickers = openStickers || (q.length > 0 && /(sticker|photo|cutout)/.test(q));
  const showAllGlows =
    openAllGlows ||
    (q.length > 0 &&
      EDGE_LIGHT_META.some(
        (e) => !POPULAR_EDGE_STYLES.includes(e.id) && (e.id.includes(q) || e.label.toLowerCase().includes(q)),
      ));
  const showGlowTuning = openGlowTuning || (q.length > 0 && /(speed|softness|size)/.test(q));
  const showLyricStyles =
    openLyricStyles ||
    (q.length > 0 && LYRIC_STYLES.some((s) => s.id.includes(q) || s.label.toLowerCase().includes(q)));
  const showPlatformLinks =
    openPlatformLinks || (q.length > 0 && /(spotify|youtube|apple|soundcloud|amazon|platform)/.test(q));
  const showLanguage = openLanguage || (q.length > 0 && /(lang|english|espan|fran|deut|port|turk)/.test(q));
  const showShortcuts = openShortcuts || (q.length > 0 && /(short|key|space|help)/.test(q));

  const extraEdgeStyles = EDGE_LIGHT_META.filter((e) => !POPULAR_EDGE_STYLES.includes(e.id));
  const popularEdgeStyles = EDGE_LIGHT_META.filter((e) => POPULAR_EDGE_STYLES.includes(e.id));
  const activeLyricLabel =
    LYRIC_STYLES.find((s) => s.id === settings.lyricsStyle)?.label ?? settings.lyricsStyle;
  const activeLanguageLabel =
    LANGUAGE_META.find((l) => l.id === settings.language)?.label ?? settings.language;
  const enabledPlatformCount = STREAMING_PLATFORMS.filter((p) => settings.linkedPlatforms[p.id]).length;

  return (
    <aside
      role="dialog"
      aria-label={ui.settings}
      className="fixed inset-y-3 right-3 z-50 w-[calc(100vw-24px)] max-w-[396px] inspector-dock rounded-[24px] flex flex-col overflow-hidden"
    >
        {/* Compact Header */}
        <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-3 border-b border-white/[0.08] shrink-0">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-white/95 leading-tight">Settings</h2>
            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-white/55">
              <span
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: accentHex }}
                aria-hidden="true"
              />
              <span className="truncate">Live preview · {FOCUS_LABELS[liveFocus]}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="h-8 w-8 rounded-[10px] border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.09] text-white/75 hover:text-white flex items-center justify-center transition-colors shrink-0"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Search & 6-tab Navigation */}
        <div className="px-4 pt-3 pb-3 flex flex-col gap-2.5 border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2 h-9 rounded-[10px] bg-white/[0.04] border border-white/[0.08] px-3 focus-within:border-white/25 transition-colors">
            <Search className="h-3.5 w-3.5 text-white/45 shrink-0" strokeWidth={1.75} />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find a setting"
              aria-label="Find a setting"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-white/40 focus:outline-none"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                aria-label="Clear search"
                className="text-white/45 hover:text-white/80 transition-colors"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>

          <nav
            aria-label="Settings sections"
            className="grid grid-cols-3 gap-1 p-1 rounded-[14px] bg-white/[0.03] border border-white/[0.08]"
          >
            {tabs.map((t) => {
              const active = t.id === activeTab && visibleTabs.some((v) => v.id === t.id);
              const dimmed = q.length > 0 && !visibleTabs.some((v) => v.id === t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTab(t.id)}
                  aria-pressed={active}
                  style={
                    active
                      ? {
                          backgroundColor: 'rgba(255,255,255,0.1)',
                          borderColor: 'rgba(255,255,255,0.14)',
                        }
                      : undefined
                  }
                  className={`h-8 rounded-[10px] border px-2 flex items-center justify-center gap-1.5 text-[12px] font-medium transition-colors ${
                    active
                      ? 'text-white'
                      : dimmed
                        ? 'border-transparent text-white/25 hover:text-white/55'
                        : 'border-transparent text-white/60 hover:text-white/90 hover:bg-white/[0.04]'
                  }`}
                >
                  <span style={active ? { color: accentHex } : undefined} className="shrink-0">
                    {t.icon}
                  </span>
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
          <div className="flex flex-col gap-5">
          {q.length > 0 && visibleTabs.length === 0 ? (
            <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-5 text-center">
              <div className="text-[13px] font-medium text-white/85">No matching settings</div>
              <div className="text-[12px] text-white/45 mt-1">
                Try searching for clock, glow, lyrics, standby, or shuffle
              </div>
            </div>
          ) : null}

          {/* LOOK TAB */}
          {activeTab === 'look' && visibleTabs.length > 0 && (
            <>
              <div>
                <SectionLabel>Quick presets</SectionLabel>
                <div className="grid grid-cols-2 gap-2">
                  {QUICK_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => onUpdate(preset.patch)}
                      className="rounded-[12px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] p-3 text-left transition-colors"
                    >
                      <div className="text-[12px] font-medium text-white/95">{preset.name}</div>
                      <div className="text-[11px] text-white/45 mt-0.5 leading-snug">{preset.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <SectionLabel>Surface theme</SectionLabel>
                <div className="grid grid-cols-2 gap-2">
                  {THEME_META.map((th) => {
                    const active = settings.theme === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => onUpdate({ theme: th.id })}
                        style={
                          active
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                            : undefined
                        }
                        className="rounded-[12px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-2.5 py-2 text-left flex items-center gap-2.5 transition-colors"
                      >
                        <span
                          className="h-5 w-5 rounded-[6px] border border-white/20 shrink-0"
                          style={{
                            background: `linear-gradient(135deg, ${th.preview[0]}, ${th.preview[1]})`,
                          }}
                        />
                        <span className="text-[12px] font-medium text-white/90 truncate flex-1">
                          {th.name}
                        </span>
                        {active && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: accentHex }}
                            strokeWidth={2}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <SectionLabel
                  right={
                    <span className="text-[11px] font-mono-num text-white/40">
                      {SKIN_META.length} layouts
                    </span>
                  }
                >
                  Player layout
                </SectionLabel>
                <div className="grid grid-cols-2 gap-1.5">
                  {SKIN_META.map((skin) => {
                    const active = settings.skin === skin.id;
                    return (
                      <button
                        key={skin.id}
                        type="button"
                        onClick={() => onUpdate({ skin: skin.id })}
                        style={
                          active
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                            : undefined
                        }
                        className="h-8 rounded-[10px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-3 flex items-center justify-between gap-2 text-[12px] font-medium transition-colors"
                      >
                        <span className={active ? 'text-white' : 'text-white/75'}>{skin.name}</span>
                        {active && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: accentHex }}
                            strokeWidth={2}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 text-[12px] flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-medium text-white/90">Interface zoom</div>
                    <div className="text-[11px] text-white/45">Ctrl + / − / 0 or Ctrl + Scroll</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdate({
                          uiZoom: Math.round(Math.max(0.75, (settings.uiZoom ?? 1) - 0.05) * 100) / 100,
                        })
                      }
                      aria-label="Zoom out"
                      className="h-7 w-7 rounded-[8px] border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] text-white/85 font-medium transition-colors"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdate({ uiZoom: 1 })}
                      title="Reset to 100%"
                      className="h-7 px-2 rounded-[8px] border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] text-[11px] font-mono-num text-white/90 transition-colors min-w-[48px]"
                    >
                      {Math.round((settings.uiZoom ?? 1) * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdate({
                          uiZoom: Math.round(Math.min(1.5, (settings.uiZoom ?? 1) + 0.05) * 100) / 100,
                        })
                      }
                      aria-label="Zoom in"
                      className="h-7 w-7 rounded-[8px] border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] text-white/85 font-medium transition-colors"
                    >
                      +
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  value={settings.uiZoom ?? 1}
                  onChange={(e) => onUpdate({ uiZoom: Number(e.target.value) })}
                  aria-label="Interface zoom"
                  style={{ accentColor: accentHex }}
                  className="w-full h-1.5 rounded-full bg-white/15 cursor-pointer"
                />
              </div>

              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 text-[12px]">
                <ColorPickerRow
                  label="Accent color"
                  value={settings.accentColorChoice}
                  track={activeTrack}
                  onChange={(c) => onUpdate({ accentColorChoice: c })}
                />
              </div>

              <div className="flex flex-col gap-2">
                <Disclosure
                  title="Per-layer colors"
                  meta="4 layers"
                  open={showLayerColors}
                  onToggle={() => setOpenLayerColors((v) => !v)}
                >
                  <div className="flex flex-col gap-4 text-[12px]">
                    <ColorPickerRow
                      label="Edge glow primary"
                      value={settings.edgeColorChoice}
                      track={activeTrack}
                      onChange={(c) => onUpdate({ edgeColorChoice: c })}
                    />
                    <ColorPickerRow
                      label="Edge glow secondary"
                      value={settings.edgeSecondaryChoice}
                      track={activeTrack}
                      onChange={(c) => onUpdate({ edgeSecondaryChoice: c })}
                    />
                    <ColorPickerRow
                      label="Clock tint"
                      value={settings.clockColorChoice}
                      track={activeTrack}
                      onChange={(c) => onUpdate({ clockColorChoice: c })}
                    />
                    <ColorPickerRow
                      label="Lyrics highlight"
                      value={settings.lyricsColorChoice}
                      track={activeTrack}
                      onChange={(c) => onUpdate({ lyricsColorChoice: c })}
                    />
                  </div>
                </Disclosure>

                <Disclosure
                  title="Desktop stickers"
                  meta={`${stickers.length} placed`}
                  open={showStickers}
                  onToggle={() => setOpenStickers((v) => !v)}
                >
                  <SwitchRow
                    label="Show placed stickers"
                    checked={settings.stickersEnabled}
                    accentHex={accentHex}
                    onChange={(v) => onUpdate({ stickersEnabled: v })}
                  />

                  <div className="grid grid-cols-5 gap-1.5">
                    {BUILTIN_STICKERS.map((st) => (
                      <button
                        key={st.label}
                        type="button"
                        onClick={() => onAddBuiltinSticker(st.label, st.imageUrl)}
                        className="rounded-[10px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] p-2 flex flex-col items-center gap-1 transition-colors"
                      >
                        <img src={st.imageUrl} alt={st.label} className="h-8 w-8 object-contain" />
                        <span className="text-[10px] text-white/65 truncate max-w-full">
                          {st.label}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => stickerInputRef.current?.click()}
                      className="flex-1 h-8 rounded-[10px] bg-white text-[#0b0e14] hover:bg-white/90 text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Upload photo cutout
                    </button>
                    {stickers.length > 0 && (
                      <button
                        type="button"
                        onClick={onClearStickers}
                        className="h-8 rounded-[10px] border border-rose-400/25 bg-rose-500/10 hover:bg-rose-500/20 px-3 text-[12px] font-medium text-rose-300 transition-colors"
                      >
                        Clear
                      </button>
                    )}
                  </div>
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
                </Disclosure>
              </div>
            </>
          )}

          {/* GLOW TAB */}
          {activeTab === 'glow' && visibleTabs.length > 0 && (
            <>
              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3">
                <SwitchRow
                  label="Screen edge glow"
                  hint="Beat-reactive perimeter light matching the track"
                  checked={settings.edgeLightEnabled}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ edgeLightEnabled: v })}
                />
                <div className="border-t border-white/[0.08]" />
                <SwitchRow
                  label="Sync lights to music video"
                  hint="Edges shift live with colors from the playing video"
                  checked={settings.edgeSyncToVideo}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ edgeSyncToVideo: v })}
                />
                <div className="border-t border-white/[0.08]" />
                <SwitchRow
                  label="Glowing bokeh particles"
                  hint="Floating light orbs that pulse with the beat"
                  checked={settings.particlesEnabled}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ particlesEnabled: v })}
                />
              </div>

              <div>
                <SectionLabel>Popular styles</SectionLabel>
                <div className="grid grid-cols-2 gap-1.5">
                  {popularEdgeStyles.map((item) => {
                    const active = settings.edgeStyle === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdate({ edgeStyle: item.id, edgeLightEnabled: true })}
                        style={
                          active
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                            : undefined
                        }
                        className="h-8 rounded-[10px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-3 flex items-center justify-between gap-2 text-[12px] font-medium transition-colors"
                      >
                        <span className={active ? 'text-white truncate' : 'text-white/75 truncate'}>
                          {item.label}
                        </span>
                        {active && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: accentHex }}
                            strokeWidth={2}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Disclosure
                title="All 22 edge styles"
                meta={`+${extraEdgeStyles.length} more`}
                open={showAllGlows}
                onToggle={() => setOpenAllGlows((v) => !v)}
              >
                <div className="grid grid-cols-2 gap-1.5">
                  {extraEdgeStyles.map((item) => {
                    const active = settings.edgeStyle === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdate({ edgeStyle: item.id, edgeLightEnabled: true })}
                        style={
                          active
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                            : undefined
                        }
                        className="h-8 rounded-[10px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-2.5 flex items-center justify-between gap-2 text-[12px] font-medium transition-colors"
                      >
                        <span className={active ? 'text-white truncate' : 'text-white/75 truncate'}>
                          {item.label}
                        </span>
                        {active && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: accentHex }}
                            strokeWidth={2}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </Disclosure>

              <div>
                <SectionLabel>Edge placement</SectionLabel>
                <div className="grid grid-cols-5 gap-1 p-1 rounded-[12px] bg-white/[0.03] border border-white/[0.08]">
                  {EDGE_PLACEMENTS.map((p) => {
                    const active = settings.edgePlacement === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onUpdate({ edgePlacement: p })}
                        style={
                          active
                            ? { backgroundColor: `${accentHex}22`, borderColor: `${accentHex}66` }
                            : undefined
                        }
                        className={`h-7 rounded-[8px] border capitalize text-[11px] font-medium transition-colors ${
                          active
                            ? 'text-white'
                            : 'border-transparent text-white/60 hover:text-white/90 hover:bg-white/[0.04]'
                        }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3.5">
                <SliderRow
                  label="Glow intensity"
                  valueLabel={`${Math.round(settings.edgeIntensity * 100)}%`}
                  min={0.3}
                  max={1.6}
                  step={0.05}
                  value={settings.edgeIntensity}
                  onChange={(v) => onUpdate({ edgeIntensity: v })}
                />
                <SliderRow
                  label="Beat reactivity"
                  valueLabel={`${settings.edgeReactivity.toFixed(2)}×`}
                  min={0.2}
                  max={2.5}
                  step={0.05}
                  value={settings.edgeReactivity}
                  onChange={(v) => onUpdate({ edgeReactivity: v })}
                />
                <SliderRow
                  label="Particle count"
                  valueLabel={`${settings.edgeParticles}`}
                  min={0}
                  max={100}
                  step={5}
                  value={settings.edgeParticles}
                  onChange={(v) => onUpdate({ edgeParticles: v })}
                />
              </div>

              <Disclosure
                title="Motion & softness"
                meta={`${settings.edgeSpeed.toFixed(1)}× · ${settings.edgeSoftness}px`}
                open={showGlowTuning}
                onToggle={() => setOpenGlowTuning((v) => !v)}
              >
                <SliderRow
                  label="Animation speed"
                  valueLabel={`${settings.edgeSpeed.toFixed(2)}×`}
                  min={0.4}
                  max={3.0}
                  step={0.05}
                  value={settings.edgeSpeed}
                  onChange={(v) => onUpdate({ edgeSpeed: v })}
                />
                <SliderRow
                  label="Glow softness"
                  valueLabel={`${settings.edgeSoftness}px`}
                  min={8}
                  max={72}
                  value={settings.edgeSoftness}
                  onChange={(v) => onUpdate({ edgeSoftness: v })}
                />
                <SliderRow
                  label="Particle glow size"
                  valueLabel={`${settings.particleGlowSize.toFixed(2)}×`}
                  min={0.6}
                  max={2.2}
                  step={0.05}
                  value={settings.particleGlowSize}
                  onChange={(v) => onUpdate({ particleGlowSize: v })}
                />
              </Disclosure>
            </>
          )}

          {/* CLOCK TAB */}
          {activeTab === 'clock' && visibleTabs.length > 0 && (
            <>
              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5">
                <SwitchRow
                  label="Show desktop clock"
                  hint="Framed live in the viewport while you adjust"
                  checked={settings.clockEnabled}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ clockEnabled: v })}
                />
              </div>

              <div>
                <SectionLabel>Typeface</SectionLabel>
                <div className="grid grid-cols-2 gap-2">
                  {CLOCK_FONT_META.map((f) => {
                    const active = settings.clockFont === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onUpdate({ clockFont: f.id, clockEnabled: true })}
                        style={
                          active
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                            : undefined
                        }
                        className="rounded-[12px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-3 py-2 text-left transition-colors"
                      >
                        <div className="text-[12px] font-medium text-white/95 truncate">
                          {f.label}
                        </div>
                        <div className="text-[11px] text-white/45 mt-0.5 truncate">{f.note}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3.5">
                <SliderRow
                  label="Clock size"
                  valueLabel={`${settings.clockSize}px`}
                  min={64}
                  max={168}
                  value={settings.clockSize}
                  onChange={(v) => onUpdate({ clockSize: v })}
                />
                <SliderRow
                  label="Clock opacity"
                  valueLabel={`${Math.round(settings.clockOpacity * 100)}%`}
                  min={0.25}
                  max={1}
                  step={0.05}
                  value={settings.clockOpacity}
                  onChange={(v) => onUpdate({ clockOpacity: v })}
                />
              </div>

              <div>
                <SectionLabel>Position</SectionLabel>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-[12px] bg-white/[0.03] border border-white/[0.08]">
                  {CLOCK_POSITIONS.map((pos) => {
                    const active = settings.clockPosition === pos;
                    return (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => onUpdate({ clockPosition: pos })}
                        style={
                          active
                            ? { backgroundColor: `${accentHex}22`, borderColor: `${accentHex}66` }
                            : undefined
                        }
                        className={`h-7 rounded-[8px] border capitalize text-[11px] font-medium transition-colors ${
                          active
                            ? 'text-white'
                            : 'border-transparent text-white/60 hover:text-white/90 hover:bg-white/[0.04]'
                        }`}
                      >
                        {pos}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-2.5">
                <SwitchRow
                  label="Glass pill frame"
                  checked={settings.clockGlassPill}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ clockGlassPill: v })}
                />
                <div className="border-t border-white/[0.08]" />
                <SwitchRow
                  label="Show date"
                  checked={settings.clockShowDate}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ clockShowDate: v })}
                />
                <div className="border-t border-white/[0.08]" />
                <SwitchRow
                  label="Show seconds"
                  checked={settings.clockShowSeconds}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ clockShowSeconds: v })}
                />
                <div className="border-t border-white/[0.08]" />
                <SwitchRow
                  label="24-hour clock"
                  checked={settings.clock24h}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ clock24h: v })}
                />
              </div>
            </>
          )}

          {/* MEDIA TAB (Video + Lyrics with independent live preview focus) */}
          {activeTab === 'media' && visibleTabs.length > 0 && (
            <>
              <div
                onPointerDown={() => setLiveFocus('video')}
                className="flex flex-col gap-3"
              >
                <SectionLabel
                  right={
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenVideoSwitcher();
                      }}
                      className="h-7 rounded-[8px] bg-white text-[#0b0e14] hover:bg-white/90 px-2.5 text-[11px] font-medium transition-colors"
                    >
                      Switch video / MP4
                    </button>
                  }
                >
                  Live video wallpaper
                </SectionLabel>

                <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3">
                  <SwitchRow
                    label="Enable live video"
                    hint="Music video or custom MP4 behind the player"
                    checked={settings.videoEnabled}
                    accentHex={accentHex}
                    onChange={(v) => {
                      setLiveFocus('video');
                      onUpdate({ videoEnabled: v });
                    }}
                  />
                  <div className="border-t border-white/[0.08]" />
                  <SwitchRow
                    label="Fade out when paused"
                    checked={settings.videoPauseOnAudioPause}
                    accentHex={accentHex}
                    onChange={(v) => {
                      setLiveFocus('video');
                      onUpdate({ videoPauseOnAudioPause: v });
                    }}
                  />
                  <div className="border-t border-white/[0.08] pt-3 flex flex-col gap-3.5">
                    <SliderRow
                      label="Readability dim"
                      valueLabel={`${Math.round(settings.videoDim * 100)}%`}
                      min={0.15}
                      max={0.85}
                      step={0.05}
                      value={settings.videoDim}
                      onChange={(v) => {
                        setLiveFocus('video');
                        onUpdate({ videoDim: v });
                      }}
                    />
                    <SliderRow
                      label="Soft blur"
                      valueLabel={`${settings.videoBlur}px`}
                      min={0}
                      max={16}
                      value={settings.videoBlur}
                      onChange={(v) => {
                        setLiveFocus('video');
                        onUpdate({ videoBlur: v });
                      }}
                    />
                  </div>
                </div>

                <div>
                  <SectionLabel>Animated fallback scene</SectionLabel>
                  <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3">
                    <SwitchRow
                      label="Always use animated scene"
                      hint="Use animated light beams & visuals even when a music video exists"
                      checked={settings.alwaysUseFallbackScene}
                      accentHex={accentHex}
                      onChange={(v) => {
                        setLiveFocus('video');
                        onUpdate(
                          v
                            ? { alwaysUseFallbackScene: true, wallpaperStyle: 'video' }
                            : { alwaysUseFallbackScene: false },
                        );
                      }}
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      {FALLBACK_SCENE_META.map((sc) => {
                        const active = settings.fallbackScene === sc.id;
                        return (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => {
                              setLiveFocus('video');
                              onUpdate({ fallbackScene: sc.id, wallpaperStyle: 'video' });
                            }}
                            style={
                              active
                                ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                                : undefined
                            }
                            className="rounded-[10px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-2.5 py-2 text-left transition-colors"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[12px] font-medium text-white/90 truncate">{sc.label}</span>
                              {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} strokeWidth={2} />}
                            </div>
                            <div className="text-[10px] text-white/45 mt-0.5 truncate">{sc.subtitle}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div>
                  <SectionLabel>Motion FX over videos</SectionLabel>
                  <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3">
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-white/[0.03] border border-white/[0.08]">
                      {(
                        [
                          { id: 'auto', label: 'Basic only' },
                          { id: 'always', label: 'All videos' },
                          { id: 'off', label: 'Off' },
                        ] as Array<{ id: VideoFxMode; label: string }>
                      ).map((mode) => {
                        const active = settings.videoFxMode === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => {
                              setLiveFocus('video');
                              onUpdate({ videoFxMode: mode.id });
                            }}
                            style={
                              active
                                ? { backgroundColor: `${accentHex}22`, borderColor: `${accentHex}66` }
                                : undefined
                            }
                            className={`h-7 rounded-[7px] border text-[11px] font-medium transition-colors ${
                              active
                                ? 'text-white'
                                : 'border-transparent text-white/60 hover:text-white/90 hover:bg-white/[0.04]'
                            }`}
                          >
                            {mode.label}
                          </button>
                        );
                      })}
                    </div>

                    {settings.videoFxMode !== 'off' && (
                      <div className="grid grid-cols-2 gap-1.5">
                        {VIDEO_FX_META.map((fx) => {
                          const active = settings.videoFxStyle === fx.id;
                          return (
                            <button
                              key={fx.id}
                              type="button"
                              onClick={() => {
                                setLiveFocus('video');
                                onUpdate({ videoFxStyle: fx.id });
                              }}
                              style={
                                active
                                  ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                                  : undefined
                              }
                              className="h-8 rounded-[10px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-2.5 flex items-center justify-between gap-1.5 text-[11px] font-medium transition-colors"
                            >
                              <span className={active ? 'text-white truncate' : 'text-white/75 truncate'}>
                                {fx.label}
                              </span>
                              {active && <Check className="h-3 w-3 shrink-0" style={{ color: accentHex }} strokeWidth={2} />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="hidden">
                  {WALLPAPERS.length}
                </div>
              </div>

              <div className="border-t border-white/[0.08]" />

              <div
                onPointerDown={() => setLiveFocus('lyrics')}
                className="flex flex-col gap-3"
              >
                <SectionLabel>Synced lyrics</SectionLabel>
                <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3">
                  <SwitchRow
                    label="Synced lyrics overlay"
                    hint="Live scrolling lyrics over the stage"
                    checked={settings.lyricsEnabled}
                    accentHex={accentHex}
                    onChange={(v) => {
                      setLiveFocus('lyrics');
                      onUpdate({ lyricsEnabled: v });
                    }}
                  />
                  <div className="border-t border-white/[0.08]" />
                  <SwitchRow
                    label="Show album cover beside lyrics"
                    checked={settings.lyricsShowAlbum}
                    accentHex={accentHex}
                    onChange={(v) => {
                      setLiveFocus('lyrics');
                      onUpdate({ lyricsShowAlbum: v });
                    }}
                  />
                </div>

                <Disclosure
                  title="All 14 lyric styles"
                  meta={activeLyricLabel}
                  open={showLyricStyles}
                  onToggle={() => {
                    setLiveFocus('lyrics');
                    setOpenLyricStyles((v) => !v);
                  }}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    {LYRIC_STYLES.map((s) => {
                      const active = settings.lyricsStyle === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setLiveFocus('lyrics');
                            onUpdate({ lyricsStyle: s.id, lyricsEnabled: true });
                          }}
                          style={
                            active
                              ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                              : undefined
                          }
                          className="h-8 rounded-[10px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-2.5 flex items-center justify-between gap-2 text-[12px] font-medium transition-colors"
                        >
                          <span className={active ? 'text-white truncate' : 'text-white/75 truncate'}>
                            {s.label}
                          </span>
                          {active && (
                            <Check
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: accentHex }}
                              strokeWidth={2}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </Disclosure>
              </div>
            </>
          )}

          {/* STANDBY TAB */}
          {activeTab === 'standby' && visibleTabs.length > 0 && (
            <>
              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5">
                <SwitchRow
                  label="Automatic standby screen"
                  hint="Activates when playback is paused and the desk is idle"
                  checked={settings.standbyEnabled}
                  accentHex={accentHex}
                  onChange={(v) => onUpdate({ standbyEnabled: v })}
                />
              </div>

              <div>
                <SectionLabel
                  right={
                    <span className="text-[11px] font-mono-num text-white/45">
                      After {settings.standbyTimeoutMin}m
                    </span>
                  }
                >
                  Idle timer
                </SectionLabel>
                <div className="grid grid-cols-6 gap-1 p-1 rounded-[12px] bg-white/[0.03] border border-white/[0.08]">
                  {STANDBY_TIMEOUTS.map((mins) => {
                    const active = settings.standbyTimeoutMin === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => onUpdate({ standbyTimeoutMin: mins, standbyEnabled: true })}
                        style={
                          active
                            ? { backgroundColor: `${accentHex}22`, borderColor: `${accentHex}66` }
                            : undefined
                        }
                        className={`h-7 rounded-[8px] border font-mono-num text-[11px] font-medium transition-colors ${
                          active
                            ? 'text-white'
                            : 'border-transparent text-white/60 hover:text-white/90 hover:bg-white/[0.04]'
                        }`}
                      >
                        {mins}m
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <SectionLabel>Standby style</SectionLabel>
                <div className="flex flex-col gap-1.5">
                  {STANDBY_STYLES.map((st) => {
                    const active = settings.standbyStyle === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => onUpdate({ standbyStyle: st.id })}
                        style={
                          active
                            ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                            : undefined
                        }
                        className="rounded-[12px] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] px-3 py-2.5 text-left flex items-center justify-between gap-3 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-white/95">{st.label}</div>
                          <div className="text-[11px] text-white/45 mt-0.5">{st.note}</div>
                        </div>
                        {active && (
                          <Check
                            className="h-4 w-4 shrink-0"
                            style={{ color: accentHex }}
                            strokeWidth={2}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={onEnterStandbyNow}
                className="h-9 rounded-[10px] bg-white text-[#0b0e14] hover:bg-white/90 px-4 text-[13px] font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <Moon className="h-4 w-4" strokeWidth={1.75} />
                Enter standby now
              </button>

              <p className="text-[11px] text-white/45 leading-relaxed">
                Standby is previewing live on the left while this tab is open. Move the pointer or press any key to wake once active.
              </p>
            </>
          )}

          {/* APP TAB (Accounts + Playback + Language + Shortcuts + Reset) */}
          {activeTab === 'app' && visibleTabs.length > 0 && (
            <>
              {/* Connected Accounts */}
              <div
                onPointerDown={() => setLiveFocus('accounts')}
                className="flex flex-col gap-2.5"
              >
                <SectionLabel
                  right={
                    <span className="text-[11px] font-mono-num text-white/45">
                      {connectedAccounts.length} connected
                    </span>
                  }
                >
                  Personal accounts
                </SectionLabel>

                <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3">
                  {connectedAccounts.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      {connectedAccounts.map((acc) => (
                        <div
                          key={acc.id}
                          className="flex items-center gap-2.5 rounded-[10px] border border-white/[0.06] bg-white/[0.03] px-2.5 py-2"
                        >
                          {acc.avatarUrl ? (
                            <img
                              src={acc.avatarUrl}
                              alt={acc.displayName}
                              className="h-7 w-7 rounded-full object-cover shrink-0 border border-white/15"
                            />
                          ) : (
                            <PlatformIcon source={acc.platform} className="h-6 w-6 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-medium text-white/90 truncate">
                              {acc.displayName}
                            </div>
                            <div className="text-[11px] text-white/45 truncate">
                              {PLATFORM_NAMES[acc.platform]} · {acc.handle} ·{' '}
                              {formatSyncTime(acc.lastSyncedAt)}
                            </div>
                          </div>
                          <PlatformIcon source={acc.platform} className="h-4 w-4 shrink-0 opacity-85" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[12px] text-white/55 leading-relaxed">
                      Connect Spotify, YouTube Music, or Deezer to pull your playlists and keep them synced.
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPlaylists('accounts');
                      }}
                      className="flex-1 h-8 rounded-[10px] bg-white text-[#0b0e14] hover:bg-white/90 px-3 text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {connectedAccounts.length > 0 ? 'Manage accounts' : 'Connect account'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPlaylists('playlists');
                      }}
                      className="h-8 rounded-[10px] border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-2.5 text-[12px] font-medium text-white/85 flex items-center gap-1.5 transition-colors"
                    >
                      <ListMusic className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Playlists
                    </button>
                    {connectedAccounts.length > 0 && (
                      <button
                        type="button"
                        disabled={syncingAccounts}
                        onClick={onSyncAccounts}
                        aria-label="Sync connected accounts"
                        title="Sync connected accounts"
                        className="h-8 w-8 rounded-[10px] border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-50 text-white/80 flex items-center justify-center transition-colors shrink-0"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${syncingAccounts ? 'animate-spin' : ''}`}
                          strokeWidth={1.75}
                        />
                      </button>
                    )}
                  </div>
                </div>

                <Disclosure
                  title="Platform search links"
                  meta={`${enabledPlatformCount}/${STREAMING_PLATFORMS.length}`}
                  open={showPlatformLinks}
                  onToggle={() => {
                    setLiveFocus('accounts');
                    setOpenPlatformLinks((v) => !v);
                  }}
                >
                  <div className="flex flex-col gap-1.5">
                    {STREAMING_PLATFORMS.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center gap-2.5 rounded-[10px] bg-white/[0.025] px-2.5 py-1.5 border border-white/[0.06]"
                      >
                        <PlatformIcon source={p.id} className="h-4 w-4 shrink-0" />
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
                </Disclosure>
              </div>

              {/* Windows, Display & Android Remote */}
              <div
                onPointerDown={() => setLiveFocus('playback')}
                className="flex flex-col gap-2.5"
              >
                <SectionLabel
                  right={
                    <span className="text-[11px] text-white/45 flex items-center gap-1">
                      <Monitor className="h-3 w-3" />
                      {isDesktopApp ? 'Windows app' : 'Web'}
                    </span>
                  }
                >
                  Windows &amp; display
                </SectionLabel>
                <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    {onToggleFullscreen && (
                      <button
                        type="button"
                        onClick={onToggleFullscreen}
                        className="flex-1 h-8 rounded-[10px] border border-white/[0.1] bg-white/[0.05] hover:bg-white/[0.1] px-3 text-[12px] font-medium text-white flex items-center justify-center gap-1.5 transition-colors"
                      >
                        {isFullscreen ? (
                          <>
                            <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Exit fullscreen
                          </>
                        ) : (
                          <>
                            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Fullscreen (F11)
                          </>
                        )}
                      </button>
                    )}
                    {onOpenLanRemote && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenLanRemote();
                        }}
                        className="flex-1 h-8 rounded-[10px] border border-white/[0.1] bg-white/[0.05] hover:bg-white/[0.1] px-3 text-[12px] font-medium text-white flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Wifi className="h-3.5 w-3.5" style={{ color: accentHex }} strokeWidth={1.75} />
                        Android remote{connectedRemotesCount > 0 ? ` (${connectedRemotesCount})` : ''}
                      </button>
                    )}
                  </div>

                  {isDesktopApp && onUpdateDesktopSettings && (
                    <>
                      <div className="border-t border-white/[0.08]" />
                      <SwitchRow
                        label="Launch at Windows startup"
                        hint="Starts Cadence automatically when you sign in to Windows"
                        checked={desktopSettings.launchAtStartup}
                        accentHex={accentHex}
                        onChange={(v) => onUpdateDesktopSettings({ launchAtStartup: v })}
                      />
                      <div className="border-t border-white/[0.08]" />
                      <SwitchRow
                        label="Start minimized to tray"
                        hint="Opens quietly in the Windows taskbar tray without popping up"
                        checked={desktopSettings.startMinimized}
                        accentHex={accentHex}
                        onChange={(v) => onUpdateDesktopSettings({ startMinimized: v })}
                      />
                      <div className="border-t border-white/[0.08]" />
                      <SwitchRow
                        label="Minimize to tray on close"
                        hint="Closing the window keeps music playing in the background tray"
                        checked={desktopSettings.minimizeToTrayOnClose}
                        accentHex={accentHex}
                        onChange={(v) => onUpdateDesktopSettings({ minimizeToTrayOnClose: v })}
                      />
                      <div className="border-t border-white/[0.08]" />
                      <SwitchRow
                        label="Always on top"
                        hint="Pin Cadence above other Windows apps"
                        checked={desktopSettings.alwaysOnTop}
                        accentHex={accentHex}
                        onChange={(v) => onUpdateDesktopSettings({ alwaysOnTop: v })}
                      />
                      <div className="border-t border-white/[0.08]" />
                      <SwitchRow
                        label="Keep screen awake while playing"
                        hint="Prevents display sleep during ambient sessions"
                        checked={desktopSettings.preventSleepWhilePlaying}
                        accentHex={accentHex}
                        onChange={(v) => onUpdateDesktopSettings({ preventSleepWhilePlaying: v })}
                      />
                      <div className="border-t border-white/[0.08]" />
                      <SwitchRow
                        label="Hardware media keys"
                        hint="Control Play/Pause and Next/Prev from keyboard media keys"
                        checked={desktopSettings.globalMediaKeys}
                        accentHex={accentHex}
                        onChange={(v) => onUpdateDesktopSettings({ globalMediaKeys: v })}
                      />
                    </>
                  )}
                </div>
              </div>

              {/* Playback & Performance */}
              <div
                onPointerDown={() => setLiveFocus('playback')}
                className="flex flex-col gap-2.5"
              >
                <SectionLabel>Playback & performance</SectionLabel>
                <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] p-3.5 flex flex-col gap-3">
                  <SwitchRow
                    label="Smart shuffle"
                    hint="Queues similar discoveries automatically when your list runs low"
                    checked={settings.smartShuffle}
                    accentHex={accentHex}
                    onChange={(v) => {
                      setLiveFocus('playback');
                      onUpdate({ smartShuffle: v });
                    }}
                  />
                  <div className="border-t border-white/[0.08]" />
                  <SwitchRow
                    label="Start songs at 0:15"
                    hint="Skips quiet intros automatically"
                    checked={settings.startAt15s}
                    accentHex={accentHex}
                    onChange={(v) => {
                      setLiveFocus('playback');
                      onUpdate({ startAt15s: v });
                    }}
                  />
                  <div className="border-t border-white/[0.08]" />
                  <SwitchRow
                    label="Battery saver mode"
                    hint="Caps canvas to 30 fps and halves glowing particles"
                    checked={settings.optimizedMode}
                    accentHex={accentHex}
                    onChange={(v) => {
                      setLiveFocus('playback');
                      onUpdate({ optimizedMode: v });
                    }}
                  />
                  <div className="border-t border-white/[0.08]" />
                  <SwitchRow
                    label="Live dock icon ring"
                    hint="Bottom-left album cover widget"
                    checked={settings.dockBadgeEnabled}
                    accentHex={accentHex}
                    onChange={(v) => {
                      setLiveFocus('playback');
                      onUpdate({ dockBadgeEnabled: v });
                    }}
                  />
                </div>
              </div>

              {/* Language & Shortcuts Disclosures */}
              <div
                onPointerDown={() => setLiveFocus('playback')}
                className="flex flex-col gap-2"
              >
                <Disclosure
                  title="Language"
                  meta={activeLanguageLabel}
                  open={showLanguage}
                  onToggle={() => setOpenLanguage((v) => !v)}
                >
                  <div className="grid grid-cols-3 gap-1.5">
                    {LANGUAGE_META.map((lang) => {
                      const active = settings.language === lang.id;
                      return (
                        <button
                          key={lang.id}
                          type="button"
                          onClick={() => onUpdate({ language: lang.id as AppLanguage })}
                          style={
                            active
                              ? { borderColor: accentHex, backgroundColor: `${accentHex}16` }
                              : undefined
                          }
                          className={`h-8 rounded-[10px] border px-2 text-[11px] font-medium truncate transition-colors ${
                            active
                              ? 'text-white'
                              : 'border-white/[0.08] bg-white/[0.03] text-white/70 hover:bg-white/[0.07] hover:text-white'
                          }`}
                        >
                          {lang.label}
                        </button>
                      );
                    })}
                  </div>
                </Disclosure>

                <Disclosure
                  title="Keyboard shortcuts"
                  meta={`${SHORTCUTS.length} keys`}
                  open={showShortcuts}
                  onToggle={() => setOpenShortcuts((v) => !v)}
                >
                  <div className="flex flex-col gap-1.5">
                    {SHORTCUTS.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-2 py-1 border-b border-white/[0.06] last:border-b-0"
                      >
                        <span className="text-[12px] text-white/70">{row.label}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          {row.keys.map((k) => (
                            <kbd key={k} className="kbd-cap">
                              {k}
                            </kbd>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </Disclosure>
              </div>

              {/* Footer Actions */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                {onReplayOnboarding && (
                  <button
                    type="button"
                    onClick={onReplayOnboarding}
                    className="h-9 rounded-[10px] border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-3 text-[12px] font-medium text-white/85 transition-colors"
                  >
                    Replay setup guide
                  </button>
                )}
                <button
                  type="button"
                  onClick={onResetAll}
                  className={`h-9 rounded-[10px] border border-rose-400/25 bg-rose-500/10 hover:bg-rose-500/20 px-3 text-[12px] font-medium text-rose-300 flex items-center justify-center gap-1.5 transition-colors ${
                    onReplayOnboarding ? '' : 'col-span-2'
                  }`}
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Reset all settings
                </button>
              </div>
            </>
          )}
          </div>
        </div>
      </aside>
  );
}
