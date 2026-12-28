import { Power, RotateCcw, Sliders, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FX_PRESETS, audioEngine } from '../audio/AudioEngine';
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
  eqBypass?: boolean;
  eqPreamp?: number;
  onToggleBypass?: () => void;
  onChangePreamp?: (db: number) => void;
  dspActive?: boolean;
  onChangeBand: (index: number, db: number) => void;
  onSelectPreset: (preset: FxPreset) => void;
  onChangeFineFx: (patch: { fxSpeed?: number; fxReverb?: number; fxEcho?: number; fx8D?: boolean }) => void;
  onReset: () => void;
  onClose: () => void;
}

const EQ_PRESET_KEYS: FxPreset[] = [
  'flat',
  'bass-boost',
  'vocal',
  'club',
  'acoustic',
  'late-night',
  'electronic',
];

const FX_PRESET_KEYS: FxPreset[] = ['nightcore', 'slowed-reverb', '8d', 'echo'];

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [56, 189, 248];
}

function formatDb(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  if (rounded > 0) return `+${rounded}`;
  return `${rounded}`;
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
  eqBypass,
  eqPreamp,
  onToggleBypass,
  onChangePreamp,
  dspActive,
  onChangeBand,
  onSelectPreset,
  onChangeFineFx,
  onReset,
  onClose,
}: Props) {
  const [localBypass, setLocalBypass] = useState(false);
  const [localPreamp, setLocalPreamp] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingBandRef = useRef<number | null>(null);

  const isBypassed = eqBypass ?? localBypass;
  const preampVal = eqPreamp ?? localPreamp;

  const bandsRef = useRef(eqBands);
  bandsRef.current = eqBands;
  const bypassRef = useRef(isBypassed);
  bypassRef.current = isBypassed;
  const preampRef = useRef(preampVal);
  preampRef.current = preampVal;

  const handleToggleBypass = () => {
    if (onToggleBypass) {
      onToggleBypass();
    } else {
      const next = !localBypass;
      setLocalBypass(next);
      audioEngine.setEqBypass(next);
    }
  };

  const handleChangePreamp = (db: number) => {
    const clamped = Math.max(-12, Math.min(12, db));
    if (onChangePreamp) {
      onChangePreamp(clamped);
    } else {
      setLocalPreamp(clamped);
      audioEngine.setPreamp(clamped);
    }
  };

  // Live 60fps Frequency Response Curve + Real-time FFT Spectrum Canvas
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const [ar, ag, ab] = hexToRgb(accentHex);
    const freqBuffer = new Uint8Array(256);
    const smoothBars = new Float32Array(40);
    let rafId = 0;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(260, Math.round(rect.width));
      const cssH = Math.max(100, Math.round(rect.height));
      if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
        canvas.width = cssW * dpr;
        canvas.height = cssH * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      const padL = 34;
      const padR = 14;
      const padT = 14;
      const padB = 20;
      const plotW = cssW - padL - padR;
      const plotH = cssH - padT - padB;
      const midY = padT + plotH * 0.5;

      const dbToY = (db: number) => padT + ((12 - Math.max(-12, Math.min(12, db))) / 24) * plotH;
      const bandToX = (idx: number) => padL + (idx / (EQ_FREQUENCIES.length - 1)) * plotW;

      // Subtle dB horizontal gridlines (+12, +6, 0, -6, -12)
      const gridDbs = [12, 6, 0, -6, -12];
      ctx.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      for (const db of gridDbs) {
        const y = Math.round(dbToY(db)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(cssW - padR, y);
        ctx.strokeStyle = db === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1;
        ctx.stroke();

        if (db === 12 || db === 0 || db === -12) {
          ctx.fillStyle = db === 0 ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.32)';
          ctx.fillText(db > 0 ? `+${db}` : `${db}`, padL - 6, y);
        }
      }

      // Vertical frequency band hairlines & labels
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let i = 0; i < EQ_FREQUENCIES.length; i++) {
        const x = Math.round(bandToX(i)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.strokeStyle = 'rgba(255,255,255,0.045)';
        ctx.lineWidth = 1;
        ctx.stroke();

        const f = EQ_FREQUENCIES[i];
        const label = f >= 1000 ? `${f / 1000}k` : `${f}`;
        ctx.fillStyle = 'rgba(255,255,255,0.32)';
        ctx.fillText(label, x, padT + plotH + 5);
      }

      // Real-time FFT spectrum bars (logarithmic bin spacing across 32Hz..16kHz)
      audioEngine.getFrequencyData(freqBuffer);
      const barCount = smoothBars.length;
      const barStep = plotW / barCount;
      const barW = Math.max(2, barStep - 2.5);

      for (let b = 0; b < barCount; b++) {
        const t0 = b / barCount;
        const t1 = (b + 1) / barCount;
        const idx0 = Math.max(1, Math.floor(Math.pow(180, t0)));
        const idx1 = Math.max(idx0 + 1, Math.min(freqBuffer.length - 1, Math.ceil(Math.pow(180, t1))));
        let peak = 0;
        for (let k = idx0; k < idx1; k++) {
          if (freqBuffer[k] > peak) peak = freqBuffer[k];
        }
        const norm = peak / 255;
        smoothBars[b] = norm > smoothBars[b] ? smoothBars[b] * 0.35 + norm * 0.65 : smoothBars[b] * 0.82 + norm * 0.18;

        const barH = smoothBars[b] * plotH * 0.86;
        if (barH > 0.8) {
          const bx = padL + b * barStep + 1;
          const by = padT + plotH - barH;
          ctx.fillStyle = bypassRef.current
            ? 'rgba(255,255,255,0.09)'
            : `rgba(${ar},${ag},${ab},0.18)`;
          ctx.fillRect(bx, by, barW, barH);
        }
      }

      // Compute 10 EQ control points (show flat unity if bypassed, with faint ghost of actual curve)
      const rawBands = bandsRef.current;
      const bypassed = bypassRef.current;
      const preampOffset = bypassed ? 0 : preampRef.current * 0.35;

      const buildPoints = (useZero: boolean) =>
        EQ_FREQUENCIES.map((_, idx) => ({
          x: bandToX(idx),
          y: dbToY(useZero ? 0 : (rawBands[idx] ?? 0) + preampOffset),
        }));

      const traceCatmullRom = (pts: Array<{ x: number; y: number }>) => {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[Math.max(0, i - 1)];
          const p1 = pts[i];
          const p2 = pts[i + 1];
          const p3 = pts[Math.min(pts.length - 1, i + 2)];
          const cp1x = p1.x + (p2.x - p0.x) / 6;
          const cp1y = p1.y + (p2.y - p0.y) / 6;
          const cp2x = p2.x - (p3.x - p1.x) / 6;
          const cp2y = p2.y - (p3.y - p1.y) / 6;
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
        }
      };

      const activePts = buildPoints(false);

      if (bypassed) {
        // Ghosted saved curve so user sees what will return on un-bypass
        ctx.save();
        ctx.setLineDash([4, 4]);
        traceCatmullRom(activePts);
        ctx.strokeStyle = 'rgba(255,255,255,0.24)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();

        // Flat unity reference line
        ctx.beginPath();
        ctx.moveTo(padL, midY);
        ctx.lineTo(cssW - padR, midY);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        // Translucent fill between EQ curve and 0 dB axis
        traceCatmullRom(activePts);
        ctx.lineTo(activePts[activePts.length - 1].x, midY);
        ctx.lineTo(activePts[0].x, midY);
        ctx.closePath();
        const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        fillGrad.addColorStop(0, `rgba(${ar},${ag},${ab},0.28)`);
        fillGrad.addColorStop(0.5, `rgba(${ar},${ag},${ab},0.05)`);
        fillGrad.addColorStop(1, `rgba(${ar},${ag},${ab},0.22)`);
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Crisp main EQ curve stroke
        traceCatmullRom(activePts);
        ctx.strokeStyle = `rgba(${ar},${ag},${ab},0.95)`;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();

        // Subtle control nodes at each band
        for (let i = 0; i < activePts.length; i++) {
          const p = activePts[i];
          const isHot = draggingBandRef.current === i;
          ctx.beginPath();
          ctx.arc(p.x, p.y, isHot ? 4.2 : 2.8, 0, Math.PI * 2);
          ctx.fillStyle = isHot ? '#ffffff' : `rgb(${ar},${ag},${ab})`;
          ctx.fill();
          ctx.strokeStyle = 'rgba(8,10,16,0.9)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [open, accentHex]);

  const updateBandFromPointer = (clientX: number, clientY: number, lockBand?: number | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padL = 34;
    const padR = 14;
    const padT = 14;
    const padB = 20;
    const plotW = Math.max(1, rect.width - padL - padR);
    const plotH = Math.max(1, rect.height - padT - padB);

    const xNorm = Math.max(0, Math.min(1, (clientX - rect.left - padL) / plotW));
    const idx =
      typeof lockBand === 'number'
        ? lockBand
        : Math.round(xNorm * (EQ_FREQUENCIES.length - 1));
    const yNorm = Math.max(0, Math.min(1, (clientY - rect.top - padT) / plotH));
    const db = Math.round((12 - yNorm * 24) * 2) / 2; // 0.5 dB precision on drag
    onChangeBand(idx, Math.max(-12, Math.min(12, Math.round(db))));
    return idx;
  };

  if (!open) return null;

  const liveDsp = dspActive ?? audioEngine.isAudioActive();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="10-band equalizer and sound effects"
      onClick={onClose}
      className="fixed inset-0 z-50 menu-backdrop flex items-end sm:items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="command-surface rounded-2xl w-full max-w-[700px] max-h-[90vh] overflow-y-auto p-5"
      >
        {/* Studio Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="h-8 w-8 rounded-xl border border-white/12 bg-white/[0.05] flex items-center justify-center shrink-0"
              style={{ color: isBypassed ? 'rgba(255,255,255,0.4)' : accentHex }}
            >
              <Sliders className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight text-white">
                  Studio Equalizer & DSP
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-mono-num text-white/60">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isBypassed
                        ? 'bg-amber-400/80'
                        : liveDsp
                          ? 'bg-emerald-400'
                          : 'bg-white/35'
                    }`}
                  />
                  {isBypassed ? 'Bypassed' : liveDsp ? 'DSP Active' : 'Standby'}
                </span>
              </div>
              <p className="text-[11px] text-white/50 truncate">
                10-band parametric EQ, preamp trim, spatial 8D, reverb & echo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* A/B Bypass Toggle */}
            <button
              type="button"
              onClick={handleToggleBypass}
              aria-pressed={isBypassed}
              title="Instant A/B bypass of 10-band EQ and preamp"
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold border transition flex items-center gap-1.5 ${
                isBypassed
                  ? 'border-amber-400/40 bg-amber-400/12 text-amber-200'
                  : 'border-white/14 bg-white/[0.06] text-white/85 hover:bg-white/10'
              }`}
            >
              <Power className="h-3 w-3" />
              {isBypassed ? 'Bypassed' : 'Active'}
            </button>

            <button
              type="button"
              onClick={() => {
                handleChangePreamp(0);
                onReset();
              }}
              aria-label="Reset EQ and FX to Flat"
              className="glass-btn rounded-full px-2.5 py-1.5 text-[11px] text-white/75 flex items-center gap-1"
            >
              <RotateCcw className="h-3 w-3" /> Flat
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close EQ"
              className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/75 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Interactive Frequency Response Curve + Live FFT Spectrum */}
        <div className="relative rounded-xl border border-white/10 bg-[#07090f]/80 overflow-hidden mb-4">
          <canvas
            ref={canvasRef}
            onPointerDown={(e) => {
              if (isBypassed) return;
              (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
              const idx = updateBandFromPointer(e.clientX, e.clientY);
              if (typeof idx === 'number') draggingBandRef.current = idx;
            }}
            onPointerMove={(e) => {
              if (draggingBandRef.current === null || isBypassed) return;
              updateBandFromPointer(e.clientX, e.clientY, draggingBandRef.current);
            }}
            onPointerUp={() => {
              draggingBandRef.current = null;
            }}
            onPointerCancel={() => {
              draggingBandRef.current = null;
            }}
            className={`block w-full h-[132px] select-none touch-none ${
              isBypassed ? 'cursor-not-allowed' : 'cursor-crosshair'
            }`}
          />
          <div className="pointer-events-none absolute top-2 right-2.5 flex items-center gap-2 text-[10px] font-mono-num text-white/40">
            <span>{isBypassed ? 'A/B BYPASS · 0 dB' : `PRE ${formatDb(preampVal)} dB`}</span>
          </div>
        </div>

        {/* Categorized Preset Chips */}
        <div className="flex flex-col gap-2.5 mb-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white/40 w-12 shrink-0">
              EQ
            </span>
            <div className="flex flex-wrap gap-1.5 flex-1">
              {EQ_PRESET_KEYS.map((key) => {
                const active = fxPreset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onSelectPreset(key)}
                    style={
                      active
                        ? {
                            backgroundColor: accentHex,
                            color: '#06111a',
                            borderColor: accentHex,
                          }
                        : undefined
                    }
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition ${
                      active
                        ? 'shadow-sm'
                        : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {FX_PRESETS[key].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white/40 w-12 shrink-0">
              FX
            </span>
            <div className="flex flex-wrap gap-1.5 flex-1">
              {FX_PRESET_KEYS.map((key) => {
                const active = fxPreset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onSelectPreset(key)}
                    style={
                      active
                        ? {
                            backgroundColor: accentHex,
                            color: '#06111a',
                            borderColor: accentHex,
                          }
                        : undefined
                    }
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition ${
                      active
                        ? 'shadow-sm'
                        : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {FX_PRESETS[key].label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Fine FX & Preamp Trim Console */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4 p-3 rounded-xl bg-white/[0.03] border border-white/10 text-[11px]">
          <label
            className="flex flex-col gap-1.5"
            onDoubleClick={() => handleChangePreamp(0)}
            title="Double-click to reset preamp to 0 dB"
          >
            <div className="flex justify-between">
              <span className="text-white/60">Preamp</span>
              <span className="font-mono-num text-white/90">{formatDb(preampVal)} dB</span>
            </div>
            <input
              type="range"
              aria-label="Preamp gain in decibels"
              min={-12}
              max={12}
              step={0.5}
              value={preampVal}
              disabled={isBypassed}
              onChange={(e) => handleChangePreamp(Number(e.target.value))}
              className="cadence-range w-full disabled:opacity-40"
            />
          </label>

          <label
            className="flex flex-col gap-1.5"
            onDoubleClick={() => onChangeFineFx({ fxSpeed: 1 })}
            title="Double-click to reset speed to 1.00×"
          >
            <div className="flex justify-between">
              <span className="text-white/60">Speed</span>
              <span className="font-mono-num text-white/90">{fxSpeed.toFixed(2)}×</span>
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

          <label className="flex flex-col gap-1.5">
            <div className="flex justify-between">
              <span className="text-white/60">Reverb</span>
              <span className="font-mono-num text-white/90">{Math.round(fxReverb * 100)}%</span>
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

          <label className="flex flex-col gap-1.5">
            <div className="flex justify-between">
              <span className="text-white/60">Echo</span>
              <span className="font-mono-num text-white/90">{Math.round(fxEcho * 100)}%</span>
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

          <div className="col-span-2 sm:col-span-1 flex items-center justify-between sm:flex-col sm:items-stretch sm:justify-between gap-1">
            <span className="text-white/60">8D Spatial</span>
            <button
              type="button"
              onClick={() => onChangeFineFx({ fx8D: !fx8D })}
              aria-pressed={fx8D}
              style={
                fx8D
                  ? { backgroundColor: accentHex, color: '#06111a', borderColor: accentHex }
                  : undefined
              }
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition ${
                fx8D
                  ? 'shadow-sm'
                  : 'border-white/12 bg-white/[0.04] text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {fx8D ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        {/* 10-Band Precision Fader Bank */}
        <div
          className={`rounded-xl border border-white/10 bg-white/[0.02] px-3 py-3.5 transition-opacity ${
            isBypassed ? 'opacity-45' : 'opacity-100'
          }`}
        >
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-y-4 gap-x-1.5 items-end">
            {EQ_FREQUENCIES.map((freq, idx) => {
              const val = eqBands[idx] ?? 0;
              const label = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
              return (
                <div
                  key={freq}
                  onDoubleClick={() => {
                    if (!isBypassed) onChangeBand(idx, 0);
                  }}
                  title={`Double-click to reset ${label} Hz to 0 dB`}
                  className="flex flex-col items-center gap-1.5 select-none"
                >
                  <span
                    className={`text-[10px] font-mono-num tabular-nums ${
                      val === 0 ? 'text-white/40' : 'text-white/85'
                    }`}
                  >
                    {val > 0 ? `+${val}` : val}
                  </span>

                  <div className="relative h-24 w-6 flex items-center justify-center">
                    {/* Center 0 dB detent mark */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-0.5 right-0.5 top-1/2 h-px bg-white/18"
                    />
                    <input
                      type="range"
                      aria-label={`${label} Hz gain`}
                      min={-12}
                      max={12}
                      step={1}
                      value={val}
                      disabled={isBypassed}
                      onChange={(e) => onChangeBand(idx, Number(e.target.value))}
                      style={{
                        accentColor: accentHex,
                        writingMode: 'vertical-lr',
                        direction: 'rtl',
                      }}
                      className="relative z-10 h-24 w-5 cursor-pointer disabled:cursor-not-allowed"
                    />
                  </div>

                  <span className="text-[10px] font-mono-num text-white/50">{label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
