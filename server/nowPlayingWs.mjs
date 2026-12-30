import crypto from 'node:crypto';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;

export function formatMmSs(sec) {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function buildNowPlayingPayload(hostState) {
  if (!hostState || typeof hostState !== 'object') {
    return {
      type: 'now-playing',
      app: 'cadence',
      state: 'stopped',
      isPlaying: false,
      title: '',
      artist: '',
      album: '',
      coverUrl: '',
      trackId: '',
      youtubeVideoId: '',
      positionSec: 0,
      durationSec: 0,
      progress: 0,
      volume: 78,
      muted: false,
      liked: false,
      shuffle: false,
      smartShuffle: false,
      repeat: 'off',
      accentHex: '#38bdf8',
      secondaryHex: '#f59e0b',
      activeLyric: '',
      updatedAt: Date.now(),
    };
  }

  const tracks = Array.isArray(hostState.tracks) ? hostState.tracks : [];
  const activeId = typeof hostState.activeId === 'string' ? hostState.activeId : '';
  const activeTrack =
    tracks.find((t) => t && t.id === activeId) || (activeId ? null : tracks[0]) || null;
  const hasTrack = Boolean(activeTrack && activeTrack.id && activeTrack.id !== '__idle__');

  const settings = hostState.settings && typeof hostState.settings === 'object' ? hostState.settings : {};
  const isPlaying = Boolean(hasTrack && hostState.isPlaying);
  const state = !hasTrack ? 'stopped' : isPlaying ? 'playing' : 'paused';

  const durationSec =
    hasTrack && Number.isFinite(activeTrack.durationSec) && activeTrack.durationSec > 0
      ? Math.round(activeTrack.durationSec)
      : 0;
  const rawPos = Number.isFinite(hostState.currentTime) && hostState.currentTime > 0 ? hostState.currentTime : 0;
  const positionSec = durationSec > 0 ? Math.min(durationSec, Math.round(rawPos)) : Math.round(rawPos);
  const progress = durationSec > 0 ? Math.max(0, Math.min(1, Number((rawPos / durationSec).toFixed(4)))) : 0;

  const rawVol = typeof settings.volume === 'number' && Number.isFinite(settings.volume) ? settings.volume : 0.78;
  const muted = Boolean(settings.muted);
  const volume = muted ? 0 : Math.max(0, Math.min(100, Math.round(rawVol * 100)));

  const repeat =
    settings.repeatMode === 'all' || settings.repeatMode === 'one' ? settings.repeatMode : 'off';

  return {
    type: 'now-playing',
    app: 'cadence',
    state,
    isPlaying,
    title: hasTrack ? String(activeTrack.title || '') : '',
    artist: hasTrack ? String(activeTrack.artist || '') : '',
    album: hasTrack ? String(activeTrack.album || '') : '',
    coverUrl: hasTrack ? String(activeTrack.coverUrl || '') : '',
    trackId: hasTrack ? String(activeTrack.id || '') : '',
    youtubeVideoId: hasTrack ? String(activeTrack.youtubeVideoId || '') : '',
    positionSec,
    durationSec,
    progress,
    volume,
    muted,
    liked: Boolean(hasTrack && activeTrack.liked),
    shuffle: Boolean(settings.shuffle),
    smartShuffle: Boolean(settings.smartShuffle),
    repeat,
    accentHex: hasTrack && activeTrack.accentHex ? String(activeTrack.accentHex) : '#38bdf8',
    secondaryHex: hasTrack && activeTrack.secondaryHex ? String(activeTrack.secondaryHex) : '#f59e0b',
    activeLyric: typeof hostState.activeLyric === 'string' ? hostState.activeLyric : '',
    updatedAt: typeof hostState.updatedAt === 'number' ? hostState.updatedAt : Date.now(),
  };
}

/**
 * Parse WebNowPlaying (Rainmeter / Wallpaper Engine / WNP Redux) plain-text commands.
 */
export function parseWnpCommand(rawMessage) {
  const text = String(rawMessage || '').trim();
  if (!text) return null;

  const spaceIdx = text.indexOf(' ');
  const cmd = (spaceIdx >= 0 ? text.slice(0, spaceIdx) : text).toUpperCase();
  const arg = spaceIdx >= 0 ? text.slice(spaceIdx + 1).trim() : '';

  switch (cmd) {
    case 'PLAYPAUSE':
      return { type: 'togglePlay', payload: {} };
    case 'PLAY':
      return { type: 'play', payload: {} };
    case 'PAUSE':
      return { type: 'pause', payload: {} };
    case 'NEXT':
      return { type: 'next', payload: {} };
    case 'PREVIOUS':
    case 'PREV':
      return { type: 'prev', payload: {} };
    case 'TOGGLEREPEAT':
      return { type: 'toggleRepeat', payload: {} };
    case 'TOGGLESHUFFLE':
      return { type: 'toggleShuffle', payload: {} };
    case 'TOGGLETHUMBSUP':
    case 'TOGGLELIKE':
      return { type: 'toggleLike', payload: {} };
    case 'RATING': {
      const rating = Number(arg);
      if (Number.isFinite(rating) && rating >= 4) {
        return { type: 'toggleLike', payload: {} };
      }
      return null;
    }
    case 'SETVOLUME': {
      const vol = Number(arg);
      if (!Number.isFinite(vol)) return null;
      const clamped = Math.max(0, Math.min(100, vol));
      return { type: 'setVolume', payload: { volume: clamped / 100 } };
    }
    case 'SETPOSITION': {
      // WNP sends "<seconds>:<percent>" or "<seconds>"
      const firstPart = arg.split(':')[0];
      const sec = Number(firstPart);
      if (!Number.isFinite(sec) || sec < 0) return null;
      return { type: 'seek', payload: { sec } };
    }
    default:
      return null;
  }
}

/**
 * Parse incoming commands on /ws/now-playing (accepts JSON objects or WNP plain-text commands).
 */
export function parseWsNowPlayingCommand(rawMessage) {
  const text = String(rawMessage || '').trim();
  if (!text) return null;

  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') return null;
      const action = String(parsed.command || parsed.type || parsed.action || '').trim().toLowerCase();
      const payload = parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : parsed;

      switch (action) {
        case 'play':
          return { type: 'play', payload: {} };
        case 'pause':
          return { type: 'pause', payload: {} };
        case 'toggle':
        case 'toggleplay':
        case 'playpause':
          return { type: 'togglePlay', payload: {} };
        case 'next':
          return { type: 'next', payload: {} };
        case 'prev':
        case 'previous':
          return { type: 'prev', payload: {} };
        case 'seek': {
          const sec = Number(payload.sec ?? payload.positionSec ?? payload.position);
          if (!Number.isFinite(sec) || sec < 0) return null;
          return { type: 'seek', payload: { sec } };
        }
        case 'volume':
        case 'setvolume': {
          const rawVol = Number(payload.volume);
          if (!Number.isFinite(rawVol)) return null;
          const normalized = rawVol > 1 ? Math.min(100, Math.max(0, rawVol)) / 100 : Math.min(1, Math.max(0, rawVol));
          return { type: 'setVolume', payload: { volume: normalized } };
        }
        case 'mute':
        case 'togglemute':
          return { type: 'toggleMute', payload: {} };
        case 'shuffle':
        case 'toggleshuffle':
          return { type: 'toggleShuffle', payload: {} };
        case 'repeat':
        case 'togglerepeat':
          return { type: 'toggleRepeat', payload: {} };
        case 'like':
        case 'togglelike':
          return { type: 'toggleLike', payload: {} };
        default:
          return null;
      }
    } catch {
      return null;
    }
  }

  return parseWnpCommand(text);
}

// --- Zero-dependency RFC 6455 WebSocket framing ---

export function encodeWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf || ''), 'utf8');
  const len = payload.length;
  let header;

  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payload]);
}

function sendWsText(socket, text) {
  if (!socket || socket.destroyed || !socket.writable) return false;
  try {
    socket.write(encodeWsFrame(0x1, Buffer.from(text, 'utf8')));
    return true;
  } catch {
    return false;
  }
}

function createFrameDecoder(onMessage, onPing, onClose) {
  let buffer = Buffer.alloc(0);

  return (chunk) => {
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    if (buffer.length > MAX_WS_PAYLOAD_BYTES * 2) {
      onClose();
      return;
    }

    while (buffer.length >= 2) {
      const firstByte = buffer[0];
      const secondByte = buffer[1];
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_WS_PAYLOAD_BYTES)) {
          onClose();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_WS_PAYLOAD_BYTES) {
        onClose();
        return;
      }

      const maskLen = masked ? 4 : 0;
      const frameTotal = offset + maskLen + payloadLen;
      if (buffer.length < frameTotal) return;

      let payload = buffer.subarray(offset + maskLen, frameTotal);
      if (masked) {
        const maskKey = buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ maskKey[i & 3];
        }
        payload = unmasked;
      }

      buffer = buffer.subarray(frameTotal);

      if (opcode === 0x8) {
        onClose();
        return;
      }
      if (opcode === 0x9) {
        onPing(payload);
      } else if (opcode === 0x1) {
        onMessage(payload.toString('utf8'));
      }
    }
  };
}

/**
 * Attach both:
 * 1) Local RFC 6455 WebSocket server on `/ws/now-playing` (and `/ws`)
 * 2) Optional WebNowPlaying client bridge to `ws://127.0.0.1:8974` (Rainmeter / Wallpaper Engine)
 */
export function createNowPlayingWebSocketHub(httpServer, options = {}) {
  const { getLatestHostState, onCommand, onClientCountChange } = options;
  const enableWnp =
    options.enableWnp !== undefined
      ? Boolean(options.enableWnp)
      : process.env.CADENCE_WNP_DISABLED !== '1';
  const wnpPort = Number(options.wnpPort || process.env.WNP_PORT || 8974);

  const clients = new Set();
  let closed = false;

  // --- WebNowPlaying (WNP) client bridge ---
  let wnpSocket = null;
  let wnpConnected = false;
  let wnpReconnectTimer = null;
  let wnpRetryDelayMs = 4000;
  let lastWnpFields = {};

  function notifyClientCount() {
    onClientCountChange?.(getClientCount());
  }

  function getClientCount() {
    return clients.size + (wnpConnected ? 1 : 0);
  }

  function sendWnpDiff(payload, forceAll = false) {
    if (!wnpSocket || !wnpConnected || wnpSocket.readyState !== 1) return;
    const stateNum = payload.state === 'playing' ? 1 : payload.state === 'paused' ? 2 : 0;
    const repeatNum = payload.repeat === 'all' ? 1 : payload.repeat === 'one' ? 2 : 0;
    const nextFields = {
      PLAYER: 'Cadence',
      STATE: String(stateNum),
      TITLE: payload.title,
      ARTIST: payload.artist,
      ALBUM: payload.album,
      COVER: payload.coverUrl,
      DURATION: formatMmSs(payload.durationSec),
      POSITION: formatMmSs(payload.positionSec),
      VOLUME: String(payload.volume),
      RATING: payload.liked ? '5' : '0',
      REPEAT: String(repeatNum),
      SHUFFLE: payload.shuffle ? '1' : '0',
    };

    for (const [key, val] of Object.entries(nextFields)) {
      if (forceAll || lastWnpFields[key] !== val) {
        try {
          wnpSocket.send(`${key}:${val}`);
        } catch {
          break;
        }
      }
    }
    lastWnpFields = nextFields;
  }

  function scheduleWnpReconnect() {
    if (closed || !enableWnp || wnpReconnectTimer) return;
    wnpReconnectTimer = setTimeout(() => {
      wnpReconnectTimer = null;
      connectWnp();
    }, wnpRetryDelayMs);
    wnpReconnectTimer.unref?.();
    wnpRetryDelayMs = Math.min(12000, Math.round(wnpRetryDelayMs * 1.35));
  }

  function connectWnp() {
    if (closed || !enableWnp || typeof globalThis.WebSocket !== 'function') return;
    if (wnpSocket && (wnpSocket.readyState === 0 || wnpSocket.readyState === 1)) return;

    try {
      const ws = new globalThis.WebSocket(`ws://127.0.0.1:${wnpPort}`);
      wnpSocket = ws;

      ws.addEventListener('open', () => {
        if (closed) {
          ws.close();
          return;
        }
        wnpConnected = true;
        wnpRetryDelayMs = 4000;
        lastWnpFields = {};
        try {
          ws.send('VERSION:0.5.0');
        } catch {
          // ignore
        }
        const payload = buildNowPlayingPayload(getLatestHostState?.());
        sendWnpDiff(payload, true);
        notifyClientCount();
      });

      ws.addEventListener('message', (ev) => {
        const parsedCmd = parseWnpCommand(typeof ev.data === 'string' ? ev.data : '');
        if (parsedCmd) {
          onCommand?.(parsedCmd);
        }
      });

      ws.addEventListener('error', () => {
        // Quietly ignore connection refused when Rainmeter/WNP is not running
      });

      ws.addEventListener('close', () => {
        const wasConnected = wnpConnected;
        wnpConnected = false;
        if (wnpSocket === ws) wnpSocket = null;
        if (wasConnected) notifyClientCount();
        scheduleWnpReconnect();
      });
    } catch {
      scheduleWnpReconnect();
    }
  }

  if (enableWnp) {
    // Delay initial WNP probe slightly so app startup stays instant
    wnpReconnectTimer = setTimeout(() => {
      wnpReconnectTimer = null;
      connectWnp();
    }, 1500);
    wnpReconnectTimer.unref?.();
  }

  // --- Local WebSocket Server on /ws/now-playing ---
  const pingTimer = setInterval(() => {
    for (const sock of clients) {
      if (sock.destroyed || !sock.writable) {
        clients.delete(sock);
        continue;
      }
      try {
        sock.write(encodeWsFrame(0x9, Buffer.alloc(0)));
      } catch {
        sock.destroy();
        clients.delete(sock);
      }
    }
  }, 30_000);
  pingTimer.unref?.();

  const onUpgrade = (req, socket) => {
    try {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = parsed.pathname.toLowerCase();
      if (pathname !== '/ws/now-playing' && pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();
      const wsKey = String(req.headers['sec-websocket-key'] || '').trim();
      if (upgradeHeader !== 'websocket' || !wsKey) {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const acceptKey = crypto
        .createHash('sha1')
        .update(wsKey + WS_MAGIC_GUID)
        .digest('base64');

      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${acceptKey}`,
          '',
          '',
        ].join('\r\n'),
      );
      socket.setNoDelay?.(true);

      clients.add(socket);
      notifyClientCount();

      const cleanup = () => {
        if (clients.delete(socket)) {
          notifyClientCount();
        }
        if (!socket.destroyed) socket.destroy();
      };

      const decode = createFrameDecoder(
        (text) => {
          const cmd = parseWsNowPlayingCommand(text);
          if (cmd) {
            onCommand?.(cmd);
          }
        },
        (pingPayload) => {
          if (!socket.destroyed && socket.writable) {
            try {
              socket.write(encodeWsFrame(0xa, pingPayload));
            } catch {
              cleanup();
            }
          }
        },
        () => {
          if (!socket.destroyed && socket.writable) {
            try {
              socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
            } catch {
              // ignore
            }
          }
          cleanup();
        },
      );

      socket.on('data', decode);
      socket.on('close', cleanup);
      socket.on('error', cleanup);

      // Push initial snapshot immediately upon connect
      const initial = buildNowPlayingPayload(getLatestHostState?.());
      sendWsText(socket, JSON.stringify(initial));
    } catch {
      socket.destroy();
    }
  };

  httpServer.on('upgrade', onUpgrade);

  function broadcastState(hostState) {
    if (clients.size === 0 && !wnpConnected) return;
    const payload = buildNowPlayingPayload(hostState);
    if (clients.size > 0) {
      const json = JSON.stringify(payload);
      for (const sock of clients) {
        if (!sendWsText(sock, json)) {
          clients.delete(sock);
        }
      }
    }
    if (wnpConnected) {
      sendWnpDiff(payload, false);
    }
  }

  function close() {
    closed = true;
    clearInterval(pingTimer);
    if (wnpReconnectTimer) {
      clearTimeout(wnpReconnectTimer);
      wnpReconnectTimer = null;
    }
    httpServer.off?.('upgrade', onUpgrade);
    for (const sock of clients) {
      try {
        sock.write(encodeWsFrame(0x8, Buffer.alloc(0)));
      } catch {
        // ignore
      }
      sock.destroy();
    }
    clients.clear();
    if (wnpSocket) {
      try {
        wnpSocket.close();
      } catch {
        // ignore
      }
      wnpSocket = null;
    }
    wnpConnected = false;
  }

  return {
    broadcastState,
    getClientCount,
    isWnpConnected: () => wnpConnected,
    close,
  };
}
