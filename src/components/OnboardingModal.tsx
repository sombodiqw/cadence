import { ArrowLeft, ArrowRight, Check, Film, ListMusic, Play, Search, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  EDGE_LIGHT_META,
  EdgeLightStyle,
  MusicSource,
  PlayerSettings,
  SKIN_META,
  STREAMING_PLATFORMS,
  THEME_META,
} from '../types';
import { CadenceLogo, PlatformIcon } from './BrandIcons';

interface Props {
  open: boolean;
  settings: PlayerSettings;
  accentHex: string;
  onUpdate: (patch: Partial<PlayerSettings>) => void;
  onTogglePlatformLink: (id: 'spotify' | 'youtube' | 'apple' | 'soundcloud' | 'amazon') => void;
  onFinish: (nextAction?: 'search' | 'playlists') => void;
}

const FEATURED_SKINS: PlayerSettings['skin'][] = ['albums', 'arc', 'dial', 'spotlight', 'vision', 'pocket'];
const FEATURED_GLOWS: EdgeLightStyle[] = ['ambient', 'pulse', 'aurora', 'sparkles', 'fire', 'breathing'];
const QUICK_SOURCES: Array<{ id: MusicSource; label: string }> = [
  { id: 'all', label: 'Automatic' },
  { id: 'youtube', label: 'YouTube Music' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'local', label: 'Local Files' },
];

const STEPS = [
  { id: 'layout', title: 'Welcome to Cadence', subtitle: 'Pick a starter player layout — you can switch anytime with [ or ].' },
  { id: 'accounts', title: 'Link Your Music Platforms', subtitle: 'Choose which platforms to connect for universal search and quick launch.' },
  { id: 'style', title: 'Customize Theme & Glowing Sides', subtitle: 'Style your Liquid Glass look, edge lighting, and live video backdrop.' },
  { id: 'ready', title: 'You Are Ready to Listen', subtitle: 'Everything saves locally. Drop MP3/FLAC/MP4 files anywhere on the screen.' },
] as const;

export function OnboardingModal({
  open,
  settings,
  accentHex,
  onUpdate,
  onTogglePlatformLink,
  onFinish,
}: Props) {
  const [step, setStep] = useState(0);
  const wasOpenRef = useRef(open);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setStep(0);
    }
    wasOpenRef.current = open;
  }, [open]);

  if (!open) return null;

  const current = STEPS[step];
  const isFirst = step === 0;
  const isLast = step === STEPS.length - 1;
  const skinCards = SKIN_META.filter((s) => FEATURED_SKINS.includes(s.id));
  const glowCards = EDGE_LIGHT_META.filter((g) => FEATURED_GLOWS.includes(g.id));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cadence first-run setup guide"
      className="fixed inset-0 z-50 menu-backdrop flex items-center justify-center p-4"
    >
      <div className="command-surface rounded-[24px] w-full max-w-[600px] overflow-hidden flex flex-col shadow-2xl">
        {/* Top bar: brand + step progress + skip */}
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <CadenceLogo className="h-5 w-5 text-white shrink-0" accentHex={accentHex} />
            <span className="text-xs font-bold tracking-tight text-white">Cadence Setup</span>
            <span className="text-[11px] text-white/45 font-mono-num">
              {step + 1} / {STEPS.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5" aria-hidden="true">
            {STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                tabIndex={-1}
                onClick={() => setStep(idx)}
                style={idx <= step ? { backgroundColor: accentHex } : undefined}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  idx === step ? 'w-6' : 'w-2 bg-white/20 hover:bg-white/40'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => onFinish()}
            aria-label="Skip setup guide"
            className="text-xs text-white/60 hover:text-white flex items-center gap-1 transition"
          >
            <span>Skip</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Step heading */}
        <div className="px-6 pt-5 pb-3">
          <h2 className="text-lg font-bold text-white tracking-tight">{current.title}</h2>
          <p className="text-xs text-white/65 mt-1">{current.subtitle}</p>
        </div>

        {/* Step body */}
        <div className="px-6 pb-5 flex flex-col gap-4 max-h-[54vh] overflow-y-auto">
          {step === 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {skinCards.map((s) => {
                const active = settings.skin === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onUpdate({ skin: s.id })}
                    aria-pressed={active}
                    style={
                      active
                        ? { borderColor: accentHex, backgroundColor: `${accentHex}22`, boxShadow: `0 0 20px ${accentHex}26` }
                        : undefined
                    }
                    className="rounded-2xl border border-white/12 bg-white/[0.04] hover:bg-white/10 p-3 text-left transition flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">{s.name}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />}
                    </div>
                    <span className="text-[11px] text-white/55 leading-snug">{s.subtitle}</span>
                  </button>
                );
              })}
            </div>
          )}

          {step === 1 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {STREAMING_PLATFORMS.map((p) => {
                  const linked = settings.linkedPlatforms[p.id];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onTogglePlatformLink(p.id)}
                      aria-pressed={linked}
                      style={
                        linked
                          ? { borderColor: `${p.brandHex}99`, backgroundColor: `${p.brandHex}20` }
                          : undefined
                      }
                      className="rounded-2xl border border-white/12 bg-white/[0.04] hover:bg-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3 transition text-left"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <PlatformIcon source={p.id} className="h-5 w-5 shrink-0" />
                        <span className="text-xs font-semibold text-white truncate">{p.name}</span>
                      </span>
                      <span
                        style={linked ? { backgroundColor: p.brandHex, color: '#06131c' } : undefined}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                          linked ? '' : 'bg-white/10 text-white/50'
                        }`}
                      >
                        {linked ? 'Linked' : 'Off'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 border-t border-white/10">
                <div className="text-[11px] font-semibold text-white/60 mb-2">Default Music Source</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_SOURCES.map((src) => {
                    const active = settings.activeSource === src.id;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => onUpdate({ activeSource: src.id })}
                        style={active ? { borderColor: accentHex, backgroundColor: `${accentHex}26`, color: '#ffffff' } : undefined}
                        className="rounded-full border border-white/14 bg-white/[0.04] hover:bg-white/10 px-3 py-1.5 text-xs font-medium text-white/75 inline-flex items-center gap-1.5 transition"
                      >
                        <PlatformIcon source={src.id} className="h-3.5 w-3.5 shrink-0" />
                        <span>{src.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onFinish('playlists')}
                className="rounded-2xl border border-white/12 bg-white/[0.04] hover:bg-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition"
              >
                <span className="flex items-center gap-2.5 text-xs text-white/85">
                  <ListMusic className="h-4 w-4 shrink-0" style={{ color: accentHex }} />
                  <span>Want to import an existing Spotify, YouTube, or Deezer playlist?</span>
                </span>
                <span className="text-[11px] font-semibold shrink-0" style={{ color: accentHex }}>
                  Import →
                </span>
              </button>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <div className="text-[11px] font-semibold text-white/60 mb-2">Surface Theme</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {THEME_META.map((th) => {
                    const active = settings.theme === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => onUpdate({ theme: th.id })}
                        aria-pressed={active}
                        style={active ? { borderColor: accentHex, backgroundColor: `${accentHex}22` } : undefined}
                        className="rounded-2xl border border-white/12 bg-white/[0.04] hover:bg-white/10 p-2.5 flex items-center gap-2.5 text-left transition"
                      >
                        <span
                          className="h-6 w-6 rounded-lg border border-white/25 shrink-0"
                          style={{ background: `linear-gradient(135deg, ${th.preview[0]}, ${th.preview[1]})` }}
                        />
                        <span className="text-xs font-semibold text-white truncate flex-1">{th.name}</span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-white/60 mb-2">Glowing Sides Effect</div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {glowCards.map((g) => {
                    const active = settings.edgeLightEnabled && settings.edgeStyle === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => onUpdate({ edgeLightEnabled: true, edgeStyle: g.id })}
                        style={active ? { borderColor: accentHex, backgroundColor: `${accentHex}26`, color: '#ffffff' } : undefined}
                        className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/10 py-2 px-1.5 text-[11px] font-medium text-white/75 truncate transition"
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onUpdate({ videoEnabled: !settings.videoEnabled })}
                  aria-pressed={settings.videoEnabled}
                  style={settings.videoEnabled ? { borderColor: accentHex, backgroundColor: `${accentHex}20` } : undefined}
                  className="rounded-2xl border border-white/12 bg-white/[0.04] px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-white transition"
                >
                  <span className="flex items-center gap-1.5">
                    <Film className="h-3.5 w-3.5" style={{ color: accentHex }} />
                    Live Video
                  </span>
                  <span className="text-[10px] text-white/65">{settings.videoEnabled ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ particlesEnabled: !settings.particlesEnabled })}
                  aria-pressed={settings.particlesEnabled}
                  style={settings.particlesEnabled ? { borderColor: accentHex, backgroundColor: `${accentHex}20` } : undefined}
                  className="rounded-2xl border border-white/12 bg-white/[0.04] px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-white transition"
                >
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" style={{ color: accentHex }} />
                    Bokeh Glow
                  </span>
                  <span className="text-[10px] text-white/65">{settings.particlesEnabled ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ clockEnabled: !settings.clockEnabled, clockFont: 'glass' })}
                  aria-pressed={settings.clockEnabled}
                  style={settings.clockEnabled ? { borderColor: accentHex, backgroundColor: `${accentHex}20` } : undefined}
                  className="rounded-2xl border border-white/12 bg-white/[0.04] px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-white transition"
                >
                  <span>Glass Clock</span>
                  <span className="text-[10px] text-white/65">{settings.clockEnabled ? 'ON' : 'OFF'}</span>
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-x-5 gap-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs">
                {[
                  { keys: ['Space'], label: 'Play / Pause' },
                  { keys: ['/'], label: 'Search any song' },
                  { keys: ['L'], label: 'Desktop lyrics' },
                  { keys: ['G'], label: '3×3 quick grid' },
                  { keys: ['V'], label: 'Live music video' },
                  { keys: ['P'], label: 'Import playlists' },
                  { keys: ['[', ']'], label: 'Switch layout' },
                  { keys: ['?'], label: 'All shortcuts' },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-2 py-0.5">
                    <span className="text-white/75">{row.label}</span>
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
              <p className="text-[11px] text-white/55 text-center">
                This setup only runs once — replay anytime from <strong>Settings → App</strong>.
              </p>
            </div>
          )}
        </div>

        {/* Footer navigation */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-white/10 bg-white/[0.02]">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="glass-btn rounded-full px-3.5 py-2 text-xs font-semibold text-white/85 flex items-center gap-1.5 disabled:opacity-35 disabled:pointer-events-none"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>

          <div className="flex items-center gap-2">
            {isLast ? (
              <>
                <button
                  type="button"
                  onClick={() => onFinish('search')}
                  className="glass-btn rounded-full px-4 py-2 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Search className="h-3.5 w-3.5" />
                  Search Songs
                </button>
                <button
                  type="button"
                  onClick={() => onFinish()}
                  style={{ backgroundColor: accentHex, color: '#06131c' }}
                  className="rounded-full px-5 py-2 text-xs font-bold flex items-center gap-1.5 shadow-lg hover:brightness-110 transition"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Start Listening
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                style={{ backgroundColor: accentHex, color: '#06131c' }}
                className="rounded-full px-5 py-2 text-xs font-bold flex items-center gap-1.5 shadow-lg hover:brightness-110 transition"
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
