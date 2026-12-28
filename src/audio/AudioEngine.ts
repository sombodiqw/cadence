import { AudioMetrics, EQ_FREQUENCIES, FxPreset, SynthSpec, Track } from '../types';

export const FX_PRESETS: Record<
  FxPreset,
  { label: string; rate: number; reverb: number; delay: number; stereo8D: boolean; eq: number[] }
> = {
  flat: {
    label: 'Flat',
    rate: 1.0,
    reverb: 0,
    delay: 0,
    stereo8D: false,
    eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  nightcore: {
    label: 'Nightcore',
    rate: 1.24,
    reverb: 0.08,
    delay: 0,
    stereo8D: false,
    eq: [2, 1, 0, 0, 1, 2, 3, 4, 4, 3],
  },
  'slowed-reverb': {
    label: 'Slowed + Reverb',
    rate: 0.82,
    reverb: 0.55,
    delay: 0.14,
    stereo8D: false,
    eq: [3, 2, 1, 0, -1, -1, 0, 1, 1, 0],
  },
  '8d': {
    label: '8D Audio',
    rate: 1.0,
    reverb: 0.34,
    delay: 0.08,
    stereo8D: true,
    eq: [1, 1, 0, 0, 1, 1, 2, 2, 1, 1],
  },
  'bass-boost': {
    label: 'Bass Boost',
    rate: 1.0,
    reverb: 0,
    delay: 0,
    stereo8D: false,
    eq: [7, 6, 4, 2, 0, 0, 1, 1, 1, 0],
  },
  echo: {
    label: 'Echo',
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

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private mediaSrc: MediaElementAudioSourceNode | null = null;
  private synthBus: GainNode | null = null;
  private hihatBuffer: AudioBuffer | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private dryGain: GainNode | null = null;
  private wetReverbGain: GainNode | null = null;
  private wetDelayGain: GainNode | null = null;
  private panner: StereoPannerNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));

  private activeTrack: Track | null = null;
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

  private smoothBass = 0;
  private smoothMid = 0;
  private smoothTreble = 0;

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

    let prev: AudioNode = inputBus;
    this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.1;
      f.gain.value = this.eqBands[idx] ?? 0;
      prev.connect(f);
      prev = f;
      return f;
    });

    const panner = ctx.createStereoPanner();
    const dryGain = ctx.createGain();
    dryGain.gain.value = 1 - this.reverbMix * 0.25;

    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseResponse(ctx);
    const wetReverbGain = ctx.createGain();
    wetReverbGain.gain.value = this.reverbMix;

    const delayNode = ctx.createDelay(1.0);
    delayNode.delayTime.value = 0.28;
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = 0.36;
    const wetDelayGain = ctx.createGain();
    wetDelayGain.gain.value = this.echoMix;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.volume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.42;
    this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    prev.connect(dryGain);
    dryGain.connect(panner);

    prev.connect(convolver);
    convolver.connect(wetReverbGain);
    wetReverbGain.connect(panner);

    prev.connect(delayNode);
    delayNode.connect(delayFeedback);
    delayFeedback.connect(delayNode);
    delayNode.connect(wetDelayGain);
    wetDelayGain.connect(panner);

    panner.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    this.dryGain = dryGain;
    this.wetReverbGain = wetReverbGain;
    this.wetDelayGain = wetDelayGain;
    this.panner = panner;
    this.masterGain = masterGain;
    this.analyser = analyser;

    const audioEl = new Audio();
    audioEl.crossOrigin = 'anonymous';
    audioEl.addEventListener('loadedmetadata', () => {
      if (this.activeTrack?.audioUrl && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        this.onDurationCb?.(this.activeTrack.id, Math.round(audioEl.duration));
        if (this.pendingStartSec > 0 && audioEl.duration > this.pendingStartSec + 2) {
          audioEl.currentTime = this.pendingStartSec;
          this.pendingStartSec = 0;
        }
      }
    });
    audioEl.addEventListener('ended', () => {
      if (this.activeTrack?.audioUrl) {
        this.isPlaying = false;
        this.onEndedCb?.();
      }
    });
    audioEl.addEventListener('error', () => {
      if (this.activeTrack?.audioUrl) {
        this.isPlaying = false;
        this.onErrorCb?.(`Could not play audio stream for "${this.activeTrack.title}"`);
      }
    });
    this.audioEl = audioEl;
    this.mediaSrc = ctx.createMediaElementSource(audioEl);
    this.mediaSrc.connect(inputBus);
  }

  public loadTrack(track: Track, startAtSec = 0, autoPlay = false) {
    this.playToken++;
    this.stopSynthLoop();
    // Silence any decaying synth tails immediately when switching tracks
    if (this.synthBus && this.ctx) {
      this.synthBus.gain.cancelScheduledValues(this.ctx.currentTime);
      this.synthBus.gain.setValueAtTime(0, this.ctx.currentTime);
      this.synthBus.gain.setTargetAtTime(1, this.ctx.currentTime + 0.02, 0.015);
    }

    this.activeTrack = track;
    this.currentTime = Math.min(startAtSec, Math.max(0, track.durationSec - 1));
    this.pendingStartSec = this.currentTime;
    this.synthStep = Math.floor(this.currentTime * 2);

    if (track.audioUrl) {
      this.ensureContext();
      if (this.audioEl) {
        this.audioEl.pause();
        this.audioEl.src = track.audioUrl;
        this.audioEl.playbackRate = this.playbackRate;
        this.audioEl.load();
      }
    } else if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute('src');
      this.audioEl.load();
    }

    if (autoPlay) {
      void this.play();
    } else {
      this.isPlaying = false;
    }
  }

  public async play(): Promise<boolean> {
    if (!this.activeTrack) return false;
    if (!this.activeTrack.audioUrl && !this.activeTrack.synth) {
      this.isPlaying = false;
      this.onErrorCb?.(`No playable preview available for "${this.activeTrack.title}"`);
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
    // Guard against pause() or loadTrack() called during async resume()
    if (token !== this.playToken) return false;

    this.isPlaying = true;
    this.lastTickPerf = performance.now();

    if (this.activeTrack.audioUrl && this.audioEl) {
      this.audioEl.playbackRate = this.playbackRate;
      try {
        await this.audioEl.play();
        if (token !== this.playToken) {
          this.audioEl.pause();
          return false;
        }
        return true;
      } catch {
        if (token === this.playToken) {
          this.isPlaying = false;
          this.onErrorCb?.('Playback blocked by browser — click Play again to start audio');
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

  public seek(sec: number) {
    if (!this.activeTrack) return;
    const clamped = Math.max(0, Math.min(sec, this.activeTrack.durationSec));
    this.currentTime = clamped;
    this.pendingStartSec = clamped;
    this.synthStep = Math.floor(clamped * 2) % 32;
    this.lastTickPerf = performance.now();
    if (this.activeTrack.audioUrl && this.audioEl && this.audioEl.readyState >= 1) {
      this.audioEl.currentTime = clamped;
    }
  }

  public getCurrentTime(): number {
    if (!this.activeTrack) return 0;
    if (this.activeTrack.audioUrl && this.audioEl) {
      return Number.isFinite(this.audioEl.currentTime) ? this.audioEl.currentTime : this.currentTime;
    }
    if (this.isPlaying) {
      const now = performance.now();
      const dt = ((now - this.lastTickPerf) / 1000) * this.playbackRate;
      this.lastTickPerf = now;
      this.currentTime += dt;
      if (this.currentTime >= this.activeTrack.durationSec) {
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

  public setEqBands(bands: number[]) {
    this.eqBands = bands.slice(0, 10);
    if (this.ctx) {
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
    const cfg = FX_PRESETS[preset];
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

  public setFineFx(opts: { speed?: number; reverb?: number; echo?: number; stereo8D?: boolean }) {
    if (typeof opts.speed === 'number') {
      this.playbackRate = Math.max(0.65, Math.min(1.45, opts.speed));
      if (this.audioEl) this.audioEl.playbackRate = this.playbackRate;
      if (this.isPlaying && this.activeTrack && !this.activeTrack.audioUrl) {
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
    if (this.ctx && this.wetReverbGain && this.wetDelayGain && this.dryGain) {
      const t = this.ctx.currentTime;
      this.wetReverbGain.gain.setTargetAtTime(this.reverbMix, t, 0.05);
      this.dryGain.gain.setTargetAtTime(1 - this.reverbMix * 0.25, t, 0.05);
      this.wetDelayGain.gain.setTargetAtTime(this.echoMix, t, 0.05);
    }
  }

  public getMetrics(): AudioMetrics {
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

    const rawBass = avgRange(1, 14);
    const rawMid = avgRange(14, 64);
    const rawTreble = avgRange(64, 160);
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
