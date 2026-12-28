import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const ALLOWED_THUMB_HOSTS = new Set([
  'i.ytimg.com',
  'i9.ytimg.com',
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

  const data = JSON.parse(match[1]);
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
      if (durationSec < 25) continue;

      seen.add(v.videoId);
      const rawTitle = v.title?.runs?.map((r) => r.text ?? '').join('') ?? 'Untitled';
      const channel = v.ownerText?.runs?.[0]?.text ?? 'YouTube';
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
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    })
  ).text();

  const ym = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
  if (!ym) throw new Error('Could not read YouTube playlist (make sure it is Public or Unlisted)');
  const data = JSON.parse(ym[1]);
  const name = data?.metadata?.playlistMetadataRenderer?.title || 'YouTube Playlist';
  const renderers = [];
  collectYouTubePlaylistRenderers(data, renderers);

  const seen = new Set();
  const tracks = [];
  for (const r of renderers) {
    const videoId = typeof r.videoId === 'string' ? r.videoId : '';
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);

    const titleObj = r.title;
    const rawTitle =
      titleObj?.runs?.map((x) => x.text ?? '').join('') || titleObj?.simpleText || 'Untitled Track';
    const channel = r.shortBylineText?.runs?.[0]?.text || 'YouTube';
    const lenSec = typeof r.lengthSeconds === 'string' ? parseInt(r.lengthSeconds, 10) : NaN;
    const lenText = r.lengthText?.simpleText;
    const durationSec = Number.isFinite(lenSec) && lenSec > 0 ? lenSec : parseDurationText(lenText);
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

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function handleApi(parsed, res) {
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

      const [yt, dz, am] = await Promise.all([
        wantYt ? searchYouTubeRaw(q, source === 'youtube' ? 20 : 14).catch(() => []) : Promise.resolve([]),
        wantDz ? searchDeezerRaw(q, 6).catch(() => []) : Promise.resolve([]),
        wantAm ? searchAppleRoRaw(q, 5).catch(() => []) : Promise.resolve([]),
      ]);

      sendJson(res, 200, { results: [...yt, ...dz, ...am] });
    } catch (err) {
      sendJson(res, 502, { results: [], error: String(err) });
    }
    return;
  }

  if (parsed.pathname === '/api/video') {
    const q = (parsed.searchParams.get('q') ?? '').trim();
    if (q.length < 2) {
      sendJson(res, 200, { videos: [] });
      return;
    }
    try {
      const yt = await searchYouTubeRaw(`${q} official video`, 10);
      const videos = yt
        .filter((r) => Boolean(r.youtubeVideoId))
        .map((r) => ({
          id: `ytv-${r.youtubeVideoId}`,
          title: r.title,
          artist: r.artist,
          youtubeVideoId: r.youtubeVideoId,
          posterUrl: r.coverUrl,
          durationSec: r.durationSec,
        }));
      sendJson(res, 200, { videos });
    } catch (err) {
      sendJson(res, 502, { videos: [], error: String(err) });
    }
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
    try {
      const targetUrl = new URL(target);
      if (targetUrl.protocol !== 'https:' || !ALLOWED_THUMB_HOSTS.has(targetUrl.hostname)) {
        res.statusCode = 403;
        res.end('Forbidden host');
        return;
      }
      const imgRes = await fetch(targetUrl.toString());
      if (!imgRes.ok) {
        res.statusCode = imgRes.status;
        res.end('Upstream error');
        return;
      }
      const buf = Buffer.from(await imgRes.arrayBuffer());
      res.setHeader('Content-Type', imgRes.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.end(buf);
    } catch {
      res.statusCode = 400;
      res.end('Bad thumbnail URL');
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}

function serveFile(filePath, req, res) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const isAsset = filePath.startsWith(path.join(DIST_DIR, 'assets') + path.sep);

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
      serveFile(candidate, req, res);
      return;
    }
    if (stat.isDirectory()) {
      const nestedIndex = path.join(candidate, 'index.html');
      if (fs.existsSync(nestedIndex)) {
        serveFile(nestedIndex, req, res);
        return;
      }
    }
  } catch {
    // Fall through to SPA fallback.
  }

  if (fs.existsSync(indexHtml)) {
    serveFile(indexHtml, req, res);
    return;
  }

  res.statusCode = 503;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('Cadence build missing. Run "npm run build" first.');
}

export function startCadenceServer(options = {}) {
  const port = options.port ?? PORT;
  const host = options.host ?? HOST;
  const distDir = path.resolve(options.distDir ?? DIST_DIR);
  const indexHtml = path.join(distDir, 'index.html');
  const silent = Boolean(options.silent);

  const server = http.createServer(async (req, res) => {
    try {
      const addr = server.address();
      const activePort = typeof addr === 'object' && addr ? addr.port : port;
      const parsed = new URL(req.url ?? '/', `http://localhost:${activePort}`);
      if (parsed.pathname.startsWith('/api/')) {
        await handleApi(parsed, res);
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

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const addr = server.address();
      const activePort = typeof addr === 'object' && addr ? addr.port : port;
      const displayHost = host && host !== '0.0.0.0' && host !== '::' ? host : 'localhost';
      const url = `http://${displayHost}:${activePort}`;
      if (!silent) {
        console.log(`Cadence v1.0.0 running at ${url}`);
        if (!fs.existsSync(indexHtml)) {
          console.warn('Warning: dist/index.html not found. Run "npm run build" before opening the app.');
        }
      }
      resolve({ server, port: activePort, url });
    });
  });
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  void startCadenceServer();
}
