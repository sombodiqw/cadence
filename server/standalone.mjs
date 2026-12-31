import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  buildNowPlayingPayload,
  createNowPlayingWebSocketHub,
} from './nowPlayingWs.mjs';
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

export {
  clearProviderAuth,
  getAuthStatus,
  parseBrowserSessionInput,
  readDiskAppState,
  resolveStateDir,
  saveProviderAuth,
  writeDiskAppState,
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');
const PORT = Number.parseInt(process.env.PORT ?? '4173', 10) || 4173;
const HOST = process.env.HOST || undefined;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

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

function proxyThumbUrl(rawUrl) {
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

function normalizeTrackKey(artist, title) {
  const clean = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
      .replace(/\b(?:feat|ft|featuring)\.?\b.*$/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return `${clean(artist)}::${clean(title)}`;
}

function extractYtText(node) {
  if (!node || typeof node !== 'object') return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text ?? '').join('');
  return '';
}

function parseYtInitialData(html) {
  const m =
    html.match(/var ytInitialData = (\{.*?\});<\/script>/) ??
    html.match(/window\["ytInitialData"\] = (\{.*?\});<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

function parseDurationText(text) {
  if (!text) return 180;
  const parts = text.split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 180;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 180;
}

function cleanTrackTitle(rawTitle, channelName) {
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

async function searchYouTubeRaw(query, limit = 16) {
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

  let data;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return [];
  }
  const results = [];
  const seen = new Set();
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

async function searchDeezerRaw(query, limit = 8) {
  try {
    const res = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}`);
    if (!res.ok) return [];
    const data = await res.json();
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
          source: 'deezer',
          audioUrl: r.preview,
          externalUrl: r.link,
          isPreview: true,
        };
      });
  } catch {
    return [];
  }
}

async function searchAppleRoRaw(query, limit = 6) {
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=RO&media=music&entity=song&limit=${limit}`,
    );
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results ?? [])
      .filter((r) => Boolean(r.trackName && r.artistName && r.previewUrl))
      .map((r) => {
        const rawCover = (r.artworkUrl100 ?? '').replace(/100x100bb/i, '600x600bb');
        return {
          id: `am-${r.trackId ?? Math.random().toString(36).slice(2, 8)}`,
          title: r.trackName.trim(),
          artist: r.artistName.trim(),
          album: (r.collectionName ?? 'Single').trim(),
          year: r.releaseDate ? new Date(r.releaseDate).getFullYear() || 2025 : 2025,
          durationSec: 30,
          coverUrl: rawCover ? `/api/thumb?url=${encodeURIComponent(rawCover)}` : '',
          source: 'apple',
          audioUrl: r.previewUrl,
          externalUrl: r.trackViewUrl,
          isPreview: true,
        };
      });
  } catch {
    return [];
  }
}

function collectYouTubePlaylistRenderers(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectYouTubePlaylistRenderers(item, out);
    return;
  }
  if (node.playlistVideoRenderer && typeof node.playlistVideoRenderer === 'object') {
    out.push(node.playlistVideoRenderer);
  }
  if (node.playlistPanelVideoRenderer && typeof node.playlistPanelVideoRenderer === 'object') {
    out.push(node.playlistPanelVideoRenderer);
  }
  if (node.lockupViewModel && typeof node.lockupViewModel === 'object') {
    if (node.lockupViewModel.contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
      out.push(node.lockupViewModel);
    }
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') collectYouTubePlaylistRenderers(val, out);
  }
}

async function importYouTubePlaylist(url) {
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

  const data = parseYtInitialData(html);
  if (!data) throw new Error('Could not read YouTube playlist (make sure it is Public or Unlisted)');
  const name = data?.metadata?.playlistMetadataRenderer?.title || 'YouTube Playlist';
  const renderers = [];
  collectYouTubePlaylistRenderers(data, renderers);

  const seen = new Set();
  const tracks = [];
  for (const r of renderers) {
    let videoId = typeof r.videoId === 'string' ? r.videoId : '';
    const isLockup = !videoId && (typeof r.contentId === 'string' || Boolean(r.metadata));
    if (isLockup) {
      const watchVideoId =
        r.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId;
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
      const lockupMeta = r.metadata?.lockupMetadataViewModel;
      rawTitle = extractYtText(lockupMeta?.title) || 'Untitled Track';
      const rows = lockupMeta?.metadata?.contentMetadataViewModel?.metadataRows;
      channel = extractYtText(rows?.[0]?.metadataParts?.[0]?.text) || 'YouTube';
      lenText = extractDurationFromOverlays(r.contentImage?.thumbnailViewModel?.overlays);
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

async function importSpotifyPlaylist(url) {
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
  const data = JSON.parse(sm[1]);

  const entity = data?.props?.pageProps?.state?.data?.entity;
  const name = entity?.name || 'Spotify Playlist';
  const fallbackCover = entity?.coverArt?.sources?.[0]?.url || '';
  const list = (entity?.trackList ?? []).slice(0, 50);

  // Resolve the first 8 tracks to full YouTube videos in parallel; remaining resolve on demand.
  const tracks = await Promise.all(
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
              source: 'spotify',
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
        source: 'spotify',
        audioUrl: item.audioPreview?.url,
        externalUrl: `https://open.spotify.com/track/${trackIdPart}`,
        isPreview: Boolean(item.audioPreview?.url),
      };
    }),
  );

  return { name, tracks };
}

async function importDeezerPlaylist(url) {
  const m = /deezer\.com\/(?:[a-z]{2}\/)?playlist\/(\d+)/.exec(url);
  if (!m) throw new Error('Invalid Deezer playlist URL');
  const res = await fetch(`https://api.deezer.com/playlist/${m[1]}`);
  if (!res.ok) throw new Error('Could not read Deezer playlist');
  const data = await res.json();
  const name = data.title || 'Deezer Playlist';
  const tracks = (data.tracks?.data ?? []).slice(0, 60).map((r) => {
    const rawCover = r.album?.cover_big || r.album?.cover_medium || '';
    return {
      id: `dz-${r.id}`,
      title: r.title,
      artist: r.artist?.name ?? 'Unknown Artist',
      album: r.album?.title ?? name,
      year: new Date().getFullYear(),
      durationSec: r.duration || 180,
      coverUrl: rawCover ? `/api/thumb?url=${encodeURIComponent(rawCover)}` : '',
      source: 'deezer',
      audioUrl: r.preview,
      externalUrl: r.link,
      isPreview: Boolean(r.preview),
    };
  });
  return { name, tracks };
}

function extractDurationFromOverlays(overlays) {
  if (!Array.isArray(overlays)) return '';
  const isDuration = (txt) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(txt);
  const fromBadges = (badges) => {
    if (!Array.isArray(badges)) return '';
    for (const b of badges) {
      if (!b || typeof b !== 'object') continue;
      const candidates = [b.thumbnailBadgeViewModel?.text, b.badgeViewModel?.text, b.text];
      for (const c of candidates) {
        const txt = (typeof c === 'string' ? c : extractYtText(c)).trim();
        if (isDuration(txt)) return txt;
      }
    }
    return '';
  };

  for (const ov of overlays) {
    if (!ov || typeof ov !== 'object') continue;
    const timeStatus = ov.thumbnailOverlayTimeStatusRenderer;
    if (timeStatus?.text) {
      const txt = extractYtText(timeStatus.text).trim();
      if (isDuration(txt)) return txt;
    }
    const badgeModel = ov.thumbnailOverlayBadgeViewModel;
    const fromBadgeModel = fromBadges(badgeModel?.thumbnailBadges) || fromBadges(badgeModel?.badges);
    if (fromBadgeModel) return fromBadgeModel;

    const bottomModel = ov.thumbnailBottomOverlayViewModel;
    const fromBottom = fromBadges(bottomModel?.badges) || fromBadges(bottomModel?.thumbnailBadges);
    if (fromBottom) return fromBottom;

    const overlayModel = ov.thumbnailOverlayViewModel;
    if (overlayModel) {
      const fromOv = fromBadges(overlayModel.badges) || fromBadges(overlayModel.thumbnailBadges);
      if (fromOv) return fromOv;
      const txt = extractYtText(overlayModel.text).trim();
      if (isDuration(txt)) return txt;
    }

    if (ov.badgeViewModel?.text) {
      const c = ov.badgeViewModel.text;
      const txt = (typeof c === 'string' ? c : extractYtText(c)).trim();
      if (isDuration(txt)) return txt;
    }
  }
  return '';
}

function collectRelatedWatchTracks(node, out, seenIds) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectRelatedWatchTracks(item, out, seenIds);
    return;
  }

  const pushCandidate = (videoId, rawTitle, channel, durationText) => {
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

  if (node.compactVideoRenderer && typeof node.compactVideoRenderer === 'object') {
    const r = node.compactVideoRenderer;
    const videoId = typeof r.videoId === 'string' ? r.videoId : '';
    const rawTitle = extractYtText(r.title);
    const channel = extractYtText(r.longBylineText) || extractYtText(r.shortBylineText);
    const durText = extractYtText(r.lengthText) || extractDurationFromOverlays(r.thumbnailOverlays);
    pushCandidate(videoId, rawTitle, channel, durText);
  }

  if (node.playlistPanelVideoRenderer && typeof node.playlistPanelVideoRenderer === 'object') {
    const r = node.playlistPanelVideoRenderer;
    const videoId = typeof r.videoId === 'string' ? r.videoId : '';
    const rawTitle = extractYtText(r.title);
    const channel = extractYtText(r.shortBylineText) || extractYtText(r.longBylineText);
    const durText = extractYtText(r.lengthText) || extractDurationFromOverlays(r.thumbnailOverlays);
    pushCandidate(videoId, rawTitle, channel, durText);
  }

  if (node.lockupViewModel && typeof node.lockupViewModel === 'object') {
    const r = node.lockupViewModel;
    const contentType = typeof r.contentType === 'string' ? r.contentType : '';
    if (contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
      const watchVideoId =
        r.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId;
      const contentId = typeof r.contentId === 'string' ? r.contentId : '';
      const videoId = watchVideoId || contentId;

      const meta = r.metadata?.lockupMetadataViewModel;
      const rawTitle = extractYtText(meta?.title);
      const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows;
      const channel = extractYtText(rows?.[0]?.metadataParts?.[0]?.text);
      const durText = extractDurationFromOverlays(r.contentImage?.thumbnailViewModel?.overlays);
      pushCandidate(videoId, rawTitle, channel, durText);
    }
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') collectRelatedWatchTracks(val, out, seenIds);
  }
}

async function fetchYouTubeWatchRelated(videoId, limit = 16) {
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
    const out = [];
    const seen = new Set([videoId]);
    collectRelatedWatchTracks(data, out, seen);
    return out.slice(0, limit);
  } catch {
    return [];
  }
}

async function fetchDeezerRelatedArtistNames(artist, limit = 2) {
  const clean = String(artist || '').trim();
  if (!clean) return [];
  try {
    const searchRes = await fetch(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(clean)}&limit=1`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (!searchRes.ok) return [];
    const searchData = await searchRes.json();
    const artistId = searchData?.data?.[0]?.id;
    if (!artistId) return [];

    const relRes = await fetch(
      `https://api.deezer.com/artist/${artistId}/related?limit=${Math.max(4, limit * 2)}`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (!relRes.ok) return [];
    const relData = await relRes.json();
    const names = (relData?.data ?? [])
      .map((a) => String(a?.name || '').trim())
      .filter((n) => n && n.toLowerCase() !== clean.toLowerCase());
    return names.sort(() => Math.random() - 0.5).slice(0, limit);
  } catch {
    return [];
  }
}

async function getSmartNextTracks({ videoId, artist, title, seedArtists, excludeIds, limit }) {
  const genericArtists = new Set(['youtube', 'unknown artist', 'cadence', 'local file', '']);
  const cleanArtist = genericArtists.has(artist.toLowerCase()) ? '' : artist;
  const cleanSeeds = seedArtists.filter((a) => !genericArtists.has(a.toLowerCase()));

  const excludeSet = new Set();
  const addExcluded = (raw) => {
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

  const anchorArtist = cleanArtist || cleanSeeds[0] || '';
  const [relatedTracks, relatedArtists] = await Promise.all([
    videoId ? fetchYouTubeWatchRelated(videoId, 16) : Promise.resolve([]),
    anchorArtist ? fetchDeezerRelatedArtistNames(anchorArtist, 2) : Promise.resolve([]),
  ]);

  const queries = [];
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

  const interleaved = [];
  let ri = 0;
  let ti = 0;
  while (ri < relatedTracks.length || ti < tasteTracks.length) {
    if (ri < relatedTracks.length) interleaved.push(relatedTracks[ri++]);
    if (ri < relatedTracks.length) interleaved.push(relatedTracks[ri++]);
    if (ti < tasteTracks.length) interleaved.push(tasteTracks[ti++]);
  }

  const seenVideoIds = new Set();
  const seenKeys = new Set();
  if (cleanArtist && title) {
    seenKeys.add(normalizeTrackKey(cleanArtist, title));
  }

  const deduped = [];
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

  const currentArtistLower = cleanArtist.toLowerCase();
  const picked = [];
  const overflow = [];
  const usedArtists = new Set();

  for (const track of deduped) {
    const aKey = String(track.artist || '').trim().toLowerCase();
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

function collectYouTubeChannelPlaylists(node, out, seen) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectYouTubeChannelPlaylists(item, out, seen);
    return;
  }

  const pushPl = (playlistId, title) => {
    const cleanId = String(playlistId || '').trim();
    if (!cleanId || seen.has(cleanId) || cleanId.length < 10) return;
    seen.add(cleanId);
    out.push({ playlistId: cleanId, title: String(title || '').trim() || 'YouTube Playlist' });
  };

  if (node.gridPlaylistRenderer && typeof node.gridPlaylistRenderer === 'object') {
    const r = node.gridPlaylistRenderer;
    if (typeof r.playlistId === 'string') {
      pushPl(r.playlistId, extractYtText(r.title));
    }
  }

  if (node.playlistRenderer && typeof node.playlistRenderer === 'object') {
    const r = node.playlistRenderer;
    if (typeof r.playlistId === 'string') {
      pushPl(r.playlistId, extractYtText(r.title));
    }
  }

  if (node.lockupViewModel && typeof node.lockupViewModel === 'object') {
    const r = node.lockupViewModel;
    const contentId = typeof r.contentId === 'string' ? r.contentId : '';
    const contentType = typeof r.contentType === 'string' ? r.contentType : '';
    const isPlaylist =
      contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' ||
      /^(?:PL|OLAK|FL|LL|UU)[a-zA-Z0-9_-]{8,}$/.test(contentId);
    if (isPlaylist && contentId) {
      pushPl(contentId, extractYtText(r.metadata?.lockupMetadataViewModel?.title));
    }
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') collectYouTubeChannelPlaylists(val, out, seen);
  }
}

async function fetchYouTubeAccountPlaylists(handle, limit = 12) {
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

  const chanMeta = data.metadata?.channelMetadataRenderer;
  const pageHeaderTitle = data.header?.pageHeaderRenderer?.pageTitle;
  const displayName = chanMeta?.title || pageHeaderTitle || normalizedHandle;
  const rawAvatar = chanMeta?.avatar?.thumbnails?.[0]?.url || '';
  const avatarUrl = rawAvatar ? proxyThumbUrl(rawAvatar) : undefined;

  const found = [];
  collectYouTubeChannelPlaylists(data, found, new Set());

  const selected = found.slice(0, Math.min(6, limit));
  const settled = await Promise.allSettled(
    selected.map(async (pl) => {
      const sourceUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(pl.playlistId)}`;
      const imported = await importYouTubePlaylist(sourceUrl);
      const tracks = imported.tracks.slice(0, 35);
      return {
        id: pl.playlistId,
        name: imported.name || pl.title,
        source: 'youtube',
        sourceUrl,
        coverUrl: tracks[0]?.coverUrl,
        tracks,
      };
    }),
  );

  const playlists = [];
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

function mapSpotifyApiTrack(track, fallbackAlbum) {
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

async function fetchSpotifyAccountPlaylists(handle, bearerToken, limit = 12) {
  if (bearerToken) {
    const authHeaders = { Authorization: `Bearer ${bearerToken}` };
    const meRes = await fetch('https://api.spotify.com/v1/me', { headers: authHeaders });
    if (meRes.status === 401 || meRes.status === 403) {
      const err = new Error('Spotify access token expired or unauthorized. Please reconnect Spotify.');
      err.statusCode = 401;
      throw err;
    }
    if (!meRes.ok) {
      throw new Error(`Spotify profile request failed (${meRes.status})`);
    }
    const me = await meRes.json();

    const [plRes, likedRes] = await Promise.all([
      fetch(`https://api.spotify.com/v1/me/playlists?limit=${Math.min(20, Math.max(limit, 8))}`, {
        headers: authHeaders,
      }),
      fetch('https://api.spotify.com/v1/me/tracks?limit=40', { headers: authHeaders }).catch(() => null),
    ]);

    const playlists = [];

    if (likedRes && likedRes.ok) {
      const likedData = await likedRes.json();
      const likedTracks = (likedData.items ?? [])
        .map((item) => mapSpotifyApiTrack(item.track, 'Liked Songs'))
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
      const items = (plData.items ?? []).filter((p) => Boolean(p?.id)).slice(0, Math.min(8, limit));
      const settled = await Promise.allSettled(
        items.map(async (pl) => {
          const tracksRes = await fetch(
            `https://api.spotify.com/v1/playlists/${encodeURIComponent(pl.id)}/tracks?limit=40`,
            { headers: authHeaders },
          );
          if (!tracksRes.ok) return null;
          const tData = await tracksRes.json();
          const plName = pl.name?.trim() || 'Spotify Playlist';
          const tracks = (tData.items ?? [])
            .map((item) => mapSpotifyApiTrack(item.track, plName))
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

  const playlistIds = new Set();
  const re = /(?:open\.spotify\.com\/playlist\/|spotify:playlist:|\/playlist\/)([a-zA-Z0-9]{22})/g;
  let m;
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
        source: 'spotify',
        sourceUrl,
        coverUrl: imported.tracks[0]?.coverUrl,
        tracks: imported.tracks,
      };
    }),
  );

  const playlists = [];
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

function mapDeezerApiTrack(r, fallbackAlbum) {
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

async function fetchDeezerAccountPlaylists(handle, limit = 12) {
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
    const searchData = await searchRes.json();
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
  const userData = await userRes.json();
  if (userData.error) {
    throw new Error(userData.error.message || 'Deezer user profile unavailable');
  }

  const plData = plRes.ok ? await plRes.json() : { data: [] };
  const plItems = (plData.data ?? []).slice(0, Math.min(8, limit));
  const hasLovedPlaylist = plItems.some((p) => Boolean(p.is_loved_track));

  const settled = await Promise.allSettled(
    plItems.map(async (pl) => {
      const r = await fetch(`https://api.deezer.com/playlist/${pl.id}`);
      if (!r.ok) return null;
      const d = await r.json();
      const plName = d.title || pl.title || 'Deezer Playlist';
      const tracks = (d.tracks?.data ?? []).slice(0, 40).map((t) => mapDeezerApiTrack(t, plName));
      if (tracks.length === 0) return null;
      return {
        id: String(pl.id),
        name: plName,
        source: 'deezer',
        sourceUrl: d.link || pl.link || `https://www.deezer.com/playlist/${pl.id}`,
        coverUrl: proxyThumbUrl(d.picture_medium || pl.picture_medium || '') || tracks[0]?.coverUrl,
        tracks,
      };
    }),
  );

  const playlists = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) {
      playlists.push(s.value);
    }
  }

  if (!hasLovedPlaylist) {
    try {
      const lovedRes = await fetch(`https://api.deezer.com/user/${encodeURIComponent(userId)}/tracks?limit=40`);
      if (lovedRes.ok) {
        const lovedData = await lovedRes.json();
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

async function fetchYouTubeStoryboard(videoId) {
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

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function isLoopbackRequest(req) {
  const addr = req?.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isPrivateIpv4(host) {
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

function isAllowedCorsOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  let u;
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

function applyLanCors(req, res) {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (origin && isAllowedCorsOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Vary', 'Origin');
  }
}

function ipv4Priority(ip) {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  const m = /^172\.(\d+)\./.exec(ip);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return 2;
  }
  return 3;
}

function getLanIpv4Addresses() {
  const ifaces = os.networkInterfaces();
  const found = new Set();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      if (entry.family !== 'IPv4' && entry.family !== 4) continue;
      if (!entry.address || entry.address.startsWith('169.254.')) continue;
      found.add(entry.address);
    }
  }
  return Array.from(found).sort((a, b) => {
    const diff = ipv4Priority(a) - ipv4Priority(b);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    const err = new Error('Content-Type must be application/json');
    err.statusCode = 415;
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let done = false;

    const fail = (statusCode, message) => {
      if (done) return;
      done = true;
      const err = new Error(message);
      err.statusCode = statusCode;
      reject(err);
    };

    req.on('data', (chunk) => {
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
        const err = new Error('Empty JSON body');
        err.statusCode = 400;
        reject(err);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON body');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', () => {
      fail(400, 'Request stream error');
    });
  });
}

function writeSse(res, event, data) {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function broadcastSse(clients, event, data) {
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

function deliverToActiveHost(clients, event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  // Deliver playback commands only to the single most recent live host so stale sockets or extra tabs never double-play
  const live = [];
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

function broadcastMeta(hub) {
  const meta = {
    connectedRemotes: hub.remoteClients.size + (hub.nowPlayingWs?.getClientCount() ?? 0),
    hostConnected: hub.hostClients.size > 0,
  };
  broadcastSse(hub.hostClients, 'meta', meta);
  broadcastSse(hub.remoteClients, 'meta', meta);
}

function createRemoteHub() {
  return {
    latestHostState: null,
    hostClients: new Set(),
    remoteClients: new Set(),
    nowPlayingWs: null,
  };
}

async function handleApi(req, parsed, res, hub, activePort, stateDir) {
  applyLanCors(req, res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (parsed.pathname === '/api/lan/info') {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    const ips = getLanIpv4Addresses();
    sendJson(res, 200, {
      app: 'cadence',
      version: '2.1.1',
      hostname: os.hostname(),
      port: activePort,
      ips,
      urls: ips.map((ip) => `http://${ip}:${activePort}`),
      wsNowPlayingUrl: `ws://127.0.0.1:${activePort}/ws/now-playing`,
      wnpConnected: Boolean(hub.nowPlayingWs?.isWnpConnected()),
      connectedRemotes: hub.remoteClients.size + (hub.nowPlayingWs?.getClientCount() ?? 0),
      hostConnected: hub.hostClients.size > 0,
    });
    return;
  }

  if (parsed.pathname === '/api/now-playing') {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    sendJson(res, 200, buildNowPlayingPayload(hub.latestHostState));
    return;
  }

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
            ? body.state
            : body;
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
          sendJson(res, 400, { error: 'Invalid state payload' });
          return;
        }
        hub.latestHostState = { ...candidate, serverTs: Date.now() };
        broadcastSse(hub.remoteClients, 'state', hub.latestHostState);
        hub.nowPlayingWs?.broadcastState(hub.latestHostState);
        sendJson(res, 200, {
          ok: true,
          connectedRemotes: hub.remoteClients.size + (hub.nowPlayingWs?.getClientCount() ?? 0),
        });
      } catch (err) {
        sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid JSON body' });
      }
      return;
    }
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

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

  if (parsed.pathname === '/api/remote/command') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const type = body && typeof body === 'object' ? body.type : undefined;
      if (typeof type !== 'string' || type.length === 0 || type.length > 64) {
        sendJson(res, 400, { error: 'Invalid command type' });
        return;
      }
      const cmd = {
        type,
        payload: body.payload === undefined ? null : body.payload,
        ts: Date.now(),
      };
      const delivered = deliverToActiveHost(hub.hostClients, 'command', cmd);
      sendJson(res, 200, { ok: true, delivered });
    } catch (err) {
      sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid JSON body' });
    }
    return;
  }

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
          const ok = await proxyMediaRange(req, res, stream.audioUrl, stream.audioMime || 'audio/mp4', {
            returnFalseOnUpstreamError: true,
          });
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
        sendJson(res, 502, { error: err?.message || 'Audio stream error' });
      }
    }
    return;
  }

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
        sendJson(res, 502, { error: err?.message || 'Video stream error' });
      }
    }
    return;
  }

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
      sendJson(res, 502, { error: err?.message || 'Stream metadata failed' });
    }
    return;
  }

  if (parsed.pathname === '/api/lyrics') {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    const artist = (parsed.searchParams.get('artist') ?? '').trim();
    const title = (parsed.searchParams.get('title') ?? '').trim();
    const durationRaw = parsed.searchParams.get('duration') ?? parsed.searchParams.get('durationSec') ?? '0';
    const durationSec = Number.parseFloat(durationRaw) || 0;

    if (!title && !artist) {
      sendJson(res, 200, { syncedLyrics: null, plainLyrics: null, candidates: [] });
      return;
    }

    try {
      const lyrics = await fetchAutoLyrics({ artist, title, durationSec });
      sendJson(res, 200, lyrics);
    } catch (err) {
      sendJson(res, 502, { syncedLyrics: null, plainLyrics: null, candidates: [], error: String(err) });
    }
    return;
  }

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
        clientId: body?.clientId,
        clientSecret: body?.clientSecret,
        redirectUri,
      });
      sendJson(res, 200, started);
    } catch (err) {
      sendJson(res, err?.statusCode || 400, { error: err?.message || 'Could not start Google OAuth' });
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
      res.end(`<!doctype html><html><body style="background:#08090d;color:#f4f6fb;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center;max-width:460px;padding:28px;border:1px solid rgba(244,63,94,.35);border-radius:18px;background:#180f14"><h2 style="margin:0 0 8px">Sign-in did not complete</h2><p style="color:#fda4af;font-size:14px;margin:0">${String(err?.message || 'Authentication failed').replace(/[<>&"]/g, '')}</p></div></body></html>`);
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
      const body = await readJsonBody(req);
      const provider = String(body?.provider ?? '').trim().toLowerCase();
      const raw = String(body?.raw ?? '').trim();
      const parsedAuth = parseBrowserSessionInput(provider, raw);
      const saved = saveProviderAuth(stateDir, provider, parsedAuth);
      sendJson(res, 200, saved);
    } catch (err) {
      sendJson(res, err?.statusCode || 400, { error: err?.message || 'Could not save session' });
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
      sendJson(res, err?.statusCode || 400, { error: err?.message || 'Sign-out failed' });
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
        if (body && typeof body === 'object' && typeof body.provider === 'string') {
          provider = body.provider.trim().toLowerCase();
        }
      } catch (err) {
        if (err?.statusCode === 415) {
          sendJson(res, 415, { error: err.message });
          return;
        }
        // missing body is handled by provider validation below
      }
    }
    try {
      const payload = await syncPrivatePlaylists(stateDir, provider);
      sendJson(res, 200, payload);
    } catch (err) {
      const status = err?.statusCode || 400;
      sendJson(res, status, { error: err?.message || 'Private playlist sync failed' });
    }
    return;
  }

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
        sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid app state patch' });
      }
      return;
    }
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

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

  if (parsed.pathname === '/api/import-playlist') {
    const targetUrl = (parsed.searchParams.get('url') ?? '').trim();
    if (!targetUrl) {
      sendJson(res, 400, { error: 'Missing playlist URL' });
      return;
    }
    try {
      const lower = targetUrl.toLowerCase();
      let result;
      let source = 'youtube';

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
      sendJson(res, 400, { error: err?.message || 'Playlist import failed' });
    }
    return;
  }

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
        let redirectUrl;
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
      let buf;
      if (imgRes.body && typeof imgRes.body.getReader === 'function') {
        const reader = imgRes.body.getReader();
        const chunks = [];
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
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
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
      let payload;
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
      const status = err?.statusCode || 400;
      sendJson(res, status, { error: err?.message || 'Account sync failed' });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}

function serveFile(filePath, req, res, distDir) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const isAsset = filePath.startsWith(path.join(distDir, 'assets') + path.sep);

  res.statusCode = 200;
  res.setHeader('Content-Type', mime);
  res.setHeader(
    'Cache-Control',
    isAsset ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  );

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  res.on('close', () => {
    if (!res.writableEnded) stream.destroy();
  });
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end('Internal server error');
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

function handleStatic(parsed, req, res, distDir, indexHtml) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end('Method not allowed');
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(parsed.pathname);
  } catch {
    res.statusCode = 400;
    res.end('Bad request');
    return;
  }

  const relPath = decodedPath.replace(/^\/+/, '');
  const candidate = path.resolve(distDir, relPath);

  if (candidate !== distDir && !candidate.startsWith(distDir + path.sep)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  try {
    const stat = fs.statSync(candidate);
    if (stat.isFile()) {
      serveFile(candidate, req, res, distDir);
      return;
    }
    if (stat.isDirectory()) {
      const nestedIndex = path.join(candidate, 'index.html');
      if (fs.existsSync(nestedIndex)) {
        serveFile(nestedIndex, req, res, distDir);
        return;
      }
    }
  } catch {
    // Fall through to SPA fallback.
  }

  if (fs.existsSync(indexHtml)) {
    serveFile(indexHtml, req, res, distDir);
    return;
  }

  res.statusCode = 503;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('Cadence build missing. Run "npm run build" first.');
}

function startUdpDiscoveryBeacon(activePort) {
  let socket = null;
  let closed = false;
  try {
    socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => {
      // Ignore EADDRINUSE or socket errors gracefully
      if (!closed) {
        closed = true;
        try {
          socket?.close();
        } catch {
          // ignore
        }
      }
    });
    socket.on('message', (msg, rinfo) => {
      if (!msg.toString('utf8').includes('CADENCE_DISCOVER')) return;
      const reply = Buffer.from(
        JSON.stringify({
          app: 'cadence',
          version: '2.0.0',
          hostname: os.hostname(),
          port: activePort,
          ips: getLanIpv4Addresses(),
        }),
      );
      try {
        socket.send(reply, rinfo.port, rinfo.address, () => {});
      } catch {
        // ignore send errors
      }
    });
    socket.bind(4174, () => {
      socket?.unref?.();
    });
  } catch {
    return () => {};
  }

  return () => {
    if (closed || !socket) return;
    closed = true;
    try {
      socket.close();
    } catch {
      // ignore
    }
  };
}

export function startCadenceServer(options = {}) {
  const port = options.port ?? PORT;
  const host = options.host ?? HOST;
  const distDir = path.resolve(options.distDir ?? process.env.CADENCE_DIST_DIR ?? DIST_DIR);
  const indexHtml = path.join(distDir, 'index.html');
  const silent = Boolean(options.silent);
  const stateDir = resolveStateDir(options.stateDir ?? process.env.CADENCE_STATE_DIR);
  const hub = createRemoteHub();

  const server = http.createServer(async (req, res) => {
    try {
      const addr = server.address();
      const activePort = typeof addr === 'object' && addr ? addr.port : port;
      const parsed = new URL(req.url ?? '/', `http://localhost:${activePort}`);
      if (parsed.pathname.startsWith('/api/')) {
        await handleApi(req, parsed, res, hub, activePort, stateDir);
        return;
      }
      handleStatic(parsed, req, res, distDir, indexHtml);
    } catch {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end('Internal server error');
      }
    }
  });

  hub.nowPlayingWs = createNowPlayingWebSocketHub(server, {
    getLatestHostState: () => hub.latestHostState,
    onCommand: (cmd) => {
      deliverToActiveHost(hub.hostClients, 'command', {
        type: cmd.type,
        payload: cmd.payload ?? {},
        ts: Date.now(),
      });
    },
    onClientCountChange: () => broadcastMeta(hub),
    enableWnp: options.enableWnp,
    wnpPort: options.wnpPort,
  });
  server.once('close', () => {
    hub.nowPlayingWs?.close();
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const addr = server.address();
      const activePort = typeof addr === 'object' && addr ? addr.port : port;
      const isLanBound = !host || host === '0.0.0.0' || host === '::';
      if (isLanBound) {
        const closeUdpBeacon = startUdpDiscoveryBeacon(activePort);
        server.once('close', closeUdpBeacon);
      }
      const displayHost = host && host !== '0.0.0.0' && host !== '::' ? host : 'localhost';
      const url = `http://${displayHost}:${activePort}`;
      const ips = getLanIpv4Addresses();
      if (!silent) {
        const lanSuffix =
          isLanBound && ips.length > 0
            ? ` (LAN: ${ips.map((ip) => `http://${ip}:${activePort}`).join(', ')})`
            : '';
        console.log(`Cadence v2.0.0 running at ${url}${lanSuffix}`);
        if (!fs.existsSync(indexHtml)) {
          console.warn('Warning: dist/index.html not found. Run "npm run build" before opening the app.');
        }
      }
      resolve({ server, port: activePort, url, ips, stateDir });
    });
  });
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();

if (isDirectEntry) {
  const launch = async () => {
    try {
      const handle = await startCadenceServer();
      console.log(`CADENCE_READY_PORT=${handle.port}`);
    } catch (err) {
      if (err && err.code === 'EADDRINUSE') {
        const handle = await startCadenceServer({ port: 0 });
        console.log(`CADENCE_READY_PORT=${handle.port}`);
      } else {
        throw err;
      }
    }
  };
  void launch();
}
