import { AudioMetrics, EQ_FREQUENCIES, FxPreset, SynthSpec, Track } from '../types';

export interface FxPresetConfig {
  label: string;
  category: 'eq' | 'fx';
  rate: number;
  reverb: number;
  delay: number;
  stereo8D: boolean;
  eq: number[];
}

export const FX_PRESETS: Record<FxPreset, FxPresetConfig> = {
  flat: {
    label: 'Flat',
    category: 'eq',
    rate: 1.0,
    reverb: 0,
    delay: 0,
    stereo8D: false,
    eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  'bass-boost': {
    label: 'Bass Boost',
    category: 'eq',
    rate: 1.0,
    reverb: 0,
    delay: 0,
    stereo8D: false,
    eq: [7, 6, 4, 2, 0, 0, 1, 1, 1, 0],
  },
  vocal: {
    label: 'Vocal',
    category: 'eq',
    rate: 1.0,
    reverb: 0,
    delay: 0,
    stereo8D: false,
    eq: [-2, -1, 0, 2, 4, 5, 4, 2, 0, -1],
  },
  club: {
    label: 'Club',
    category: 'eq',
    rate: 1.0,
    reverb: 0.08,
    delay: 0,
    stereo8D: false,
    eq: [6, 5, 3, 1, -1, 0, 2, 3, 4, 3],
  },
  acoustic: {
    label: 'Acoustic',
    category: 'eq',
    rate: 1.0,
    reverb: 0.05,
    delay: 0,
    stereo8D: false,
    eq: [2, 2, 1, 1, 2, 2, 3, 3, 2, 1],
  },
  'late-night': {
    label: 'Late Night',
    category: 'eq',
    rate: 1.0,
    reverb: 0.04,
    delay: 0,
    stereo8D: false,
    eq: [3, 2, 1, 0, -1, -1, -2, -2, -3, -4],
  },
  electronic: {
    label: 'Electronic',
    category: 'eq',
    rate: 1.0,
    reverb: 0,
    delay: 0,
    stereo8D: false,
    eq: [5, 4, 2, 0, -2, 0, 2, 4, 5, 4],
  },
  nightcore: {
    label: 'Nightcore',
    category: 'fx',
    rate: 1.24,
    reverb: 0.08,
    delay: 0,
    stereo8D: false,
    eq: [2, 1, 0, 0, 1, 2, 3, 4, 4, 3],
  },
  'slowed-reverb': {
    label: 'Slowed + Reverb',
    category: 'fx',
    rate: 0.82,
    reverb: 0.55,
    delay: 0.14,
    stereo8D: false,
    eq: [3, 2, 1, 0, -1, -1, 0, 1, 1, 0],
  },
  '8d': {
    label: '8D Audio',
    category: 'fx',
    rate: 1.0,
    reverb: 0.34,
    delay: 0.08,
    stereo8D: true,
    eq: [1, 1, 0, 0, 1, 1, 2, 2, 1, 1],
  },
  echo: {
    label: 'Echo',
    category: 'fx',
    rate: 1.0,
    reverb: 0.25,
    delay: 0.38,
    stereo8D: false,
    eq: [0, 0, 0, 1, 1, 2, 2, 1, 0, 0],
  },
};

function createImpulseResponse(ctx: AudioContext, duration = 2.2, decay = 2.8): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return impulse;
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private mediaSrc: MediaElementAudioSourceNode | null = null;
  private synthBus: GainNode | null = null;
  private hihatBuffer: AudioBuffer | null = null;
  private preampGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private eqTailNode: AudioNode | null = null;
  private dryGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private wetReverbGain: GainNode | null = null;
  private reverbConnected = false;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private wetDelayGain: GainNode | null = null;
  private delayConnected = false;
  private panner: StereoPannerNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));

  private activeTrack: Track | null = null;
  private activeStreamUrl: string | null = null;
  private isPlaying = false;
  private playToken = 0;
  private currentTime = 0;
  private pendingStartSec = 0;
  private synthStep = 0;
  private synthTimer: number | null = null;
  private lastTickPerf = 0;

  // Persisted DSP state stored on instance so hydration before AudioContext creation is never lost
  private playbackRate = 1.0;
  private reverbMix = 0;
  private echoMix = 0;
  private stereo8D = false;
  private volume = 0.78;
  private muted = false;
  private eqBands: number[] = Array(10).fill(0);
  private eqBypass = false;
  private preampDb = 0;

  private smoothBass = 0;
  private smoothMid = 0;
  private smoothTreble = 0;
  private externalMetrics: AudioMetrics | null = null;
  private externalBins: Uint8Array | null = null;
  private externalUpdatedAt = 0;

  public setExternalTelemetry(metrics: AudioMetrics | null, bins?: number[]) {
    this.externalMetrics = metrics;
    this.externalUpdatedAt = metrics ? performance.now() : 0;
    if (bins && bins.length > 0) {
      if (!this.externalBins || this.externalBins.length !== bins.length) {
        this.externalBins = new Uint8Array(bins.length);
      }
      for (let i = 0; i < bins.length; i++) {
        this.externalBins[i] = Math.max(0, Math.min(255, bins[i] || 0));
      }
    } else {
      this.externalBins = null;
    }
  }

  private onEndedCb: (() => void) | null = null;
  private onDurationCb: ((trackId: string, durationSec: number) => void) | null = null;
  private onErrorCb: ((message: string) => void) | null = null;

  public setOnEnded(cb: () => void) {
    this.onEndedCb = cb;
  }

  public setOnDuration(cb: (trackId: string, durationSec: number) => void) {
    this.onDurationCb = cb;
  }

  public setOnError(cb: (message: string) => void) {
    this.onErrorCb = cb;
  }

  public getAudioElement(): HTMLAudioElement | null {
    return this.audioEl;
  }

  public isAudioActive(): boolean {
    return Boolean(this.isPlaying && (this.activeStreamUrl || this.activeTrack?.synth));
  }

  public hasLoadedTrack(trackId: string): boolean {
    return Boolean(this.activeTrack?.id === trackId && (this.activeStreamUrl || this.activeTrack?.synth));
  }

  private ensureContext() {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const inputBus = ctx.createGain();

    const synthBus = ctx.createGain();
    synthBus.connect(inputBus);
    this.synthBus = synthBus;

    // Cache one reusable hi-hat noise buffer (no per-step AudioBuffer allocation)
    const hatBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.04), ctx.sampleRate);
    const hatData = hatBuf.getChannelData(0);
    for (let i = 0; i < hatData.length; i++) {
      hatData[i] = (Math.random() * 2 - 1) * (1 - i / hatData.length);
    }
    this.hihatBuffer = hatBuf;

    // Preamp stage right before the 10-band EQ filter chain
    const preampGain = ctx.createGain();
    preampGain.gain.value = this.eqBypass ? 1 : dbToLinear(this.preampDb);
    inputBus.connect(preampGain);
    this.preampGain = preampGain;

    let prev: AudioNode = preampGain;
    this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.1;
      f.gain.value = this.eqBypass ? 0 : (this.eqBands[idx] ?? 0);
      prev.connect(f);
      prev = f;
      return f;
    });

    const panner = ctx.createStereoPanner();
    const dryGain = ctx.createGain();
    dryGain.gain.value = 1 - this.reverbMix * 0.25;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.volume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.44;
    this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    prev.connect(dryGain);
    dryGain.connect(panner);
    panner.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    this.eqTailNode = prev;
    this.dryGain = dryGain;
    this.panner = panner;
    this.masterGain = masterGain;
    this.analyser = analyser;

    // Lazily wire reverb/delay wet branches only when non-zero (avoids continuous convolution CPU on dry presets)
    this.syncWetBranches();

    const audioEl = new Audio();
    audioEl.crossOrigin = 'anonymous';
    audioEl.preload = 'auto';
    audioEl.addEventListener('loadedmetadata', () => {
      if (!this.activeStreamUrl) return;
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        if (this.activeTrack) {
          this.onDurationCb?.(this.activeTrack.id, Math.round(audioEl.duration));
        }
        if (this.pendingStartSec > 0 && audioEl.duration > this.pendingStartSec + 1.5) {
          audioEl.currentTime = this.pendingStartSec;
          this.pendingStartSec = 0;
        }
        if (this.isPlaying && this.masterGain && this.ctx) {
          const t = this.ctx.currentTime;
          const target = this.muted ? 0 : this.volume;
          this.masterGain.gain.cancelScheduledValues(t);
          this.masterGain.gain.setValueAtTime(0, t);
          this.masterGain.gain.linearRampToValueAtTime(target, t + 0.025);
        }
      }
    });
    audioEl.addEventListener('ended', () => {
      if (this.activeStreamUrl) {
        this.isPlaying = false;
        this.onEndedCb?.();
      }
    });
    audioEl.addEventListener('error', () => {
      if (!this.activeStreamUrl) return;
      const err = audioEl.error;
      // Ignore intentional aborts caused by clearing src or rapid track switching
      if (err?.code === MediaError.MEDIA_ERR_ABORTED) return;
      this.isPlaying = false;
      const label = this.activeTrack?.title ? `"${this.activeTrack.title}"` : 'audio stream';
      const detail =
        err?.code === MediaError.MEDIA_ERR_NETWORK
          ? `Network error loading audio for ${label}`
          : err?.code === MediaError.MEDIA_ERR_DECODE
            ? `Audio decode error for ${label}`
            : err?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
              ? `Unsupported or unavailable audio stream for ${label}`
              : `Could not play audio stream for ${label}`;
      this.onErrorCb?.(detail);
    });
    this.audioEl = audioEl;
    this.mediaSrc = ctx.createMediaElementSource(audioEl);
    this.mediaSrc.connect(inputBus);
  }

  private resetAudioElement() {
    if (!this.audioEl) return;
    this.audioEl.pause();
    this.audioEl.removeAttribute('src');
    this.audioEl.load();
  }

  private silenceSynthBus() {
    if (this.synthBus && this.ctx) {
      this.synthBus.gain.cancelScheduledValues(this.ctx.currentTime);
      this.synthBus.gain.setValueAtTime(0, this.ctx.currentTime);
      this.synthBus.gain.setTargetAtTime(1, this.ctx.currentTime + 0.02, 0.015);
    }
  }

  public loadTrack(track: Track, startAtSec = 0, autoPlay = false) {
    this.playToken++;
    this.stopSynthLoop();
    this.silenceSynthBus();

    this.activeTrack = track;
    this.activeStreamUrl = track.audioUrl ?? null;
    this.currentTime =
      track.durationSec > 0 ? Math.min(startAtSec, Math.max(0, track.durationSec - 1)) : Math.max(0, startAtSec);
    this.pendingStartSec = this.currentTime;
    this.synthStep = Math.floor(this.currentTime * 2);

    if (this.activeStreamUrl) {
      this.ensureContext();
      if (this.audioEl) {
        this.audioEl.crossOrigin = 'anonymous';
        this.audioEl.preload = 'auto';
        this.audioEl.pause();
        this.audioEl.src = this.activeStreamUrl;
        this.audioEl.playbackRate = this.playbackRate;
        this.audioEl.load();
      }
    } else {
      this.resetAudioElement();
    }

    if (autoPlay) {
      void this.play();
    } else {
      this.isPlaying = false;
    }
  }

  public setStreamUrl(url: string, startSec = 0, autoPlay = false) {
    this.playToken++;
    this.stopSynthLoop();
    this.silenceSynthBus();

    const cleanUrl = url.trim();
    if (!cleanUrl) {
      this.activeStreamUrl = null;
      this.isPlaying = false;
      this.resetAudioElement();
      return;
    }

    this.activeStreamUrl = cleanUrl;
    const clampedStart = Math.max(0, startSec);
    this.currentTime = clampedStart;
    this.pendingStartSec = clampedStart;

    this.ensureContext();
    if (this.audioEl) {
      this.audioEl.crossOrigin = 'anonymous';
      this.audioEl.preload = 'auto';
      this.audioEl.pause();
      this.audioEl.src = cleanUrl;
      this.audioEl.playbackRate = this.playbackRate;
      this.audioEl.load();
    }

    if (autoPlay) {
      void this.play();
    } else {
      this.isPlaying = false;
    }
  }

  public async play(): Promise<boolean> {
    if (!this.activeStreamUrl && !this.activeTrack?.synth) {
      this.isPlaying = false;
      if (this.activeTrack) {
        this.onErrorCb?.(`No playable audio source available for "${this.activeTrack.title}"`);
      }
      return false;
    }

    const token = ++this.playToken;
    this.ensureContext();
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return false;
      }
    }
    // Guard against pause(), loadTrack(), or setStreamUrl() called during async resume()
    if (token !== this.playToken) return false;

    this.isPlaying = true;
    this.lastTickPerf = performance.now();

    if (this.activeStreamUrl && this.audioEl) {
      this.audioEl.playbackRate = this.playbackRate;
      const needsPreSeek = this.pendingStartSec > 0 && this.audioEl.readyState < 1;
      if (this.pendingStartSec > 0 && this.audioEl.readyState >= 1) {
        const dur = this.audioEl.duration;
        if (!Number.isFinite(dur) || dur > this.pendingStartSec + 1.5) {
          this.audioEl.currentTime = this.pendingStartSec;
        }
        this.pendingStartSec = 0;
      }
      // Anti-pop fade-in (or hold silent until loadedmetadata applies pendingStartSec)
      if (this.masterGain && this.ctx) {
        const t = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(t);
        this.masterGain.gain.setValueAtTime(0, t);
        if (!needsPreSeek && !this.muted) {
          this.masterGain.gain.linearRampToValueAtTime(this.volume, t + 0.025);
        }
      }
      try {
        await this.audioEl.play();
        if (token !== this.playToken) {
          this.audioEl.pause();
          return false;
        }
        return true;
      } catch (err) {
        if (token !== this.playToken) return false;
        const domErr = err as DOMException | undefined;
        // AbortError occurs if a newer load/pause raced with play()
        if (domErr?.name === 'AbortError') return false;
        this.isPlaying = false;
        if (domErr?.name === 'NotAllowedError') {
          this.onErrorCb?.('Playback blocked by browser — click Play again to start audio');
        } else {
          const msg = domErr?.message || 'Network or stream error during playback';
          this.onErrorCb?.(msg);
        }
        return false;
      }
    } else {
      this.startSynthLoop();
      return true;
    }
  }

  public pause() {
    this.playToken++;
    this.isPlaying = false;
    this.stopSynthLoop();
    if (this.audioEl) {
      this.audioEl.pause();
    }
    // Suspend AudioContext while idle so EQ/reverb DSP consumes zero CPU
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  // Fully detach any active stream/track so delayed media error/ended events can never fire after handing off to another engine
  public stop() {
    this.playToken++;
    this.isPlaying = false;
    this.activeTrack = null;
    this.activeStreamUrl = null;
    this.pendingStartSec = 0;
    this.stopSynthLoop();
    this.silenceSynthBus();
    this.resetAudioElement();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  public seek(sec: number) {
    const mediaDur =
      this.activeStreamUrl && this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
        ? this.audioEl.duration
        : (this.activeTrack?.durationSec ?? 0);
    const clamped = mediaDur > 0 ? Math.max(0, Math.min(sec, mediaDur)) : Math.max(0, sec);
    this.currentTime = clamped;
    this.pendingStartSec = clamped;
    this.synthStep = Math.floor(clamped * 2) % 32;
    this.lastTickPerf = performance.now();
    if (this.activeStreamUrl && this.audioEl && this.audioEl.readyState >= 1) {
      this.audioEl.currentTime = clamped;
      this.pendingStartSec = 0;
    }
  }

  public getCurrentTime(): number {
    if (this.activeStreamUrl && this.audioEl) {
      if (this.pendingStartSec > 0 && this.audioEl.readyState < 1) {
        return this.pendingStartSec;
      }
      return Number.isFinite(this.audioEl.currentTime) ? this.audioEl.currentTime : this.currentTime;
    }
    if (!this.activeTrack) return 0;
    if (this.isPlaying) {
      const now = performance.now();
      const dt = ((now - this.lastTickPerf) / 1000) * this.playbackRate;
      this.lastTickPerf = now;
      this.currentTime += dt;
      if (this.activeTrack.durationSec > 0 && this.currentTime >= this.activeTrack.durationSec) {
        this.currentTime = 0;
        this.pause();
        this.onEndedCb?.();
      }
    }
    return this.currentTime;
  }

  public setVolume(vol: number, muted: boolean) {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setPreamp(db: number) {
    this.preampDb = Math.max(-12, Math.min(12, db));
    if (this.preampGain && this.ctx && !this.eqBypass) {
      this.preampGain.gain.setTargetAtTime(dbToLinear(this.preampDb), this.ctx.currentTime, 0.02);
    }
  }

  public setEqBypass(bypass: boolean) {
    this.eqBypass = bypass;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (bypass) {
      this.eqFilters.forEach((f) => {
        f.gain.cancelScheduledValues(now);
        f.gain.setValueAtTime(0, now);
      });
      if (this.preampGain) {
        this.preampGain.gain.cancelScheduledValues(now);
        this.preampGain.gain.setValueAtTime(1, now);
      }
    } else {
      this.eqFilters.forEach((f, idx) => {
        f.gain.cancelScheduledValues(now);
        f.gain.setValueAtTime(this.eqBands[idx] ?? 0, now);
      });
      if (this.preampGain) {
        this.preampGain.gain.cancelScheduledValues(now);
        this.preampGain.gain.setValueAtTime(dbToLinear(this.preampDb), now);
      }
    }
  }

  public setEqBands(bands: number[]) {
    this.eqBands = bands.slice(0, 10);
    if (this.ctx && !this.eqBypass) {
      this.eqFilters.forEach((f, idx) => {
        f.gain.setTargetAtTime(this.eqBands[idx] ?? 0, this.ctx!.currentTime, 0.03);
      });
    }
  }

  public applyFxPreset(preset: FxPreset, updateEq = true): {
    eq: number[];
    speed: number;
    reverb: number;
    echo: number;
    stereo8D: boolean;
  } {
    const cfg = FX_PRESETS[preset] ?? FX_PRESETS.flat;
    this.setFineFx({
      speed: cfg.rate,
      reverb: cfg.reverb,
      echo: cfg.delay,
      stereo8D: cfg.stereo8D,
    });
    if (updateEq) {
      this.setEqBands(cfg.eq);
    }
    return {
      eq: cfg.eq,
      speed: cfg.rate,
      reverb: cfg.reverb,
      echo: cfg.delay,
      stereo8D: cfg.stereo8D,
    };
  }

  private syncWetBranches() {
    if (!this.ctx || !this.eqTailNode || !this.panner) return;
    if (this.reverbMix > 0.001 && !this.reverbConnected) {
      if (!this.convolver) {
        this.convolver = this.ctx.createConvolver();
        this.convolver.buffer = createImpulseResponse(this.ctx);
      }
      if (!this.wetReverbGain) {
        this.wetReverbGain = this.ctx.createGain();
        this.wetReverbGain.gain.value = this.reverbMix;
      }
      try {
        this.eqTailNode.connect(this.convolver);
        this.convolver.connect(this.wetReverbGain);
        this.wetReverbGain.connect(this.panner);
        this.reverbConnected = true;
      } catch {
        // ignore graph reconnect errors
      }
    } else if (this.reverbMix <= 0.001 && this.reverbConnected) {
      try {
        if (this.convolver) this.eqTailNode.disconnect(this.convolver);
        this.convolver?.disconnect();
        this.wetReverbGain?.disconnect();
      } catch {
        // ignore
      }
      this.reverbConnected = false;
    }

    if (this.echoMix > 0.001 && !this.delayConnected) {
      if (!this.delayNode) {
        this.delayNode = this.ctx.createDelay(1.0);
        this.delayNode.delayTime.value = 0.28;
        this.delayFeedback = this.ctx.createGain();
        this.delayFeedback.gain.value = 0.36;
        this.wetDelayGain = this.ctx.createGain();
        this.wetDelayGain.gain.value = this.echoMix;
      }
      try {
        this.eqTailNode.connect(this.delayNode);
        this.delayNode.connect(this.delayFeedback!);
        this.delayFeedback!.connect(this.delayNode);
        this.delayNode.connect(this.wetDelayGain!);
        this.wetDelayGain!.connect(this.panner);
        this.delayConnected = true;
      } catch {
        // ignore
      }
    } else if (this.echoMix <= 0.001 && this.delayConnected) {
      try {
        if (this.delayNode) this.eqTailNode.disconnect(this.delayNode);
        this.delayNode?.disconnect();
        this.delayFeedback?.disconnect();
        this.wetDelayGain?.disconnect();
      } catch {
        // ignore
      }
      this.delayConnected = false;
    }
  }

  public setFineFx(opts: { speed?: number; reverb?: number; echo?: number; stereo8D?: boolean }) {
    if (typeof opts.speed === 'number') {
      this.playbackRate = Math.max(0.65, Math.min(1.45, opts.speed));
      if (this.audioEl) this.audioEl.playbackRate = this.playbackRate;
      if (this.isPlaying && this.activeTrack && !this.activeStreamUrl) {
        this.stopSynthLoop();
        this.startSynthLoop();
      }
    }
    if (typeof opts.reverb === 'number') {
      this.reverbMix = Math.max(0, Math.min(1, opts.reverb));
    }
    if (typeof opts.echo === 'number') {
      this.echoMix = Math.max(0, Math.min(1, opts.echo));
    }
    if (typeof opts.stereo8D === 'boolean') {
      this.stereo8D = opts.stereo8D;
    }
    if (this.ctx && this.dryGain) {
      this.syncWetBranches();
      const t = this.ctx.currentTime;
      if (this.wetReverbGain && this.reverbConnected) {
        this.wetReverbGain.gain.setTargetAtTime(this.reverbMix, t, 0.05);
      }
      this.dryGain.gain.setTargetAtTime(1 - this.reverbMix * 0.25, t, 0.05);
      if (this.wetDelayGain && this.delayConnected) {
        this.wetDelayGain.gain.setTargetAtTime(this.echoMix, t, 0.05);
      }
    }
  }

  public getFrequencyData(target?: Uint8Array): Uint8Array {
    const extFresh = this.externalBins && performance.now() - this.externalUpdatedAt < 800;
    if (extFresh && this.externalBins) {
      // Upsample external 64-bin FFT into freqBins for smooth EqPopover visualization
      const extLen = this.externalBins.length;
      for (let i = 0; i < this.freqBins.length; i++) {
        const srcIdx = Math.min(extLen - 1, Math.floor((i / this.freqBins.length) * extLen));
        this.freqBins[i] = this.externalBins[srcIdx];
      }
    } else if (this.isPlaying && this.analyser) {
      this.analyser.getByteFrequencyData(this.freqBins);
    } else {
      for (let i = 0; i < this.freqBins.length; i++) {
        this.freqBins[i] = Math.floor(this.freqBins[i] * 0.82);
      }
    }

    if (target) {
      const count = Math.min(target.length, this.freqBins.length);
      for (let i = 0; i < count; i++) {
        target[i] = this.freqBins[i];
      }
      if (target.length > count) {
        target.fill(0, count);
      }
      return target;
    }
    return this.freqBins;
  }

  public getMetrics(): AudioMetrics {
    if (this.externalMetrics && performance.now() - this.externalUpdatedAt < 800) {
      return this.externalMetrics;
    }
    if (this.panner && this.ctx && this.ctx.state === 'running') {
      const targetPan = this.stereo8D && this.isPlaying ? Math.sin(performance.now() * 0.0014) * 0.85 : 0;
      this.panner.pan.setTargetAtTime(targetPan, this.ctx.currentTime, 0.05);
    }

    if (!this.isPlaying || !this.analyser) {
      this.smoothBass *= 0.84;
      this.smoothMid *= 0.84;
      this.smoothTreble *= 0.84;
      return {
        bass: this.smoothBass,
        mid: this.smoothMid,
        treble: this.smoothTreble,
        energy: (this.smoothBass + this.smoothMid + this.smoothTreble) / 3,
        peak: false,
      };
    }

    this.analyser.getByteFrequencyData(this.freqBins);
    const avgRange = (start: number, end: number) => {
      let sum = 0;
      for (let i = start; i < end && i < this.freqBins.length; i++) sum += this.freqBins[i];
      return sum / Math.max(1, end - start) / 255;
    };

    const rawBass = avgRange(1, 8);
    const rawMid = avgRange(8, 36);
    const rawTreble = avgRange(36, 96);
    const prevBass = this.smoothBass;

    const follow = (prev: number, next: number) =>
      next > prev ? prev * 0.22 + next * 0.78 : prev * 0.78 + next * 0.22;

    this.smoothBass = follow(this.smoothBass, rawBass);
    this.smoothMid = follow(this.smoothMid, rawMid);
    this.smoothTreble = follow(this.smoothTreble, rawTreble);

    return {
      bass: this.smoothBass,
      mid: this.smoothMid,
      treble: this.smoothTreble,
      energy: this.smoothBass * 0.55 + this.smoothMid * 0.3 + this.smoothTreble * 0.15,
      peak: rawBass > 0.36 && rawBass - prevBass > 0.06,
    };
  }

  private startSynthLoop() {
    this.stopSynthLoop();
    const spec = this.activeTrack?.synth;
    if (!spec || !this.ctx || !this.synthBus) return;

    const stepMs = 60000 / (spec.bpm * this.playbackRate) / 2;
    const triggerStep = () => {
      if (!this.isPlaying || !this.ctx || !this.synthBus) return;
      this.playSynthStep(spec, this.synthStep);
      this.synthStep = (this.synthStep + 1) % 32;
    };
    triggerStep();
    this.synthTimer = window.setInterval(triggerStep, stepMs);
  }

  private stopSynthLoop() {
    if (this.synthTimer !== null) {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
  }

  private playSynthStep(spec: SynthSpec, step: number) {
    if (!this.ctx || !this.synthBus) return;
    const now = this.ctx.currentTime;
    const bar = Math.floor(step / 8) % spec.chords.length;
    const beatInBar = step % 8;

    if (beatInBar === 0 || beatInBar === 4 || (beatInBar === 6 && bar % 2 === 1)) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(132, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      g.gain.setValueAtTime(0.42, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(g);
      g.connect(this.synthBus);
      osc.start(now);
      osc.stop(now + 0.24);
    }

    if (beatInBar % 2 === 1 && this.hihatBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.hihatBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6500;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.06, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      noise.connect(hp);
      hp.connect(g);
      g.connect(this.synthBus);
      noise.start(now);
    }

    if (beatInBar === 0) {
      const bassOsc = this.ctx.createOscillator();
      const bassGain = this.ctx.createGain();
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      bassOsc.type = 'triangle';
      bassOsc.frequency.setValueAtTime(
        spec.bassNotes[bar] * (this.playbackRate > 1.1 ? 1.12 : this.playbackRate < 0.9 ? 0.9 : 1),
        now,
      );
      bassGain.gain.setValueAtTime(0.001, now);
      bassGain.gain.linearRampToValueAtTime(0.24, now + 0.06);
      bassGain.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
      bassOsc.connect(lp);
      lp.connect(bassGain);
      bassGain.connect(this.synthBus);
      bassOsc.start(now);
      bassOsc.stop(now + 1.6);

      spec.chords[bar].forEach((freq) => {
        if (!this.ctx || !this.synthBus) return;
        const pad = this.ctx.createOscillator();
        const padGain = this.ctx.createGain();
        const padLp = this.ctx.createBiquadFilter();
        padLp.type = 'lowpass';
        padLp.frequency.value = 1100;
        pad.type = spec.waveform;
        pad.frequency.setValueAtTime(freq, now);
        padGain.gain.setValueAtTime(0.001, now);
        padGain.gain.linearRampToValueAtTime(0.045, now + 0.25);
        padGain.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
        pad.connect(padLp);
        padLp.connect(padGain);
        padGain.connect(this.synthBus);
        pad.start(now);
        pad.stop(now + 1.85);
      });
    }

    if (beatInBar === 0 || beatInBar === 2 || beatInBar === 5 || beatInBar === 7) {
      const noteFreq = spec.leadNotes[(step + bar) % spec.leadNotes.length];
      const lead = this.ctx.createOscillator();
      const leadGain = this.ctx.createGain();
      lead.type = 'sine';
      lead.frequency.setValueAtTime(noteFreq, now);
      leadGain.gain.setValueAtTime(0.001, now);
      leadGain.gain.linearRampToValueAtTime(0.075, now + 0.02);
      leadGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      lead.connect(leadGain);
      leadGain.connect(this.synthBus);
      lead.start(now);
      lead.stop(now + 0.45);
    }
  }
}

export const audioEngine = new AudioEngine();
