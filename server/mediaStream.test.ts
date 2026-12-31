import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanLyricsMetadata,
  clearStreamCache,
  fetchAutoLyrics,
  invalidateCachedStream,
  proxyMediaRange,
  resolveYouTubeStreams,
} from './mediaStream.mjs';
import { isLikelyMusicVideo, scoreOfficialMusicVideo } from './musicFilter.mjs';
import {
  clearProviderAuth,
  completeGoogleOAuthCallback,
  computeSapisidHash,
  createGoogleOAuthStart,
  getAuthStatus,
  readDiskAppState,
  resolveVideoIdsOembed,
  saveProviderAuth,
  writeDiskAppState,
} from './privateAuth.mjs';
import { isLoopbackRequest, startCadenceServer } from './standalone.mjs';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  clearStreamCache();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('cleanLyricsMetadata', () => {
  it('strips official video/audio tags, lyrics tags, Topic suffix, and feat. clauses', () => {
    const cleaned = cleanLyricsMetadata({
      artist: 'The Weeknd - Topic',
      title: 'Blinding Lights (Official Music Video) [Official Audio] (Lyrics) feat. Rosalía',
    });
    expect(cleaned).toEqual({
      artist: 'The Weeknd',
      title: 'Blinding Lights',
    });
  });

  it('splits Artist - Title when artist is generic YouTube', () => {
    const cleaned = cleanLyricsMetadata({
      artist: 'YouTube',
      title: 'Daft Punk - Instant Crush (Official Video) [4K]',
    });
    expect(cleaned).toEqual({
      artist: 'Daft Punk',
      title: 'Instant Crush',
    });
  });
});

describe('computeSapisidHash', () => {
  it('computes deterministic SAPISIDHASH SHA-1 digest for YouTube Music origin', () => {
    const ts = 1710000000;
    const sapisid = 'test-sapisid-token-123';
    const origin = 'https://music.youtube.com';
    const expectedHex = crypto
      .createHash('sha1')
      .update(`${ts} ${sapisid} ${origin}`)
      .digest('hex');

    expect(computeSapisidHash(sapisid, origin, ts)).toBe(`${ts}_${expectedHex}`);
  });
});

describe('disk app-state and encrypted private auth store', () => {
  it('reads empty object when missing and merges patches persistently', () => {
    const dir = makeTempDir();
    expect(readDiskAppState(dir)).toEqual({});

    const first = writeDiskAppState(dir, { onboarded: true, theme: 'glass' });
    expect(first).toEqual({ onboarded: true, theme: 'glass' });

    const second = writeDiskAppState(dir, { volume: 0.75 });
    expect(second).toEqual({ onboarded: true, theme: 'glass', volume: 0.75 });
    expect(readDiskAppState(dir)).toEqual({ onboarded: true, theme: 'glass', volume: 0.75 });
  });

  it('encrypts auth cookies on disk and manages provider status cleanly', () => {
    const dir = makeTempDir();
    expect(getAuthStatus(dir)).toMatchObject({
      youtube: { connected: false, displayName: null },
      spotify: { connected: false, displayName: null },
    });

    saveProviderAuth(dir, 'youtube', {
      cookieHeader: 'SID=abc; __Secure-3PAPISID=secret-sapisid-value',
      displayName: 'Alex YT',
    });
    saveProviderAuth(dir, 'spotify', {
      cookieHeader: 'sp_dc=secret-sp-dc-token; sp_key=xyz',
      displayName: 'Alex SP',
    });

    // Verify raw file on disk does not contain plaintext cookies
    const rawFile = fs.readFileSync(path.join(dir, 'auth-store.enc.json'), 'utf8');
    expect(rawFile).not.toContain('secret-sapisid-value');
    expect(rawFile).not.toContain('secret-sp-dc-token');

    expect(getAuthStatus(dir)).toMatchObject({
      youtube: { connected: true, displayName: 'Alex YT' },
      spotify: { connected: true, displayName: 'Alex SP' },
    });

    clearProviderAuth(dir, 'youtube');
    expect(getAuthStatus(dir)).toMatchObject({
      youtube: { connected: false, displayName: null },
      spotify: { connected: true, displayName: 'Alex SP' },
    });
  });
});

describe('resolveYouTubeStreams & fetchAutoLyrics', () => {
  it('selects best audio/mp4 and 1080p avc1 video/mp4 and caches the result', async () => {
    let calls = 0;
    const mockFetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          playabilityStatus: { playableInEmbed: true },
          videoDetails: {
            title: 'Midnight City',
            author: 'M83 - Topic',
            lengthSeconds: '243',
            shortDescription: 'Provided to YouTube by Mute',
          },
          streamingData: {
            adaptiveFormats: [
              { mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000, url: 'https://cdn.example/audio-128.m4a' },
              { mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 256000, url: 'https://cdn.example/audio-256.m4a' },
              { mimeType: 'video/mp4; codecs="avc1.4d401f"', height: 720, bitrate: 1200000, url: 'https://cdn.example/v720.mp4' },
              { mimeType: 'video/mp4; codecs="avc1.640028"', height: 1080, bitrate: 2400000, url: 'https://cdn.example/v1080.mp4' },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const first = await resolveYouTubeStreams('dX3k_QDnzHE', { fetchImpl: mockFetch, skipYtDlp: true });
    expect(first.audioUrl).toBe('https://cdn.example/audio-256.m4a');
    expect(first.videoUrl).toBe('https://cdn.example/v1080.mp4');
    expect(first.durationSec).toBe(243);
    expect(first.playableInEmbed).toBe(true);
    expect(first.isStaticTrack).toBe(true);

    // Second call hits in-memory cache
    const second = await resolveYouTubeStreams('dX3k_QDnzHE', { fetchImpl: mockFetch, skipYtDlp: true });
    expect(second.audioUrl).toBe('https://cdn.example/audio-256.m4a');
    expect(calls).toBe(1);

    // Invalidating cache forces re-resolution
    invalidateCachedStream('dX3k_QDnzHE');
    const third = await resolveYouTubeStreams('dX3k_QDnzHE', { fetchImpl: mockFetch, skipYtDlp: true });
    expect(third.audioUrl).toBe('https://cdn.example/audio-256.m4a');
    expect(calls).toBe(2);
  });

  it('ranks lrclib synced lyrics closest to durationSec and falls back to lyrics.ovh', async () => {
    const mockLrclibFetch = async (url: string) => {
      if (url.includes('lrclib.net/api/get')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.includes('lrclib.net/api/search')) {
        return new Response(
          JSON.stringify([
            { id: 1, trackName: 'Song', artistName: 'Artist', duration: 310, syncedLyrics: '[00:01.00] Wrong edit' },
            { id: 2, trackName: 'Song', artistName: 'Artist', duration: 201, syncedLyrics: '[00:01.00] Exact edit' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const res = await fetchAutoLyrics(
      { artist: 'Artist - Topic', title: 'Song (Official Video)', durationSec: 200 },
      { fetchImpl: mockLrclibFetch },
    );
    expect(res.syncedLyrics).toBe('[00:01.00] Exact edit');
    expect(res.candidates.map((c) => c.id)).toEqual([2, 1]);

    const mockOvhFallback = async (url: string) => {
      if (url.includes('api.lyrics.ovh')) {
        return new Response(JSON.stringify({ lyrics: 'Plain fallback lyrics' }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    };
    const fallback = await fetchAutoLyrics(
      { artist: 'Indie Artist', title: 'Rare Track', durationSec: 180 },
      { fetchImpl: mockOvhFallback },
    );
    expect(fallback.syncedLyrics).toBeNull();
    expect(fallback.plainLyrics).toBe('Plain fallback lyrics');
    expect(fallback.candidates).toEqual([]);
  });
});

describe('proxyMediaRange', () => {
  it('forwards Range headers and streams 206 Partial Content and 200 OK responses', async () => {
    const payload = Buffer.from('0123456789ABCDEF');

    // Upstream media server supporting HTTP byte ranges
    const upstream = http.createServer((req, res) => {
      const range = req.headers.range;
      if (range && /^bytes=(\d+)-(\d*)$/.test(range)) {
        const [, startStr, endStr] = /^bytes=(\d+)-(\d*)$/.exec(range)!;
        const start = Number(startStr);
        const end = endStr ? Number(endStr) : payload.length - 1;
        const slice = payload.subarray(start, end + 1);
        res.statusCode = 206;
        res.setHeader('Content-Type', 'audio/mp4');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Range', `bytes ${start}-${end}/${payload.length}`);
        res.setHeader('Content-Length', String(slice.length));
        res.end(slice);
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'audio/mp4');
      res.setHeader('Content-Length', String(payload.length));
      res.end(payload);
    });

    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const upstreamPort = (upstream.address() as { port: number }).port;
    const upstreamUrl = `http://127.0.0.1:${upstreamPort}/audio.m4a`;

    // Proxy server wrapping proxyMediaRange
    const proxy = http.createServer((req, res) => {
      void proxyMediaRange(req, res, upstreamUrl, 'audio/mp4');
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const proxyPort = (proxy.address() as { port: number }).port;

    try {
      const partialRes = await fetch(`http://127.0.0.1:${proxyPort}/stream`, {
        headers: { Range: 'bytes=4-9' },
      });
      expect(partialRes.status).toBe(206);
      expect(partialRes.headers.get('accept-ranges')).toBe('bytes');
      expect(partialRes.headers.get('content-range')).toBe('bytes 4-9/16');
      expect(partialRes.headers.get('content-length')).toBe('6');
      expect(partialRes.headers.get('content-type')).toBe('audio/mp4');
      expect(partialRes.headers.get('cache-control')).toBe('private, max-age=300');
      expect(await partialRes.text()).toBe('456789');

      const fullRes = await fetch(`http://127.0.0.1:${proxyPort}/stream`);
      expect(fullRes.status).toBe(200);
      expect(fullRes.headers.get('accept-ranges')).toBe('bytes');
      expect(await fullRes.text()).toBe('0123456789ABCDEF');
    } finally {
      proxy.close();
      upstream.close();
    }
  });

  it('caps open-ended and missing Range headers to bounded 2 MB chunks for googlevideo.com', async () => {
    const seenRanges: string[] = [];
    const mockFetch = async (_url: string, init?: { headers?: Record<string, string> }) => {
      const range = init?.headers?.Range ?? '';
      seenRanges.push(range);
      return new Response('ABCD', {
        status: 206,
        headers: {
          'Content-Type': 'audio/mp4',
          'Content-Range': 'bytes 0-3/100',
          'Content-Length': '4',
        },
      });
    };

    const proxy = http.createServer((req, res) => {
      void proxyMediaRange(
        req,
        res,
        'https://rr1---sn-test.googlevideo.com/videoplayback?id=test',
        'audio/mp4',
        { fetchImpl: mockFetch },
      );
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const proxyPort = (proxy.address() as { port: number }).port;

    try {
      const openRes = await fetch(`http://127.0.0.1:${proxyPort}/stream`, {
        headers: { Range: 'bytes=0-' },
      });
      expect(openRes.status).toBe(206);
      expect(await openRes.text()).toBe('ABCD');

      const missingRes = await fetch(`http://127.0.0.1:${proxyPort}/stream`);
      expect(missingRes.status).toBe(206);
      expect(await missingRes.text()).toBe('ABCD');

      const exactRes = await fetch(`http://127.0.0.1:${proxyPort}/stream`, {
        headers: { Range: 'bytes=1024-2047' },
      });
      expect(exactRes.status).toBe(206);
      expect(await exactRes.text()).toBe('ABCD');

      expect(seenRanges).toEqual([
        'bytes=0-1048575',
        'bytes=0-1048575',
        'bytes=1024-2047',
      ]);
    } finally {
      proxy.close();
    }
  });
});

describe('standalone server new endpoints', () => {
  it('serves /api/app-state and /api/auth/status using configured stateDir', async () => {
    const stateDir = makeTempDir();
    const handle = await startCadenceServer({
      port: 0,
      host: '127.0.0.1',
      stateDir,
      silent: true,
    });

    try {
      const statusRes = await fetch(`${handle.url}/api/auth/status`);
      expect(statusRes.status).toBe(200);
      expect(await statusRes.json()).toMatchObject({
        youtube: { connected: false, displayName: null },
        spotify: { connected: false, displayName: null },
      });

      const postState = await fetch(`${handle.url}/api/app-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onboarded: true }),
      });
      expect(postState.status).toBe(200);
      expect(await postState.json()).toEqual({ onboarded: true });

      const getState = await fetch(`${handle.url}/api/app-state`);
      expect(getState.status).toBe(200);
      expect(await getState.json()).toEqual({ onboarded: true });

      // Rejects non-JSON Content-Type with 415 to prevent cross-site form CSRF
      const badContentType = await fetch(`${handle.url}/api/app-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ onboarded: false }),
      });
      expect(badContentType.status).toBe(415);

      const badRemoteCmd = await fetch(`${handle.url}/api/remote/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ type: 'play' }),
      });
      expect(badRemoteCmd.status).toBe(415);

      // Rejects >64KB app-state payload with 413
      const oversized = await fetch(`${handle.url}/api/app-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blob: 'x'.repeat(70 * 1024) }),
      });
      expect(oversized.status).toBe(413);
    } finally {
      await new Promise<void>((resolve) => handle.server.close(() => resolve()));
    }
  });

  it('identifies loopback vs non-loopback peers accurately and serves .webmanifest MIME type', async () => {
    expect(isLoopbackRequest({ socket: { remoteAddress: '127.0.0.1' } })).toBe(true);
    expect(isLoopbackRequest({ socket: { remoteAddress: '::1' } })).toBe(true);
    expect(isLoopbackRequest({ socket: { remoteAddress: '::ffff:127.0.0.1' } })).toBe(true);
    expect(isLoopbackRequest({ socket: { remoteAddress: '192.168.1.42' } })).toBe(false);
    expect(isLoopbackRequest({ socket: { remoteAddress: '::ffff:10.0.0.5' } })).toBe(false);
    expect(isLoopbackRequest({ socket: {} })).toBe(false);

    const distDir = makeTempDir();
    fs.writeFileSync(path.join(distDir, 'manifest.webmanifest'), '{"name":"Cadence"}', 'utf8');
    const handle = await startCadenceServer({
      port: 0,
      host: '127.0.0.1',
      distDir,
      stateDir: makeTempDir(),
      silent: true,
    });
    try {
      const res = await fetch(`${handle.url}/manifest.webmanifest`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/manifest+json; charset=utf-8');
    } finally {
      await new Promise<void>((resolve) => handle.server.close(() => resolve()));
    }
  });

  it('creates Google OAuth PKCE start URL, completes callback, and resolves Takeout video IDs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-google-oauth-'));
    try {
      const started = createGoogleOAuthStart({
        clientId: '123456.apps.googleusercontent.com',
        redirectUri: 'http://127.0.0.1:4173/api/auth/youtube/callback',
      });
      expect(started.authUrl).toContain('accounts.google.com/o/oauth2/v2/auth');
      expect(started.authUrl).toContain('code_challenge_method=S256');
      expect(started.state.length).toBeGreaterThan(10);

      const mockFetch = async (url: string | URL) => {
        const s = String(url);
        if (s.includes('oauth2.googleapis.com/token')) {
          return new Response(
            JSON.stringify({ access_token: 'ya29.test', refresh_token: '1//ref', expires_in: 3600 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (s.includes('googleapis.com/youtube/v3/channels')) {
          return new Response(
            JSON.stringify({ items: [{ id: 'UC123', snippet: { title: 'Test Listener', customUrl: '@listener' } }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (s.includes('youtube.com/oembed')) {
          return new Response(
            JSON.stringify({ title: 'Daft Punk - Get Lucky (Official Audio)', author_name: 'Daft Punk' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('not found', { status: 404 });
      };

      const done = await completeGoogleOAuthCallback(
        tmpDir,
        { code: 'auth-code-1', state: started.state, error: '' },
        mockFetch as typeof fetch,
      );
      expect(done.ok).toBe(true);
      expect(done.displayName).toBe('Test Listener');
      expect(getAuthStatus(tmpDir).youtube.connected).toBe(true);

      const tracks = await resolveVideoIdsOembed(['fHI8X4OXluQ', 'bad-id'], mockFetch as typeof fetch);
      expect(tracks).toHaveLength(1);
      expect(tracks[0].youtubeVideoId).toBe('fHI8X4OXluQ');
      expect(tracks[0].artist).toBe('Daft Punk');
      expect(tracks[0].title).toBe('Get Lucky');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('delivers /api/remote/command to only one active host even with multiple host SSE streams', async () => {
    const handle = await startCadenceServer({
      port: 0,
      host: '127.0.0.1',
      stateDir: makeTempDir(),
      silent: true,
    });

    const openHostStream = () =>
      new Promise<{ req: http.ClientRequest; chunks: string[] }>((resolve, reject) => {
        const chunks: string[] = [];
        const req = http.get(`${handle.url}/api/remote/events?role=host`, (res) => {
          res.setEncoding('utf8');
          res.on('data', (chunk) => chunks.push(chunk));
          resolve({ req, chunks });
        });
        req.on('error', reject);
      });

    let host1: { req: http.ClientRequest; chunks: string[] } | null = null;
    let host2: { req: http.ClientRequest; chunks: string[] } | null = null;
    try {
      host1 = await openHostStream();
      host2 = await openHostStream();
      await new Promise((r) => setTimeout(r, 40));

      const cmdRes = await fetch(`${handle.url}/api/remote/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'next', payload: {} }),
      });
      expect(cmdRes.status).toBe(200);
      expect(await cmdRes.json()).toEqual({ ok: true, delivered: 1 });

      await new Promise((r) => setTimeout(r, 40));
      const h1Text = host1.chunks.join('');
      const h2Text = host2.chunks.join('');
      expect(h1Text).not.toContain('event: command');
      expect(h2Text).toContain('event: command');
      expect(h2Text).toContain('"type":"next"');
    } finally {
      host1?.req.destroy();
      host2?.req.destroy();
      await new Promise<void>((resolve) => handle.server.close(() => resolve()));
    }
  });
});

describe('isLikelyMusicVideo', () => {
  it('allows real songs and music videos while rejecting news, ads, movies, and podcasts', () => {
    // Allowed songs / music videos
    expect(isLikelyMusicVideo('Deftones - Sextape (Official Music Video)', 'Deftones', 241)).toBe(true);
    expect(isLikelyMusicVideo('Ian - Gata De Actiune', 'Ian - Topic', 184, { strict: true })).toBe(true);
    expect(isLikelyMusicVideo('The Weeknd - Blinding Lights (Official Audio)', 'TheWeekndVEVO', 202, { strict: true })).toBe(true);

    // Rejected Romanian news, ads, movies, podcasts, trailers
    expect(isLikelyMusicVideo('Știrile PRO TV de la ora 19:00', 'Știrile PRO TV', 240)).toBe(false);
    expect(isLikelyMusicVideo('Breaking News: Alertă în România', 'Digi24', 180)).toBe(false);
    expect(isLikelyMusicVideo('Reclamă nouă Emag 2026', 'eMAG', 60)).toBe(false);
    expect(isLikelyMusicVideo('Interstellar Full Movie HD', 'Movie Central', 5400)).toBe(false);
    expect(isLikelyMusicVideo('Dune Part Two Official Trailer', 'Warner Bros. Pictures', 165)).toBe(false);
    expect(isLikelyMusicVideo('Podcast cu Mihai Bobonete - Episodul 42', 'Da Bravo', 420)).toBe(false);
    expect(isLikelyMusicVideo('Short Ad Clip', 'Some Brand', 28)).toBe(false);
  });

  it('ranks official music videos well above lyric videos and static Topic uploads', () => {
    const official = scoreOfficialMusicVideo('The Weeknd - Blinding Lights (Official Video)', 'TheWeekndVEVO');
    const lyric = scoreOfficialMusicVideo('The Weeknd - Blinding Lights (Lyrics)', '7clouds');
    const topic = scoreOfficialMusicVideo('Blinding Lights', 'The Weeknd - Topic');
    expect(official).toBeGreaterThan(lyric);
    expect(official).toBeGreaterThan(topic);
  });
});
