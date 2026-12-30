import { Track, UserPlaylist } from '../types';
import { deterministicPalette } from './colorExtract';

export type AccountPlatform = 'spotify' | 'youtube' | 'deezer';

export interface ConnectedAccount {
  id: string;
  platform: AccountPlatform;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  connectedAt: number;
  lastSyncedAt?: number;
  autoSync: boolean;
  accessToken?: string;
  tokenExpiresAt?: number;
  clientId?: string;
}

interface ApiTrackRow {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number;
  durationSec: number;
  coverUrl: string;
  source: 'youtube' | 'deezer' | 'apple' | 'spotify';
  audioUrl?: string;
  youtubeVideoId?: string;
  externalUrl?: string;
  isPreview?: boolean;
}

interface ApiAccountPlaylistsResponse {
  account?: {
    platform: AccountPlatform;
    handle: string;
    displayName: string;
    avatarUrl?: string;
    authenticated?: boolean;
  };
  playlists?: Array<{
    id: string;
    name: string;
    source: AccountPlatform;
    sourceUrl?: string;
    coverUrl?: string;
    tracks: ApiTrackRow[];
  }>;
  error?: string;
}

const ACCOUNTS_STORAGE_KEY = 'cadence.connectedAccounts.v1';
const PKCE_VERIFIER_KEY = 'cadence.spotify.pkce.verifier';
const PKCE_CLIENT_ID_KEY = 'cadence.spotify.pkce.clientId';
const PKCE_STATE_KEY = 'cadence.spotify.pkce.state';

const SPOTIFY_SCOPES = [
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-read-private',
].join(' ');

export function loadConnectedAccounts(): ConnectedAccount[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ConnectedAccount[]) : [];
  } catch {
    return [];
  }
}

export function saveConnectedAccounts(accounts: ConnectedAccount[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage errors
  }
}

export function normalizeAccountHandle(platform: AccountPlatform, rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  if (platform === 'youtube') {
    const channelMatch = /youtube\.com\/channel\/(UC[a-zA-Z0-9_-]+)/i.exec(trimmed);
    if (channelMatch) return channelMatch[1];
    const handleMatch = /youtube\.com\/@([a-zA-Z0-9._-]+)/i.exec(trimmed);
    if (handleMatch) return `@${handleMatch[1]}`;
    const customMatch = /youtube\.com\/((?:c|user)\/[^/?#]+)/i.exec(trimmed);
    if (customMatch) return customMatch[1];
    if (/^UC[a-zA-Z0-9_-]{20,}$/.test(trimmed)) return trimmed;
    const bare = trimmed.replace(/^@+/, '').replace(/[/?#].*$/, '').trim();
    return bare ? `@${bare}` : '';
  }

  if (platform === 'deezer') {
    const profileMatch = /deezer\.com\/(?:[a-z]{2}\/)?profile\/(\d+)/i.exec(trimmed);
    if (profileMatch) return profileMatch[1];
    return trimmed.replace(/^@+/, '').trim();
  }

  // spotify
  const userMatch = /spotify\.com\/user\/([^/?#]+)/i.exec(trimmed);
  if (userMatch) return decodeURIComponent(userMatch[1]).trim();
  return trimmed.replace(/^@+/, '').replace(/[/?#].*$/, '').trim();
}

export function mergeSyncedPlaylists(
  existing: UserPlaylist[],
  synced: UserPlaylist[],
  prunePrefix?: string,
): UserPlaylist[] {
  if (synced.length === 0 && !prunePrefix) return existing;
  const syncedById = new Map(synced.map((pl) => [pl.id, pl]));
  const updated: UserPlaylist[] = [];
  for (const pl of existing) {
    const replacement = syncedById.get(pl.id);
    if (replacement) {
      syncedById.delete(pl.id);
      updated.push({
        ...replacement,
        createdAt: pl.createdAt,
      });
    } else if (!prunePrefix || !pl.id.startsWith(prunePrefix)) {
      updated.push(pl);
    }
  }
  return [...updated, ...Array.from(syncedById.values())];
}

function mapSyncedTrack(row: ApiTrackRow): Track {
  const palette = deterministicPalette(`${row.artist}-${row.title}-${row.album}`);
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    album: row.album,
    year: row.year || new Date().getFullYear(),
    durationSec: row.durationSec || 180,
    coverUrl: row.coverUrl,
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    backdropGradient: palette.backdropGradient,
    source: row.source,
    audioUrl: row.audioUrl,
    youtubeVideoId: row.youtubeVideoId,
    externalUrl: row.externalUrl,
    isPreview: Boolean(row.isPreview),
    lyrics: [],
    liked: false,
    addedBy: 'playlist',
  };
}

export async function syncAccountPlaylists(
  account: { platform: AccountPlatform; handle: string; accessToken?: string },
  signal?: AbortSignal,
): Promise<{
  accountMeta: { displayName: string; handle: string; avatarUrl?: string };
  playlists: UserPlaylist[];
}> {
  const normalizedHandle = normalizeAccountHandle(account.platform, account.handle);
  const qs = new URLSearchParams({
    platform: account.platform,
    handle: normalizedHandle,
    limit: '12',
  });

  const headers: Record<string, string> = {};
  if (account.accessToken) {
    headers.Authorization = `Bearer ${account.accessToken}`;
  }

  const res = await fetch(`/api/account/playlists?${qs.toString()}`, { headers, signal });
  const data = (await res.json().catch(() => ({}))) as ApiAccountPlaylistsResponse;

  if (!res.ok) {
    throw new Error(data.error || `Failed to sync ${account.platform} account (${res.status})`);
  }

  const now = Date.now();
  const playlists: UserPlaylist[] = (data.playlists ?? [])
    .filter((pl) => Array.isArray(pl.tracks) && pl.tracks.length > 0)
    .map((pl) => ({
      id: `acct-${account.platform}-${pl.id}`,
      name: pl.name,
      source: account.platform,
      sourceUrl: pl.sourceUrl,
      createdAt: now,
      tracks: pl.tracks.map(mapSyncedTrack),
    }));

  return {
    accountMeta: {
      displayName: data.account?.displayName || normalizedHandle || account.platform,
      handle: data.account?.handle || normalizedHandle,
      avatarUrl: data.account?.avatarUrl,
    },
    playlists,
  };
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generatePkceVerifier(length = 64): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const clamped = Math.max(43, Math.min(128, length));
  const random = new Uint8Array(clamped);
  globalThis.crypto.getRandomValues(random);
  let out = '';
  for (let i = 0; i < clamped; i++) {
    out += charset[random[i] % charset.length];
  }
  return out;
}

export async function generatePkceChallenge(verifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(verifier);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return base64UrlEncode(new Uint8Array(digest));
}

export async function startSpotifyPkceAuth(clientId: string): Promise<void> {
  const trimmedId = clientId.trim();
  if (!trimmedId) {
    throw new Error('Enter your Spotify Client ID first');
  }
  if (typeof window === 'undefined') {
    throw new Error('Spotify OAuth requires a browser window');
  }

  const verifier = generatePkceVerifier(64);
  const challenge = await generatePkceChallenge(verifier);
  const state = generatePkceVerifier(24);
  const redirectUri = `${window.location.origin}${window.location.pathname}`;

  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(PKCE_CLIENT_ID_KEY, trimmedId);
  sessionStorage.setItem(PKCE_STATE_KEY, state);

  const authParams = new URLSearchParams({
    client_id: trimmedId,
    response_type: 'code',
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    scope: SPOTIFY_SCOPES,
  });

  window.location.assign(`https://accounts.spotify.com/authorize?${authParams.toString()}`);
}

export async function completeSpotifyPkceCallback(): Promise<{
  accessToken: string;
  expiresAt: number;
  clientId: string;
} | null> {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const error = params.get('error');
  const returnedState = params.get('state');

  if (!code && !error) return null;

  // Strip OAuth query parameters from URL so refreshes don't re-exchange the code
  const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`;
  window.history.replaceState({}, document.title, cleanUrl);

  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY) ?? '';
  const clientId = sessionStorage.getItem(PKCE_CLIENT_ID_KEY) ?? '';
  const expectedState = sessionStorage.getItem(PKCE_STATE_KEY) ?? '';

  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_CLIENT_ID_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);

  if (error) {
    throw new Error(`Spotify authorization cancelled: ${error}`);
  }
  if (!verifier || !clientId) {
    throw new Error('Spotify OAuth session expired. Please start connecting again.');
  }
  if (expectedState && returnedState !== expectedState) {
    throw new Error('Spotify OAuth state mismatch. Please try connecting again.');
  }

  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code: code!,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description || tokenData.error || 'Spotify token exchange failed',
    );
  }

  return {
    accessToken: tokenData.access_token,
    expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
    clientId,
  };
}
