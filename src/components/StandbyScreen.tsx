import { Play } from 'lucide-react';
import { PlayerSettings, StandbyStyle, Track } from '../types';
import { getStrings } from '../utils/i18n';
import { DesktopClock } from './DesktopClock';

interface Props {
  active: boolean;
  style: StandbyStyle;
  settings: PlayerSettings;
  clockColorHex: string;
  accentHex: string;
  secondaryHex: string;
  lastTrack?: Track | null;
  previewMode?: boolean;
  onWake: () => void;
  onResumePlay?: () => void;
}

export function StandbyScreen({
  active,
  style,
  settings,
  clockColorHex,
  accentHex,
  secondaryHex,
  lastTrack,
  previewMode = false,
  onWake,
  onResumePlay,
}: Props) {
  const ui = getStrings(settings.language);
  const hasRealTrack = Boolean(lastTrack && lastTrack.id !== '__idle__');

  const isMinimal = style === 'minimal';
  const isAmbientOrb = style === 'ambient-orb';
  const isClock = style === 'clock';

  const backdropClass = isMinimal
    ? 'bg-[#040508]/95'
    : isAmbientOrb
      ? 'bg-[#05060a]/90 backdrop-blur-2xl'
      : 'bg-[#05060a]/88 backdrop-blur-xl';

  const interactive = active && !previewMode;
  const effectiveClockSize = Math.max(settings.clockSize, isMinimal ? 116 : 132);
  const effectiveClockOpacity = isMinimal
    ? Math.min(settings.clockOpacity, 0.62)
    : settings.clockOpacity;

  // Unmount completely when inactive so backdrop-blur-xl and infinite .standby-orb animation burn 0% GPU/CPU
  if (!active) return null;

  return (
    <div
      role="region"
      aria-label="Standby screen"
      onClick={interactive ? onWake : undefined}
      style={{ animation: 'cadenceFadeIn 320ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
      className={`fixed inset-0 z-[35] flex items-center justify-center select-none ${backdropClass} ${
        interactive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
      } ${previewMode ? 'md:pr-[404px]' : ''}`}
    >
      {/* Subtle ambient glow behind clock style */}
      {isClock && (
        <div
          aria-hidden="true"
          className="standby-orb pointer-events-none absolute w-[520px] h-[520px] max-w-[80vw] max-h-[80vw] rounded-full blur-3xl"
          style={{
            background: `radial-gradient(circle at 42% 40%, ${accentHex}2a 0%, ${secondaryHex}18 46%, transparent 74%)`,
          }}
        />
      )}

      {/* Sculptural concentric optical glass orb for ambient-orb style */}
      {isAmbientOrb && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute flex items-center justify-center"
        >
          <div
            className="standby-orb absolute w-[560px] h-[560px] max-w-[82vw] max-h-[82vw] rounded-full blur-3xl"
            style={{
              background: `radial-gradient(circle at 38% 36%, ${accentHex}38 0%, ${secondaryHex}22 48%, transparent 74%)`,
            }}
          />
          <div className="w-[420px] h-[420px] max-w-[78vw] max-h-[78vw] rounded-full border border-white/[0.06] flex items-center justify-center">
            <div
              className="w-[332px] h-[332px] max-w-[64vw] max-h-[64vw] rounded-full border border-white/[0.1] flex items-center justify-center"
              style={{
                background: `radial-gradient(140% 140% at 30% 22%, rgba(255,255,255,0.08) 0%, ${accentHex}10 42%, rgba(6,8,14,0.45) 100%)`,
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.16), inset 0 -1px 0 rgba(255,255,255,0.04), 0 28px 80px rgba(0,0,0,0.48)',
              }}
            >
              <div className="w-[248px] h-[248px] max-w-[48vw] max-h-[48vw] rounded-full border border-white/[0.07]" />
            </div>
          </div>
        </div>
      )}

      {/* Preview label when inspecting standby from Settings */}
      {previewMode && active && (
        <div className="absolute top-6 left-6 px-3 py-1 rounded-full bg-white/[0.07] border border-white/[0.1] text-[11px] font-medium text-white/65">
          Standby preview
        </div>
      )}

      {/* Center Clock + Quiet Status Whisper */}
      <div className="relative z-10 flex flex-col items-center justify-center px-6 text-center">
        <DesktopClock
          enabled={active}
          use24h={settings.clock24h}
          showDate={settings.clockShowDate}
          showSeconds={settings.clockShowSeconds}
          fontStyle={settings.clockFont}
          sizePx={effectiveClockSize}
          opacity={effectiveClockOpacity}
          glassPill={isMinimal ? false : settings.clockGlassPill}
          positionOverride="center"
          colorHex={clockColorHex}
          locale={ui.locale}
          align="center"
        />

        <div className="mt-6 flex flex-col items-center gap-3">
          {hasRealTrack && lastTrack ? (
            <>
              <p
                className={`text-[12px] tracking-[0.01em] max-w-[420px] truncate ${
                  isMinimal ? 'text-white/35' : 'text-white/50'
                }`}
              >
                Paused · {lastTrack.title} — {lastTrack.artist}
              </p>
              {onResumePlay && !previewMode && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onResumePlay();
                    onWake();
                  }}
                  className="pointer-events-auto h-8 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-[12px] font-medium text-white/85 hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Play className="h-3 w-3 fill-current" />
                  <span>Resume</span>
                </button>
              )}
            </>
          ) : (
            <p
              className={`text-[12px] tracking-[0.01em] ${
                isMinimal ? 'text-white/30' : 'text-white/45'
              }`}
            >
              Standby · Move pointer or press any key
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
