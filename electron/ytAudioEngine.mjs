import { BrowserWindow, session } from 'electron';

const CLEAN_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const DSP_INJECT_SCRIPT = `(() => {
  if (window.__cadenceYtDspInstalled) return true;
  window.__cadenceYtDspInstalled = true;

  const FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const state = {
    ctx: null,
    srcVideo: null,
    srcNode: null,
    preamp: null,
    filters: [],
    dryGain: null,
    convolver: null,
    wetReverb: null,
    delayNode: null,
    delayFb: null,
    wetDelay: null,
    panner: null,
    masterGain: null,
    analyser: null,
    bins: new Uint8Array(128),
    eqBands: [0,0,0,0,0,0,0,0,0,0],
    eqBypass: false,
    preampDb: 0,
    speed: 1.0,
    reverb: 0,
    echo: 0,
    stereo8D: false,
    volume: 0.78,
    muted: false,
    wantPlaying: false,
    startSec: 0,
    appliedStart: false,
    endedSent: false,
    smoothBass: 0,
    smoothMid: 0,
    smoothTreble: 0,
  };

  function makeImpulse(ctx, dur = 2.0, decay = 2.6) {
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  function applyDspToNodes() {
    if (!state.ctx) return;
    const t = state.ctx.currentTime;
    const safePreampDb = Number.isFinite(state.preampDb) ? state.preampDb : 0;
    const preampLin = state.eqBypass ? 1 : Math.pow(10, safePreampDb / 20);
    if (state.preamp) state.preamp.gain.setTargetAtTime(preampLin, t, 0.025);
    state.filters.forEach((f, i) => {
      const bandVal = Number.isFinite(state.eqBands[i]) ? state.eqBands[i] : 0;
      const g = state.eqBypass ? 0 : bandVal;
      f.gain.setTargetAtTime(g, t, 0.025);
    });
    const safeReverb = Number.isFinite(state.reverb) ? state.reverb : 0;
    const safeEcho = Number.isFinite(state.echo) ? state.echo : 0;
    const safeVol = Number.isFinite(state.volume) ? state.volume : 0.78;
    const safeSpeed = Number.isFinite(state.speed) ? state.speed : 1;
    if (state.wetReverb) state.wetReverb.gain.setTargetAtTime(safeReverb, t, 0.04);
    if (state.dryGain) state.dryGain.gain.setTargetAtTime(1 - safeReverb * 0.25, t, 0.04);
    if (state.wetDelay) state.wetDelay.gain.setTargetAtTime(safeEcho, t, 0.04);
    if (state.masterGain) {
      state.masterGain.gain.setTargetAtTime(state.muted ? 0 : Math.max(0, Math.min(1, safeVol)), t, 0.02);
    }
    if (state.srcVideo) {
      try { state.srcVideo.playbackRate = Math.max(0.65, Math.min(1.45, safeSpeed)); } catch {}
    }
  }

  function disconnectNode(node) {
    if (!node) return;
    try { node.disconnect(); } catch {}
  }

  function disconnectPrevNodes() {
    disconnectNode(state.srcNode);
    disconnectNode(state.preamp);
    if (Array.isArray(state.filters)) state.filters.forEach(disconnectNode);
    disconnectNode(state.dryGain);
    disconnectNode(state.convolver);
    disconnectNode(state.wetReverb);
    disconnectNode(state.delayNode);
    disconnectNode(state.delayFb);
    disconnectNode(state.wetDelay);
    disconnectNode(state.panner);
    disconnectNode(state.masterGain);
    disconnectNode(state.analyser);
  }

  function attachVideo(video) {
    if (!video || state.srcVideo === video) return;
    try {
      disconnectPrevNodes();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = state.ctx || new AudioCtx();
      state.ctx = ctx;

      const src = ctx.createMediaElementSource(video);
      const preamp = ctx.createGain();
      src.connect(preamp);

      let prev = preamp;
      const filters = FREQS.map((freq, idx) => {
        const f = ctx.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : idx === FREQS.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.1;
        prev.connect(f);
        prev = f;
        return f;
      });

      const dryGain = ctx.createGain();
      const convolver = ctx.createConvolver();
      convolver.buffer = makeImpulse(ctx);
      const wetReverb = ctx.createGain();

      const delayNode = ctx.createDelay(1.0);
      delayNode.delayTime.value = 0.28;
      const delayFb = ctx.createGain();
      delayFb.gain.value = 0.36;
      const wetDelay = ctx.createGain();

      const panner = ctx.createStereoPanner();
      const masterGain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.48;

      prev.connect(dryGain);
      dryGain.connect(panner);
      prev.connect(convolver);
      convolver.connect(wetReverb);
      wetReverb.connect(panner);
      prev.connect(delayNode);
      delayNode.connect(delayFb);
      delayFb.connect(delayNode);
      delayNode.connect(wetDelay);
      wetDelay.connect(panner);
      panner.connect(masterGain);
      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      state.srcVideo = video;
      state.srcNode = src;
      state.preamp = preamp;
      state.filters = filters;
      state.dryGain = dryGain;
      state.convolver = convolver;
      state.wetReverb = wetReverb;
      state.delayNode = delayNode;
      state.delayFb = delayFb;
      state.wetDelay = wetDelay;
      state.panner = panner;
      state.masterGain = masterGain;
      state.analyser = analyser;
      state.bins = new Uint8Array(analyser.frequencyBinCount);

      video.muted = false;
      video.volume = 1;
      applyDspToNodes();
    } catch {}
  }

  function tickAdGuard() {
    const adActive = Boolean(document.querySelector('.ad-showing, .ad-interrupting'));
    const v = document.querySelector('video');
    if (adActive && v) {
      if (state.masterGain && state.ctx) {
        state.masterGain.gain.setTargetAtTime(0, state.ctx.currentTime, 0.01);
      }
      const skipBtn = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern');
      if (skipBtn) skipBtn.click();
      if (Number.isFinite(v.duration) && v.duration > 0 && v.duration < 120) {
        try { v.currentTime = v.duration - 0.1; } catch {}
      }
      return true;
    }
    return false;
  }

  window.__cadenceYtCmd = {
    configure(opts) {
      if (typeof opts.volume === 'number' && Number.isFinite(opts.volume)) state.volume = opts.volume;
      if (typeof opts.muted === 'boolean') state.muted = opts.muted;
      if (Array.isArray(opts.eqBands) && opts.eqBands.length === 10) state.eqBands = opts.eqBands.slice();
      if (typeof opts.eqBypass === 'boolean') state.eqBypass = opts.eqBypass;
      if (typeof opts.preampDb === 'number') state.preampDb = opts.preampDb;
      if (typeof opts.speed === 'number') state.speed = opts.speed;
      if (typeof opts.reverb === 'number') state.reverb = opts.reverb;
      if (typeof opts.echo === 'number') state.echo = opts.echo;
      if (typeof opts.stereo8D === 'boolean') state.stereo8D = opts.stereo8D;
      if (typeof opts.wantPlaying === 'boolean') state.wantPlaying = opts.wantPlaying;
      if (typeof opts.startSec === 'number') {
        state.startSec = opts.startSec;
        state.appliedStart = false;
        state.endedSent = false;
      }
      const v = document.querySelector('video');
      if (v) attachVideo(v);
      applyDspToNodes();
    },
    play() {
      state.wantPlaying = true;
      state.endedSent = false;
      const v = document.querySelector('video');
      if (v) {
        attachVideo(v);
        if (state.ctx && state.ctx.state === 'suspended') state.ctx.resume().catch(() => {});
        v.muted = false;
        v.volume = 1;
        v.play().catch(() => {});
      }
    },
    pause() {
      state.wantPlaying = false;
      const v = document.querySelector('video');
      if (v) v.pause();
    },
    seek(sec) {
      const v = document.querySelector('video');
      if (v && Number.isFinite(sec)) {
        state.endedSent = false;
        try { v.currentTime = Math.max(0, sec); } catch {}
      }
    },
    poll() {
      const v = document.querySelector('video');
      if (!v) return null;
      attachVideo(v);
      const isAd = tickAdGuard();
      if (isAd) {
        return { isAd: true, currentTime: 0, duration: 0, paused: false, ended: false };
      }

      if (state.wantPlaying) {
        if (state.ctx && state.ctx.state === 'suspended') state.ctx.resume().catch(() => {});
        if (!state.appliedStart && state.startSec > 0 && Number.isFinite(v.duration) && v.duration > state.startSec + 2) {
          state.appliedStart = true;
          try { v.currentTime = state.startSec; } catch {}
        }
        if (v.paused && !v.ended && v.readyState >= 2) {
          v.muted = false;
          v.volume = 1;
          v.play().catch(() => {});
        }
        applyDspToNodes();
      } else if (!v.paused) {
        v.pause();
      }

      if (state.panner && state.ctx && state.ctx.state === 'running') {
        const pan = state.stereo8D && !v.paused ? Math.sin(performance.now() * 0.0014) * 0.85 : 0;
        state.panner.pan.setTargetAtTime(pan, state.ctx.currentTime, 0.05);
      }

      let bass = 0, mid = 0, treble = 0, energy = 0, peak = false;
      let binsOut = [];
      if (!v.paused && state.analyser) {
        state.analyser.getByteFrequencyData(state.bins);
        const avg = (a, b) => {
          let s = 0;
          for (let i = a; i < b && i < state.bins.length; i++) s += state.bins[i];
          return s / Math.max(1, b - a) / 255;
        };
        const rb = avg(1, 8);
        const rm = avg(8, 36);
        const rt = avg(36, 96);
        const prevB = state.smoothBass;
        const follow = (p, n) => (n > p ? p * 0.25 + n * 0.75 : p * 0.75 + n * 0.25);
        state.smoothBass = follow(state.smoothBass, rb);
        state.smoothMid = follow(state.smoothMid, rm);
        state.smoothTreble = follow(state.smoothTreble, rt);
        bass = state.smoothBass;
        mid = state.smoothMid;
        treble = state.smoothTreble;
        energy = bass * 0.55 + mid * 0.3 + treble * 0.15;
        peak = rb > 0.36 && rb - prevB > 0.06;
        // 64 compact spectrum bins for EQ curve visualizer
        binsOut = new Array(64);
        for (let i = 0; i < 64; i++) {
          binsOut[i] = state.bins[i * 2] || 0;
        }
      } else {
        state.smoothBass *= 0.82;
        state.smoothMid *= 0.82;
        state.smoothTreble *= 0.82;
      }

      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      const cur = Number.isFinite(v.currentTime) ? v.currentTime : 0;
      const ended = Boolean(v.ended || (dur > 10 && cur >= dur - 0.35 && v.paused));
      let fireEnded = false;
      if (ended && !state.endedSent && state.wantPlaying) {
        state.endedSent = true;
        fireEnded = true;
      }

      return {
        isAd: false,
        currentTime: cur,
        duration: dur,
        paused: v.paused,
        ended: fireEnded,
        metrics: { bass, mid, treble, energy, peak },
        bins: binsOut,
      };
    },
  };
  return true;
})();`;

export function createElectronYtAudioEngine(getMainWindow) {
  let audioWin = null;
  let pollTimer = null;
  let pollInFlight = false;
  let activeVideoId = null;
  let navigatingToVideoId = null;
  let loadToken = 0;
  let dspState = {
    volume: 0.78,
    muted: false,
    eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    eqBypass: false,
    preampDb: 0,
    speed: 1.0,
    reverb: 0,
    echo: 0,
    stereo8D: false,
    wantPlaying: false,
    startSec: 0,
  };

  function sendToMain(channel, payload) {
    const win = getMainWindow?.();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }

  async function ensureAudioWindow() {
    if (audioWin && !audioWin.isDestroyed()) return audioWin;

    // Share YouTube auth partition so signed-in users get private tracks & ad-free Premium audio!
    const ses = session.fromPartition('persist:cadence-auth-youtube');
    try {
      await ses.cookies.set({
        url: 'https://www.youtube.com',
        name: 'CONSENT',
        value: 'YES+cb.20250101-00-p0.en+FX+999',
        domain: '.youtube.com',
        path: '/',
      });
    } catch {
      // ignore
    }

    audioWin = new BrowserWindow({
      show: false,
      width: 480,
      height: 270,
      webPreferences: {
        session: ses,
        contextIsolation: false,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    audioWin.webContents.setUserAgent(CLEAN_CHROME_UA);
    audioWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    audioWin.webContents.on('will-navigate', (event, url) => {
      if (!navigatingToVideoId || navigatingToVideoId !== activeVideoId) {
        event.preventDefault();
        return;
      }
      try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        const isYtHost = host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com';
        if (isYtHost && parsed.pathname === '/watch' && parsed.searchParams.get('v') === navigatingToVideoId) {
          return;
        }
      } catch {
        // Fall through and block invalid URLs
      }
      event.preventDefault();
    });
    audioWin.on('closed', () => {
      audioWin = null;
      navigatingToVideoId = null;
      stopPolling();
    });

    return audioWin;
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(async () => {
      if (pollInFlight || !audioWin || audioWin.isDestroyed() || !activeVideoId) return;
      pollInFlight = true;
      const polledToken = loadToken;
      const polledVideoId = activeVideoId;
      try {
        const res = await audioWin.webContents.executeJavaScript(
          'window.__cadenceYtCmd ? window.__cadenceYtCmd.poll() : null',
          true,
        );
        if (!res || polledToken !== loadToken || polledVideoId !== activeVideoId) return;
        if (res.ended) {
          sendToMain('desktop:yt-audio-ended', { videoId: polledVideoId });
          return;
        }
        if (!res.isAd) {
          sendToMain('desktop:yt-audio-state', {
            videoId: polledVideoId,
            currentTime: res.currentTime,
            duration: res.duration,
            paused: res.paused,
            metrics: res.metrics,
            bins: res.bins,
          });
        }
      } catch {
        // Page may be mid-navigation
      } finally {
        pollInFlight = false;
      }
    }, 65);
  }

  async function syncDspToPage() {
    if (!audioWin || audioWin.isDestroyed()) return;
    try {
      await audioWin.webContents.executeJavaScript(
        `if (window.__cadenceYtCmd) window.__cadenceYtCmd.configure(${JSON.stringify(dspState)});`,
        true,
      );
    } catch {
      // ignore if not ready yet
    }
  }

  async function load(videoId, startSec = 0, autoPlay = true) {
    const cleanId = String(videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,16}$/.test(cleanId)) return { ok: false };

    stopPolling();
    const token = ++loadToken;
    activeVideoId = cleanId;
    dspState = { ...dspState, startSec: Math.max(0, Number(startSec) || 0), wantPlaying: Boolean(autoPlay) };

    const win = await ensureAudioWindow();
    if (token !== loadToken) return { ok: false };

    const targetUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(cleanId)}`;
    navigatingToVideoId = cleanId;
    try {
      await win.loadURL(targetUrl);
    } catch (err) {
      if (token !== loadToken) return { ok: false };
      if (err?.code !== 'ERR_ABORTED') {
        navigatingToVideoId = null;
        sendToMain('desktop:yt-audio-error', {
          videoId: cleanId,
          message: err?.message || 'Failed to load YouTube audio',
        });
        return { ok: false };
      }
    } finally {
      if (token === loadToken) {
        navigatingToVideoId = null;
      }
    }
    if (token !== loadToken || !audioWin || audioWin.isDestroyed()) return { ok: false };

    try {
      await win.webContents.executeJavaScript(DSP_INJECT_SCRIPT, true);
      await syncDspToPage();
      if (autoPlay) {
        await win.webContents.executeJavaScript('window.__cadenceYtCmd?.play();', true);
      }
      startPolling();
      return { ok: true };
    } catch (err) {
      sendToMain('desktop:yt-audio-error', { videoId: cleanId, message: err?.message || 'Audio playback failed' });
      return { ok: false };
    }
  }

  async function play() {
    dspState.wantPlaying = true;
    if (!audioWin || audioWin.isDestroyed()) return;
    try {
      await audioWin.webContents.executeJavaScript('window.__cadenceYtCmd?.play();', true);
      startPolling();
    } catch {
      // ignore
    }
  }

  async function pause() {
    dspState.wantPlaying = false;
    if (!audioWin || audioWin.isDestroyed()) return;
    try {
      await audioWin.webContents.executeJavaScript('window.__cadenceYtCmd?.pause();', true);
    } catch {
      // ignore
    }
  }

  async function seek(sec) {
    if (!audioWin || audioWin.isDestroyed()) return;
    try {
      await audioWin.webContents.executeJavaScript(
        `window.__cadenceYtCmd?.seek(${Number(sec) || 0});`,
        true,
      );
    } catch {
      // ignore
    }
  }

  async function stop() {
    activeVideoId = null;
    navigatingToVideoId = null;
    dspState.wantPlaying = false;
    stopPolling();
    if (audioWin && !audioWin.isDestroyed()) {
      try {
        await audioWin.webContents.executeJavaScript('window.__cadenceYtCmd?.pause();', true);
      } catch {
        // ignore
      }
    }
  }

  async function setVolume(volume, muted) {
    const parsedVol = Number(volume);
    dspState = {
      ...dspState,
      volume: Number.isFinite(parsedVol) ? parsedVol : dspState.volume,
      muted: Boolean(muted),
    };
    await syncDspToPage();
  }

  async function setDsp(patch) {
    dspState = { ...dspState, ...patch };
    await syncDspToPage();
  }

  function destroy() {
    stopPolling();
    activeVideoId = null;
    navigatingToVideoId = null;
    if (audioWin && !audioWin.isDestroyed()) {
      audioWin.destroy();
    }
    audioWin = null;
  }

  return { load, play, pause, seek, stop, setVolume, setDsp, destroy };
}
