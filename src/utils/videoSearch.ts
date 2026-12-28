import { VideoWallpaperItem } from '../types';

const videoCache = new Map<string, VideoWallpaperItem[]>();

/**
 * Fetches real full-length matching music videos via /api/video (YouTube — covers
 * every artist worldwide including Romanian trap, underground, and international),
 * with automatic fallback to Apple iTunes Music Video search if needed.
 */
export async function searchMusicVideos(
  query: string,
  signal?: AbortSignal,
): Promise<VideoWallpaperItem[]> {
  const key = query.trim().toLowerCase();
  if (key.length < 2) return [];
  if (videoCache.has(key)) return videoCache.get(key)!;

  try {
    const res = await fetch(`/api/video?q=${encodeURIComponent(query.trim())}`, { signal });
    if (res.ok) {
      const data = (await res.json()) as {
        videos?: Array<{
          id: string;
          title: string;
          artist: string;
          youtubeVideoId: string;
          posterUrl?: string;
        }>;
      };
      const items: VideoWallpaperItem[] = (data.videos ?? [])
        .filter((v) => Boolean(v.youtubeVideoId))
        .map((v) => ({
          id: v.id,
          title: v.title,
          artist: v.artist,
          youtubeVideoId: v.youtubeVideoId,
          posterUrl: v.posterUrl,
          source: 'music-video',
        }));
      if (items.length > 0) {
        videoCache.set(key, items);
        return items;
      }
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  // Fallback to iTunes Music Video API
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query.trim())}&media=musicVideo&entity=musicVideo&limit=8`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{
      trackId?: number;
      trackName?: string;
      artistName?: string;
      previewUrl?: string;
      artworkUrl100?: string;
    }>;
  };
  const items: VideoWallpaperItem[] = (data.results ?? [])
    .filter((r) => Boolean(r.previewUrl))
    .map((r) => ({
      id: `mv-${r.trackId ?? Math.random().toString(36).slice(2, 8)}`,
      title: (r.trackName ?? 'Music Video').trim(),
      artist: (r.artistName ?? query).trim(),
      videoUrl: r.previewUrl!,
      posterUrl: r.artworkUrl100?.replace(/100x100bb/i, '600x600bb'),
      source: 'music-video',
    }));

  if (items.length > 0) videoCache.set(key, items);
  return items;
}

export const DEMO_VIDEO_QUERIES: Record<string, string> = {
  'amber-avenue': 'The Weeknd Blinding Lights',
  'neon-horizon': 'Daft Punk Instant Crush',
  'velvet-orbit': 'Frank Ocean Nights',
  'emerald-static': 'Billie Eilish Bad Guy',
  'solar-drift': 'Tame Impala The Less I Know',
  'cobalt-echo': 'Travis Scott Goosebumps',
  'terracotta-haze': 'SZA Kill Bill',
};
