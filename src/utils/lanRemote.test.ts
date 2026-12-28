import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiUrl,
  getActiveLanHost,
  loadRecentLanHosts,
  normalizeLanUrl,
  RECENT_LAN_HOSTS_KEY,
  resolveMediaUrl,
  SavedLanHost,
  saveRecentLanHost,
  setActiveLanHost,
} from './apiBase';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('LAN API base & URL utilities', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    setActiveLanHost('');
  });

  afterEach(() => {
    setActiveLanHost('');
    vi.unstubAllGlobals();
  });

  it('normalizes bare IPs, custom ports, schemes, and trailing slashes', () => {
    expect(normalizeLanUrl('')).toBe('');
    expect(normalizeLanUrl('   ')).toBe('');
    expect(normalizeLanUrl('192.168.1.42')).toBe('http://192.168.1.42:4173');
    expect(normalizeLanUrl('192.168.1.42/')).toBe('http://192.168.1.42:4173');
    expect(normalizeLanUrl('http://192.168.1.42')).toBe('http://192.168.1.42:4173');
    expect(normalizeLanUrl('192.168.1.42:5173')).toBe('http://192.168.1.42:5173');
    expect(normalizeLanUrl('http://192.168.1.42:4173///')).toBe('http://192.168.1.42:4173');
    expect(normalizeLanUrl('https://studio-pc.local:8443/app/')).toBe('https://studio-pc.local:8443');
    expect(normalizeLanUrl('http://192.168.1.42:80/')).toBe('http://192.168.1.42');
  });

  it('throws clear errors for malformed LAN addresses', () => {
    expect(() => normalizeLanUrl('not a host')).toThrow();
    expect(() => normalizeLanUrl('ftp://192.168.1.42')).toThrow(/http/i);
    expect(() => normalizeLanUrl('http://')).toThrow();
    expect(() => normalizeLanUrl('///')).toThrow();
    expect(() => normalizeLanUrl('192.168.1.42:99999')).toThrow();
    expect(() => normalizeLanUrl('192.168.1.42:abc')).toThrow();
    expect(() => normalizeLanUrl(':4173')).toThrow();
    expect(() => normalizeLanUrl('...')).toThrow();
  });

  it('routes apiUrl and resolveMediaUrl with and without an active LAN host', () => {
    expect(getActiveLanHost()).toBe('');
    expect(apiUrl('/api/lan/info')).toBe('/api/lan/info');
    expect(apiUrl('https://cdn.example.com/art.jpg')).toBe('https://cdn.example.com/art.jpg');
    expect(resolveMediaUrl()).toBe('');
    expect(resolveMediaUrl('/api/thumb?url=abc')).toBe('/api/thumb?url=abc');
    expect(resolveMediaUrl('https://i.ytimg.com/vi/xyz/hqdefault.jpg')).toBe(
      'https://i.ytimg.com/vi/xyz/hqdefault.jpg',
    );

    setActiveLanHost('192.168.1.42');
    expect(getActiveLanHost()).toBe('http://192.168.1.42:4173');
    expect(apiUrl('/api/lan/info')).toBe('http://192.168.1.42:4173/api/lan/info');
    expect(apiUrl('api/search?q=test')).toBe('http://192.168.1.42:4173/api/search?q=test');
    expect(apiUrl('https://cdn.example.com/art.jpg')).toBe('https://cdn.example.com/art.jpg');
    expect(resolveMediaUrl('/api/thumb?url=abc')).toBe('http://192.168.1.42:4173/api/thumb?url=abc');
    expect(resolveMediaUrl('blob:http://localhost/123')).toBe('blob:http://localhost/123');
    expect(resolveMediaUrl('https://i.ytimg.com/vi/xyz/hqdefault.jpg')).toBe(
      'https://i.ytimg.com/vi/xyz/hqdefault.jpg',
    );

    setActiveLanHost('');
    expect(getActiveLanHost()).toBe('');
    expect(apiUrl('/api/lan/info')).toBe('/api/lan/info');
  });

  it('deduplicates recent LAN hosts by URL and caps the list at 6 entries', () => {
    for (let i = 1; i <= 8; i++) {
      saveRecentLanHost({
        url: `192.168.1.${i}`,
        hostname: `PC-${i}`,
        version: '1.1.0',
        lastConnectedAt: 1000 + i,
      });
    }

    const capped = loadRecentLanHosts();
    expect(capped).toHaveLength(6);
    expect(capped[0].url).toBe('http://192.168.1.8:4173');
    expect(capped[5].url).toBe('http://192.168.1.3:4173');

    const updated: SavedLanHost[] = saveRecentLanHost({
      url: 'http://192.168.1.5:4173/',
      hostname: 'Studio-PC',
      version: '1.2.0',
      lastConnectedAt: 9999,
    });

    expect(updated).toHaveLength(6);
    expect(updated[0]).toEqual({
      url: 'http://192.168.1.5:4173',
      hostname: 'Studio-PC',
      version: '1.2.0',
      lastConnectedAt: 9999,
    });
    expect(updated.filter((h) => h.url === 'http://192.168.1.5:4173')).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(RECENT_LAN_HOSTS_KEY) ?? '[]')).toHaveLength(6);
  });
});
