import { Sparkles } from 'lucide-react';
import { ColorChoice, Track } from '../types';

interface Props {
  label: string;
  value: ColorChoice;
  track: Track;
  onChange: (choice: ColorChoice) => void;
  includeWhite?: boolean;
}

const PRESET_SWATCHES = ['#38bdf8', '#f59e0b', '#4ade80', '#fb7185', '#a78bfa', '#fb923c', '#22d3ee'];

export function ColorPickerRow({ label, value, track, onChange, includeWhite = true }: Props) {
  const isCustomHex =
    value.startsWith('#') && !PRESET_SWATCHES.includes(value.toLowerCase());

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-white/85">{label}</span>
        <span className="text-[10px] font-mono-num text-white/50">
          {value === 'album-primary'
            ? `Album (${track.accentHex})`
            : value === 'album-secondary'
              ? `Album 2 (${track.secondaryHex})`
              : value === 'glass-white'
                ? 'Glass White'
                : value}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {/* Album Primary */}
        <button
          type="button"
          onClick={() => onChange('album-primary')}
          title="Match active album primary color"
          className={`h-7 rounded-full px-2.5 text-[11px] font-semibold flex items-center gap-1.5 border transition ${
            value === 'album-primary'
              ? 'border-white bg-white/18 text-white shadow'
              : 'border-white/18 bg-white/6 text-white/75 hover:bg-white/12'
          }`}
        >
          <span
            className="h-3 w-3 rounded-full border border-white/40 shrink-0"
            style={{ backgroundColor: track.accentHex }}
          />
          <Sparkles className="h-3 w-3 opacity-75" />
          Album
        </button>

        {/* Album Secondary */}
        <button
          type="button"
          onClick={() => onChange('album-secondary')}
          title="Match active album secondary color"
          className={`h-7 rounded-full px-2.5 text-[11px] font-semibold flex items-center gap-1.5 border transition ${
            value === 'album-secondary'
              ? 'border-white bg-white/18 text-white shadow'
              : 'border-white/18 bg-white/6 text-white/75 hover:bg-white/12'
          }`}
        >
          <span
            className="h-3 w-3 rounded-full border border-white/40 shrink-0"
            style={{ backgroundColor: track.secondaryHex }}
          />
          Album 2
        </button>

        {includeWhite && (
          <button
            type="button"
            onClick={() => onChange('glass-white')}
            aria-label={`${label}: Glass White`}
            title="Pure Glass White"
            style={{ backgroundColor: '#f4f7ff' }}
            className={`h-7 w-7 rounded-full border transition ${
              value === 'glass-white'
                ? 'ring-2 ring-white ring-offset-2 ring-offset-[#101420] border-white'
                : 'border-white/30'
            }`}
          />
        )}

        {PRESET_SWATCHES.map((hex) => {
          const active = value.toLowerCase() === hex;
          return (
            <button
              key={hex}
              type="button"
              onClick={() => onChange(hex)}
              aria-label={`${label}: ${hex}`}
              style={{ backgroundColor: hex }}
              className={`h-7 w-7 rounded-full border transition ${
                active
                  ? 'ring-2 ring-white ring-offset-2 ring-offset-[#101420] border-white'
                  : 'border-white/20 hover:scale-105'
              }`}
            />
          );
        })}

        {/* Custom color picker */}
        <label
          title="Custom color"
          className={`relative h-7 w-7 rounded-full border flex items-center justify-center cursor-pointer overflow-hidden ${
            isCustomHex
              ? 'ring-2 ring-white ring-offset-2 ring-offset-[#101420] border-white'
              : 'border-white/25 bg-gradient-to-tr from-sky-400 via-amber-400 to-rose-400'
          }`}
          style={isCustomHex ? { backgroundColor: value } : undefined}
        >
          <input
            type="color"
            aria-label={`${label} custom color`}
            value={value.startsWith('#') ? value : track.accentHex}
            onChange={(e) => onChange(e.target.value)}
            className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
}
