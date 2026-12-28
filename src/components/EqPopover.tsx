import { RotateCcw, X } from 'lucide-react';
import { FX_PRESETS } from '../audio/AudioEngine';
import { EQ_FREQUENCIES, FxPreset } from '../types';

interface Props {
  open: boolean;
  eqBands: number[];
  fxPreset: FxPreset;
  fxSpeed: number;
  fxReverb: number;
  fxEcho: number;
  fx8D: boolean;
  accentHex: string;
  onChangeBand: (index: number, db: number) => void;
  onSelectPreset: (preset: FxPreset) => void;
  onChangeFineFx: (patch: { fxSpeed?: number; fxReverb?: number; fxEcho?: number; fx8D?: boolean }) => void;
  onReset: () => void;
  onClose: () => void;
}

export function EqPopover({
  open,
  eqBands,
  fxPreset,
  fxSpeed,
  fxReverb,
  fxEcho,
  fx8D,
  accentHex,
  onChangeBand,
  onSelectPreset,
  onChangeFineFx,
  onReset,
  onClose,
}: Props) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="10-band equalizer and sound effects"
      onClick={onClose}
      className="fixed inset-0 z-50 menu-backdrop flex items-end sm:items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="command-surface rounded-2xl w-full max-w-[650px] p-5"
      >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-bold text-white">Sound Effects & 10-Band EQ</h2>
          <p className="text-[11px] text-white/55">Real-time Web Audio DSP · Speed, Reverb, Echo, 8D & 10 bands</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onReset}
            aria-label="Reset EQ and FX to Flat"
            className="glass-btn rounded-full px-2.5 py-1 text-xs text-white/75 flex items-center gap-1"
          >
            <RotateCcw className="h-3 w-3" /> Flat
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close EQ"
            className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Sound FX Presets */}
      <div className="flex flex-wrap gap-1.5 mb-4">
        {(Object.keys(FX_PRESETS) as FxPreset[]).map((key) => {
          const active = fxPreset === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectPreset(key)}
              style={active ? { backgroundColor: accentHex, color: '#06131c' } : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                active ? 'shadow' : 'glass-btn text-white/80 hover:text-white'
              }`}
            >
              {FX_PRESETS[key].label}
            </button>
          );
        })}
      </div>

      {/* Live Fine FX Sliders: Speed/Pitch, Reverb, Echo, 8D Spatial */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5 p-3 rounded-2xl bg-white/[0.04] border border-white/10 text-[11px]">
        <label className="flex flex-col gap-1">
          <div className="flex justify-between">
            <span className="text-white/70">Speed / Pitch</span>
            <span className="font-mono-num text-white">{fxSpeed.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            aria-label="Playback speed and pitch"
            min={0.65}
            max={1.45}
            step={0.01}
            value={fxSpeed}
            onChange={(e) => onChangeFineFx({ fxSpeed: Number(e.target.value) })}
            className="cadence-range w-full"
          />
        </label>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between">
            <span className="text-white/70">Reverb</span>
            <span className="font-mono-num text-white">{Math.round(fxReverb * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="Reverb wet mix"
            min={0}
            max={1}
            step={0.02}
            value={fxReverb}
            onChange={(e) => onChangeFineFx({ fxReverb: Number(e.target.value) })}
            className="cadence-range w-full"
          />
        </label>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between">
            <span className="text-white/70">Echo</span>
            <span className="font-mono-num text-white">{Math.round(fxEcho * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="Echo delay mix"
            min={0}
            max={0.85}
            step={0.02}
            value={fxEcho}
            onChange={(e) => onChangeFineFx({ fxEcho: Number(e.target.value) })}
            className="cadence-range w-full"
          />
        </label>

        <div className="flex items-center justify-between sm:flex-col sm:items-start sm:justify-center gap-1">
          <span className="text-white/70">8D Spatial Pan</span>
          <button
            type="button"
            onClick={() => onChangeFineFx({ fx8D: !fx8D })}
            aria-pressed={fx8D}
            style={fx8D ? { backgroundColor: accentHex, color: '#06131c' } : undefined}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              fx8D ? 'shadow' : 'glass-btn text-white/75'
            }`}
          >
            {fx8D ? '8D Active' : 'Off'}
          </button>
        </div>
      </div>

      {/* 10 frequency sliders */}
      <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 items-end pt-1">
        {EQ_FREQUENCIES.map((freq, idx) => {
          const val = eqBands[idx] ?? 0;
          const label = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
          return (
            <div key={freq} className="flex flex-col items-center gap-1.5">
              <span className="text-[10px] font-mono-num text-white/60">
                {val > 0 ? `+${val}` : val}
              </span>
              <input
                type="range"
                aria-label={`${label} Hz gain`}
                min={-12}
                max={12}
                step={1}
                value={val}
                onChange={(e) => onChangeBand(idx, Number(e.target.value))}
                style={{ accentColor: accentHex, writingMode: 'vertical-lr', direction: 'rtl' }}
                className="h-24 w-5 cursor-pointer"
              />
              <span className="text-[10px] font-mono-num text-white/50">{label}</span>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}
