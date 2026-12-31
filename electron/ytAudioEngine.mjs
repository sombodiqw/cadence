import { BrowserWindow, session } from 'electron';

function getCleanChromeUa() {
  const chromeVersion = process.versions.chrome || '134.0.0.0';
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
}

// Per-session webContentsId registry so only hidden audio / wallpaper YouTube players
// strip comments, sidebar recommendations, thumbnails, avatars, and ad/telemetry bloat.
const liteSessionState = new WeakMap();

const BLOCKED_HOSTS_SUBSTR = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'i.ytimg.com',
  'yt3.ggpht.com',
  'yt3.googleusercontent.com',
  'fonts.gstatic.com',
  'fonts.googleapis.com',
];

const BLOCKED_PATH_SUBSTR = [
  '/pagead/',
  '/api/stats/',
  '/ptracking',
  '/youtubei/v1/log_event',
  '/youtubei/v1/next',
  '/youtubei/v1/browse',
  '/youtubei/v1/guide',
  '/youtubei/v1/account/account_menu',
  '/youtubei/v1/comment',
  '/youtubei/v1/related',
  '/youtubei/v1/reel',
  '/youtubei/v1/notification',
  'play.google.com/log',
];

function shouldBlockYouTubeBloat(url, resourceType, audioOnly = false) {
  if (!url) return false;
  const lower = url.toLowerCase();
  // Never block actual media chunks, player JS, watch page, or player API
  if (lower.includes('googlevideo.com') || lower.includes('/youtubei/v1/player')) return false;
  if (resourceType === 'font' || (audioOnly && resourceType === 'image')) return true;
  for (let i = 0; i < BLOCKED_HOSTS_SUBSTR.length; i++) {
    if (lower.includes(BLOCKED_HOSTS_SUBSTR[i])) return true;
  }
  for (let i = 0; i < BLOCKED_PATH_SUBSTR.length; i++) {
    if (lower.includes(BLOCKED_PATH_SUBSTR[i])) return true;
  }
  return false;
}

export function registerYouTubeLiteWebContents(webContents, options = {}) {
  if (!webContents || webContents.isDestroyed()) return;
  const ses = webContents.session;
  if (!ses) return;

  let map = liteSessionState.get(ses);
  if (!map) {
    map = new Map();
    liteSessionState.set(ses, map);
    ses.webRequest.onBeforeRequest((details, callback) => {
      const cfg = details.webContentsId ? map.get(details.webContentsId) : null;
      if (cfg && shouldBlockYouTubeBloat(details.url, details.resourceType, cfg.audioOnly)) {
        callback({ cancel: true });
        return;
      }
      callback({});
    });
  }

  const wcId = webContents.id;
  map.set(wcId, { audioOnly: Boolean(options.audioOnly) });
  webContents.once('destroyed', () => {
    map.delete(wcId);
  });
}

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
    eqTail: null,
    dryGain: null,
    convolver: null,
    wetReverb: null,
    reverbConnected: false,
    delayNode: null,
    delayFb: null,
    wetDelay: null,
    delayConnected: false,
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
    expectedVideoId: null,
    startSec: 0,
    appliedStart: false,
    endedSent: false,
    readyToUnmute: false,
    loadGraceUntil: 0,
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
    // Connect wet DSP branches lazily only when active so dry playback burns zero convolution/delay CPU
    if (safeReverb > 0.001 && !state.reverbConnected && state.eqTail && state.panner) {
      if (!state.convolver) {
        state.convolver = state.ctx.createConvolver();
        state.convolver.buffer = makeImpulse(state.ctx);
      }
      if (!state.wetReverb) {
        state.wetReverb = state.ctx.createGain();
      }
      try {
        state.eqTail.connect(state.convolver);
        state.convolver.connect(state.wetReverb);
        state.wetReverb.connect(state.panner);
        state.reverbConnected = true;
      } catch {}
    } else if (safeReverb <= 0.001 && state.reverbConnected) {
      try {
        if (state.eqTail && state.convolver) state.eqTail.disconnect(state.convolver);
        if (state.convolver) state.convolver.disconnect();
        if (state.wetReverb) state.wetReverb.disconnect();
      } catch {}
      state.reverbConnected = false;
    }
    if (safeEcho > 0.001 && !state.delayConnected && state.eqTail && state.panner) {
      if (!state.delayNode) {
        state.delayNode = state.ctx.createDelay(1.0);
        state.delayNode.delayTime.value = 0.28;
        state.delayFb = state.ctx.createGain();
        state.delayFb.gain.value = 0.36;
        state.wetDelay = state.ctx.createGain();
      }
      try {
        state.eqTail.connect(state.delayNode);
        state.delayNode.connect(state.delayFb);
        state.delayFb.connect(state.delayNode);
        state.delayNode.connect(state.wetDelay);
        state.wetDelay.connect(state.panner);
        state.delayConnected = true;
      } catch {}
    } else if (safeEcho <= 0.001 && state.delayConnected) {
      try {
        if (state.eqTail && state.delayNode) state.eqTail.disconnect(state.delayNode);
        if (state.delayNode) state.delayNode.disconnect();
        if (state.delayFb) state.delayFb.disconnect();
        if (state.wetDelay) state.wetDelay.disconnect();
      } catch {}
      state.delayConnected = false;
    }
    if (state.wetReverb && state.reverbConnected) state.wetReverb.gain.setTargetAtTime(safeReverb, t, 0.04);
    if (state.dryGain) state.dryGain.gain.setTargetAtTime(1 - safeReverb * 0.25, t, 0.04);
    if (state.wetDelay && state.delayConnected) state.wetDelay.gain.setTargetAtTime(safeEcho, t, 0.04);
    if (state.masterGain) {
      const targetGain = state.muted || !state.readyToUnmute ? 0 : Math.max(0, Math.min(1, safeVol));
      state.masterGain.gain.setTargetAtTime(targetGain, t, 0.02);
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
      const panner = ctx.createStereoPanner();
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.48;

      prev.connect(dryGain);
      dryGain.connect(panner);
      panner.connect(masterGain);
      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      state.srcVideo = video;
      state.srcNode = src;
      state.preamp = preamp;
      state.filters = filters;
      state.eqTail = prev;
      state.dryGain = dryGain;
      state.convolver = null;
      state.wetReverb = null;
      state.reverbConnected = false;
      state.delayNode = null;
      state.delayFb = null;
      state.wetDelay = null;
      state.delayConnected = false;
      state.panner = panner;
      state.masterGain = masterGain;
      state.analyser = analyser;
      state.bins = new Uint8Array(analyser.frequencyBinCount);

      video.muted = false;
      video.volume = 1;
      applyDspToNodes();
    } catch {}
  }

  function forceLowestVideoQuality() {
    try {
      const player = document.getElementById('movie_player');
      if (!player) return;
      if (typeof player.setPlaybackQualityRange === 'function') {
        player.setPlaybackQualityRange('tiny', 'tiny');
      }
      if (typeof player.setPlaybackQuality === 'function') {
        player.setPlaybackQuality('tiny');
      }
    } catch {}
  }

  function tickAdGuard() {
    const adActive = Boolean(document.querySelector('.ad-showing, .ad-interrupting'));
    const v = document.querySelector('video');
    if (adActive && v) {
      state.readyToUnmute = false;
      if (state.masterGain && state.ctx) {
        state.masterGain.gain.cancelScheduledValues(state.ctx.currentTime);
        state.masterGain.gain.setValueAtTime(0, state.ctx.currentTime);
      }
      v.muted = true;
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
      if (typeof opts.expectedVideoId === 'string' || opts.expectedVideoId === null) {
        state.expectedVideoId = opts.expectedVideoId;
      }
      if (typeof opts.startSec === 'number') {
        state.startSec = opts.startSec;
        state.appliedStart = false;
        state.endedSent = false;
      }
      const v = document.querySelector('video');
      if (v) attachVideo(v);
      applyDspToNodes();
    },
    loadVideo(videoId, startSec, autoPlay) {
      const player = document.getElementById('movie_player');
      if (!player || typeof player.loadVideoById !== 'function') return false;
      try {
        state.expectedVideoId = videoId;
        state.startSec = Math.max(0, Number(startSec) || 0);
        state.appliedStart = state.startSec === 0;
        state.endedSent = false;
        state.wantPlaying = Boolean(autoPlay);
        state.readyToUnmute = false;
        state.loadGraceUntil = Date.now() + 2500;
        if (state.masterGain && state.ctx) {
          state.masterGain.gain.cancelScheduledValues(state.ctx.currentTime);
          state.masterGain.gain.setValueAtTime(0, state.ctx.currentTime);
        }
        const v = document.querySelector('video');
        if (v) {
          v.muted = true;
          v.pause();
        }
        if (autoPlay) {
          player.loadVideoById({ videoId, startSeconds: state.startSec });
        } else if (typeof player.cueVideoById === 'function') {
          player.cueVideoById({ videoId, startSeconds: state.startSec });
        } else {
          player.loadVideoById({ videoId, startSeconds: state.startSec });
          if (typeof player.pauseVideo === 'function') player.pauseVideo();
        }
        forceLowestVideoQuality();
        return true;
      } catch {
        return false;
      }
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
      if (state.ctx && state.ctx.state === 'running') {
        state.ctx.suspend().catch(() => {});
      }
    },
    seek(sec) {
      const v = document.querySelector('video');
      if (v && Number.isFinite(sec)) {
        state.endedSent = false;
        try { v.currentTime = Math.max(0, sec); } catch {}
      }
    },
    poll(needSpectrum = true) {
      const inLoadGrace = Date.now() < state.loadGraceUntil;
      if (!inLoadGrace) {
        const errEl = document.querySelector('.ytp-error-content-wrap-reason, yt-playability-error-supported-renderers');
        if (errEl && errEl.textContent && errEl.textContent.trim().length > 0) {
          const rect = errEl.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            return { blocked: true, message: errEl.textContent.trim().slice(0, 140) };
          }
        }
      }

      const videos = Array.from(document.querySelectorAll('video'));
      const v = videos.find((el) => el.classList.contains('html5-main-video')) || videos[0] || null;
      if (!v) return null;
      if (!inLoadGrace && v.error) {
        return { blocked: true, message: 'YouTube media stream error' };
      }
      // Pause any stray secondary video elements (hover previews, miniplayer)
      for (const other of videos) {
        if (other !== v && !other.paused) {
          try { other.pause(); other.muted = true; } catch {}
        }
      }

      // Guard against YouTube SPA autoplay navigating to a different video
      try {
        const player = document.getElementById('movie_player');
        const playerVideoId =
          player && typeof player.getVideoData === 'function' ? player.getVideoData()?.video_id : null;
        const currentV = playerVideoId || new URLSearchParams(window.location.search).get('v');
        if (state.expectedVideoId && currentV && currentV !== state.expectedVideoId) {
          if (Date.now() < state.loadGraceUntil) {
            return { isAd: false, readyToUnmute: false, currentTime: 0, duration: 0, paused: true, ended: false, metrics: null, bins: [] };
          }
          v.pause();
          if (!state.endedSent && state.wantPlaying) {
            state.endedSent = true;
            return { isAd: false, readyToUnmute: false, currentTime: 0, duration: 0, paused: true, ended: true, metrics: null, bins: [] };
          }
          return { isAd: false, readyToUnmute: false, currentTime: 0, duration: 0, paused: true, ended: false, metrics: null, bins: [] };
        }
      } catch {}

      attachVideo(v);
      forceLowestVideoQuality();
      const isAd = tickAdGuard();
      if (isAd) {
        return { isAd: true, readyToUnmute: false, currentTime: 0, duration: 0, paused: false, ended: false };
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
        const canUnmute =
          !v.paused &&
          v.readyState >= 2 &&
          (state.startSec === 0 || state.appliedStart) &&
          Number.isFinite(v.currentTime);
        if (canUnmute && !state.readyToUnmute) {
          state.readyToUnmute = true;
          v.muted = false;
          v.volume = 1;
          if (state.masterGain && state.ctx) {
            const t = state.ctx.currentTime;
            const target = state.muted ? 0 : Math.max(0, Math.min(1, Number.isFinite(state.volume) ? state.volume : 0.78));
            state.masterGain.gain.cancelScheduledValues(t);
            state.masterGain.gain.setValueAtTime(0, t);
            state.masterGain.gain.linearRampToValueAtTime(target, t + 0.035);
          }
        } else {
          applyDspToNodes();
        }
      } else if (!v.paused) {
        v.pause();
      }

      if (state.panner && state.ctx && state.ctx.state === 'running') {
        const pan = state.stereo8D && !v.paused ? Math.sin(performance.now() * 0.0014) * 0.85 : 0;
        state.panner.pan.setTargetAtTime(pan, state.ctx.currentTime, 0.05);
      }

      let bass = 0, mid = 0, treble = 0, energy = 0, peak = false;
      let binsOut = [];
      if (needSpectrum && !v.paused && state.analyser) {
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
      } else if (!needSpectrum) {
        // Window is hidden/minimized: skip FFT work completely
      } else {
        state.smoothBass *= 0.82;
        state.smoothMid *= 0.82;
        state.smoothTreble *= 0.82;
      }

      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      const cur = Number.isFinite(v.currentTime) ? v.currentTime : 0;
      const ended = !inLoadGrace && Boolean(v.ended || (dur > 10 && cur >= dur - 0.35 && v.paused));
      let fireEnded = false;
      if (ended && !state.endedSent && state.wantPlaying) {
        state.endedSent = true;
        fireEnded = true;
      }

      return {
        isAd: false,
        readyToUnmute: state.readyToUnmute,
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
  let idleDestroyTimer = null;
  let pollInFlight = false;
  let activeVideoId = null;
  let navigatingToVideoId = null;
  let loadToken = 0;
  let loadStartedAt = 0;
  let gotProgress = false;
  let retriedCurrentLoad = false;
  let nudgedPlay = false;
  let dspSyncInFlight = false;
  let dspSyncPending = false;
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
    expectedVideoId: null,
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
      paintWhenInitiallyHidden: false,
      width: 160,
      height: 90,
      webPreferences: {
        session: ses,
        contextIsolation: false,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: false,
        enableWebSQL: false,
      },
    });
    audioWin.webContents.setUserAgent(getCleanChromeUa());
    registerYouTubeLiteWebContents(audioWin.webContents, { audioOnly: true });
    audioWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    audioWin.webContents.on('will-navigate', (event, url) => {
      if (navigatingToVideoId === '__blank__' && url === 'about:blank') {
        return;
      }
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

  function clearIdleDestroyTimer() {
    if (idleDestroyTimer) {
      clearTimeout(idleDestroyTimer);
      idleDestroyTimer = null;
    }
  }

  // Reclaim the hidden Chromium YouTube renderer completely when unused/idle
  function scheduleIdleDestroy(delayMs = 45_000) {
    clearIdleDestroyTimer();
    idleDestroyTimer = setTimeout(() => {
      idleDestroyTimer = null;
      if (!dspState.wantPlaying && audioWin && !audioWin.isDestroyed()) {
        stopPolling();
        activeVideoId = null;
        navigatingToVideoId = null;
        try {
          audioWin.destroy();
        } catch {
          // ignore
        }
        audioWin = null;
      }
    }, delayMs);
  }

  function stopPolling() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function isMainWindowVisible() {
    const win = getMainWindow?.();
    return Boolean(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized());
  }

  function startPolling() {
    stopPolling();
    const runPoll = async () => {
      pollTimer = null;
      if (!audioWin || audioWin.isDestroyed() || !activeVideoId) return;

      const mainVisible = isMainWindowVisible();
      const needSpectrum = mainVisible && dspState.wantPlaying;
      const nextDelay = needSpectrum ? 95 : 450;

      if (pollInFlight) {
        pollTimer = setTimeout(runPoll, nextDelay);
        return;
      }

      pollInFlight = true;
      const polledToken = loadToken;
      const polledVideoId = activeVideoId;
      let shouldContinue = true;
      try {
        const res = await audioWin.webContents.executeJavaScript(
          `window.__cadenceYtCmd ? window.__cadenceYtCmd.poll(${needSpectrum ? 'true' : 'false'}) : null`,
          true,
        );
        if (polledToken !== loadToken || polledVideoId !== activeVideoId) {
          shouldContinue = false;
          return;
        }
        if (res?.blocked) {
          if (!retriedCurrentLoad) {
            retriedCurrentLoad = true;
            loadStartedAt = Date.now();
            await audioWin.webContents
              .executeJavaScript(
                `window.__cadenceYtCmd?.loadVideo(${JSON.stringify(polledVideoId)}, ${dspState.startSec}, ${Boolean(dspState.wantPlaying)})`,
                true,
              )
              .catch(() => {});
            return;
          }
          shouldContinue = false;
          await stop();
          sendToMain('desktop:yt-audio-error', {
            videoId: polledVideoId,
            message: res.message || 'YouTube track unavailable — switching source',
          });
          return;
        }
        if (!res) {
          if (dspState.wantPlaying && !gotProgress && loadStartedAt > 0 && Date.now() - loadStartedAt > 18_000) {
            shouldContinue = false;
            await stop();
            sendToMain('desktop:yt-audio-error', {
              videoId: polledVideoId,
              message: 'YouTube audio timed out — switching source',
            });
          }
          return;
        }
        if (res.ended) {
          sendToMain('desktop:yt-audio-ended', { videoId: polledVideoId });
          return;
        }
        if (res.isAd) {
          loadStartedAt = Date.now();
          audioWin.webContents.setAudioMuted(true);
          return;
        }
        if (dspState.wantPlaying && res.readyToUnmute && audioWin.webContents.isAudioMuted()) {
          audioWin.webContents.setAudioMuted(false);
        }
        if (res.duration > 0 && !res.paused && res.currentTime > 0.05) {
          gotProgress = true;
        } else if (dspState.wantPlaying && !gotProgress && loadStartedAt > 0) {
          const waitedMs = Date.now() - loadStartedAt;
          if (waitedMs > 5_000 && !nudgedPlay) {
            nudgedPlay = true;
            void audioWin.webContents
              .executeJavaScript(
                'document.getElementById("movie_player")?.playVideo?.(); window.__cadenceYtCmd?.play();',
                true,
              )
              .catch(() => {});
          } else if (waitedMs > 18_000) {
            if (!retriedCurrentLoad) {
              retriedCurrentLoad = true;
              nudgedPlay = false;
              loadStartedAt = Date.now();
              await audioWin.webContents
                .executeJavaScript(
                  `window.__cadenceYtCmd?.loadVideo(${JSON.stringify(polledVideoId)}, ${dspState.startSec}, true)`,
                  true,
                )
                .catch(() => {});
              return;
            }
            shouldContinue = false;
            await stop();
            sendToMain('desktop:yt-audio-error', {
              videoId: polledVideoId,
              message: 'YouTube audio stalled — switching source',
            });
            return;
          }
        }
        sendToMain('desktop:yt-audio-state', {
          videoId: polledVideoId,
          currentTime: res.currentTime,
          duration: res.duration,
          paused: res.paused,
          metrics: needSpectrum ? res.metrics : undefined,
          bins: needSpectrum ? res.bins : undefined,
        });
      } catch {
        // Page may be mid-navigation
      } finally {
        pollInFlight = false;
        if (shouldContinue && polledToken === loadToken && polledVideoId === activeVideoId && audioWin && !audioWin.isDestroyed()) {
          pollTimer = setTimeout(runPoll, nextDelay);
        }
      }
    };

    pollTimer = setTimeout(runPoll, 60);
  }

  async function syncDspToPage() {
    if (!audioWin || audioWin.isDestroyed() || navigatingToVideoId) return;
    if (dspSyncInFlight) {
      dspSyncPending = true;
      return;
    }
    dspSyncInFlight = true;
    try {
      do {
        dspSyncPending = false;
        if (!audioWin || audioWin.isDestroyed() || navigatingToVideoId) break;
        await audioWin.webContents.executeJavaScript(
          `if (window.__cadenceYtCmd) window.__cadenceYtCmd.configure(${JSON.stringify(dspState)});`,
          true,
        );
      } while (dspSyncPending);
    } catch {
      // ignore if not ready yet
    } finally {
      dspSyncInFlight = false;
    }
  }

  async function load(videoId, startSec = 0, autoPlay = true) {
    const cleanId = String(videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,16}$/.test(cleanId)) return { ok: false };

    stopPolling();
    clearIdleDestroyTimer();
    const token = ++loadToken;
    activeVideoId = cleanId;
    loadStartedAt = Date.now();
    gotProgress = false;
    retriedCurrentLoad = false;
    nudgedPlay = false;
    dspState = {
      ...dspState,
      expectedVideoId: cleanId,
      startSec: Math.max(0, Number(startSec) || 0),
      wantPlaying: Boolean(autoPlay),
    };

    const win = await ensureAudioWindow();
    if (token !== loadToken) return { ok: false };

    // Silence any previously loaded YouTube audio immediately before switching.
    let switchedInPlace = false;
    try {
      win.webContents.setAudioMuted(true);
      const prevUrl = win.webContents.getURL();
      if (prevUrl && prevUrl.includes('youtube.com/watch') && !win.webContents.isLoading()) {
        // Fast path: switch video in-place via YouTube's movie_player (~200-400ms vs 2-4s full reload)
        const ok = await win.webContents
          .executeJavaScript(
            `window.__cadenceYtCmd ? window.__cadenceYtCmd.loadVideo(${JSON.stringify(cleanId)}, ${dspState.startSec}, ${Boolean(autoPlay)}) : false`,
            true,
          )
          .catch(() => false);
        if (ok === true) {
          switchedInPlace = true;
        } else {
          void win.webContents
            .executeJavaScript(
              'document.querySelectorAll("video").forEach(v => { try { v.pause(); v.muted = true; } catch {} });',
              true,
            )
            .catch(() => {});
        }
      }
    } catch {
      // ignore if previous page is not ready
    }
    if (token !== loadToken || !audioWin || audioWin.isDestroyed()) return { ok: false };

    if (switchedInPlace) {
      loadStartedAt = Date.now();
      await syncDspToPage();
      startPolling();
      return { ok: true };
    }

    const targetUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(cleanId)}`;
    navigatingToVideoId = cleanId;
    try {
      await win.loadURL(targetUrl);
    } catch (err) {
      if (token !== loadToken) return { ok: false };
      let landedOnTarget = false;
      if (err?.code === 'ERR_ABORTED') {
        try {
          const curUrl = new URL(win.webContents.getURL());
          landedOnTarget = curUrl.searchParams.get('v') === cleanId;
        } catch {
          landedOnTarget = false;
        }
      }
      if (!landedOnTarget) {
        navigatingToVideoId = null;
        await stop();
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
    if (token !== loadToken || activeVideoId !== cleanId || !audioWin || audioWin.isDestroyed()) {
      return { ok: false };
    }

    try {
      await win.webContents.executeJavaScript(DSP_INJECT_SCRIPT, true);
      if (token !== loadToken || activeVideoId !== cleanId || !audioWin || audioWin.isDestroyed()) {
        return { ok: false };
      }
      await syncDspToPage();
      // Keep audio muted until poll() verifies no ad is playing and video is buffered + seeked
      if (dspState.wantPlaying) {
        await win.webContents.executeJavaScript('window.__cadenceYtCmd?.play();', true);
      } else {
        await win.webContents.executeJavaScript('window.__cadenceYtCmd?.pause();', true);
      }
      loadStartedAt = Date.now();
      startPolling();
      return { ok: true };
    } catch (err) {
      if (token !== loadToken) return { ok: false };
      await stop();
      sendToMain('desktop:yt-audio-error', { videoId: cleanId, message: err?.message || 'Audio playback failed' });
      return { ok: false };
    }
  }

  async function play() {
    dspState.wantPlaying = true;
    clearIdleDestroyTimer();
    if (!audioWin || audioWin.isDestroyed() || !activeVideoId) return;
    if (navigatingToVideoId) return;
    try {
      audioWin.webContents.setBackgroundThrottling(false);
      audioWin.webContents.setAudioMuted(false);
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
      audioWin.webContents.setBackgroundThrottling(true);
    } catch {
      // ignore
    }
    scheduleIdleDestroy(45_000);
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
    ++loadToken;
    activeVideoId = null;
    loadStartedAt = 0;
    gotProgress = false;
    dspState = { ...dspState, wantPlaying: false, expectedVideoId: null };
    stopPolling();
    if (audioWin && !audioWin.isDestroyed()) {
      try {
        audioWin.webContents.setAudioMuted(true);
        audioWin.webContents.setBackgroundThrottling(true);
        const curUrl = audioWin.webContents.getURL();
        if (curUrl && curUrl !== 'about:blank' && !audioWin.webContents.isLoading()) {
          void audioWin.webContents
            .executeJavaScript(
              'window.__cadenceYtCmd?.pause(); document.querySelectorAll("video").forEach(v => { try { v.pause(); v.muted = true; } catch {} });',
              true,
            )
            .catch(() => {});
        }
      } catch {
        // ignore
      }
      scheduleIdleDestroy(12_000);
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
    clearIdleDestroyTimer();
    activeVideoId = null;
    navigatingToVideoId = null;
    if (audioWin && !audioWin.isDestroyed()) {
      audioWin.destroy();
    }
    audioWin = null;
  }

  return { load, play, pause, seek, stop, setVolume, setDsp, destroy };
}
