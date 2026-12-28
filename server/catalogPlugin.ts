import type { Plugin } from 'vite';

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

  const data = JSON.parse(match[1]) as {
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
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    })
  ).text();

  const ym = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
  if (!ym) throw new Error('Could not read YouTube playlist (make sure it is Public or Unlisted)');
  const data = JSON.parse(ym[1]) as {
    metadata?: { playlistMetadataRenderer?: { title?: string } };
  };
  const name = data?.metadata?.playlistMetadataRenderer?.title || `YouTube Playlist`;
  const renderers: Array<Record<string, unknown>> = [];
  collectYouTubePlaylistRenderers(data, renderers);

  const seen = new Set<string>();
  const tracks: UnifiedTrackResult[] = [];
  for (const r of renderers) {
    const videoId = typeof r.videoId === 'string' ? r.videoId : '';
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);

    const titleObj = r.title as { runs?: Array<{ text?: string }>; simpleText?: string } | undefined;
    const rawTitle =
      titleObj?.runs?.map((x) => x.text ?? '').join('') || titleObj?.simpleText || 'Untitled Track';
    const byline = r.shortBylineText as { runs?: Array<{ text?: string }> } | undefined;
    const channel = byline?.runs?.[0]?.text || 'YouTube';
    const lenSec = typeof r.lengthSeconds === 'string' ? parseInt(r.lengthSeconds, 10) : NaN;
    const lenText = (r.lengthText as { simpleText?: string } | undefined)?.simpleText;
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

export function catalogPlugin(): Plugin {
  return {
    name: 'cadence-catalog-middleware',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const reqUrl = req.url ?? '';
        if (!reqUrl.startsWith('/api/')) {
          next();
          return;
        }

        const parsed = new URL(reqUrl, 'http://localhost');

        // 1. Universal music search
        if (parsed.pathname === '/api/search') {
          const q = (parsed.searchParams.get('q') ?? '').trim();
          const source = (parsed.searchParams.get('source') ?? 'all').toLowerCase();
          if (q.length < 2) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ results: [] }));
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

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ results: [...yt, ...dz, ...am] }));
          } catch (err) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ results: [], error: String(err) }));
          }
          return;
        }

        // 2. Live music-video search for any artist/song
        if (parsed.pathname === '/api/video') {
          const q = (parsed.searchParams.get('q') ?? '').trim();
          if (q.length < 2) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ videos: [] }));
            return;
          }
          try {
            const yt = await searchYouTubeRaw(`${q} official video`, 10);
            const videos: UnifiedVideoResult[] = yt
              .filter((r) => Boolean(r.youtubeVideoId))
              .map((r) => ({
                id: `ytv-${r.youtubeVideoId}`,
                title: r.title,
                artist: r.artist,
                youtubeVideoId: r.youtubeVideoId!,
                posterUrl: r.coverUrl,
                durationSec: r.durationSec,
              }));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ videos }));
          } catch (err) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ videos: [], error: String(err) }));
          }
          return;
        }

        // 3. Import playlist from YouTube / YouTube Music, Spotify, or Deezer URL
        if (parsed.pathname === '/api/import-playlist') {
          const targetUrl = (parsed.searchParams.get('url') ?? '').trim();
          if (!targetUrl) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Missing playlist URL' }));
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

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ...result, source }));
          } catch (err) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: (err as Error).message || 'Playlist import failed' }));
          }
          return;
        }

        // 4. Resolve a single Artist + Track to a full-length YouTube video on demand
        if (parsed.pathname === '/api/resolve-track') {
          const q = (parsed.searchParams.get('q') ?? '').trim();
          if (q.length < 2) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ track: null }));
            return;
          }
          try {
            const first = (await searchYouTubeRaw(q, 1))[0] ?? null;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ track: first }));
          } catch {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ track: null }));
          }
          return;
        }

        // 5. SSRF-safe thumbnail proxy for CORS-clean canvas Album Color extraction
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

        next();
      });
    },
  };
}
