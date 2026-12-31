import os from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import {
  fetchAutoLyrics,
  invalidateCachedStream,
  proxyMediaRange,
  resolveFallbackPreviewAudio,
  resolveYouTubeStreams,
  searchMultiSourceVideos,
} from './mediaStream.mjs';
import {
  fetchAlbumTracks,
  fetchArtistProfile,
  searchArtistsRaw,
} from './artistProfile.mjs';
import { isLikelyMusicVideo } from './musicFilter.mjs';
import {
  clearProviderAuth,
  completeGoogleOAuthCallback,
  createGoogleOAuthStart,
  getAuthStatus,
  parseBrowserSessionInput,
  readDiskAppState,
  resolveStateDir,
  resolveVideoIdsOembed,
  saveProviderAuth,
  syncPrivatePlaylists,
  writeDiskAppState,
} from './privateAuth.mjs';

interface UnifiedTrackResult {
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

interface UnifiedVideoResult {
  id: string;
  title: string;
  artist: string;
  youtubeVideoId: string;
  posterUrl: string;
  durationSec: number;
}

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

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface SyncedPlaylistResult {
  id: string;
  name: string;
  source: 'youtube' | 'spotify' | 'deezer';
  sourceUrl?: string;
  coverUrl?: string;
  tracks: UnifiedTrackResult[];
}

interface SyncedAccountPayload {
  account: {
    platform: 'youtube' | 'spotify' | 'deezer';
    handle: string;
    displayName: string;
    avatarUrl?: string;
    authenticated?: boolean;
  };
  playlists: SyncedPlaylistResult[];
}

function proxyThumbUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' && ALLOWED_THUMB_HOSTS.has(parsed.hostname)) {
      return `/api/thumb?url=${encodeURIComponent(rawUrl)}`;
    }
  } catch {
    // ignore malformed URL
  }
  return rawUrl;
}

function normalizeTrackKey(artist: string, title: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
      .replace(/\b(?:feat|ft|featuring)\.?\b.*$/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return `${clean(artist)}::${clean(title)}`;
}

function extractYtText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as { simpleText?: string; content?: string; runs?: Array<{ text?: string }> };
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (typeof obj.content === 'string') return obj.content;
  if (Array.isArray(obj.runs)) return obj.runs.map((r) => r.text ?? '').join('');
  return '';
}

function parseYtInitialData(html: string): Record<string, unknown> | null {
  const m =
    html.match(/var ytInitialData = (\{.*?\});<\/script>/) ??
    html.match(/window\["ytInitialData"\] = (\{.*?\});<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parseDurationText(text?: string): number {
  if (!text) return 180;
  const parts = text.split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 180;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 180;
}

function cleanTrackTitle(rawTitle: string, channelName: string): { artist: string; title: string } {
  const stripped = rawTitle
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|visualizer|hd|4k|prod\.?[^\)\]]*)[\)\]]/gi, '')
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
    artist: channelName.replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube',
    title: stripped || rawTitle,
  };
}

async function searchYouTubeRaw(query: string, limit = 16): Promise<UnifiedTrackResult[]> {
  const res = await fetch(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,ro;q=0.8',
      },
    },
  );
  if (!res.ok) return [];
  const html = await res.text();
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
  if (!match) return [];

  let data: {
    contents?: {
      twoColumnSearchResultsRenderer?: {
        primaryContents?: {
          sectionListRenderer?: {
            contents?: Array<{
              itemSectionRenderer?: {
                contents?: Array<{
                  videoRenderer?: {
                    videoId?: string;
                    title?: { runs?: Array<{ text?: string }> };
                    ownerText?: { runs?: Array<{ text?: string }> };
                    lengthText?: { simpleText?: string };
                  };
                }>;
              };
            }>;
          };
        };
      };
    };
  };
  try {
    data = JSON.parse(match[1]) as typeof data;
  } catch {
    return [];
  }

  const results: UnifiedTrackResult[] = [];
  const seen = new Set<string>();
  const sections =
    data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];

  for (const sec of sections) {
    const items = sec?.itemSectionRenderer?.contents ?? [];
    for (const item of items) {
      const v = item.videoRenderer;
      if (!v?.videoId || seen.has(v.videoId)) continue;
      if (!v.lengthText?.simpleText) continue;
      const durationSec = parseDurationText(v.lengthText.simpleText);
      const rawTitle = v.title?.runs?.map((r) => r.text ?? '').join('') ?? 'Untitled';
      const channel = v.ownerText?.runs?.[0]?.text ?? 'YouTube';
      if (!isLikelyMusicVideo(rawTitle, channel, durationSec)) continue;

      seen.add(v.videoId);
      const { artist, title } = cleanTrackTitle(rawTitle, channel);
      const thumb = `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

      results.push({
        id: `yt-${v.videoId}`,
        title,
        artist,
        album: channel.replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Music',
        year: new Date().getFullYear(),
        durationSec,
        coverUrl: `/api/thumb?url=${encodeURIComponent(thumb)}`,
        source: 'youtube',
        youtubeVideoId: v.videoId,
        externalUrl: `https://music.youtube.com/watch?v=${v.videoId}`,
        isPreview: false,
      });

      if (results.length >= limit) return results;
    }
  }
  return results;
}

async function searchDeezerRaw(query: string, limit = 8): Promise<UnifiedTrackResult[]> {
  try {
    const res = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}`);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      data?: Array<{
        id: number;
        title: string;
        duration: number;
        preview?: string;
        link?: string;
        artist?: { name?: string };
        album?: { title?: string; cover_big?: string; cover_medium?: string };
      }>;
    };
    return (data.data ?? [])
      .filter((r) => Boolean(r.title && r.preview))
      .map((r) => {
        const rawCover = r.album?.cover_big || r.album?.cover_medium || '';
        return {
          id: `dz-${r.id}`,
          title: r.title,
          artist: r.artist?.name ?? 'Unknown Artist',
          album: r.album?.title ?? 'Single',
          year: new Date().getFullYear(),
          durationSec: 30,
          coverUrl: rawCover ? `/api/thumb?url=${encodeURIComponent(rawCover)}` : '',
          source: 'deezer' as const,
          audioUrl: r.preview,
          externalUrl: r.link,
          isPreview: true,
        };
      });
  } catch {
    return [];
  }
}

async function searchAppleRoRaw(query: string, limit = 6): Promise<UnifiedTrackResult[]> {
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=RO&media=music&entity=song&limit=${limit}`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
        releaseDate?: string;
        trackViewUrl?: string;
      }>;
    };
    return (data.results ?? [])
      .filter((r) => Boolean(r.trackName && r.artistName && r.previewUrl))
      .map((r) => {
        const rawCover = (r.artworkUrl100 ?? '').replace(/100x100bb/i, '600x600bb');
        return {
          id: `am-${r.trackId ?? Math.random().toString(36).slice(2, 8)}`,
          title: r.trackName!.trim(),
          artist: r.artistName!.trim(),
          album: (r.collectionName ?? 'Single').trim(),
          year: r.releaseDate ? new Date(r.releaseDate).getFullYear() || 2025 : 2025,
          durationSec: 30,
          coverUrl: rawCover ? `/api/thumb?url=${encodeURIComponent(rawCover)}` : '',
          source: 'apple' as const,
          audioUrl: r.previewUrl,
          externalUrl: r.trackViewUrl,
          isPreview: true,
        };
      });
  } catch {
    return [];
  }
}

function collectYouTubePlaylistRenderers(node: unknown, out: Array<Record<string, unknown>>) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectYouTubePlaylistRenderers(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.playlistVideoRenderer && typeof obj.playlistVideoRenderer === 'object') {
    out.push(obj.playlistVideoRenderer as Record<string, unknown>);
  }
  if (obj.playlistPanelVideoRenderer && typeof obj.playlistPanelVideoRenderer === 'object') {
    out.push(obj.playlistPanelVideoRenderer as Record<string, unknown>);
  }
  if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
    const l = obj.lockupViewModel as Record<string, unknown>;
    if (l.contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
      out.push(l);
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') collectYouTubePlaylistRenderers(val, out);
  }
}

async function importYouTubePlaylist(url: string): Promise<{ name: string; tracks: UnifiedTrackResult[] }> {
  const listMatch = /[?&]list=([a-zA-Z0-9_-]+)/.exec(url);
  if (!listMatch) throw new Error('Invalid YouTube playlist URL (missing list= parameter)');
  const listId = listMatch[1];

  const html = await (
    await fetch(`https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb',
      },
    })
  ).text();

  const data = parseYtInitialData(html) as {
    metadata?: { playlistMetadataRenderer?: { title?: string } };
  } | null;
  if (!data) throw new Error('Could not read YouTube playlist (make sure it is Public or Unlisted)');
  const name = data?.metadata?.playlistMetadataRenderer?.title || `YouTube Playlist`;
  const renderers: Array<Record<string, unknown>> = [];
  collectYouTubePlaylistRenderers(data, renderers);

  const seen = new Set<string>();
  const tracks: UnifiedTrackResult[] = [];
  for (const r of renderers) {
    let videoId = typeof r.videoId === 'string' ? r.videoId : '';
    const isLockup = !videoId && (typeof r.contentId === 'string' || Boolean(r.metadata));
    if (isLockup) {
      const cmd = (
        (
          (r.rendererContext as Record<string, unknown> | undefined)?.commandContext as
            | Record<string, unknown>
            | undefined
        )?.onTap as Record<string, unknown> | undefined
      )?.innertubeCommand as Record<string, unknown> | undefined;
      const watchVideoId = (cmd?.watchEndpoint as { videoId?: string } | undefined)?.videoId;
      const contentId = typeof r.contentId === 'string' ? r.contentId : '';
      const candidate = watchVideoId || contentId;
      if (/^[a-zA-Z0-9_-]{11}$/.test(candidate)) {
        videoId = candidate;
      }
    }
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);

    let rawTitle = '';
    let channel = '';
    let lenText = '';
    const lenSec = typeof r.lengthSeconds === 'string' ? parseInt(r.lengthSeconds, 10) : NaN;

    if (isLockup) {
      const lockupMeta = (r.metadata as Record<string, unknown> | undefined)?.lockupMetadataViewModel as
        | Record<string, unknown>
        | undefined;
      rawTitle = extractYtText(lockupMeta?.title) || 'Untitled Track';
      const rows = (
        (lockupMeta?.metadata as Record<string, unknown> | undefined)?.contentMetadataViewModel as
          | { metadataRows?: Array<{ metadataParts?: Array<{ text?: unknown }> }> }
          | undefined
      )?.metadataRows;
      channel = extractYtText(rows?.[0]?.metadataParts?.[0]?.text) || 'YouTube';
      const thumbModel = (r.contentImage as Record<string, unknown> | undefined)
        ?.thumbnailViewModel as { overlays?: unknown } | undefined;
      lenText = extractDurationFromOverlays(thumbModel?.overlays);
    } else {
      rawTitle = extractYtText(r.title) || 'Untitled Track';
      channel = extractYtText(r.shortBylineText) || extractYtText(r.longBylineText) || 'YouTube';
      lenText = extractYtText(r.lengthText) || extractDurationFromOverlays(r.thumbnailOverlays);
    }

    const durationSec = Number.isFinite(lenSec) && lenSec > 0 ? lenSec : parseDurationText(lenText);
    if (!isLikelyMusicVideo(rawTitle, channel, durationSec, { strict: true })) continue;
    const { artist, title } = cleanTrackTitle(rawTitle, channel);
    const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    tracks.push({
      id: `yt-${videoId}`,
      title,
      artist,
      album: name,
      year: new Date().getFullYear(),
      durationSec,
      coverUrl: `/api/thumb?url=${encodeURIComponent(thumb)}`,
      source: 'youtube',
      youtubeVideoId: videoId,
      externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
      isPreview: false,
    });
    if (tracks.length >= 60) break;
  }

  return { name, tracks };
}

async function importSpotifyPlaylist(url: string): Promise<{ name: string; tracks: UnifiedTrackResult[] }> {
  const m = /spotify\.com\/(?:embed\/)?playlist\/([a-zA-Z0-9]+)/.exec(url);
  if (!m) throw new Error('Invalid Spotify playlist URL');
  const playlistId = m[1];

  const html = await (
    await fetch(`https://open.spotify.com/embed/playlist/${playlistId}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    })
  ).text();

  const sm = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/);
  if (!sm) throw new Error('Could not read Spotify playlist (ensure it is Public)');
  const data = JSON.parse(sm[1]) as {
    props?: {
      pageProps?: {
        state?: {
          data?: {
            entity?: {
              name?: string;
              coverArt?: { sources?: Array<{ url?: string }> };
              trackList?: Array<{
                uri?: string;
                title?: string;
                subtitle?: string;
                duration?: number;
                audioPreview?: { url?: string };
              }>;
            };
          };
        };
      };
    };
  };

  const entity = data?.props?.pageProps?.state?.data?.entity;
  const name = entity?.name || 'Spotify Playlist';
  const fallbackCover = entity?.coverArt?.sources?.[0]?.url || '';
  const list = (entity?.trackList ?? []).slice(0, 50);

  // Resolve the first 8 tracks to full YouTube videos in parallel for instant full playback;
  // remaining tracks auto-resolve on demand when clicked!
  const tracks: UnifiedTrackResult[] = await Promise.all(
    list.map(async (item, idx) => {
      const title = (item.title ?? 'Untitled').trim();
      const artist = (item.subtitle ?? 'Unknown Artist').replace(/\u00a0/g, ' ').trim();
      const durationSec = item.duration ? Math.round(item.duration / 1000) : 180;
      const trackIdPart = item.uri?.split(':').pop() ?? `${playlistId}-${idx}`;

      if (idx < 8) {
        try {
          const ytMatch = (await searchYouTubeRaw(`${artist} ${title}`, 1))[0];
          if (ytMatch?.youtubeVideoId) {
            return {
              ...ytMatch,
              id: `sp-${trackIdPart}`,
              title,
              artist,
              album: name,
              source: 'spotify' as const,
              externalUrl: `https://open.spotify.com/track/${trackIdPart}`,
            };
          }
        } catch {
          // fallback below
        }
      }

      return {
        id: `sp-${trackIdPart}`,
        title,
        artist,
        album: name,
        year: new Date().getFullYear(),
        durationSec,
        coverUrl: fallbackCover ? `/api/thumb?url=${encodeURIComponent(fallbackCover)}` : '',
        source: 'spotify' as const,
        audioUrl: item.audioPreview?.url,
        externalUrl: `https://open.spotify.com/track/${trackIdPart}`,
        isPreview: Boolean(item.audioPreview?.url),
      };
    }),
  );

  return { name, tracks };
}

async function importDeezerPlaylist(url: string): Promise<{ name: string; tracks: UnifiedTrackResult[] }> {
  const m = /deezer\.com\/(?:[a-z]{2}\/)?playlist\/(\d+)/.exec(url);
  if (!m) throw new Error('Invalid Deezer playlist URL');
  const res = await fetch(`https://api.deezer.com/playlist/${m[1]}`);
  if (!res.ok) throw new Error('Could not read Deezer playlist');
  const data = (await res.json()) as {
    title?: string;
    tracks?: {
      data?: Array<{
        id: number;
        title: string;
        duration: number;
        preview?: string;
        link?: string;
        artist?: { name?: string };
        album?: { title?: string; cover_big?: string; cover_medium?: string };
      }>;
    };
  };
  const name = data.title || 'Deezer Playlist';
  const tracks: UnifiedTrackResult[] = (data.tracks?.data ?? []).slice(0, 60).map((r) => {
    const rawCover = r.album?.cover_big || r.album?.cover_medium || '';
    return {
      id: `dz-${r.id}`,
      title: r.title,
      artist: r.artist?.name ?? 'Unknown Artist',
      album: r.album?.title ?? name,
      year: new Date().getFullYear(),
      durationSec: r.duration || 180,
      coverUrl: rawCover ? `/api/thumb?url=${encodeURIComponent(rawCover)}` : '',
      source: 'deezer' as const,
      audioUrl: r.preview,
      externalUrl: r.link,
      isPreview: Boolean(r.preview),
    };
  });
  return { name, tracks };
}

function extractDurationFromOverlays(overlays: unknown): string {
  if (!Array.isArray(overlays)) return '';
  const isDuration = (txt: string) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(txt);
  const fromBadges = (badges: unknown): string => {
    if (!Array.isArray(badges)) return '';
    for (const b of badges) {
      if (!b || typeof b !== 'object') continue;
      const bo = b as Record<string, unknown>;
      const candidates = [
        (bo.thumbnailBadgeViewModel as { text?: unknown } | undefined)?.text,
        (bo.badgeViewModel as { text?: unknown } | undefined)?.text,
        bo.text,
      ];
      for (const c of candidates) {
        const txt = (typeof c === 'string' ? c : extractYtText(c)).trim();
        if (isDuration(txt)) return txt;
      }
    }
    return '';
  };

  for (const ov of overlays) {
    if (!ov || typeof ov !== 'object') continue;
    const o = ov as Record<string, unknown>;
    const timeStatus = o.thumbnailOverlayTimeStatusRenderer as { text?: unknown } | undefined;
    if (timeStatus?.text) {
      const txt = extractYtText(timeStatus.text).trim();
      if (isDuration(txt)) return txt;
    }
    const badgeModel = o.thumbnailOverlayBadgeViewModel as
      | { thumbnailBadges?: unknown; badges?: unknown }
      | undefined;
    const fromBadgeModel = fromBadges(badgeModel?.thumbnailBadges) || fromBadges(badgeModel?.badges);
    if (fromBadgeModel) return fromBadgeModel;

    const bottomModel = o.thumbnailBottomOverlayViewModel as
      | { badges?: unknown; thumbnailBadges?: unknown }
      | undefined;
    const fromBottom = fromBadges(bottomModel?.badges) || fromBadges(bottomModel?.thumbnailBadges);
    if (fromBottom) return fromBottom;

    const overlayModel = o.thumbnailOverlayViewModel as
      | { badges?: unknown; thumbnailBadges?: unknown; text?: unknown }
      | undefined;
    if (overlayModel) {
      const fromOv = fromBadges(overlayModel.badges) || fromBadges(overlayModel.thumbnailBadges);
      if (fromOv) return fromOv;
      const txt = extractYtText(overlayModel.text).trim();
      if (isDuration(txt)) return txt;
    }

    const directBadge = o.badgeViewModel as { text?: unknown } | undefined;
    if (directBadge?.text) {
      const txt = (
        typeof directBadge.text === 'string' ? directBadge.text : extractYtText(directBadge.text)
      ).trim();
      if (isDuration(txt)) return txt;
    }
  }
  return '';
}

function collectRelatedWatchTracks(node: unknown, out: UnifiedTrackResult[], seenIds: Set<string>) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectRelatedWatchTracks(item, out, seenIds);
    return;
  }

  const obj = node as Record<string, unknown>;

  const pushCandidate = (
    videoId: string,
    rawTitle: string,
    channel: string,
    durationText: string,
  ) => {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seenIds.has(videoId)) return;
    if (!rawTitle || !durationText) return;
    const durationSec = parseDurationText(durationText);
    if (!isLikelyMusicVideo(rawTitle, channel || '', durationSec, { strict: true })) return;

    seenIds.add(videoId);
    const { artist, title } = cleanTrackTitle(rawTitle, channel || 'YouTube');
    const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    out.push({
      id: `yt-${videoId}`,
      title,
      artist,
      album: (channel || 'YouTube Music').replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Music',
      year: new Date().getFullYear(),
      durationSec,
      coverUrl: `/api/thumb?url=${encodeURIComponent(thumb)}`,
      source: 'youtube',
      youtubeVideoId: videoId,
      externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
      isPreview: false,
    });
  };

  if (obj.compactVideoRenderer && typeof obj.compactVideoRenderer === 'object') {
    const r = obj.compactVideoRenderer as Record<string, unknown>;
    const videoId = typeof r.videoId === 'string' ? r.videoId : '';
    const rawTitle = extractYtText(r.title);
    const channel = extractYtText(r.longBylineText) || extractYtText(r.shortBylineText);
    const durText = extractYtText(r.lengthText) || extractDurationFromOverlays(r.thumbnailOverlays);
    pushCandidate(videoId, rawTitle, channel, durText);
  }

  if (obj.playlistPanelVideoRenderer && typeof obj.playlistPanelVideoRenderer === 'object') {
    const r = obj.playlistPanelVideoRenderer as Record<string, unknown>;
    const videoId = typeof r.videoId === 'string' ? r.videoId : '';
    const rawTitle = extractYtText(r.title);
    const channel = extractYtText(r.shortBylineText) || extractYtText(r.longBylineText);
    const durText = extractYtText(r.lengthText) || extractDurationFromOverlays(r.thumbnailOverlays);
    pushCandidate(videoId, rawTitle, channel, durText);
  }

  if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
    const r = obj.lockupViewModel as Record<string, unknown>;
    const contentType = typeof r.contentType === 'string' ? r.contentType : '';
    if (contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
      const cmd = (
        (
          (r.rendererContext as Record<string, unknown> | undefined)?.commandContext as
            | Record<string, unknown>
            | undefined
        )?.onTap as Record<string, unknown> | undefined
      )?.innertubeCommand as Record<string, unknown> | undefined;
      const watchVideoId = (cmd?.watchEndpoint as { videoId?: string } | undefined)?.videoId;
      const contentId = typeof r.contentId === 'string' ? r.contentId : '';
      const videoId = watchVideoId || contentId;

      const meta = (r.metadata as Record<string, unknown> | undefined)?.lockupMetadataViewModel as
        | Record<string, unknown>
        | undefined;
      const rawTitle = extractYtText(meta?.title);
      const rows = (
        (meta?.metadata as Record<string, unknown> | undefined)?.contentMetadataViewModel as
          | { metadataRows?: Array<{ metadataParts?: Array<{ text?: unknown }> }> }
          | undefined
      )?.metadataRows;
      const channel = extractYtText(rows?.[0]?.metadataParts?.[0]?.text);
      const thumbModel = (r.contentImage as Record<string, unknown> | undefined)
        ?.thumbnailViewModel as { overlays?: unknown } | undefined;
      const durText = extractDurationFromOverlays(thumbModel?.overlays);
      pushCandidate(videoId, rawTitle, channel, durText);
    }
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') collectRelatedWatchTracks(val, out, seenIds);
  }
}

async function fetchYouTubeWatchRelated(videoId: string, limit = 16): Promise<UnifiedTrackResult[]> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return [];
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const data = parseYtInitialData(html);
    if (!data) return [];
    const out: UnifiedTrackResult[] = [];
    const seen = new Set<string>([videoId]);
    collectRelatedWatchTracks(data, out, seen);
    return out.slice(0, limit);
  } catch {
    return [];
  }
}

async function fetchDeezerRelatedArtistNames(artist: string, limit = 2): Promise<string[]> {
  const clean = artist.trim();
  if (!clean) return [];
  try {
    const searchRes = await fetch(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(clean)}&limit=1`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (!searchRes.ok) return [];
    const searchData = (await searchRes.json()) as { data?: Array<{ id?: number }> };
    const artistId = searchData.data?.[0]?.id;
    if (!artistId) return [];

    const relRes = await fetch(
      `https://api.deezer.com/artist/${artistId}/related?limit=${Math.max(4, limit * 2)}`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (!relRes.ok) return [];
    const relData = (await relRes.json()) as { data?: Array<{ name?: string }> };
    const names = (relData.data ?? [])
      .map((a) => a.name?.trim() ?? '')
      .filter((n) => n && n.toLowerCase() !== clean.toLowerCase());
    // Lightly shuffle top related artists so consecutive radio batches explore different neighbors
    return names.sort(() => Math.random() - 0.5).slice(0, limit);
  } catch {
    return [];
  }
}

async function getSmartNextTracks(params: {
  videoId: string;
  artist: string;
  title: string;
  seedArtists: string[];
  excludeIds: string[];
  limit: number;
}): Promise<UnifiedTrackResult[]> {
  const { videoId, artist, title, seedArtists, excludeIds, limit } = params;
  const genericArtists = new Set(['youtube', 'unknown artist', 'cadence', 'local file', '']);
  const cleanArtist = genericArtists.has(artist.toLowerCase()) ? '' : artist;
  const cleanSeeds = seedArtists.filter((a) => !genericArtists.has(a.toLowerCase()));

  const excludeSet = new Set<string>();
  const addExcluded = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    excludeSet.add(trimmed);
    if (trimmed.startsWith('yt-')) {
      excludeSet.add(trimmed.slice(3));
    } else {
      excludeSet.add(`yt-${trimmed}`);
    }
  };
  for (const id of excludeIds) addExcluded(id);
  if (videoId) addExcluded(videoId);

  // Pull real related artists via Deezer's acoustic/genre graph (Deezer Flow / Apple Music style)
  // instead of noisy "X similar artists" YouTube searches.
  const anchorArtist = cleanArtist || cleanSeeds[0] || '';
  const [relatedTracks, relatedArtists] = await Promise.all([
    videoId ? fetchYouTubeWatchRelated(videoId, 16) : Promise.resolve([]),
    anchorArtist ? fetchDeezerRelatedArtistNames(anchorArtist, 2) : Promise.resolve([]),
  ]);

  const queries: string[] = [];
  for (const rel of relatedArtists) {
    queries.push(`${rel} official audio`);
  }
  if (queries.length < 2 && cleanSeeds.length > 1) {
    const secondSeed = cleanSeeds.find((s) => s.toLowerCase() !== anchorArtist.toLowerCase());
    if (secondSeed) queries.push(`${secondSeed} official audio`);
  }
  if (queries.length === 0) {
    queries.push(anchorArtist ? `${anchorArtist} official audio` : title ? `${title} official audio` : 'official audio song');
  }

  const searchBatches = await Promise.all(
    queries.slice(0, 2).map((q) => searchYouTubeRaw(q, 8).catch(() => [])),
  );

  const tasteTracks = searchBatches
    .flat()
    .filter(
      (t) =>
        t.youtubeVideoId &&
        isLikelyMusicVideo(`${t.artist} - ${t.title}`, t.album, t.durationSec, { strict: true }),
    );

  // Interleave YouTube Watch-Next session tracks (2) with related-artist DNA tracks (1)
  const interleaved: UnifiedTrackResult[] = [];
  let ri = 0;
  let ti = 0;
  while (ri < relatedTracks.length || ti < tasteTracks.length) {
    if (ri < relatedTracks.length) interleaved.push(relatedTracks[ri++]);
    if (ri < relatedTracks.length) interleaved.push(relatedTracks[ri++]);
    if (ti < tasteTracks.length) interleaved.push(tasteTracks[ti++]);
  }

  const seenVideoIds = new Set<string>();
  const seenKeys = new Set<string>();
  if (cleanArtist && title) {
    seenKeys.add(normalizeTrackKey(cleanArtist, title));
  }

  const deduped: UnifiedTrackResult[] = [];
  for (const track of interleaved) {
    const vid = track.youtubeVideoId ?? '';
    if (excludeSet.has(track.id) || (vid && excludeSet.has(vid))) continue;
    if (vid && seenVideoIds.has(vid)) continue;
    const key = normalizeTrackKey(track.artist, track.title);
    if (seenKeys.has(key)) continue;
    if (vid) seenVideoIds.add(vid);
    seenKeys.add(key);
    deduped.push(track);
  }

  // Enforce artist diversity: max 1 track per artist per batch, and avoid starting with the exact same artist
  const currentArtistLower = cleanArtist.toLowerCase();
  const picked: UnifiedTrackResult[] = [];
  const overflow: UnifiedTrackResult[] = [];
  const usedArtists = new Set<string>();

  for (const track of deduped) {
    const aKey = track.artist.trim().toLowerCase();
    const isSameAsCurrent = Boolean(currentArtistLower && aKey === currentArtistLower);
    if ((picked.length === 0 && isSameAsCurrent) || (aKey && usedArtists.has(aKey))) {
      overflow.push(track);
      continue;
    }
    if (aKey) usedArtists.add(aKey);
    picked.push(track);
    if (picked.length >= limit) break;
  }

  for (const track of overflow) {
    if (picked.length >= limit) break;
    picked.push(track);
  }

  return picked.slice(0, limit);
}

function collectYouTubeChannelPlaylists(
  node: unknown,
  out: Array<{ playlistId: string; title: string }>,
  seen: Set<string>,
) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectYouTubeChannelPlaylists(item, out, seen);
    return;
  }
  const obj = node as Record<string, unknown>;

  const pushPl = (playlistId: string, title: string) => {
    const cleanId = playlistId.trim();
    if (!cleanId || seen.has(cleanId) || cleanId.length < 10) return;
    seen.add(cleanId);
    out.push({ playlistId: cleanId, title: title.trim() || 'YouTube Playlist' });
  };

  if (obj.gridPlaylistRenderer && typeof obj.gridPlaylistRenderer === 'object') {
    const r = obj.gridPlaylistRenderer as Record<string, unknown>;
    if (typeof r.playlistId === 'string') {
      pushPl(r.playlistId, extractYtText(r.title));
    }
  }

  if (obj.playlistRenderer && typeof obj.playlistRenderer === 'object') {
    const r = obj.playlistRenderer as Record<string, unknown>;
    if (typeof r.playlistId === 'string') {
      pushPl(r.playlistId, extractYtText(r.title));
    }
  }

  if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
    const r = obj.lockupViewModel as Record<string, unknown>;
    const contentId = typeof r.contentId === 'string' ? r.contentId : '';
    const contentType = typeof r.contentType === 'string' ? r.contentType : '';
    const isPlaylist =
      contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' ||
      /^(?:PL|OLAK|FL|LL|UU)[a-zA-Z0-9_-]{8,}$/.test(contentId);
    if (isPlaylist && contentId) {
      const meta = (r.metadata as Record<string, unknown> | undefined)?.lockupMetadataViewModel as
        | Record<string, unknown>
        | undefined;
      pushPl(contentId, extractYtText(meta?.title));
    }
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') collectYouTubeChannelPlaylists(val, out, seen);
  }
}

async function fetchYouTubeAccountPlaylists(handle: string, limit = 12): Promise<SyncedAccountPayload> {
  const trimmed = handle.trim();
  if (!trimmed) throw new Error('Enter a YouTube @handle or channel URL');

  let playlistsUrl = '';
  let normalizedHandle = trimmed;

  const channelMatch = /youtube\.com\/channel\/(UC[a-zA-Z0-9_-]+)/i.exec(trimmed);
  const handleUrlMatch = /youtube\.com\/@([a-zA-Z0-9._-]+)/i.exec(trimmed);
  const customUrlMatch = /youtube\.com\/((?:c|user)\/[^/?#]+)/i.exec(trimmed);

  if (channelMatch) {
    normalizedHandle = channelMatch[1];
    playlistsUrl = `https://www.youtube.com/channel/${encodeURIComponent(channelMatch[1])}/playlists`;
  } else if (handleUrlMatch) {
    normalizedHandle = `@${handleUrlMatch[1]}`;
    playlistsUrl = `https://www.youtube.com/@${encodeURIComponent(handleUrlMatch[1])}/playlists`;
  } else if (customUrlMatch) {
    normalizedHandle = customUrlMatch[1];
    playlistsUrl = `https://www.youtube.com/${customUrlMatch[1]}/playlists`;
  } else if (/^UC[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    normalizedHandle = trimmed;
    playlistsUrl = `https://www.youtube.com/channel/${encodeURIComponent(trimmed)}/playlists`;
  } else {
    const bare = trimmed.replace(/^@+/, '').replace(/[/?#].*$/, '').trim();
    if (!bare) throw new Error('Invalid YouTube handle');
    normalizedHandle = `@${bare}`;
    playlistsUrl = `https://www.youtube.com/@${encodeURIComponent(bare)}/playlists`;
  }

  const res = await fetch(playlistsUrl, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb',
    },
  });
  if (!res.ok) {
    throw new Error('YouTube channel not found. Check your @handle or channel URL.');
  }

  const html = await res.text();
  const data = parseYtInitialData(html);
  if (!data) {
    throw new Error('Could not read YouTube channel playlists.');
  }

  const chanMeta = (data.metadata as Record<string, unknown> | undefined)?.channelMetadataRenderer as
    | { title?: string; avatar?: { thumbnails?: Array<{ url?: string }> } }
    | undefined;
  const header = data.header as Record<string, unknown> | undefined;
  const pageHeaderTitle = (header?.pageHeaderRenderer as { pageTitle?: string } | undefined)?.pageTitle;
  const displayName = chanMeta?.title || pageHeaderTitle || normalizedHandle;
  const rawAvatar = chanMeta?.avatar?.thumbnails?.[0]?.url || '';
  const avatarUrl = rawAvatar ? proxyThumbUrl(rawAvatar) : undefined;

  const found: Array<{ playlistId: string; title: string }> = [];
  collectYouTubeChannelPlaylists(data, found, new Set<string>());

  const selected = found.slice(0, Math.min(6, limit));
  const settled = await Promise.allSettled(
    selected.map(async (pl) => {
      const sourceUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(pl.playlistId)}`;
      const imported = await importYouTubePlaylist(sourceUrl);
      const tracks = imported.tracks.slice(0, 35);
      return {
        id: pl.playlistId,
        name: imported.name || pl.title,
        source: 'youtube' as const,
        sourceUrl,
        coverUrl: tracks[0]?.coverUrl,
        tracks,
      };
    }),
  );

  const playlists: SyncedPlaylistResult[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled' && item.value.tracks.length > 0) {
      playlists.push(item.value);
    }
  }

  return {
    account: {
      platform: 'youtube',
      handle: normalizedHandle,
      displayName,
      avatarUrl,
      authenticated: false,
    },
    playlists,
  };
}

interface SpotifyApiTrack {
  id?: string;
  name?: string;
  duration_ms?: number;
  preview_url?: string | null;
  external_urls?: { spotify?: string };
  artists?: Array<{ name?: string }>;
  album?: { name?: string; release_date?: string; images?: Array<{ url?: string }> };
}

function mapSpotifyApiTrack(track: SpotifyApiTrack | null | undefined, fallbackAlbum: string): UnifiedTrackResult | null {
  if (!track?.id || !track.name) return null;
  const artist =
    (track.artists ?? [])
      .map((a) => a.name?.trim())
      .filter(Boolean)
      .join(', ') || 'Unknown Artist';
  const rawCover = track.album?.images?.[0]?.url || '';
  const parsedYear = parseInt((track.album?.release_date ?? '').slice(0, 4), 10);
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

async function fetchSpotifyAccountPlaylists(
  handle: string,
  bearerToken: string,
  limit = 12,
): Promise<SyncedAccountPayload> {
  if (bearerToken) {
    const authHeaders = { Authorization: `Bearer ${bearerToken}` };
    const meRes = await fetch('https://api.spotify.com/v1/me', { headers: authHeaders });
    if (meRes.status === 401 || meRes.status === 403) {
      const err = new Error('Spotify access token expired or unauthorized. Please reconnect Spotify.');
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }
    if (!meRes.ok) {
      throw new Error(`Spotify profile request failed (${meRes.status})`);
    }
    const me = (await meRes.json()) as {
      id?: string;
      display_name?: string;
      images?: Array<{ url?: string }>;
    };

    const [plRes, likedRes] = await Promise.all([
      fetch(`https://api.spotify.com/v1/me/playlists?limit=${Math.min(20, Math.max(limit, 8))}`, {
        headers: authHeaders,
      }),
      fetch('https://api.spotify.com/v1/me/tracks?limit=40', { headers: authHeaders }).catch(() => null),
    ]);

    const playlists: SyncedPlaylistResult[] = [];

    if (likedRes && likedRes.ok) {
      const likedData = (await likedRes.json()) as {
        items?: Array<{ track?: SpotifyApiTrack | null }>;
      };
      const likedTracks = (likedData.items ?? [])
        .map((item) => mapSpotifyApiTrack(item.track, 'Liked Songs'))
        .filter((t): t is UnifiedTrackResult => Boolean(t));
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
      const plData = (await plRes.json()) as {
        items?: Array<{
          id?: string;
          name?: string;
          external_urls?: { spotify?: string };
          images?: Array<{ url?: string }>;
        }>;
      };
      const items = (plData.items ?? []).filter((p) => Boolean(p?.id)).slice(0, Math.min(8, limit));
      const settled = await Promise.allSettled(
        items.map(async (pl) => {
          const tracksRes = await fetch(
            `https://api.spotify.com/v1/playlists/${encodeURIComponent(pl.id!)}/tracks?limit=40`,
            { headers: authHeaders },
          );
          if (!tracksRes.ok) return null;
          const tData = (await tracksRes.json()) as {
            items?: Array<{ track?: SpotifyApiTrack | null }>;
          };
          const plName = pl.name?.trim() || 'Spotify Playlist';
          const tracks = (tData.items ?? [])
            .map((item) => mapSpotifyApiTrack(item.track, plName))
            .filter((t): t is UnifiedTrackResult => Boolean(t));
          if (tracks.length === 0) return null;
          return {
            id: pl.id!,
            name: plName,
            source: 'spotify' as const,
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

    return {
      account: {
        platform: 'spotify',
        handle: me.id || handle || 'spotify-user',
        displayName: me.display_name || me.id || 'Spotify User',
        avatarUrl: me.images?.[0]?.url ? proxyThumbUrl(me.images[0].url) : undefined,
        authenticated: true,
      },
      playlists,
    };
  }

  const trimmed = handle.trim();
  const userMatch = /spotify\.com\/user\/([^/?#]+)/i.exec(trimmed);
  const userId = decodeURIComponent(
    (userMatch ? userMatch[1] : trimmed.replace(/^@+/, '').replace(/[/?#].*$/, '')).trim(),
  );
  if (!userId) {
    throw new Error('Enter your Spotify username/profile URL or connect via Spotify OAuth.');
  }

  const profileRes = await fetch(`https://open.spotify.com/user/${encodeURIComponent(userId)}`, {
    headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
  });

  if (!profileRes.ok) {
    throw new Error(
      'Spotify blocked access to this profile. Connect via Spotify OAuth (Client ID) to sync all playlists & Liked Songs, or paste a public Spotify playlist URL.',
    );
  }

  const html = await profileRes.text();
  const titleMatch = /<meta property="og:title" content="([^"]+)"/i.exec(html);
  const avatarMatch = /<meta property="og:image" content="([^"]+)"/i.exec(html);
  const displayName = titleMatch?.[1]?.trim() || userId;
  const avatarUrl = avatarMatch?.[1] ? proxyThumbUrl(avatarMatch[1]) : undefined;

  const playlistIds = new Set<string>();
  const re = /(?:open\.spotify\.com\/playlist\/|spotify:playlist:|\/playlist\/)([a-zA-Z0-9]{22})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    playlistIds.add(m[1]);
    if (playlistIds.size >= Math.min(6, limit)) break;
  }

  if (playlistIds.size === 0) {
    throw new Error(
      'No public playlists were exposed on this Spotify profile (Spotify restricts profile scraping). Connect via Spotify OAuth for automatic sync, or paste a public playlist URL.',
    );
  }

  const settled = await Promise.allSettled(
    Array.from(playlistIds).map(async (plId) => {
      const sourceUrl = `https://open.spotify.com/playlist/${plId}`;
      const imported = await importSpotifyPlaylist(sourceUrl);
      return {
        id: plId,
        name: imported.name,
        source: 'spotify' as const,
        sourceUrl,
        coverUrl: imported.tracks[0]?.coverUrl,
        tracks: imported.tracks,
      };
    }),
  );

  const playlists: SyncedPlaylistResult[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled' && item.value.tracks.length > 0) {
      playlists.push(item.value);
    }
  }

  if (playlists.length === 0) {
    throw new Error(
      'Could not import playlists from this Spotify profile. Connect via Spotify OAuth or paste a public playlist URL.',
    );
  }

  return {
    account: {
      platform: 'spotify',
      handle: userId,
      displayName,
      avatarUrl,
      authenticated: false,
    },
    playlists,
  };
}

interface DeezerApiTrack {
  id: number;
  title: string;
  duration: number;
  preview?: string;
  link?: string;
  artist?: { name?: string };
  album?: { title?: string; cover_big?: string; cover_medium?: string };
}

function mapDeezerApiTrack(r: DeezerApiTrack, fallbackAlbum: string): UnifiedTrackResult {
  const rawCover = r.album?.cover_big || r.album?.cover_medium || '';
  return {
    id: `dz-${r.id}`,
    title: r.title,
    artist: r.artist?.name ?? 'Unknown Artist',
    album: r.album?.title ?? fallbackAlbum,
    year: new Date().getFullYear(),
    durationSec: r.duration || 180,
    coverUrl: proxyThumbUrl(rawCover),
    source: 'deezer',
    audioUrl: r.preview,
    externalUrl: r.link,
    isPreview: Boolean(r.preview),
  };
}

async function fetchDeezerAccountPlaylists(handle: string, limit = 12): Promise<SyncedAccountPayload> {
  const trimmed = handle.trim();
  if (!trimmed) throw new Error('Enter a Deezer numeric ID, profile URL, or username');

  let userId = '';
  const profileMatch = /deezer\.com\/(?:[a-z]{2}\/)?profile\/(\d+)/i.exec(trimmed);
  if (profileMatch) {
    userId = profileMatch[1];
  } else if (/^\d+$/.test(trimmed)) {
    userId = trimmed;
  } else {
    const searchRes = await fetch(
      `https://api.deezer.com/search/user?q=${encodeURIComponent(trimmed)}&limit=1`,
    );
    if (!searchRes.ok) throw new Error('Could not look up Deezer user');
    const searchData = (await searchRes.json()) as { data?: Array<{ id?: number }> };
    if (!searchData.data?.[0]?.id) {
      throw new Error('Deezer user not found. Try your numeric ID from deezer.com/profile/<id>.');
    }
    userId = String(searchData.data[0].id);
  }

  const [userRes, plRes] = await Promise.all([
    fetch(`https://api.deezer.com/user/${encodeURIComponent(userId)}`),
    fetch(`https://api.deezer.com/user/${encodeURIComponent(userId)}/playlists?limit=${Math.min(12, limit)}`),
  ]);

  if (!userRes.ok) throw new Error('Could not load Deezer user profile');
  const userData = (await userRes.json()) as {
    id?: number;
    name?: string;
    picture_medium?: string;
    picture_big?: string;
    picture?: string;
    error?: { message?: string };
  };
  if (userData.error) {
    throw new Error(userData.error.message || 'Deezer user profile unavailable');
  }

  const plData = plRes.ok
    ? ((await plRes.json()) as {
        data?: Array<{
          id: number;
          title?: string;
          link?: string;
          picture_medium?: string;
          is_loved_track?: boolean;
        }>;
      })
    : { data: [] };

  const plItems = (plData.data ?? []).slice(0, Math.min(8, limit));
  const hasLovedPlaylist = plItems.some((p) => Boolean(p.is_loved_track));

  const settled = await Promise.allSettled(
    plItems.map(async (pl) => {
      const r = await fetch(`https://api.deezer.com/playlist/${pl.id}`);
      if (!r.ok) return null;
      const d = (await r.json()) as {
        title?: string;
        link?: string;
        picture_medium?: string;
        tracks?: { data?: DeezerApiTrack[] };
      };
      const plName = d.title || pl.title || 'Deezer Playlist';
      const tracks = (d.tracks?.data ?? []).slice(0, 40).map((t) => mapDeezerApiTrack(t, plName));
      if (tracks.length === 0) return null;
      return {
        id: String(pl.id),
        name: plName,
        source: 'deezer' as const,
        sourceUrl: d.link || pl.link || `https://www.deezer.com/playlist/${pl.id}`,
        coverUrl: proxyThumbUrl(d.picture_medium || pl.picture_medium || '') || tracks[0]?.coverUrl,
        tracks,
      };
    }),
  );

  const playlists: SyncedPlaylistResult[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) {
      playlists.push(s.value);
    }
  }

  if (!hasLovedPlaylist) {
    try {
      const lovedRes = await fetch(`https://api.deezer.com/user/${encodeURIComponent(userId)}/tracks?limit=40`);
      if (lovedRes.ok) {
        const lovedData = (await lovedRes.json()) as { data?: DeezerApiTrack[] };
        const lovedTracks = (lovedData.data ?? []).map((t) => mapDeezerApiTrack(t, 'Loved Tracks'));
        if (lovedTracks.length > 0) {
          playlists.unshift({
            id: 'loved-tracks',
            name: 'Loved Tracks',
            source: 'deezer',
            sourceUrl: `https://www.deezer.com/profile/${userId}/loved`,
            coverUrl: lovedTracks[0]?.coverUrl,
            tracks: lovedTracks,
          });
        }
      }
    } catch {
      // Loved tracks may be private; ignore
    }
  }

  const rawAvatar = userData.picture_medium || userData.picture_big || userData.picture || '';
  return {
    account: {
      platform: 'deezer',
      handle: String(userData.id ?? userId),
      displayName: userData.name || handle,
      avatarUrl: rawAvatar ? proxyThumbUrl(rawAvatar) : undefined,
      authenticated: false,
    },
    playlists,
  };
}

async function fetchYouTubeStoryboard(videoId: string) {
  const fallbackUrls = ['1.jpg', '2.jpg', '3.jpg', 'hqdefault.jpg'].map(
    (f) => `/api/thumb?url=${encodeURIComponent(`https://i.ytimg.com/vi/${videoId}/${f}`)}`,
  );
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) {
      return { sheetUrl: null, frameWidth: 48, frameHeight: 27, frameCount: 0, cols: 0, rows: 0, intervalSec: 0, durationSec: 180, fallbackUrls };
    }
    const html = await res.text();
    const lenMatch = html.match(/"lengthSeconds":"(\d+)"/);
    const durationSec = lenMatch ? parseInt(lenMatch[1], 10) || 180 : 180;
    const specMatch = html.match(/"playerStoryboardSpecRenderer":\{"spec":"([^"]+)"/);
    if (!specMatch) {
      return { sheetUrl: null, frameWidth: 48, frameHeight: 27, frameCount: 0, cols: 0, rows: 0, intervalSec: 0, durationSec, fallbackUrls };
    }

    const spec = specMatch[1].replace(/\\u0026/g, '&');
    const parts = spec.split('|');
    const base = parts[0];
    // Prefer Level 0 (single 10x10 mosaic covering the entire video in ~22KB) or Level 1 M0
    for (const levelIdx of [0, 1]) {
      const levelStr = parts[levelIdx + 1];
      if (!levelStr) continue;
      const fields = levelStr.split('#');
      if (fields.length < 8) continue;
      const [wStr, hStr, countStr, colsStr, rowsStr, intervalMsStr, nameTpl, sigh] = fields;
      const frameWidth = parseInt(wStr, 10) || 48;
      const frameHeight = parseInt(hStr, 10) || 27;
      const frameCount = parseInt(countStr, 10) || 0;
      const cols = parseInt(colsStr, 10) || 10;
      const rows = parseInt(rowsStr, 10) || 10;
      const intervalSec = (parseInt(intervalMsStr, 10) || 0) / 1000;
      if (frameCount <= 0 || !sigh) continue;

      const sheetName = nameTpl.replace('$M', '0');
      const sep = base.includes('?') ? '&' : '?';
      const rawSheetUrl =
        base.replace('$L', String(levelIdx)).replace('$N', sheetName) +
        `${sep}sigh=${encodeURIComponent(sigh)}`;

      return {
        sheetUrl: `/api/thumb?url=${encodeURIComponent(rawSheetUrl)}`,
        frameWidth,
        frameHeight,
        frameCount,
        cols,
        rows,
        intervalSec,
        durationSec,
        fallbackUrls,
      };
    }

    return { sheetUrl: null, frameWidth: 48, frameHeight: 27, frameCount: 0, cols: 0, rows: 0, intervalSec: 0, durationSec, fallbackUrls };
  } catch {
    return { sheetUrl: null, frameWidth: 48, frameHeight: 27, frameCount: 0, cols: 0, rows: 0, intervalSec: 0, durationSec: 180, fallbackUrls };
  }
}

function sendJson(
  res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (body?: string) => void },
  statusCode: number,
  payload: unknown,
) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function isLoopbackRequest(req: IncomingMessage): boolean {
  const addr = req.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

interface RemoteHub {
  latestHostState: Record<string, unknown> | null;
  hostClients: Set<ServerResponse>;
  remoteClients: Set<ServerResponse>;
}

function createRemoteHub(): RemoteHub {
  return {
    latestHostState: null,
    hostClients: new Set<ServerResponse>(),
    remoteClients: new Set<ServerResponse>(),
  };
}

function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = Number(m[3]);
  const d = Number(m[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return false;
  if (a === 192 && b === 168) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isAllowedCorsOrigin(origin: string): boolean {
  if (!origin) return false;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  const { protocol, hostname } = u;
  if (hostname === 'localhost') {
    return protocol === 'http:' || protocol === 'https:' || protocol === 'capacitor:';
  }
  if (hostname === '127.0.0.1') {
    return protocol === 'http:' || protocol === 'https:';
  }
  if (isPrivateIpv4(hostname)) {
    return protocol === 'http:' || protocol === 'https:';
  }
  return false;
}

function applyLanCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (origin && isAllowedCorsOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Vary', 'Origin');
  }
}

function ipv4Priority(ip: string): number {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  const m = /^172\.(\d+)\./.exec(ip);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return 2;
  }
  return 3;
}

function getLanIpv4Addresses(): string[] {
  const ifaces = os.networkInterfaces();
  const found = new Set<string>();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      if (entry.family !== 'IPv4' && (entry.family as unknown) !== 4) continue;
      if (!entry.address || entry.address.startsWith('169.254.')) continue;
      found.add(entry.address);
    }
  }
  return Array.from(found).sort((a, b) => {
    const diff = ipv4Priority(a) - ipv4Priority(b);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
}

function readJsonBody(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<unknown> {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    const err = new Error('Content-Type must be application/json') as Error & { statusCode?: number };
    err.statusCode = 415;
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let done = false;

    const fail = (statusCode: number, message: string) => {
      if (done) return;
      done = true;
      const err = new Error(message) as Error & { statusCode?: number };
      err.statusCode = statusCode;
      reject(err);
    };

    req.on('data', (chunk: Buffer | string) => {
      if (done) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        fail(413, 'Payload too large');
        req.resume();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (done) return;
      done = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        const err = new Error('Empty JSON body') as Error & { statusCode?: number };
        err.statusCode = 400;
        reject(err);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON body') as Error & { statusCode?: number };
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', () => {
      fail(400, 'Request stream error');
    });
  });
}

function writeSse(res: ServerResponse, event: string, data: unknown): boolean {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function broadcastSse(clients: Set<ServerResponse>, event: string, data: unknown): number {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  let delivered = 0;
  for (const client of clients) {
    if (client.writableEnded || client.destroyed) {
      clients.delete(client);
      continue;
    }
    try {
      client.write(payload);
      delivered += 1;
    } catch {
      client.destroy?.();
      clients.delete(client);
    }
  }
  return delivered;
}

function deliverToActiveHost(clients: Set<ServerResponse>, event: string, data: unknown): number {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const live: ServerResponse[] = [];
  for (const client of clients) {
    if (client.writableEnded || client.destroyed) {
      clients.delete(client);
      continue;
    }
    live.push(client);
  }
  for (let i = live.length - 1; i >= 0; i--) {
    const target = live[i];
    try {
      target.write(payload);
      return 1;
    } catch {
      target.destroy?.();
      clients.delete(target);
    }
  }
  return 0;
}

function broadcastMeta(hub: RemoteHub): void {
  const meta = {
    connectedRemotes: hub.remoteClients.size,
    hostConnected: hub.hostClients.size > 0,
  };
  broadcastSse(hub.hostClients, 'meta', meta);
  broadcastSse(hub.remoteClients, 'meta', meta);
}

export function catalogPlugin(): Plugin {
  return {
    name: 'cadence-catalog-middleware',
    configureServer(server) {
      const hub = createRemoteHub();
      const stateDir = resolveStateDir();

      server.middlewares.use(async (req, res, next) => {
        const reqUrl = req.url ?? '';
        if (!reqUrl.startsWith('/api/')) {
          next();
          return;
        }

        try {
          applyLanCors(req, res);

          if (req.method === 'OPTIONS') {
            res.statusCode = 204;
            res.end();
            return;
          }

          const addr = server.httpServer?.address();
          const activePort =
            typeof addr === 'object' && addr && 'port' in addr
              ? addr.port
              : (server.config.server.port ?? 5173);
          const parsed = new URL(reqUrl, `http://localhost:${activePort}`);

          // 0a. LAN discovery & host status
          if (parsed.pathname === '/api/lan/info') {
            if (req.method !== 'GET') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const ips = getLanIpv4Addresses();
            sendJson(res, 200, {
              app: 'cadence',
              version: '1.2.1',
              hostname: os.hostname(),
              port: activePort,
              ips,
              urls: ips.map((ip) => `http://${ip}:${activePort}`),
              connectedRemotes: hub.remoteClients.size,
              hostConnected: hub.hostClients.size > 0,
            });
            return;
          }

          // 0b. Remote playback state sync (GET snapshot / POST host state broadcast)
          if (parsed.pathname === '/api/remote/state') {
            if (req.method === 'GET') {
              sendJson(res, 200, {
                state: hub.latestHostState,
                hostConnected: hub.hostClients.size > 0,
                connectedRemotes: hub.remoteClients.size,
              });
              return;
            }
            if (req.method === 'POST') {
              try {
                const body = await readJsonBody(req);
                const candidate =
                  body && typeof body === 'object' && !Array.isArray(body) && 'state' in body
                    ? (body as { state?: unknown }).state
                    : body;
                if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
                  sendJson(res, 400, { error: 'Invalid state payload' });
                  return;
                }
                hub.latestHostState = {
                  ...(candidate as Record<string, unknown>),
                  serverTs: Date.now(),
                };
                broadcastSse(hub.remoteClients, 'state', hub.latestHostState);
                sendJson(res, 200, { ok: true, connectedRemotes: hub.remoteClients.size });
              } catch (err) {
                const status = (err as Error & { statusCode?: number }).statusCode || 400;
                sendJson(res, status, { error: (err as Error).message || 'Invalid JSON body' });
              }
              return;
            }
            sendJson(res, 405, { error: 'Method not allowed' });
            return;
          }

          // 0c. Bidirectional SSE stream for host & remote clients
          if (parsed.pathname === '/api/remote/events') {
            if (req.method !== 'GET') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const role = (parsed.searchParams.get('role') ?? 'remote').toLowerCase();
            if (role !== 'host' && role !== 'remote') {
              sendJson(res, 400, { error: 'Invalid role. Use host or remote.' });
              return;
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            req.socket?.setNoDelay?.(true);
            res.flushHeaders?.();

            const targetSet = role === 'host' ? hub.hostClients : hub.remoteClients;
            targetSet.add(res);
            broadcastMeta(hub);

            if (role === 'remote' && hub.latestHostState) {
              writeSse(res, 'state', hub.latestHostState);
            }

            let cleaned = false;
            const cleanup = () => {
              if (cleaned) return;
              cleaned = true;
              clearInterval(keepAlive);
              if (targetSet.delete(res)) {
                broadcastMeta(hub);
              }
            };

            const keepAlive = setInterval(() => {
              if (res.writableEnded || res.destroyed) {
                cleanup();
                return;
              }
              try {
                res.write(': ping\n\n');
              } catch {
                cleanup();
              }
            }, 20_000);
            keepAlive.unref?.();

            res.on('close', cleanup);
            res.on('error', cleanup);
            return;
          }

          // 0d. Remote command relay to host SSE stream
          if (parsed.pathname === '/api/remote/command') {
            if (req.method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            try {
              const body = await readJsonBody(req);
              const payloadObj =
                body && typeof body === 'object' && !Array.isArray(body)
                  ? (body as { type?: unknown; payload?: unknown })
                  : null;
              const type = payloadObj?.type;
              if (typeof type !== 'string' || type.length === 0 || type.length > 64) {
                sendJson(res, 400, { error: 'Invalid command type' });
                return;
              }
              const cmd = {
                type,
                payload: payloadObj?.payload === undefined ? null : payloadObj.payload,
                ts: Date.now(),
              };
              const delivered = deliverToActiveHost(hub.hostClients, 'command', cmd);
              sendJson(res, 200, { ok: true, delivered });
            } catch (err) {
              const status = (err as Error & { statusCode?: number }).statusCode || 400;
              sendJson(res, status, { error: (err as Error).message || 'Invalid JSON body' });
            }
            return;
          }

          // 1. Universal music search
          if (parsed.pathname === '/api/search') {
            const q = (parsed.searchParams.get('q') ?? '').trim();
            const source = (parsed.searchParams.get('source') ?? 'all').toLowerCase();
            if (q.length < 2) {
              sendJson(res, 200, { results: [] });
              return;
            }

            try {
              const wantYt =
                source === 'all' ||
                source === 'youtube' ||
                source === 'spotify' ||
                source === 'soundcloud' ||
                source === 'amazon';
              const wantDz = source === 'all' || source === 'deezer' || source === 'spotify';
              const wantAm = source === 'all' || source === 'apple';

              const [yt, dz, am, artists] = await Promise.all([
                wantYt ? searchYouTubeRaw(q, source === 'youtube' ? 20 : 14).catch(() => []) : Promise.resolve([]),
                wantDz ? searchDeezerRaw(q, 6).catch(() => []) : Promise.resolve([]),
                wantAm ? searchAppleRoRaw(q, 5).catch(() => []) : Promise.resolve([]),
                searchArtistsRaw(q, 4).catch(() => []),
              ]);

              sendJson(res, 200, { results: [...yt, ...dz, ...am], artists });
            } catch (err) {
              sendJson(res, 502, { results: [], error: String(err) });
            }
            return;
          }

          // 1b. Direct audio stream proxy with HTTP Range support & Deezer/iTunes preview fallback
          if (parsed.pathname === '/api/audio-stream') {
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const videoId = (parsed.searchParams.get('v') ?? '').trim();
            const fallbackQuery = (parsed.searchParams.get('q') ?? '').trim();

            if (!videoId && !fallbackQuery) {
              sendJson(res, 400, { error: 'Missing video id (v) or fallback query (q)' });
              return;
            }

            try {
              if (videoId && /^[a-zA-Z0-9_-]{6,16}$/.test(videoId)) {
                let stream = await resolveYouTubeStreams(videoId);
                if (stream.audioUrl) {
                  const ok = await proxyMediaRange(
                    req,
                    res,
                    stream.audioUrl,
                    stream.audioMime || 'audio/mp4',
                    { returnFalseOnUpstreamError: true },
                  );
                  if (ok || res.headersSent) return;

                  invalidateCachedStream(videoId);
                  stream = await resolveYouTubeStreams(videoId, { bypassCache: true });
                  if (stream.audioUrl) {
                    const retryOk = await proxyMediaRange(
                      req,
                      res,
                      stream.audioUrl,
                      stream.audioMime || 'audio/mp4',
                      { returnFalseOnUpstreamError: Boolean(fallbackQuery) },
                    );
                    if (retryOk || res.headersSent) return;
                  }
                }
              }

              if (!videoId && fallbackQuery.length >= 2) {
                const fallback = await resolveFallbackPreviewAudio(fallbackQuery);
                if (fallback?.url) {
                  await proxyMediaRange(req, res, fallback.url, fallback.contentType);
                  return;
                }
              }

              sendJson(res, 404, { error: 'Audio stream unavailable' });
            } catch (err) {
              if (!res.headersSent) {
                sendJson(res, 502, { error: (err as Error)?.message || 'Audio stream error' });
              }
            }
            return;
          }

          // 1c. Direct muted video stream proxy with HTTP Range support
          if (parsed.pathname === '/api/video-stream') {
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const videoId = (parsed.searchParams.get('v') ?? '').trim();
            if (!/^[a-zA-Z0-9_-]{6,16}$/.test(videoId)) {
              sendJson(res, 400, { error: 'Invalid videoId' });
              return;
            }

            try {
              let stream = await resolveYouTubeStreams(videoId);
              let targetVideoUrl = stream.videoLiteUrl || stream.videoUrl;
              if (!targetVideoUrl) {
                sendJson(res, 404, { error: 'Direct video stream unavailable' });
                return;
              }
              const ok = await proxyMediaRange(req, res, targetVideoUrl, stream.videoMime || 'video/mp4', {
                returnFalseOnUpstreamError: true,
              });
              if (ok || res.headersSent) return;

              invalidateCachedStream(videoId);
              stream = await resolveYouTubeStreams(videoId, { bypassCache: true });
              targetVideoUrl = stream.videoLiteUrl || stream.videoUrl;
              if (!targetVideoUrl) {
                sendJson(res, 404, { error: 'Direct video stream unavailable' });
                return;
              }
              await proxyMediaRange(req, res, targetVideoUrl, stream.videoMime || 'video/mp4');
            } catch (err) {
              if (!res.headersSent) {
                sendJson(res, 502, { error: (err as Error)?.message || 'Video stream error' });
              }
            }
            return;
          }

          // 1d. Stream metadata lookup
          if (parsed.pathname === '/api/stream-meta') {
            if (req.method !== 'GET') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const videoId = (parsed.searchParams.get('v') ?? '').trim();
            if (!/^[a-zA-Z0-9_-]{6,16}$/.test(videoId)) {
              sendJson(res, 400, { error: 'Invalid videoId' });
              return;
            }
            try {
              const stream = await resolveYouTubeStreams(videoId);
              sendJson(res, 200, {
                hasAudio: Boolean(stream.audioUrl),
                hasVideo: Boolean(stream.videoUrl),
                durationSec: stream.durationSec,
                playableInEmbed: stream.playableInEmbed,
                isStaticTrack: stream.isStaticTrack,
              });
            } catch (err) {
              sendJson(res, 502, { error: (err as Error)?.message || 'Stream metadata failed' });
            }
            return;
          }

          // 1e. Auto synced/plain lyrics lookup
          if (parsed.pathname === '/api/lyrics') {
            if (req.method !== 'GET') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const artist = (parsed.searchParams.get('artist') ?? '').trim();
            const title = (parsed.searchParams.get('title') ?? '').trim();
            const durationRaw =
              parsed.searchParams.get('duration') ?? parsed.searchParams.get('durationSec') ?? '0';
            const durationSec = Number.parseFloat(durationRaw) || 0;

            if (!title && !artist) {
              sendJson(res, 200, { syncedLyrics: null, plainLyrics: null, candidates: [] });
              return;
            }

            try {
              const lyrics = await fetchAutoLyrics({ artist, title, durationSec });
              sendJson(res, 200, lyrics);
            } catch (err) {
              sendJson(res, 502, {
                syncedLyrics: null,
                plainLyrics: null,
                candidates: [],
                error: String(err),
              });
            }
            return;
          }

          // 1f. Private auth status & playlist sync
          if (parsed.pathname === '/api/auth/status') {
            if (!isLoopbackRequest(req)) {
              sendJson(res, 403, { error: 'Forbidden: local access only' });
              return;
            }
            if (req.method !== 'GET') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            sendJson(res, 200, getAuthStatus(stateDir));
            return;
          }

          if (parsed.pathname === '/api/auth/youtube/start') {
            if (!isLoopbackRequest(req)) {
              sendJson(res, 403, { error: 'Forbidden: local access only' });
              return;
            }
            if (req.method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            try {
              const body = await readJsonBody(req);
              const redirectUri = `http://127.0.0.1:${activePort}/api/auth/youtube/callback`;
              const started = createGoogleOAuthStart({
                clientId: (body as Record<string, unknown>)?.clientId,
                clientSecret: (body as Record<string, unknown>)?.clientSecret as string | undefined,
                redirectUri,
              });
              sendJson(res, 200, started);
            } catch (err) {
              sendJson(res, (err as { statusCode?: number })?.statusCode || 400, {
                error: (err as Error)?.message || 'Could not start Google OAuth',
              });
            }
            return;
          }

          if (parsed.pathname === '/api/auth/youtube/callback') {
            if (!isLoopbackRequest(req)) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
              res.end('Forbidden: local access only');
              return;
            }
            const code = parsed.searchParams.get('code') ?? '';
            const state = parsed.searchParams.get('state') ?? '';
            const oauthErr = parsed.searchParams.get('error') ?? '';
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            try {
              const result = await completeGoogleOAuthCallback(stateDir, { code, state, error: oauthErr });
              res.statusCode = 200;
              res.end(`<!doctype html><html><body style="background:#08090d;color:#f4f6fb;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center;max-width:420px;padding:28px;border:1px solid rgba(255,255,255,.12);border-radius:18px;background:#101420"><h2 style="margin:0 0 8px">Signed in to YouTube</h2><p style="color:#a0aec0;font-size:14px;margin:0">Connected as <strong>${String(result.displayName || '').replace(/[<>&"]/g, '')}</strong>. You can close this browser tab and return to Cadence.</p></div></body></html>`);
            } catch (err) {
              res.statusCode = 400;
              res.end(`<!doctype html><html><body style="background:#08090d;color:#f4f6fb;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center;max-width:460px;padding:28px;border:1px solid rgba(244,63,94,.35);border-radius:18px;background:#180f14"><h2 style="margin:0 0 8px">Sign-in did not complete</h2><p style="color:#fda4af;font-size:14px;margin:0">${String((err as Error)?.message || 'Authentication failed').replace(/[<>&"]/g, '')}</p></div></body></html>`);
            }
            return;
          }

          if (parsed.pathname === '/api/auth/session') {
            if (!isLoopbackRequest(req)) {
              sendJson(res, 403, { error: 'Forbidden: local access only' });
              return;
            }
            if (req.method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            try {
              const body = (await readJsonBody(req)) as Record<string, unknown>;
              const provider = String(body?.provider ?? '').trim().toLowerCase();
              const raw = String(body?.raw ?? '').trim();
              const parsedAuth = parseBrowserSessionInput(provider, raw);
              const saved = saveProviderAuth(stateDir, provider, parsedAuth);
              sendJson(res, 200, saved);
            } catch (err) {
              sendJson(res, (err as { statusCode?: number })?.statusCode || 400, {
                error: (err as Error)?.message || 'Could not save session',
              });
            }
            return;
          }

          if (parsed.pathname === '/api/auth/signout') {
            if (!isLoopbackRequest(req)) {
              sendJson(res, 403, { error: 'Forbidden: local access only' });
              return;
            }
            if (req.method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const provider = (parsed.searchParams.get('provider') ?? '').trim().toLowerCase();
            try {
              clearProviderAuth(stateDir, provider);
              sendJson(res, 200, { ok: true, provider });
            } catch (err) {
              sendJson(res, (err as { statusCode?: number })?.statusCode || 400, {
                error: (err as Error)?.message || 'Sign-out failed',
              });
            }
            return;
          }

          if (parsed.pathname === '/api/resolve-video-ids') {
            const rawIds = (parsed.searchParams.get('ids') ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            if (rawIds.length === 0) {
              sendJson(res, 200, { tracks: [] });
              return;
            }
            try {
              const tracks = await resolveVideoIdsOembed(rawIds);
              sendJson(res, 200, { tracks });
            } catch {
              sendJson(res, 502, { tracks: [] });
            }
            return;
          }

          if (parsed.pathname === '/api/auth/sync-private') {
            if (!isLoopbackRequest(req)) {
              sendJson(res, 403, { error: 'Forbidden: local access only' });
              return;
            }
            if (req.method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            let provider = (parsed.searchParams.get('provider') ?? '').trim().toLowerCase();
            if (!provider) {
              try {
                const body = await readJsonBody(req);
                if (
                  body &&
                  typeof body === 'object' &&
                  !Array.isArray(body) &&
                  typeof (body as { provider?: unknown }).provider === 'string'
                ) {
                  provider = ((body as { provider: string }).provider).trim().toLowerCase();
                }
              } catch (err) {
                if ((err as Error & { statusCode?: number })?.statusCode === 415) {
                  sendJson(res, 415, { error: (err as Error).message });
                  return;
                }
                // handled by provider validation
              }
            }
            try {
              const payload = await syncPrivatePlaylists(stateDir, provider);
              sendJson(res, 200, payload);
            } catch (err) {
              const status = (err as Error & { statusCode?: number }).statusCode || 400;
              sendJson(res, status, { error: (err as Error).message || 'Private playlist sync failed' });
            }
            return;
          }

          // 1g. Disk-persisted app state (survives port changes)
          if (parsed.pathname === '/api/app-state') {
            if (!isLoopbackRequest(req)) {
              sendJson(res, 403, { error: 'Forbidden: local access only' });
              return;
            }
            if (req.method === 'GET') {
              sendJson(res, 200, readDiskAppState(stateDir));
              return;
            }
            if (req.method === 'POST') {
              try {
                const patch = await readJsonBody(req);
                const merged = writeDiskAppState(stateDir, patch);
                sendJson(res, 200, merged);
              } catch (err) {
                const status = (err as Error & { statusCode?: number }).statusCode || 400;
                sendJson(res, status, { error: (err as Error).message || 'Invalid app state patch' });
              }
              return;
            }
            sendJson(res, 405, { error: 'Method not allowed' });
            return;
          }

          // 2. Live music-video search for any artist/song (YouTube + iTunes Music Videos)
          if (parsed.pathname === '/api/video') {
            const q = (parsed.searchParams.get('q') ?? '').trim();
            if (q.length < 2) {
              sendJson(res, 200, { videos: [] });
              return;
            }
            try {
              const videos = await searchMultiSourceVideos(q);
              sendJson(res, 200, { videos });
            } catch (err) {
              sendJson(res, 502, { videos: [], error: String(err) });
            }
            return;
          }

          // 2b. YouTube video storyboard mosaic metadata for real-time video-adaptive Ambilight colors
          if (parsed.pathname === '/api/video-storyboard') {
            const videoId = (parsed.searchParams.get('videoId') ?? '').trim();
            if (!/^[a-zA-Z0-9_-]{6,16}$/.test(videoId)) {
              sendJson(res, 400, { error: 'Invalid videoId' });
              return;
            }
            const info = await fetchYouTubeStoryboard(videoId);
            sendJson(res, 200, info);
            return;
          }

          // 3. Import playlist from YouTube / YouTube Music, Spotify, or Deezer URL
          if (parsed.pathname === '/api/import-playlist') {
            const targetUrl = (parsed.searchParams.get('url') ?? '').trim();
            if (!targetUrl) {
              sendJson(res, 400, { error: 'Missing playlist URL' });
              return;
            }
            try {
              const lower = targetUrl.toLowerCase();
              let result: { name: string; tracks: UnifiedTrackResult[] };
              let source: 'youtube' | 'spotify' | 'deezer' = 'youtube';

              if (lower.includes('spotify.com')) {
                source = 'spotify';
                result = await importSpotifyPlaylist(targetUrl);
              } else if (lower.includes('deezer.com')) {
                source = 'deezer';
                result = await importDeezerPlaylist(targetUrl);
              } else if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
                source = 'youtube';
                result = await importYouTubePlaylist(targetUrl);
              } else {
                throw new Error('Paste a public YouTube, YouTube Music, Spotify, or Deezer playlist link');
              }

              sendJson(res, 200, { ...result, source });
            } catch (err) {
              sendJson(res, 400, { error: (err as Error).message || 'Playlist import failed' });
            }
            return;
          }

          // 4. Resolve a single Artist + Track to a full-length YouTube video on demand
          if (parsed.pathname === '/api/resolve-track') {
            const q = (parsed.searchParams.get('q') ?? '').trim();
            if (q.length < 2) {
              sendJson(res, 400, { track: null });
              return;
            }
            try {
              const first = (await searchYouTubeRaw(q, 1))[0] ?? null;
              sendJson(res, 200, { track: first });
            } catch {
              sendJson(res, 502, { track: null });
            }
            return;
          }

          // 5. SSRF-safe thumbnail proxy for CORS-clean canvas Album Color extraction
          if (parsed.pathname === '/api/thumb') {
            const target = parsed.searchParams.get('url') ?? '';
            const MAX_THUMB_BYTES = 5 * 1024 * 1024;
            try {
              const targetUrl = new URL(target);
              if (targetUrl.protocol !== 'https:' || !ALLOWED_THUMB_HOSTS.has(targetUrl.hostname)) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                res.end('Forbidden host');
                return;
              }
              let imgRes = await fetch(targetUrl.toString(), {
                redirect: 'manual',
                signal: AbortSignal.timeout(10_000),
              });
              if (imgRes.status >= 300 && imgRes.status < 400) {
                const location = imgRes.headers.get('location');
                if (!location) {
                  res.statusCode = 403;
                  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                  res.end('Forbidden host');
                  return;
                }
                let redirectUrl: URL;
                try {
                  redirectUrl = new URL(location, targetUrl);
                } catch {
                  res.statusCode = 403;
                  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                  res.end('Forbidden host');
                  return;
                }
                if (redirectUrl.protocol !== 'https:' || !ALLOWED_THUMB_HOSTS.has(redirectUrl.hostname)) {
                  res.statusCode = 403;
                  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                  res.end('Forbidden host');
                  return;
                }
                imgRes = await fetch(redirectUrl.toString(), {
                  redirect: 'manual',
                  signal: AbortSignal.timeout(10_000),
                });
              }
              if (!imgRes.ok) {
                await imgRes.body?.cancel?.().catch(() => {});
                res.statusCode = imgRes.status;
                res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                res.end('Upstream error');
                return;
              }
              const rawContentType = (imgRes.headers.get('content-type') || '').split(';')[0].trim();
              if (!/^image\/(jpeg|png|webp|gif|avif|x-icon)$/i.test(rawContentType)) {
                await imgRes.body?.cancel?.().catch(() => {});
                res.statusCode = 415;
                res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                res.end('Unsupported media type');
                return;
              }
              const declaredLen = Number.parseInt(imgRes.headers.get('content-length') || '', 10);
              if (Number.isFinite(declaredLen) && declaredLen > MAX_THUMB_BYTES) {
                await imgRes.body?.cancel?.().catch(() => {});
                res.statusCode = 413;
                res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                res.end('Thumbnail too large');
                return;
              }
              let buf: Buffer;
              if (imgRes.body && typeof imgRes.body.getReader === 'function') {
                const reader = imgRes.body.getReader();
                const chunks: Buffer[] = [];
                let total = 0;
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  total += value.byteLength;
                  if (total > MAX_THUMB_BYTES) {
                    await reader.cancel().catch(() => {});
                    res.statusCode = 413;
                    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                    res.end('Thumbnail too large');
                    return;
                  }
                  chunks.push(Buffer.from(value));
                }
                buf = Buffer.concat(chunks, total);
              } else {
                buf = Buffer.from(await imgRes.arrayBuffer());
                if (buf.length > MAX_THUMB_BYTES) {
                  res.statusCode = 413;
                  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                  res.end('Thumbnail too large');
                  return;
                }
              }
              res.setHeader('Content-Type', rawContentType);
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.setHeader('Content-Security-Policy', 'sandbox');
              res.setHeader('Cache-Control', 'public, max-age=86400');
              res.end(buf);
            } catch (err) {
              const name = (err as Error)?.name;
              if (name === 'TimeoutError' || name === 'AbortError') {
                res.statusCode = 504;
                res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                res.end('Thumbnail fetch timed out');
                return;
              }
              res.statusCode = 400;
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
              res.end('Bad thumbnail URL');
            }
            return;
          }

          // 5b. Universal artist profile (songs, albums, EPs, singles, feats)
          if (parsed.pathname === '/api/artist') {
            const name = (parsed.searchParams.get('name') ?? '').trim();
            const id = (parsed.searchParams.get('id') ?? '').trim();
            const source = (parsed.searchParams.get('source') ?? '').trim().toLowerCase();
            if (!name && !id) {
              sendJson(res, 400, { error: 'Missing artist name or id' });
              return;
            }
            try {
              const profile = await fetchArtistProfile({
                name,
                id,
                source,
                fallbackYouTubeSearch: searchYouTubeRaw,
              });
              if (!profile) {
                sendJson(res, 404, { error: 'Artist not found' });
                return;
              }
              sendJson(res, 200, profile);
            } catch (err) {
              sendJson(res, 502, { error: String(err) });
            }
            return;
          }

          // 5c. Album / EP / Single full tracklist
          if (parsed.pathname === '/api/album') {
            const id = (parsed.searchParams.get('id') ?? '').trim();
            const source = (parsed.searchParams.get('source') ?? 'deezer').trim().toLowerCase();
            if (!id) {
              sendJson(res, 400, { error: 'Missing album id' });
              return;
            }
            try {
              const albumData = await fetchAlbumTracks({ id, source });
              if (!albumData) {
                sendJson(res, 404, { error: 'Album not found' });
                return;
              }
              sendJson(res, 200, albumData);
            } catch (err) {
              sendJson(res, 502, { error: String(err) });
            }
            return;
          }

          // 6. Smart Shuffle taste-based auto-radio recommendations
          if (parsed.pathname === '/api/smart-next') {
            const videoId = (parsed.searchParams.get('videoId') ?? '').trim();
            const artist = (parsed.searchParams.get('artist') ?? '').trim();
            const title = (parsed.searchParams.get('title') ?? '').trim();
            const seedArtists = (parsed.searchParams.get('seedArtists') ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            const excludeIds = (parsed.searchParams.get('excludeIds') ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            const limit = Math.max(
              1,
              Math.min(20, parseInt(parsed.searchParams.get('limit') ?? '6', 10) || 6),
            );

            try {
              const tracks = await getSmartNextTracks({
                videoId,
                artist,
                title,
                seedArtists,
                excludeIds,
                limit,
              });
              sendJson(res, 200, { tracks });
            } catch (err) {
              sendJson(res, 502, { tracks: [], error: String(err) });
            }
            return;
          }

          // 7. Personal Account playlist sync (YouTube / Spotify / Deezer)
          if (parsed.pathname === '/api/account/playlists') {
            const platform = (parsed.searchParams.get('platform') ?? '').toLowerCase();
            const handle = (parsed.searchParams.get('handle') ?? '').trim();
            const limit = Math.max(
              1,
              Math.min(20, parseInt(parsed.searchParams.get('limit') ?? '12', 10) || 12),
            );
            const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
            const bearerToken = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1]?.trim() ?? '';

            try {
              let payload: SyncedAccountPayload;
              if (platform === 'spotify') {
                payload = await fetchSpotifyAccountPlaylists(handle, bearerToken, limit);
              } else if (platform === 'youtube') {
                payload = await fetchYouTubeAccountPlaylists(handle, limit);
              } else if (platform === 'deezer') {
                payload = await fetchDeezerAccountPlaylists(handle, limit);
              } else {
                sendJson(res, 400, { error: 'Unsupported platform. Use youtube, spotify, or deezer.' });
                return;
              }
              sendJson(res, 200, payload);
            } catch (err) {
              const status = (err as Error & { statusCode?: number }).statusCode || 400;
              sendJson(res, status, { error: (err as Error).message || 'Account sync failed' });
            }
            return;
          }

          sendJson(res, 404, { error: 'Not found' });
        } catch {
          if (!res.headersSent) {
            sendJson(res, 500, { error: 'Internal server error' });
          }
        }
      });
    },
  };
}
