import { PlayerSettings, Track, UserPlaylist } from '../types';

export interface LanInfo {
  app: string;
  version: string;
  hostname: string;
  port: number;
  ips: string[];
  urls: string[];
  connectedRemotes: number;
  hostConnected: boolean;
}

export interface LanHostSnapshot {
  updatedAt: number;
  hostName?: string;
  isPlaying: boolean;
  currentTime: number;
  tracks: Track[];
  activeId: string;
  settings: Partial<PlayerSettings>;
  smartLoading?: boolean;
  standbyActive?: boolean;
  activeLyric?: string;
  playlists?: UserPlaylist[];
}

export type LanCommandType =
  | 'togglePlay'
  | 'play'
  | 'pause'
  | 'next'
  | 'prev'
  | 'seek'
  | 'selectTrack'
  | 'playStreamingTrack'
  | 'playNext'
  | 'addToQueue'
  | 'removeTrack'
  | 'clearQueue'
  | 'shuffleQueue'
  | 'toggleLike'
  | 'toggleRepeat'
  | 'toggleShuffle'
  | 'toggleSmartShuffle'
  | 'refreshSmartQueue'
  | 'setVolume'
  | 'toggleMute'
  | 'updateSettings'
  | 'setEqBand'
  | 'selectFxPreset'
  | 'setFineFx'
  | 'playPlaylist'
  | 'enterStandby'
  | 'wakeStandby'
  | 'importAudioUrl'
  | 'importYouTubeUrl';

export interface LanCommand {
  type: LanCommandType;
  payload?: Record<string, unknown>;
  ts?: number;
}

function cleanBaseUrl(baseUrl?: string): string {
  return baseUrl ? baseUrl.trim().replace(/\/+$/, '') : '';
}

function extractSnapshot(raw: unknown): LanHostSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = 'state' in raw && raw.state && typeof raw.state === 'object' ? raw.state : raw;
  const snap = candidate as Partial<LanHostSnapshot>;
  if (typeof snap.updatedAt !== 'number' && !Array.isArray(snap.tracks)) {
    return null;
  }
  return snap as LanHostSnapshot;
}

export async function fetchLanInfo(baseUrl?: string, timeoutMs = 4500): Promise<LanInfo> {
  const prefix = cleanBaseUrl(baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${prefix}/api/lan/info`, {
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`Cadence host responded with HTTP ${res.status}.`);
    }

    const data = (await res.json()) as Partial<LanInfo> | null;
    if (!data || data.app !== 'cadence') {
      throw new Error('Server responded, but it does not appear to be Cadence.');
    }

    return {
      app: data.app,
      version: typeof data.version === 'string' ? data.version : '',
      hostname: typeof data.hostname === 'string' ? data.hostname : 'Cadence PC',
      port: typeof data.port === 'number' ? data.port : 4173,
      ips: Array.isArray(data.ips) ? data.ips.filter((v): v is string => typeof v === 'string') : [],
      urls: Array.isArray(data.urls) ? data.urls.filter((v): v is string => typeof v === 'string') : [],
      connectedRemotes: typeof data.connectedRemotes === 'number' ? data.connectedRemotes : 0,
      hostConnected: Boolean(data.hostConnected),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Timed out after ${Math.max(1, Math.round(timeoutMs / 1000))}s waiting for host.`);
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timed out after ${Math.max(1, Math.round(timeoutMs / 1000))}s waiting for host.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function pushHostState(snapshot: LanHostSnapshot): Promise<void> {
  try {
    await fetch('/api/remote/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    });
  } catch {
    // Silent on transient LAN/server errors so local host playback never stalls.
  }
}

export async function sendRemoteCommand(
  baseUrl: string,
  cmd: LanCommand,
): Promise<{ ok: boolean; delivered: number }> {
  const prefix = cleanBaseUrl(baseUrl);
  try {
    const res = await fetch(`${prefix}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: cmd.type,
        payload: cmd.payload ?? {},
        ...(cmd.ts !== undefined ? { ts: cmd.ts } : {}),
      }),
    });

    if (!res.ok) {
      return { ok: false, delivered: 0 };
    }

    try {
      const data = (await res.json()) as { ok?: boolean; delivered?: number } | null;
      return {
        ok: data?.ok !== false,
        delivered: typeof data?.delivered === 'number' ? data.delivered : 0,
      };
    } catch {
      return { ok: true, delivered: 0 };
    }
  } catch {
    return { ok: false, delivered: 0 };
  }
}

export function subscribeHostCommands(handlers: {
  onCommand: (cmd: LanCommand) => void;
  onMeta?: (meta: { connectedRemotes: number }) => void;
}): () => void {
  if (typeof EventSource === 'undefined') return () => {};

  const source = new EventSource('/api/remote/events?role=host');

  const handleCommand = (ev: Event) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as Partial<LanCommand> | null;
      if (parsed && typeof parsed.type === 'string') {
        handlers.onCommand({
          type: parsed.type as LanCommandType,
          payload: parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : undefined,
          ts: typeof parsed.ts === 'number' ? parsed.ts : undefined,
        });
      }
    } catch {
      // Ignore malformed SSE payloads.
    }
  };

  const handleMeta = (ev: Event) => {
    if (!handlers.onMeta) return;
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as { connectedRemotes?: unknown } | null;
      handlers.onMeta({
        connectedRemotes: typeof parsed?.connectedRemotes === 'number' ? parsed.connectedRemotes : 0,
      });
    } catch {
      // Ignore malformed meta events.
    }
  };

  source.addEventListener('command', handleCommand);
  source.addEventListener('meta', handleMeta);

  return () => {
    source.removeEventListener('command', handleCommand);
    source.removeEventListener('meta', handleMeta);
    source.close();
  };
}

export function subscribeRemoteState(
  baseUrl: string,
  handlers: {
    onState: (state: LanHostSnapshot) => void;
    onMeta?: (meta: { connectedRemotes: number; hostConnected: boolean }) => void;
    onConnectionChange?: (status: 'connecting' | 'connected' | 'reconnecting') => void;
  },
): () => void {
  if (typeof EventSource === 'undefined') return () => {};

  const prefix = cleanBaseUrl(baseUrl);
  let closed = false;
  const initController = new AbortController();

  handlers.onConnectionChange?.('connecting');

  // Seed state immediately so the remote UI renders before the next host tick.
  void fetch(`${prefix}/api/remote/state`, {
    signal: initController.signal,
    cache: 'no-store',
  })
    .then(async (res) => {
      if (closed || !res.ok) return;
      const data = await res.json();
      const snap = extractSnapshot(data);
      if (!closed && snap) {
        handlers.onState(snap);
      }
    })
    .catch(() => {
      // SSE stream will deliver state once host is reachable.
    });

  const source = new EventSource(`${prefix}/api/remote/events?role=remote`);

  const handleState = (ev: Event) => {
    if (closed) return;
    try {
      const parsed = JSON.parse((ev as MessageEvent).data);
      const snap = extractSnapshot(parsed);
      if (snap) {
        handlers.onState(snap);
      }
    } catch {
      // Ignore malformed state event.
    }
  };

  const handleMeta = (ev: Event) => {
    if (closed || !handlers.onMeta) return;
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as {
        connectedRemotes?: unknown;
        hostConnected?: unknown;
      } | null;
      handlers.onMeta({
        connectedRemotes: typeof parsed?.connectedRemotes === 'number' ? parsed.connectedRemotes : 0,
        hostConnected: Boolean(parsed?.hostConnected),
      });
    } catch {
      // Ignore malformed meta event.
    }
  };

  source.addEventListener('state', handleState);
  source.addEventListener('meta', handleMeta);

  source.onopen = () => {
    if (!closed) {
      handlers.onConnectionChange?.('connected');
    }
  };

  source.onerror = () => {
    if (!closed) {
      handlers.onConnectionChange?.('reconnecting');
    }
  };

  return () => {
    closed = true;
    initController.abort();
    source.removeEventListener('state', handleState);
    source.removeEventListener('meta', handleMeta);
    source.onopen = null;
    source.onerror = null;
    source.close();
  };
}
