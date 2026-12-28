export const LAN_HOST_KEY = 'cadence.lanHost.v1';
export const RECENT_LAN_HOSTS_KEY = 'cadence.recentLanHosts.v1';
const DEFAULT_LAN_PORT = 4173;
const MAX_RECENT_LAN_HOSTS = 6;

export interface SavedLanHost {
  url: string;
  hostname: string;
  version?: string;
  lastConnectedAt: number;
}

let cachedActiveLanHost: string | null = null;
let memoryRecentHosts: SavedLanHost[] = [];

function getStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Storage access may be blocked in restricted webviews.
  }
  return null;
}

export function isNativeAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })?.Capacitor?.isNativePlatform?.(),
  );
}

export function normalizeLanUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/\s/.test(trimmed)) {
    throw new Error('Enter a valid LAN IP or URL without spaces (e.g. 192.168.1.42).');
  }

  let candidate: string;
  if (/^https?:\/\//i.test(trimmed)) {
    const schemeEnd = trimmed.indexOf('://') + 3;
    const rest = trimmed.slice(schemeEnd).replace(/\/+$/, '');
    if (!rest) {
      throw new Error('Invalid LAN address. Enter a PC IP like 192.168.1.42.');
    }
    candidate = `${trimmed.slice(0, schemeEnd)}${rest}`;
  } else if (trimmed.includes('://')) {
    throw new Error('Only http:// and https:// LAN addresses are supported.');
  } else {
    const withoutTrailingSlashes = trimmed.replace(/\/+$/, '');
    if (!withoutTrailingSlashes) {
      throw new Error('Invalid LAN address. Enter a PC IP like 192.168.1.42.');
    }
    candidate = `http://${withoutTrailingSlashes}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid LAN address. Try an IP like 192.168.1.42 or 192.168.1.42:4173.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// LAN addresses are supported.');
  }

  const host = parsed.hostname;
  if (!host || !/[a-z0-9]/i.test(host) || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    throw new Error('Invalid hostname. Enter a PC IP or LAN hostname like 192.168.1.42.');
  }

  // Detect explicit port on authority so explicit :80/:443 is respected while bare hosts get :4173.
  const afterScheme = candidate.slice(candidate.indexOf('://') + 3);
  const authority = afterScheme.split(/[/?#]/)[0] ?? '';
  const portSegment = authority.startsWith('[') ? authority.slice(authority.indexOf(']') + 1) : authority;
  const hasExplicitPort = /:\d+$/.test(portSegment);

  if (!hasExplicitPort && !parsed.port) {
    parsed.port = String(DEFAULT_LAN_PORT);
  }

  if (!parsed.origin || parsed.origin === 'null') {
    throw new Error('Invalid LAN address.');
  }

  return parsed.origin;
}

export function getActiveLanHost(): string {
  if (cachedActiveLanHost !== null) return cachedActiveLanHost;
  const storage = getStorage();
  if (!storage) {
    cachedActiveLanHost = '';
    return '';
  }
  try {
    const raw = storage.getItem(LAN_HOST_KEY) ?? '';
    cachedActiveLanHost = raw ? normalizeLanUrl(raw) : '';
  } catch {
    cachedActiveLanHost = '';
  }
  return cachedActiveLanHost;
}

export function setActiveLanHost(url: string): void {
  const normalized = url.trim() ? normalizeLanUrl(url) : '';
  cachedActiveLanHost = normalized;
  const storage = getStorage();
  if (!storage) return;
  try {
    if (normalized) {
      storage.setItem(LAN_HOST_KEY, normalized);
    } else {
      storage.removeItem(LAN_HOST_KEY);
    }
  } catch {
    // Ignore storage quota/security errors; in-memory cache remains active.
  }
}

export function loadRecentLanHosts(): SavedLanHost[] {
  const storage = getStorage();
  if (!storage) return [...memoryRecentHosts];
  try {
    const raw = storage.getItem(RECENT_LAN_HOSTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedLanHost =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.url === 'string' &&
          item.url.length > 0 &&
          typeof item.hostname === 'string' &&
          typeof item.lastConnectedAt === 'number',
      )
      .slice(0, MAX_RECENT_LAN_HOSTS);
  } catch {
    return [];
  }
}

export function saveRecentLanHost(host: SavedLanHost): SavedLanHost[] {
  const normalizedUrl = host.url.trim() ? normalizeLanUrl(host.url) : '';
  if (!normalizedUrl) return loadRecentLanHosts();

  const entry: SavedLanHost = {
    url: normalizedUrl,
    hostname: host.hostname.trim() || new URL(normalizedUrl).hostname,
    ...(host.version ? { version: host.version } : {}),
    lastConnectedAt: host.lastConnectedAt || Date.now(),
  };

  const existing = loadRecentLanHosts();
  const next = [entry, ...existing.filter((item) => item.url !== normalizedUrl)].slice(0, MAX_RECENT_LAN_HOSTS);

  memoryRecentHosts = next;
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(RECENT_LAN_HOSTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write failure.
    }
  }
  return next;
}

export function apiUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  const base = getActiveLanHost();
  if (!base) return path;
  return path.startsWith('/') ? `${base}${path}` : `${base}/${path}`;
}

export function resolveMediaUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('/api/')) {
    return apiUrl(url);
  }
  return url;
}
