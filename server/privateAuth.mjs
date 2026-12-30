import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLikelyMusicVideo, parseIso8601DurationSec } from './musicFilter.mjs';

const __privateAuthDir = path.dirname(fileURLToPath(import.meta.url));

export function getDefaultGoogleOAuthConfig() {
  const envId = String(process.env.CADENCE_GOOGLE_CLIENT_ID || '').trim();
  const envSecret = String(process.env.CADENCE_GOOGLE_CLIENT_SECRET || '').trim();
  if (envId) {
    return { clientId: envId, clientSecret: envSecret };
  }
  try {
    const filePath = path.join(__privateAuthDir, 'oauthDefaults.local.json');
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const clientId = String(parsed?.googleClientId || '').trim();
      const clientSecret = String(parsed?.googleClientSecret || '').trim();
      if (clientId) return { clientId, clientSecret };
    }
  } catch {
    // ignore missing or malformed local defaults
  }
  return { clientId: '', clientSecret: '' };
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ALLOWED_THUMB_HOSTS = new Set([
  'i.ytimg.com',
  'i9.ytimg.com',
  'yt3.ggpht.com',
  'yt3.googleusercontent.com',
  'lh3.googleusercontent.com',
  'e-cdns-images.dzcdn.net',
  'cdn-images.dzcdn.net',
  'is1-ssl.mzstatic.com',
  'is2-ssl.mzstatic.com',
  'is3-ssl.mzstatic.com',
  'is4-ssl.mzstatic.com',
  'is5-ssl.mzstatic.com',
  'i.scdn.co',
  'mosaic.scdn.co',
  'image-cdn-ak.spotifycdn.com',
  'image-cdn-fa.spotifycdn.com',
]);

const AUTH_FILE_NAME = 'auth-store.enc.json';
const APP_STATE_FILE_NAME = 'app-state.json';
const MAX_APP_STATE_BYTES = 64 * 1024;
const MAX_APP_STATE_KEYS = 200;
const GOOGLE_OAUTH_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

/** @type {Map<string, { verifier: string, clientId: string, clientSecret: string, redirectUri: string, createdAt: number }>} */
const pendingGoogleOAuth = new Map();

function cleanTrackTitle(rawTitle, channelName) {
  const stripped = String(rawTitle || '')
    .replace(
      /\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|visualizer|hd|4k|prod\.?[^\)\]]*)[\)\]]/gi,
      '',
    )
    .replace(/\s*\|\s*official\s*(?:music\s*)?video/gi, '')
    .trim();
  const dashSplit = stripped.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2 && dashSplit[0].length <= 42) {
    return {
      artist: dashSplit[0].trim(),
      title: dashSplit.slice(1).join(' - ').trim(),
    };
  }
  return {
    artist: String(channelName || '').replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube',
    title: stripped || String(rawTitle || 'Untitled'),
  };
}

function base64Url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function createGoogleOAuthStart({ clientId, clientSecret = '', redirectUri }) {
  const defaults = getDefaultGoogleOAuthConfig();
  const cleanClientId = String(clientId || '').trim() || defaults.clientId;
  const cleanClientSecret =
    String(clientId || '').trim()
      ? String(clientSecret || '').trim()
      : String(clientSecret || '').trim() || defaults.clientSecret;
  const cleanRedirect = String(redirectUri || '').trim();
  if (!cleanClientId) {
    const err = new Error('Enter your Google OAuth Client ID first');
    err.statusCode = 400;
    throw err;
  }
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/api\/auth\/youtube\/callback$/i.test(cleanRedirect)) {
    const err = new Error('Invalid loopback redirect URI');
    err.statusCode = 400;
    throw err;
  }

  // Prune stale sessions older than 15m
  const now = Date.now();
  for (const [k, v] of pendingGoogleOAuth.entries()) {
    if (now - v.createdAt > 15 * 60_000) pendingGoogleOAuth.delete(k);
  }

  const verifier = base64Url(crypto.randomBytes(48));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  const state = base64Url(crypto.randomBytes(24));

  pendingGoogleOAuth.set(state, {
    verifier,
    clientId: cleanClientId,
    clientSecret: cleanClientSecret,
    redirectUri: cleanRedirect,
    createdAt: now,
  });

  const params = new URLSearchParams({
    client_id: cleanClientId,
    redirect_uri: cleanRedirect,
    response_type: 'code',
    scope: GOOGLE_OAUTH_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });

  return {
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    redirectUri: cleanRedirect,
    state,
  };
}

export async function completeGoogleOAuthCallback(stateDir, { code, state, error }, fetchImpl = fetch) {
  if (error) {
    throw new Error(`Google sign-in cancelled: ${error}`);
  }
  const cleanState = String(state || '').trim();
  const cleanCode = String(code || '').trim();
  const session = pendingGoogleOAuth.get(cleanState);
  pendingGoogleOAuth.delete(cleanState);

  if (!session || !cleanCode) {
    throw new Error('Google sign-in session expired or invalid. Start sign-in again from Cadence.');
  }

  const body = new URLSearchParams({
    client_id: session.clientId,
    code: cleanCode,
    code_verifier: session.verifier,
    grant_type: 'authorization_code',
    redirect_uri: session.redirectUri,
  });
  if (session.clientSecret) {
    body.set('client_secret', session.clientSecret);
  }

  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description || tokenData.error || 'Google token exchange failed (check Client ID / Client Secret)',
    );
  }

  let displayName = 'YouTube Account';
  let handle = 'me';
  let avatarUrl = '';
  try {
    const chRes = await fetchImpl(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      { headers: { Authorization: `Bearer ${tokenData.access_token}` } },
    );
    if (chRes.ok) {
      const chData = await chRes.json();
      const ch = chData.items?.[0];
      if (ch?.snippet?.title) displayName = ch.snippet.title;
      if (ch?.snippet?.customUrl) handle = ch.snippet.customUrl;
      else if (ch?.id) handle = ch.id;
      const thumb = ch?.snippet?.thumbnails?.default?.url || ch?.snippet?.thumbnails?.medium?.url || '';
      if (thumb) avatarUrl = proxyThumbUrl(thumb);
    }
  } catch {
    // non-fatal
  }

  saveProviderAuth(stateDir, 'youtube', {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || '',
    tokenExpiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000,
    clientId: session.clientId,
    clientSecret: session.clientSecret,
    displayName,
    handle,
    avatarUrl,
  });

  return { ok: true, displayName, handle };
}

export async function resolveVideoIdsOembed(videoIds, fetchImpl = fetch) {
  const unique = Array.from(
    new Set(
      (Array.isArray(videoIds) ? videoIds : [])
        .map((id) => String(id || '').trim())
        .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id)),
    ),
  ).slice(0, 60);

  const settled = await Promise.allSettled(
    unique.map(async (videoId) => {
      const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      let rawTitle = `YouTube Track (${videoId})`;
      let author = 'YouTube';
      try {
        const res = await fetchImpl(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
          { signal: AbortSignal.timeout(6000) },
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.title) rawTitle = String(data.title);
          if (data?.author_name) author = String(data.author_name);
        }
      } catch {
        // use defaults
      }
      const { artist, title } = cleanTrackTitle(rawTitle, author);
      if (!isLikelyMusicVideo(rawTitle, author, 180)) return null;
      return {
        id: `yt-${videoId}`,
        title,
        artist,
        album: 'YouTube Playlist',
        year: new Date().getFullYear(),
        durationSec: 180,
        coverUrl: proxyThumbUrl(thumb),
        source: 'youtube',
        youtubeVideoId: videoId,
        externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
        isPreview: false,
      };
    }),
  );

  return settled
    .filter((s) => s.status === 'fulfilled' && Boolean(s.value))
    .map((s) => s.value);
}

export function resolveStateDir(stateDir) {
  return path.resolve(
    stateDir || process.env.CADENCE_STATE_DIR || path.join(os.homedir(), '.cadence'),
  );
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function deriveEncryptionKey(stateDir) {
  let username = 'cadence';
  try {
    username = os.userInfo().username || 'cadence';
  } catch {
    // ignore
  }
  const secretMaterial = `${os.hostname()}::${username}::${resolveStateDir(stateDir)}::cadence-auth-v1`;
  return crypto.scryptSync(secretMaterial, 'cadence-local-salt-v1', 32);
}

function encryptObject(obj, stateDir) {
  const key = deriveEncryptionKey(stateDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: ciphertext.toString('base64'),
  };
}

function decryptObject(envelope, stateDir) {
  if (!envelope || typeof envelope !== 'object' || envelope.v !== 1) return {};
  const key = deriveEncryptionKey(stateDir);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(String(envelope.iv || ''), 'base64'),
  );
  decipher.setAuthTag(Buffer.from(String(envelope.tag || ''), 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(String(envelope.data || ''), 'base64')),
    decipher.final(),
  ]);
  const parsed = JSON.parse(plaintext.toString('utf8'));
  return parsed && typeof parsed === 'object' ? parsed : {};
}

function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  ensureDir(dir);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

function readAuthStore(stateDir) {
  const dir = resolveStateDir(stateDir);
  const filePath = path.join(dir, AUTH_FILE_NAME);
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return decryptObject(raw, dir);
  } catch {
    return {};
  }
}

function writeAuthStore(stateDir, store) {
  const dir = resolveStateDir(stateDir);
  const filePath = path.join(dir, AUTH_FILE_NAME);
  atomicWriteJson(filePath, encryptObject(store, dir));
}

function extractCookieValue(cookieHeader, name) {
  const raw = String(cookieHeader || '');
  const parts = raw.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return part.slice(idx + 1).trim();
    }
  }
  return '';
}

function normalizeProvider(provider) {
  const p = String(provider || '').trim().toLowerCase();
  if (p !== 'youtube' && p !== 'spotify') {
    const err = new Error('Unsupported provider. Use youtube or spotify.');
    err.statusCode = 400;
    throw err;
  }
  return p;
}

export function computeSapisidHash(
  sapisid,
  origin = 'https://music.youtube.com',
  timestampSec = Math.floor(Date.now() / 1000),
) {
  const ts = Number.isFinite(Number(timestampSec))
    ? Math.floor(Number(timestampSec))
    : Math.floor(Date.now() / 1000);
  const digest = crypto
    .createHash('sha1')
    .update(`${ts} ${String(sapisid || '')} ${origin}`)
    .digest('hex');
  return `${ts}_${digest}`;
}

export function getAuthStatus(stateDir) {
  const store = readAuthStore(stateDir);
  const yt = store.youtube || null;
  const sp = store.spotify || null;
  const defaults = getDefaultGoogleOAuthConfig();
  return {
    youtube: {
      connected: Boolean(yt && (yt.accessToken || yt.refreshToken || yt.cookieHeader || yt.sapisid)),
      displayName: yt?.displayName || null,
    },
    spotify: {
      connected: Boolean(sp && (sp.spDc || sp.cookieHeader)),
      displayName: sp?.displayName || null,
    },
    googleOAuthBuiltIn: Boolean(defaults.clientId),
  };
}

export function parseBrowserSessionInput(provider, rawInput) {
  const prov = normalizeProvider(provider);
  const raw = String(rawInput ?? '').trim();
  if (!raw) {
    const err = new Error('Paste a cURL command or Cookie header from your browser first.');
    err.statusCode = 400;
    throw err;
  }

  let cookieHeader = '';

  // 1. cURL -b / --cookie flag (bash or Windows cmd ^-escaped)
  const curlCookieFlag =
    /(?:^|\s)(?:-b|--cookie)\s+(?:\^"|["'])([\s\S]*?)(?:\^"|["'])(?=\s|$)/i.exec(raw);
  if (curlCookieFlag) {
    cookieHeader = curlCookieFlag[1].replace(/\^([&|<>^%"])/g, '$1').trim();
  }

  // 2. cURL -H 'cookie: ...' or -H "Cookie: ..." or raw Cookie: header line
  if (!cookieHeader) {
    const headerMatch =
      /(?:-H|--header)\s+(?:\^"|["'])\s*cookie\s*:\s*([\s\S]*?)(?:\^"|["'])(?=\s|$)/i.exec(raw) ||
      /(?:^|\r?\n)\s*cookie\s*:\s*([^\r\n]+)/i.exec(raw);
    if (headerMatch) {
      cookieHeader = headerMatch[1].replace(/\^([&|<>^%"])/g, '$1').trim();
    }
  }

  // 3. Copy as fetch ("cookie": "...")
  if (!cookieHeader) {
    const fetchMatch = /["']cookie["']\s*:\s*["']([^"']+)["']/i.exec(raw);
    if (fetchMatch) {
      cookieHeader = fetchMatch[1].trim();
    }
  }

  // 4. Netscape cookies.txt format (tab-separated lines)
  if (!cookieHeader && raw.includes('\t')) {
    const pairs = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const cols = trimmed.split('\t');
      if (cols.length >= 7 && cols[5] && cols[6]) {
        pairs.push(`${cols[5]}=${cols[6]}`);
      }
    }
    if (pairs.length > 0) cookieHeader = pairs.join('; ');
  }

  // 5. Raw cookie string fallback (SAPISID=...; ... or sp_dc=... or bare sp_dc token)
  if (!cookieHeader) {
    if (raw.includes('=')) {
      cookieHeader = raw.replace(/\r?\n/g, '; ').trim();
    } else if (prov === 'spotify' && /^AQ[A-Za-z0-9_-]{30,}$/.test(raw)) {
      cookieHeader = `sp_dc=${raw}`;
    }
  }

  if (prov === 'youtube') {
    const sapisid =
      extractCookieValue(cookieHeader, '__Secure-3PAPISID') ||
      extractCookieValue(cookieHeader, 'SAPISID');
    if (!sapisid) {
      const err = new Error(
        'Could not find a signed-in YouTube session cookie (SAPISID). Make sure you are signed in on music.youtube.com and copied a request as cURL or Cookie header.',
      );
      err.statusCode = 400;
      throw err;
    }
    return { cookieHeader, sapisid };
  }

  const spDc = extractCookieValue(cookieHeader, 'sp_dc');
  if (!spDc) {
    const err = new Error(
      'Could not find a signed-in Spotify session cookie (sp_dc). Make sure you are signed in on open.spotify.com and copied a request as cURL or sp_dc cookie.',
    );
    err.statusCode = 400;
    throw err;
  }
  return { cookieHeader, spDc };
}

export function saveProviderAuth(stateDir, provider, payload = {}) {
  const prov = normalizeProvider(provider);
  const store = readAuthStore(stateDir);
  const cookieHeader = String(payload.cookieHeader || payload.cookie || payload.cookies || '').trim();

  if (prov === 'youtube') {
    const accessToken = String(payload.accessToken || '').trim();
    const refreshToken = String(payload.refreshToken || '').trim();
    if (accessToken || refreshToken) {
      store.youtube = {
        accessToken: accessToken || store.youtube?.accessToken || '',
        refreshToken: refreshToken || store.youtube?.refreshToken || '',
        tokenExpiresAt: Number(payload.tokenExpiresAt) || store.youtube?.tokenExpiresAt || 0,
        clientId: String(payload.clientId || store.youtube?.clientId || '').trim(),
        clientSecret: String(payload.clientSecret ?? store.youtube?.clientSecret ?? '').trim(),
        displayName: payload.displayName ? String(payload.displayName).trim() : store.youtube?.displayName || null,
        handle: payload.handle ? String(payload.handle).trim() : store.youtube?.handle || null,
        avatarUrl: payload.avatarUrl ? String(payload.avatarUrl).trim() : store.youtube?.avatarUrl || null,
        updatedAt: Date.now(),
      };
    } else {
      const sapisid =
        String(payload.sapisid || payload.SAPISID || '').trim() ||
        extractCookieValue(cookieHeader, '__Secure-3PAPISID') ||
        extractCookieValue(cookieHeader, 'SAPISID');
      if (!cookieHeader && !sapisid) {
        const err = new Error('Missing YouTube credentials (OAuth token or session cookies required)');
        err.statusCode = 400;
        throw err;
      }
      store.youtube = {
        cookieHeader: cookieHeader || `SAPISID=${sapisid}; __Secure-3PAPISID=${sapisid}`,
        sapisid,
        displayName: payload.displayName ? String(payload.displayName).trim() : store.youtube?.displayName || null,
        handle: payload.handle ? String(payload.handle).trim() : store.youtube?.handle || null,
        avatarUrl: payload.avatarUrl ? String(payload.avatarUrl).trim() : store.youtube?.avatarUrl || null,
        updatedAt: Date.now(),
      };
    }
  } else {
    const spDc =
      String(payload.sp_dc || payload.spDc || '').trim() ||
      extractCookieValue(cookieHeader, 'sp_dc');
    if (!spDc) {
      const err = new Error('Missing Spotify sp_dc cookie');
      err.statusCode = 400;
      throw err;
    }
    store.spotify = {
      spDc,
      cookieHeader: cookieHeader || `sp_dc=${spDc}`,
      displayName: payload.displayName ? String(payload.displayName).trim() : store.spotify?.displayName || null,
      handle: payload.handle ? String(payload.handle).trim() : store.spotify?.handle || null,
      avatarUrl: payload.avatarUrl ? String(payload.avatarUrl).trim() : store.spotify?.avatarUrl || null,
      updatedAt: Date.now(),
    };
  }

  writeAuthStore(stateDir, store);
  return {
    ok: true,
    provider: prov,
    connected: true,
    displayName: store[prov]?.displayName || null,
  };
}

export function clearProviderAuth(stateDir, provider) {
  const prov = normalizeProvider(provider);
  const store = readAuthStore(stateDir);
  delete store[prov];
  writeAuthStore(stateDir, store);
  return { ok: true, provider: prov, connected: false };
}

export function readDiskAppState(stateDir) {
  const dir = resolveStateDir(stateDir);
  const filePath = path.join(dir, APP_STATE_FILE_NAME);
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeDiskAppState(stateDir, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    const err = new Error('App state patch must be a JSON object');
    err.statusCode = 400;
    throw err;
  }
  const dir = resolveStateDir(stateDir);
  const filePath = path.join(dir, APP_STATE_FILE_NAME);
  const current = readDiskAppState(dir);
  const merged = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    merged[key] = value;
  }
  if (Object.keys(merged).length > MAX_APP_STATE_KEYS) {
    const err = new Error(`App state exceeds maximum key count (${MAX_APP_STATE_KEYS})`);
    err.statusCode = 413;
    throw err;
  }
  if (Buffer.byteLength(JSON.stringify(merged), 'utf8') > MAX_APP_STATE_BYTES) {
    const err = new Error('App state exceeds 64KB limit');
    err.statusCode = 413;
    throw err;
  }
  atomicWriteJson(filePath, merged);
  return merged;
}

function proxyThumbUrl(rawUrl) {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' && ALLOWED_THUMB_HOSTS.has(parsed.hostname)) {
      return `/api/thumb?url=${encodeURIComponent(rawUrl)}`;
    }
  } catch {
    // ignore
  }
  return rawUrl;
}

function extractYtText(node) {
  if (!node || typeof node !== 'object') return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r?.text ?? '').join('');
  return '';
}

function parseDurationText(text) {
  if (!text) return 180;
  const parts = String(text)
    .trim()
    .split(':')
    .map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 180;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 180;
}

function collectNodesByKey(node, keyName, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectNodesByKey(item, keyName, out);
    return;
  }
  if (node[keyName] && typeof node[keyName] === 'object') {
    out.push(node[keyName]);
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') collectNodesByKey(val, keyName, out);
  }
}

function extractTracksFromYtMusicBrowse(data, fallbackAlbum) {
  const renderers = [];
  collectNodesByKey(data, 'musicResponsiveListItemRenderer', renderers);

  const seen = new Set();
  const tracks = [];

  for (const r of renderers) {
    const videoId =
      r.playlistItemData?.videoId ||
      r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
      '';

    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);

    const title =
      extractYtText(r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim() ||
      'Untitled Track';

    const subtitleRuns =
      r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
    const subtitleParts = subtitleRuns
      .map((run) => String(run?.text || '').trim())
      .filter((t) => t && t !== '•' && t !== '&' && !/^\d+:\d{2}$/.test(t) && !/views|plays/i.test(t));
    const artist = subtitleParts[0] || 'YouTube Music';

    const durText =
      extractYtText(r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text).trim() ||
      subtitleRuns.map((run) => String(run?.text || '').trim()).find((t) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(t)) ||
      '';
    const durationSec = parseDurationText(durText);
    if (!isLikelyMusicVideo(title, artist, durationSec, { minSec: 45, maxSec: 900 })) continue;

    const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
    const bestThumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    tracks.push({
      id: `yt-${videoId}`,
      title,
      artist,
      album: fallbackAlbum,
      year: new Date().getFullYear(),
      durationSec,
      coverUrl: proxyThumbUrl(bestThumb),
      source: 'youtube',
      youtubeVideoId: videoId,
      externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
      isPreview: false,
    });
    if (tracks.length >= 100) break;
  }

  return tracks;
}

function extractTracksFromYtHtml(html, fallbackAlbum) {
  const m =
    html.match(/var ytInitialData = (\{.*?\});<\/script>/) ??
    html.match(/window\["ytInitialData"\] = (\{.*?\});<\/script>/);
  if (!m) return { name: fallbackAlbum, tracks: [] };

  let data;
  try {
    data = JSON.parse(m[1]);
  } catch {
    return { name: fallbackAlbum, tracks: [] };
  }

  const name = data?.metadata?.playlistMetadataRenderer?.title || fallbackAlbum;
  const renderers = [];
  collectNodesByKey(data, 'playlistVideoRenderer', renderers);

  const seen = new Set();
  const tracks = [];
  for (const r of renderers) {
    const videoId = typeof r.videoId === 'string' ? r.videoId : '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);

    const title = extractYtText(r.title).trim() || 'Untitled Track';
    const channel = (
      extractYtText(r.shortBylineText) ||
      extractYtText(r.longBylineText) ||
      'YouTube'
    )
      .replace(/\s*-\s*Topic$/i, '')
      .trim();
    const lenSec = Number.parseInt(String(r.lengthSeconds || ''), 10);
    const durationSec =
      Number.isFinite(lenSec) && lenSec > 0 ? lenSec : parseDurationText(extractYtText(r.lengthText));
    if (!isLikelyMusicVideo(title, channel, durationSec, { strict: true })) continue;
    const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    tracks.push({
      id: `yt-${videoId}`,
      title,
      artist: channel || 'YouTube',
      album: name,
      year: new Date().getFullYear(),
      durationSec,
      coverUrl: proxyThumbUrl(thumb),
      source: 'youtube',
      youtubeVideoId: videoId,
      externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
      isPreview: false,
    });
    if (tracks.length >= 100) break;
  }

  return { name, tracks };
}

async function callYtMusicBrowse(browseId, ytAuth, fetchImpl) {
  const origin = 'https://music.youtube.com';
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': BROWSER_UA,
    Origin: origin,
    Referer: `${origin}/`,
    'X-Origin': origin,
    'X-Goog-AuthUser': '0',
    Cookie: ytAuth.cookieHeader,
  };
  if (ytAuth.sapisid) {
    headers.Authorization = `SAPISIDHASH ${computeSapisidHash(ytAuth.sapisid, origin)}`;
  }

  const res = await fetchImpl('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      browseId,
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20250401.01.00',
          hl: 'en',
          gl: 'US',
        },
      },
    }),
  });

  if (res.status === 401 || res.status === 403) {
    const err = new Error('YouTube session expired. Please reconnect your YouTube account.');
    err.statusCode = 401;
    throw err;
  }
  if (!res.ok) {
    throw new Error(`YouTube Music browse failed (${res.status})`);
  }
  return res.json();
}

async function syncYouTubePrivatePlaylists(stateDir, ytAuth, fetchImpl) {
  const [likedRes, ownedRes] = await Promise.allSettled([
    callYtMusicBrowse('FEmusic_liked_videos', ytAuth, fetchImpl),
    callYtMusicBrowse('FEmusic_library_privately_owned_playlists', ytAuth, fetchImpl),
  ]);

  if (likedRes.status === 'rejected' && ownedRes.status === 'rejected') {
    const firstErr = likedRes.reason || ownedRes.reason;
    throw firstErr;
  }

  const playlists = [];

  if (likedRes.status === 'fulfilled') {
    const likedTracks = extractTracksFromYtMusicBrowse(likedRes.value, 'Liked Music');
    if (likedTracks.length > 0) {
      playlists.push({
        id: 'LM',
        name: 'Liked Music',
        source: 'youtube',
        sourceUrl: 'https://music.youtube.com/playlist?list=LM',
        coverUrl: likedTracks[0]?.coverUrl,
        tracks: likedTracks,
      });
    }
  }

  const discovered = [];
  const seenPlIds = new Set(['LM']);
  if (ownedRes.status === 'fulfilled') {
    const twoRowItems = [];
    collectNodesByKey(ownedRes.value, 'musicTwoRowItemRenderer', twoRowItems);
    for (const item of twoRowItems) {
      const browseId = String(item?.navigationEndpoint?.browseEndpoint?.browseId || '');
      const playlistId = browseId.startsWith('VL') ? browseId.slice(2) : '';
      if (!playlistId || playlistId === 'SE' || seenPlIds.has(playlistId)) continue;
      seenPlIds.add(playlistId);
      const name = extractYtText(item.title).trim() || 'YouTube Playlist';
      const thumbs = item.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const rawCover = thumbs[thumbs.length - 1]?.url || '';
      discovered.push({
        playlistId,
        name,
        coverUrl: rawCover ? proxyThumbUrl(rawCover) : undefined,
      });
      if (discovered.length >= 16) break;
    }
  }

  const settledPlaylists = await Promise.allSettled(
    discovered.map(async (pl) => {
      let tracks = [];
      let resolvedName = pl.name;
      try {
        const browseData = await callYtMusicBrowse(`VL${pl.playlistId}`, ytAuth, fetchImpl);
        tracks = extractTracksFromYtMusicBrowse(browseData, pl.name);
      } catch {
        // fallback below
      }

      if (tracks.length === 0) {
        try {
          const htmlRes = await fetchImpl(
            `https://www.youtube.com/playlist?list=${encodeURIComponent(pl.playlistId)}`,
            {
              headers: {
                'User-Agent': BROWSER_UA,
                'Accept-Language': 'en-US,en;q=0.9',
                Cookie: ytAuth.cookieHeader,
              },
            },
          );
          if (htmlRes.ok) {
            const parsed = extractTracksFromYtHtml(await htmlRes.text(), pl.name);
            resolvedName = parsed.name || pl.name;
            tracks = parsed.tracks;
          }
        } catch {
          // ignore
        }
      }

      if (tracks.length === 0) return null;
      return {
        id: pl.playlistId,
        name: resolvedName,
        source: 'youtube',
        sourceUrl: `https://music.youtube.com/playlist?list=${encodeURIComponent(pl.playlistId)}`,
        coverUrl: pl.coverUrl || tracks[0]?.coverUrl,
        tracks,
      };
    }),
  );

  for (const s of settledPlaylists) {
    if (s.status === 'fulfilled' && s.value) {
      playlists.push(s.value);
    }
  }

  const displayName = ytAuth.displayName || 'YouTube Account';
  return {
    account: {
      platform: 'youtube',
      handle: ytAuth.handle || displayName,
      displayName,
      avatarUrl: ytAuth.avatarUrl || undefined,
      authenticated: true,
    },
    playlists,
  };
}

function mapSpotifyApiTrack(track, fallbackAlbum) {
  if (!track?.id || !track.name) return null;
  const artist =
    (track.artists ?? [])
      .map((a) => a?.name?.trim())
      .filter(Boolean)
      .join(', ') || 'Unknown Artist';
  const rawCover = track.album?.images?.[0]?.url || '';
  const parsedYear = Number.parseInt((track.album?.release_date ?? '').slice(0, 4), 10);
  return {
    id: `sp-${track.id}`,
    title: track.name.trim(),
    artist,
    album: track.album?.name?.trim() || fallbackAlbum,
    year: Number.isFinite(parsedYear) && parsedYear > 1900 ? parsedYear : new Date().getFullYear(),
    durationSec: track.duration_ms ? Math.max(1, Math.round(track.duration_ms / 1000)) : 180,
    coverUrl: proxyThumbUrl(rawCover),
    source: 'spotify',
    audioUrl: track.preview_url || undefined,
    externalUrl: track.external_urls?.spotify || `https://open.spotify.com/track/${track.id}`,
    isPreview: Boolean(track.preview_url),
  };
}

async function syncSpotifyPrivatePlaylists(stateDir, spAuth, fetchImpl) {
  const tokenRes = await fetchImpl(
    'https://open.spotify.com/get_access_token?reason=transport&productType=web_player',
    {
      headers: {
        'User-Agent': BROWSER_UA,
        Cookie: spAuth.cookieHeader || `sp_dc=${spAuth.spDc}`,
      },
    },
  );

  if (!tokenRes.ok) {
    const err = new Error('Spotify session expired. Please reconnect Spotify.');
    err.statusCode = 401;
    throw err;
  }

  const tokenData = await tokenRes.json();
  const accessToken = tokenData?.accessToken;
  if (!accessToken || tokenData?.isAnonymous) {
    const err = new Error('Spotify cookie is no longer authenticated. Please sign in again.');
    err.statusCode = 401;
    throw err;
  }

  const authHeaders = {
    Authorization: `Bearer ${accessToken}`,
    'User-Agent': BROWSER_UA,
  };

  const meRes = await fetchImpl('https://api.spotify.com/v1/me', { headers: authHeaders });
  if (meRes.status === 401 || meRes.status === 403) {
    const err = new Error('Spotify access token rejected. Please reconnect Spotify.');
    err.statusCode = 401;
    throw err;
  }
  if (!meRes.ok) {
    throw new Error(`Spotify profile request failed (${meRes.status})`);
  }
  const me = await meRes.json();

  const [likedRes, plRes] = await Promise.all([
    fetchImpl('https://api.spotify.com/v1/me/tracks?limit=50', { headers: authHeaders }).catch(() => null),
    fetchImpl('https://api.spotify.com/v1/me/playlists?limit=20', { headers: authHeaders }),
  ]);

  const playlists = [];

  if (likedRes && likedRes.ok) {
    const likedData = await likedRes.json();
    const likedTracks = (likedData.items ?? [])
      .map((item) => mapSpotifyApiTrack(item?.track, 'Liked Songs'))
      .filter(Boolean);
    if (likedTracks.length > 0) {
      playlists.push({
        id: 'liked-songs',
        name: 'Liked Songs',
        source: 'spotify',
        sourceUrl: 'https://open.spotify.com/collection/tracks',
        coverUrl: likedTracks[0]?.coverUrl,
        tracks: likedTracks,
      });
    }
  }

  if (plRes.ok) {
    const plData = await plRes.json();
    const items = (plData.items ?? []).filter((p) => Boolean(p?.id)).slice(0, 20);
    const settled = await Promise.allSettled(
      items.map(async (pl) => {
        const tracksRes = await fetchImpl(
          `https://api.spotify.com/v1/playlists/${encodeURIComponent(pl.id)}/tracks?limit=50`,
          { headers: authHeaders },
        );
        if (!tracksRes.ok) return null;
        const tData = await tracksRes.json();
        const plName = pl.name?.trim() || 'Spotify Playlist';
        const tracks = (tData.items ?? [])
          .map((item) => mapSpotifyApiTrack(item?.track, plName))
          .filter(Boolean);
        if (tracks.length === 0) return null;
        return {
          id: pl.id,
          name: plName,
          source: 'spotify',
          sourceUrl: pl.external_urls?.spotify || `https://open.spotify.com/playlist/${pl.id}`,
          coverUrl: proxyThumbUrl(pl.images?.[0]?.url || '') || tracks[0]?.coverUrl,
          tracks,
        };
      }),
    );

    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        playlists.push(s.value);
      }
    }
  }

  const displayName = me.display_name || me.id || spAuth.displayName || 'Spotify User';
  const avatarUrl = me.images?.[0]?.url ? proxyThumbUrl(me.images[0].url) : spAuth.avatarUrl || undefined;

  // Persist discovered displayName back to encrypted store
  try {
    const store = readAuthStore(stateDir);
    if (store.spotify && store.spotify.displayName !== displayName) {
      store.spotify.displayName = displayName;
      store.spotify.handle = me.id || store.spotify.handle;
      if (avatarUrl) store.spotify.avatarUrl = avatarUrl;
      writeAuthStore(stateDir, store);
    }
  } catch {
    // non-fatal
  }

  return {
    account: {
      platform: 'spotify',
      handle: me.id || 'spotify-user',
      displayName,
      avatarUrl,
      authenticated: true,
    },
    playlists,
  };
}

async function refreshGoogleAccessTokenIfNeeded(stateDir, ytAuth, fetchImpl) {
  let token = String(ytAuth.accessToken || '').trim();
  const expiresAt = Number(ytAuth.tokenExpiresAt || 0);
  if (token && (!expiresAt || Date.now() < expiresAt - 60_000)) {
    return token;
  }
  if (!ytAuth.refreshToken || !ytAuth.clientId) {
    if (token) return token;
    const err = new Error('YouTube OAuth session expired. Please sign in again.');
    err.statusCode = 401;
    throw err;
  }
  const body = new URLSearchParams({
    client_id: ytAuth.clientId,
    refresh_token: ytAuth.refreshToken,
    grant_type: 'refresh_token',
  });
  if (ytAuth.clientSecret) body.set('client_secret', ytAuth.clientSecret);

  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const err = new Error('YouTube OAuth token refresh failed. Please sign in again.');
    err.statusCode = 401;
    throw err;
  }
  token = data.access_token;
  saveProviderAuth(stateDir, 'youtube', {
    ...ytAuth,
    accessToken: token,
    tokenExpiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  });
  return token;
}

async function syncYouTubeOAuthPlaylists(stateDir, ytAuth, fetchImpl) {
  const token = await refreshGoogleAccessTokenIfNeeded(stateDir, ytAuth, fetchImpl);
  const headers = { Authorization: `Bearer ${token}` };

  const fetchItems = async (playlistId, albumName) => {
    const res = await fetchImpl(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(playlistId)}&maxResults=50`,
      { headers },
    );
    if (!res.ok) return [];
    const data = await res.json();
    const seen = new Set();
    const candidates = [];
    for (const item of data.items || []) {
      const videoId = item?.contentDetails?.videoId || item?.snippet?.resourceId?.videoId || '';
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;
      const rawTitle = String(item?.snippet?.title || '').trim();
      if (!rawTitle || rawTitle === 'Deleted video' || rawTitle === 'Private video') continue;
      seen.add(videoId);
      const channel = String(item?.snippet?.videoOwnerChannelTitle || item?.snippet?.channelTitle || 'YouTube');
      const thumb =
        item?.snippet?.thumbnails?.high?.url ||
        item?.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      candidates.push({ videoId, rawTitle, channel, thumb });
    }
    if (candidates.length === 0) return [];

    // Verify official YouTube category (categoryId === "10" = Music) and real duration via videos API
    const metaById = new Map();
    try {
      const ids = candidates.map((c) => c.videoId).join(',');
      const vRes = await fetchImpl(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${encodeURIComponent(ids)}`,
        { headers },
      );
      if (vRes.ok) {
        const vData = await vRes.json();
        for (const v of vData.items || []) {
          if (!v?.id) continue;
          metaById.set(v.id, {
            categoryId: String(v?.snippet?.categoryId || '').trim(),
            durationSec: parseIso8601DurationSec(v?.contentDetails?.duration),
          });
        }
      }
    } catch {
      // Fallback to strict heuristic filter below if videos metadata lookup fails
    }

    const tracks = [];
    for (const c of candidates) {
      const meta = metaById.get(c.videoId);
      const durationSec = meta?.durationSec > 0 ? meta.durationSec : 180;
      const hasMeta = Boolean(meta && meta.categoryId);
      if (
        !isLikelyMusicVideo(c.rawTitle, c.channel, durationSec, {
          minSec: 45,
          maxSec: 900,
          categoryId: hasMeta ? meta.categoryId : undefined,
          strict: !hasMeta,
        })
      ) {
        continue;
      }
      const { artist, title } = cleanTrackTitle(c.rawTitle, c.channel);
      tracks.push({
        id: `yt-${c.videoId}`,
        title,
        artist,
        album: albumName,
        year: new Date().getFullYear(),
        durationSec,
        coverUrl: proxyThumbUrl(c.thumb),
        source: 'youtube',
        youtubeVideoId: c.videoId,
        externalUrl: `https://music.youtube.com/watch?v=${c.videoId}`,
        isPreview: false,
      });
    }
    return tracks;
  };

  const plRes = await fetchImpl(
    'https://www.googleapis.com/youtube/v3/playlists?part=snippet,status&mine=true&maxResults=25',
    { headers },
  );
  if (plRes.status === 401 || plRes.status === 403) {
    const err = new Error('YouTube API authorization expired or YouTube Data API v3 is not enabled for this Client ID.');
    err.statusCode = 401;
    throw err;
  }

  const playlists = [];

  // Pull Liked Videos ("LL")
  const likedTracks = await fetchItems('LL', 'Liked Music');
  if (likedTracks.length > 0) {
    playlists.push({
      id: 'liked-music',
      name: 'Liked Music',
      source: 'youtube',
      sourceUrl: 'https://music.youtube.com/playlist?list=LM',
      coverUrl: likedTracks[0]?.coverUrl,
      tracks: likedTracks,
    });
  }

  if (plRes.ok) {
    const plData = await plRes.json();
    const list = (plData.items || []).filter((p) => Boolean(p?.id)).slice(0, 15);
    const settled = await Promise.allSettled(
      list.map(async (pl) => {
        const name = String(pl.snippet?.title || 'YouTube Playlist').trim();
        const tracks = await fetchItems(pl.id, name);
        if (tracks.length === 0) return null;
        const cover = pl.snippet?.thumbnails?.high?.url || pl.snippet?.thumbnails?.medium?.url || '';
        return {
          id: pl.id,
          name,
          source: 'youtube',
          sourceUrl: `https://music.youtube.com/playlist?list=${encodeURIComponent(pl.id)}`,
          coverUrl: cover ? proxyThumbUrl(cover) : tracks[0]?.coverUrl,
          tracks,
        };
      }),
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) playlists.push(s.value);
    }
  }

  return {
    account: {
      platform: 'youtube',
      handle: ytAuth.handle || 'me',
      displayName: ytAuth.displayName || 'YouTube Account',
      avatarUrl: ytAuth.avatarUrl || undefined,
      authenticated: true,
    },
    playlists,
  };
}

export async function syncPrivatePlaylists(stateDir, provider, options = {}) {
  const prov = normalizeProvider(provider);
  const fetchImpl = options.fetchImpl || fetch;
  const store = readAuthStore(stateDir);
  const auth = store[prov];

  if (!auth) {
    const err = new Error(`Not signed in to ${prov}. Connect your ${prov} account first.`);
    err.statusCode = 401;
    throw err;
  }

  if (prov === 'youtube') {
    if (auth.accessToken || auth.refreshToken) {
      return syncYouTubeOAuthPlaylists(stateDir, auth, fetchImpl);
    }
    return syncYouTubePrivatePlaylists(stateDir, auth, fetchImpl);
  }
  return syncSpotifyPrivatePlaylists(stateDir, auth, fetchImpl);
}
