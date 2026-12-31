import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { isLikelyMusicVideo, scoreOfficialMusicVideo } from './musicFilter.mjs';

const execFileAsync = promisify(execFile);

const IOS_USER_AGENT =
  'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)';
const ANDROID_VR_USER_AGENT =
  'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const STREAM_CACHE_TTL_MS = 25 * 60 * 1000;
const STREAM_CACHE_MAX_ENTRIES = 80;

/** @type {Map<string, { expiresAt: number, value: any }>} */
const streamCache = new Map();

export function clearStreamCache() {
  streamCache.clear();
}

export function invalidateCachedStream(videoId) {
  const id = String(videoId || '').trim();
  if (id) streamCache.delete(id);
}

function isValidVideoId(videoId) {
  return typeof videoId === 'string' && /^[a-zA-Z0-9_-]{6,16}$/.test(videoId.trim());
}

function getCachedStream(videoId) {
  const entry = streamCache.get(videoId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    streamCache.delete(videoId);
    return null;
  }
  return entry.value;
}

function setCachedStream(videoId, value) {
  if (streamCache.size >= STREAM_CACHE_MAX_ENTRIES) {
    const oldestKey = streamCache.keys().next().value;
    if (oldestKey) streamCache.delete(oldestKey);
  }
  streamCache.set(videoId, {
    expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
    value,
  });
}

function pickBestAudioFormat(adaptiveFormats, muxedFormats) {
  const withUrl = (list) =>
    (Array.isArray(list) ? list : []).filter(
      (f) => f && typeof f.url === 'string' && f.url.startsWith('http'),
    );

  const adaptive = withUrl(adaptiveFormats);
  const byBitrateDesc = (a, b) =>
    (Number(b.averageBitrate || b.bitrate || 0) - Number(a.averageBitrate || a.bitrate || 0));

  const mp4Audio = adaptive
    .filter((f) => typeof f.mimeType === 'string' && f.mimeType.toLowerCase().startsWith('audio/mp4'))
    .sort(byBitrateDesc);
  if (mp4Audio.length > 0) {
    return { url: mp4Audio[0].url, mimeType: 'audio/mp4', format: mp4Audio[0] };
  }

  const webmAudio = adaptive
    .filter((f) => typeof f.mimeType === 'string' && f.mimeType.toLowerCase().startsWith('audio/webm'))
    .sort(byBitrateDesc);
  if (webmAudio.length > 0) {
    return { url: webmAudio[0].url, mimeType: 'audio/webm', format: webmAudio[0] };
  }

  const anyAudio = adaptive
    .filter((f) => typeof f.mimeType === 'string' && f.mimeType.toLowerCase().startsWith('audio/'))
    .sort(byBitrateDesc);
  if (anyAudio.length > 0) {
    const baseMime = anyAudio[0].mimeType.split(';')[0].trim();
    return { url: anyAudio[0].url, mimeType: baseMime || 'audio/mp4', format: anyAudio[0] };
  }

  const muxed = withUrl(muxedFormats).sort(byBitrateDesc);
  if (muxed.length > 0) {
    const baseMime = String(muxed[0].mimeType || 'video/mp4').split(';')[0].trim();
    return { url: muxed[0].url, mimeType: baseMime || 'video/mp4', format: muxed[0] };
  }

  return null;
}

function pickBestVideoFormat(adaptiveFormats, muxedFormats, maxHeight = 0) {
  const withUrl = (list) =>
    (Array.isArray(list) ? list : []).filter(
      (f) => f && typeof f.url === 'string' && f.url.startsWith('http'),
    );

  const withinCap = (list) => {
    if (!maxHeight) return list;
    const capped = list.filter((f) => {
      const h = Number(f.height || 0);
      return h > 0 && h <= maxHeight;
    });
    return capped.length > 0 ? capped : list;
  };

  const adaptiveMp4 = withinCap(
    withUrl(adaptiveFormats).filter(
      (f) => typeof f.mimeType === 'string' && f.mimeType.toLowerCase().startsWith('video/mp4'),
    ),
  );

  const scoreVideo = (f) => {
    const h = Number(f.height || 0);
    const mime = String(f.mimeType || '').toLowerCase();
    const isAvc = mime.includes('avc1');
    let score = 0;
    if (isAvc) score += 10_000;
    if (h === 1080) score += 5_000;
    else if (h === 720) score += 4_800;
    else if (h >= 480 && h < 720) score += 3_000 + h;
    else if (h > 1080) score += 2_500;
    else score += h;
    score += Math.min(999, Math.round(Number(f.bitrate || 0) / 10_000));
    return score;
  };

  if (adaptiveMp4.length > 0) {
    adaptiveMp4.sort((a, b) => scoreVideo(b) - scoreVideo(a));
    return { url: adaptiveMp4[0].url, mimeType: 'video/mp4', format: adaptiveMp4[0] };
  }

  const muxedMp4 = withinCap(
    withUrl(muxedFormats).filter(
      (f) => typeof f.mimeType === 'string' && f.mimeType.toLowerCase().startsWith('video/mp4'),
    ),
  );
  if (muxedMp4.length > 0) {
    muxedMp4.sort((a, b) => scoreVideo(b) - scoreVideo(a));
    return { url: muxedMp4[0].url, mimeType: 'video/mp4', format: muxedMp4[0] };
  }

  return null;
}

function detectStaticTrack(videoDetails) {
  const author = String(videoDetails?.author || '');
  const title = String(videoDetails?.title || '');
  const desc = String(videoDetails?.shortDescription || '');
  if (/-\s*topic$/i.test(author.trim())) return true;
  if (/provided to youtube/i.test(desc) || /auto-generated by youtube/i.test(desc)) return true;
  if (/provided to youtube/i.test(title)) return true;
  return false;
}

async function resolveWithYtDlp(videoId, mode = 'audio') {
  try {
    const format =
      mode === 'video'
        ? 'bestvideo[ext=mp4][vcodec^=avc1][height<=1080]/bestvideo[ext=mp4][height<=1080]/best[ext=mp4]'
        : 'bestaudio[ext=m4a]/bestaudio';
    const { stdout } = await execFileAsync(
      'yt-dlp',
      [
        '-f',
        format,
        '-g',
        '--no-playlist',
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      { timeout: 8000, windowsHide: true },
    );
    const firstUrl = String(stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => /^https?:\/\//i.test(line));
    if (!firstUrl) return null;
    if (mode === 'video') {
      return { url: firstUrl, mimeType: 'video/mp4' };
    }
    const isWebm = /mime=audio(?:%2F|\/)webm|\.webm/i.test(firstUrl);
    return {
      url: firstUrl,
      mimeType: isWebm ? 'audio/webm' : 'audio/mp4',
    };
  } catch {
    // yt-dlp not installed, timed out, or failed
    return null;
  }
}

export async function resolveYouTubeStreams(videoId, options = {}) {
  const id = String(videoId || '').trim();
  if (!isValidVideoId(id)) {
    return {
      videoId: id,
      audioUrl: null,
      audioMime: 'audio/mp4',
      videoUrl: null,
      videoMime: 'video/mp4',
      durationSec: 0,
      playableInEmbed: true,
      isStaticTrack: false,
    };
  }

  if (!options.bypassCache) {
    const cached = getCachedStream(id);
    if (cached) return cached;
  }

  const fetchImpl = options.fetchImpl || fetch;
  let audioUrl = null;
  let audioMime = 'audio/mp4';
  let videoUrl = null;
  let videoLiteUrl = null;
  let videoMime = 'video/mp4';
  let durationSec = 0;
  let playableInEmbed = true;
  let isStaticTrack = false;

  try {
    const res = await fetchImpl('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': IOS_USER_AGENT,
        'X-YouTube-Client-Name': '5',
        'X-YouTube-Client-Version': '20.10.4',
      },
      body: JSON.stringify({
        videoId: id,
        context: {
          client: {
            clientName: 'IOS',
            clientVersion: '20.10.4',
            deviceMake: 'Apple',
            deviceModel: 'iPhone16,2',
            hl: 'en',
            gl: 'US',
          },
        },
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const videoDetails = data?.videoDetails || {};
      const playability = data?.playabilityStatus || {};
      const streamingData = data?.streamingData || {};

      playableInEmbed = playability.playableInEmbed !== false;
      isStaticTrack = detectStaticTrack(videoDetails);

      const parsedLen = Number.parseInt(String(videoDetails.lengthSeconds || '0'), 10);
      if (Number.isFinite(parsedLen) && parsedLen > 0) {
        durationSec = parsedLen;
      }

      const bestAudio = pickBestAudioFormat(
        streamingData.adaptiveFormats,
        streamingData.formats,
      );
      if (bestAudio) {
        audioUrl = bestAudio.url;
        audioMime = bestAudio.mimeType;
        if (!durationSec && bestAudio.format?.approxDurationMs) {
          const ms = Number(bestAudio.format.approxDurationMs);
          if (Number.isFinite(ms) && ms > 0) durationSec = Math.round(ms / 1000);
        }
      }

      const bestVideo = pickBestVideoFormat(
        streamingData.adaptiveFormats,
        streamingData.formats,
      );
      if (bestVideo) {
        videoUrl = bestVideo.url;
        videoMime = bestVideo.mimeType;
      }
      const liteVideo = pickBestVideoFormat(
        streamingData.adaptiveFormats,
        streamingData.formats,
        720,
      );
      if (liteVideo) {
        videoLiteUrl = liteVideo.url;
      }
    }
  } catch {
    // Fall through to yt-dlp fallback
  }

  // Fallback InnerTube client (ANDROID_VR) when IOS omits direct video/audio URLs on official VEVO/label clips
  if (!videoUrl || !audioUrl) {
    try {
      const vrRes = await fetchImpl('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': ANDROID_VR_USER_AGENT,
          'X-YouTube-Client-Name': '28',
          'X-YouTube-Client-Version': '1.60.19',
        },
        body: JSON.stringify({
          videoId: id,
          context: {
            client: {
              clientName: 'ANDROID_VR',
              clientVersion: '1.60.19',
              deviceMake: 'Oculus',
              deviceModel: 'Quest 3',
              osName: 'Android',
              osVersion: '12L',
              hl: 'en',
              gl: 'US',
            },
          },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      });
      if (vrRes.ok) {
        const vrData = await vrRes.json();
        const vrStreaming = vrData?.streamingData || {};
        if (!audioUrl) {
          const bestAudio = pickBestAudioFormat(vrStreaming.adaptiveFormats, vrStreaming.formats);
          if (bestAudio) {
            audioUrl = bestAudio.url;
            audioMime = bestAudio.mimeType;
          }
        }
        if (!videoUrl) {
          const bestVideo = pickBestVideoFormat(vrStreaming.adaptiveFormats, vrStreaming.formats);
          if (bestVideo) {
            videoUrl = bestVideo.url;
            videoMime = bestVideo.mimeType;
          }
        }
        if (!videoLiteUrl) {
          const liteVideo = pickBestVideoFormat(vrStreaming.adaptiveFormats, vrStreaming.formats, 720);
          if (liteVideo) {
            videoLiteUrl = liteVideo.url;
          }
        }
        if (!durationSec && vrData?.videoDetails?.lengthSeconds) {
          const parsedLen = Number.parseInt(String(vrData.videoDetails.lengthSeconds), 10);
          if (Number.isFinite(parsedLen) && parsedLen > 0) durationSec = parsedLen;
        }
      }
    } catch {
      // Fall through to yt-dlp fallback
    }
  }

  if (!options.skipYtDlp) {
    if (!audioUrl) {
      const fallback = await resolveWithYtDlp(id, 'audio');
      if (fallback) {
        audioUrl = fallback.url;
        audioMime = fallback.mimeType;
      }
    }
    if (!videoUrl) {
      const fallbackVid = await resolveWithYtDlp(id, 'video');
      if (fallbackVid) {
        videoUrl = fallbackVid.url;
        videoMime = fallbackVid.mimeType;
      }
    }
  }

  const result = {
    videoId: id,
    audioUrl,
    audioMime,
    videoUrl,
    videoLiteUrl: videoLiteUrl || videoUrl,
    videoMime,
    durationSec,
    playableInEmbed,
    isStaticTrack,
  };

  if (audioUrl || videoUrl) {
    setCachedStream(id, result);
  }

  return result;
}

export async function resolveFallbackPreviewAudio(query, options = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return null;
  const fetchImpl = options.fetchImpl || fetch;

  try {
    const dzRes = await fetchImpl(
      `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=3`,
    );
    if (dzRes.ok) {
      const data = await dzRes.json();
      const preview = (data?.data || []).find((item) => typeof item?.preview === 'string' && item.preview)?.preview;
      if (preview) {
        return { url: preview, contentType: 'audio/mpeg' };
      }
    }
  } catch {
    // ignore and try iTunes
  }

  try {
    const itRes = await fetchImpl(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=3`,
    );
    if (itRes.ok) {
      const data = await itRes.json();
      const preview = (data?.results || []).find(
        (item) => typeof item?.previewUrl === 'string' && item.previewUrl,
      )?.previewUrl;
      if (preview) {
        return { url: preview, contentType: 'audio/mp4' };
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export async function proxyMediaRange(
  req,
  res,
  targetUrl,
  fallbackContentType = 'audio/mp4',
  options = {},
) {
  let parsedUrl;
  try {
    parsedUrl = new URL(targetUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('Unsupported protocol');
    }
  } catch {
    if (!options.returnFalseOnUpstreamError && !res.headersSent) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Invalid upstream media URL' }));
    }
    return false;
  }

  const fetchImpl = options.fetchImpl || fetch;
  const controller = new AbortController();
  let clientClosed = false;

  const abortUpstream = () => {
    clientClosed = true;
    try {
      controller.abort();
    } catch {
      // ignore
    }
  };

  const onResClose = () => {
    if (!res.writableEnded) abortUpstream();
  };
  res.on?.('close', onResClose);

  const isGoogleVideo = parsedUrl.hostname.endsWith('googlevideo.com');
  const upstreamHeaders = {
    'User-Agent': isGoogleVideo ? IOS_USER_AGENT : BROWSER_USER_AGENT,
    Accept: '*/*',
  };

  const GOOGLEVIDEO_CHUNK_BYTES = 2 * 1024 * 1024;
  const rangeHeader =
    typeof req.headers?.range === 'string' && req.headers.range.trim()
      ? req.headers.range.trim()
      : '';
  if (isGoogleVideo) {
    // YouTube googlevideo.com rejects open-ended Range: bytes=0- (and missing Range) with HTTP 403;
    // cap open-ended ranges to bounded 2 MB chunks so Chromium <audio>/<video> streams 206 natively.
    const openMatch = /^bytes=(\d+)-$/.exec(rangeHeader);
    if (openMatch) {
      const start = Number(openMatch[1]);
      upstreamHeaders.Range = `bytes=${start}-${start + GOOGLEVIDEO_CHUNK_BYTES - 1}`;
    } else if (rangeHeader) {
      upstreamHeaders.Range = rangeHeader;
    } else {
      upstreamHeaders.Range = `bytes=0-${GOOGLEVIDEO_CHUNK_BYTES - 1}`;
    }
  } else if (rangeHeader) {
    upstreamHeaders.Range = rangeHeader;
  }

  try {
    const upstream = await fetchImpl(parsedUrl.toString(), {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (clientClosed || res.destroyed || res.writableEnded) {
      await upstream.body?.cancel?.().catch(() => {});
      return true;
    }

    if (upstream.status === 416) {
      res.statusCode = 416;
      res.setHeader('Accept-Ranges', 'bytes');
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.end();
      await upstream.body?.cancel?.().catch(() => {});
      return true;
    }

    if (!upstream.ok && upstream.status !== 206) {
      await upstream.body?.cancel?.().catch(() => {});
      if (options.returnFalseOnUpstreamError) {
        return false;
      }
      if (!res.headersSent) {
        res.statusCode = upstream.status >= 400 ? upstream.status : 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: `Upstream media error (${upstream.status})` }));
      }
      return false;
    }

    res.statusCode = upstream.status === 206 ? 206 : 200;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', upstream.headers.get('content-type') || fallbackContentType);
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    res.setHeader('Cache-Control', 'private, max-age=300');

    if (req.method === 'HEAD' || !upstream.body) {
      await upstream.body?.cancel?.().catch(() => {});
      res.end();
      return true;
    }

    const nodeStream =
      typeof upstream.body.getReader === 'function'
        ? Readable.fromWeb(upstream.body)
        : upstream.body;

    await new Promise((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        resolve();
      };

      const onClientGone = () => {
        if (typeof nodeStream.destroy === 'function') {
          nodeStream.destroy();
        }
        done();
      };

      res.once?.('close', onClientGone);
      res.once?.('error', onClientGone);
      nodeStream.once?.('error', () => {
        if (!res.writableEnded && !res.destroyed) {
          res.destroy();
        }
        done();
      });
      res.once?.('finish', done);

      nodeStream.pipe(res);
    });

    return true;
  } catch (err) {
    if (clientClosed || err?.name === 'AbortError') {
      return true;
    }
    if (options.returnFalseOnUpstreamError) {
      return false;
    }
    if (!res.headersSent && !res.destroyed && !res.writableEnded) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Media stream proxy failed' }));
    }
    return false;
  } finally {
    res.off?.('close', onResClose);
  }
}

export function cleanLyricsMetadata({ artist = '', title = '' }) {
  const stripTags = (str) =>
    String(str || '')
      .replace(
        /\s*[\(\[][^\)\]]*\b(?:official(?:\s+music)?\s+video|official\s+audio|official\s+lyric(?:s)?\s+video|lyric(?:s)?\s+video|lyrics|visualizer|visualiser|audio|music\s+video|video\s+oficial|hd|4k|hq|explicit|clean|remastered(?:\s+\d{4})?|prod\.?[^\)\]]*)\b[^\)\]]*[\)\]]/gi,
        '',
      )
      .replace(/\s*[\(\[](?:feat\.?|ft\.?|featuring)\s+[^\)\]]+[\)\]]/gi, '')
      .replace(/\s*\|\s*(?:official(?:\s+music)?\s+video|official\s+audio|lyrics|visualizer).*$/i, '')
      .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

  let cleanedArtist = String(artist || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s+VEVO$/i, '')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|featuring)\s+[^\)\]]+[\)\]]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  let cleanedTitle = stripTags(title);

  const genericArtists = new Set(['youtube', 'unknown artist', 'cadence', 'local file', '']);
  if (genericArtists.has(cleanedArtist.toLowerCase())) {
    const split = cleanedTitle.split(/\s+[-–—]\s+/);
    if (split.length >= 2 && split[0].length <= 48) {
      cleanedArtist = split[0].replace(/\s*-\s*Topic$/i, '').trim();
      cleanedTitle = stripTags(split.slice(1).join(' - '));
    }
  } else if (cleanedArtist && cleanedTitle.toLowerCase().startsWith(`${cleanedArtist.toLowerCase()} - `)) {
    cleanedTitle = cleanedTitle.slice(cleanedArtist.length + 3).trim();
  }

  return {
    artist: cleanedArtist,
    title: cleanedTitle || String(title || '').trim(),
  };
}

function formatCandidateLabel(item) {
  const track = item.trackName || item.name || 'Track';
  const artist = item.artistName || '';
  const dur = Number(item.duration || 0);
  const mins = dur > 0 ? `${Math.floor(dur / 60)}:${String(Math.round(dur % 60)).padStart(2, '0')}` : '';
  return [artist ? `${artist} – ${track}` : track, mins].filter(Boolean).join(' · ');
}

export async function fetchAutoLyrics({ artist = '', title = '', durationSec = 0 } = {}, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const cleaned = cleanLyricsMetadata({ artist, title });
  const targetDuration = Number(durationSec) || 0;

  if (!cleaned.title) {
    return { syncedLyrics: null, plainLyrics: null, candidates: [] };
  }

  const candidateMap = new Map();
  let directSynced = null;
  let directPlain = null;
  let directDurationDiff = Infinity;

  // 1. Try exact lrclib /api/get
  if (cleaned.artist) {
    try {
      const getParams = new URLSearchParams({
        track_name: cleaned.title,
        artist_name: cleaned.artist,
      });
      if (targetDuration > 0) {
        getParams.set('duration', String(Math.round(targetDuration)));
      }
      const res = await fetchImpl(`https://lrclib.net/api/get?${getParams.toString()}`, {
        headers: { 'User-Agent': 'Cadence/1.2.1' },
      });
      if (res.ok) {
        const item = await res.json();
        if (item && typeof item === 'object') {
          if (typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim()) {
            directSynced = item.syncedLyrics.trim();
            directDurationDiff =
              targetDuration > 0 && item.duration
                ? Math.abs(Number(item.duration) - targetDuration)
                : 0;
            const cid = item.id ?? `get-${cleaned.artist}-${cleaned.title}`;
            candidateMap.set(String(cid), {
              id: cid,
              label: formatCandidateLabel(item),
              syncedLyrics: directSynced,
              durationDiff: directDurationDiff,
            });
          }
          if (typeof item.plainLyrics === 'string' && item.plainLyrics.trim()) {
            directPlain = item.plainLyrics.trim();
          }
        }
      }
    } catch {
      // ignore and fall through to search
    }
  }

  // 2. Search lrclib for ranked synced & plain candidates
  let bestSearchPlain = null;
  try {
    const queryStr = [cleaned.artist, cleaned.title].filter(Boolean).join(' ');
    const res = await fetchImpl(
      `https://lrclib.net/api/search?q=${encodeURIComponent(queryStr)}`,
      { headers: { 'User-Agent': 'Cadence/1.2.1' } },
    );
    if (res.ok) {
      const items = await res.json();
      if (Array.isArray(items)) {
        const ranked = items
          .map((item, idx) => {
            const dur = Number(item?.duration || 0);
            const durationDiff =
              targetDuration > 0 && dur > 0 ? Math.abs(dur - targetDuration) : 1000 + idx;
            return { item, durationDiff, idx };
          })
          .sort((a, b) => a.durationDiff - b.durationDiff || a.idx - b.idx);

        for (const { item, durationDiff } of ranked) {
          if (!bestSearchPlain && typeof item?.plainLyrics === 'string' && item.plainLyrics.trim()) {
            bestSearchPlain = item.plainLyrics.trim();
          }
          if (typeof item?.syncedLyrics === 'string' && item.syncedLyrics.trim()) {
            const cid = item.id ?? `search-${candidateMap.size}`;
            if (!candidateMap.has(String(cid))) {
              candidateMap.set(String(cid), {
                id: cid,
                label: formatCandidateLabel(item),
                syncedLyrics: item.syncedLyrics.trim(),
                durationDiff,
              });
            }
          }
        }
      }
    }
  } catch {
    // ignore
  }

  const rankedCandidates = Array.from(candidateMap.values())
    .sort((a, b) => a.durationDiff - b.durationDiff)
    .slice(0, 8)
    .map(({ id, label, syncedLyrics }) => ({ id, label, syncedLyrics }));

  const syncedLyrics =
    rankedCandidates[0]?.syncedLyrics || directSynced || null;
  let plainLyrics = directPlain || bestSearchPlain || null;

  // 3. Fallback to api.lyrics.ovh for plain lyrics if nothing found
  if (!syncedLyrics && !plainLyrics && cleaned.artist) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const ovhRes = await fetchImpl(
          `https://api.lyrics.ovh/v1/${encodeURIComponent(cleaned.artist)}/${encodeURIComponent(cleaned.title)}`,
          { signal: controller.signal },
        );
        if (ovhRes.ok) {
          const ovhData = await ovhRes.json();
          if (typeof ovhData?.lyrics === 'string' && ovhData.lyrics.trim()) {
            plainLyrics = ovhData.lyrics.trim();
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // ignore
    }
  }

  return {
    syncedLyrics,
    plainLyrics,
    candidates: rankedCandidates,
  };
}

function parseDurationText(text) {
  if (!text) return 180;
  const parts = String(text)
    .split(':')
    .map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 180;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 180;
}

async function searchYouTubeVideosRaw(query, limit = 8, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          'Accept-Language': 'en-US,en;q=0.9',
        },
      },
    );
    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
    if (!match) return [];
    const data = JSON.parse(match[1]);
    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];

    const results = [];
    const seen = new Set();
    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents ?? [];
      for (const item of items) {
        const v = item?.videoRenderer;
        if (!v?.videoId || seen.has(v.videoId)) continue;
        if (!v.lengthText?.simpleText) continue;
        const durationSec = parseDurationText(v.lengthText.simpleText);
        const rawTitle = v.title?.runs?.map((r) => r.text ?? '').join('') ?? 'Untitled';
        const channel = v.ownerText?.runs?.[0]?.text ?? 'YouTube';
        if (!isLikelyMusicVideo(rawTitle, channel, durationSec)) continue;

        seen.add(v.videoId);
        const cleaned = cleanLyricsMetadata({ artist: channel, title: rawTitle });
        const thumb = `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

        results.push({
          id: `ytv-${v.videoId}`,
          title: cleaned.title || rawTitle,
          artist: cleaned.artist || 'YouTube',
          youtubeVideoId: v.videoId,
          posterUrl: `/api/thumb?url=${encodeURIComponent(thumb)}`,
          durationSec,
          source: 'youtube',
          _officialScore: scoreOfficialMusicVideo(rawTitle, channel, query),
        });

        if (results.length >= limit) return results;
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function searchItunesMusicVideosRaw(query, limit = 6, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=musicVideo&entity=musicVideo&limit=${limit}`,
    );
    if (!res.ok) return [];
    const data = await res.json();
    return (data?.results ?? [])
      .filter((r) => Boolean(r?.previewUrl && r?.trackName))
      .map((r, idx) => {
        const rawArt = String(r.artworkUrl100 || '').replace(/100x100bb/i, '600x600bb');
        return {
          id: `mv-${r.trackId ?? idx}`,
          title: String(r.trackName).trim(),
          artist: String(r.artistName || query).trim(),
          videoUrl: r.previewUrl,
          posterUrl: rawArt ? `/api/thumb?url=${encodeURIComponent(rawArt)}` : '',
          durationSec: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : 30,
          source: 'itunes',
        };
      });
  } catch {
    return [];
  }
}

export async function searchMultiSourceVideos(query, options = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const fetchImpl = options.fetchImpl || fetch;

  const [ytOfficial, ytVisualizer, itunesVideos] = await Promise.all([
    searchYouTubeVideosRaw(`${q} official music video`, 8, fetchImpl),
    searchYouTubeVideosRaw(`${q} official video`, 6, fetchImpl),
    searchItunesMusicVideosRaw(q, 6, fetchImpl),
  ]);

  const seenYt = new Set();
  const mergedYt = [];
  for (const item of [...ytOfficial, ...ytVisualizer]) {
    if (seenYt.has(item.youtubeVideoId)) continue;
    seenYt.add(item.youtubeVideoId);
    mergedYt.push(item);
  }
  mergedYt.sort((a, b) => (b._officialScore ?? 0) - (a._officialScore ?? 0));
  const cleanYt = mergedYt.slice(0, 10).map(({ _officialScore, ...rest }) => rest);

  return [...cleanYt, ...itunesVideos];
}
