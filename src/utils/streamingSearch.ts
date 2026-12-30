import { MusicSource, Track } from '../types';
import { deterministicPalette } from './colorExtract';

interface ApiSearchRow {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number;
  durationSec: number;
  coverUrl: string;
  source: 'youtube' | 'deezer' | 'apple';
  audioUrl?: string;
  youtubeVideoId?: string;
  externalUrl?: string;
  isPreview?: boolean;
}

export interface ArtistSummary {
  id: string;
  name: string;
  imageUrl: string;
  fans: number;
  albumsCount?: number;
  genre?: string;
  source: 'deezer' | 'apple' | 'youtube';
}

export interface ArtistRelease {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  releaseDate: string;
  year: number;
  recordType: 'album' | 'ep' | 'single';
  trackCount?: number;
  explicit?: boolean;
  source: 'deezer' | 'apple';
}

export interface ArtistProfileData {
  artist: ArtistSummary;
  topTracks: Track[];
  albums: ArtistRelease[];
  eps: ArtistRelease[];
  singles: ArtistRelease[];
  feats: Track[];
  relatedArtists: ArtistSummary[];
}

export interface AlbumTracklistData {
  album: ArtistRelease;
  tracks: Track[];
}

function mapApiRowToTrack(r: ApiSearchRow): Track {
  const palette = deterministicPalette(`${r.artist}-${r.title}-${r.album}`);
  return {
    id: r.id,
    title: r.title,
    artist: r.artist,
    album: r.album,
    year: r.year || new Date().getFullYear(),
    durationSec: r.durationSec || 180,
    coverUrl: r.coverUrl,
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    backdropGradient: palette.backdropGradient,
    source: r.source,
    audioUrl: r.audioUrl,
    youtubeVideoId: r.youtubeVideoId,
    externalUrl: r.externalUrl,
    isPreview: Boolean(r.isPreview),
    lyrics: [],
    liked: false,
  };
}

/**
 * Universal live catalog search via Cadence's local Vite middleware:
 * - YouTube (every artist worldwide — Romanian trap, underground, international — FULL-LENGTH + live official video)
 * - Deezer (clean studio metadata + square covers)
 * - Apple Music (RO + global)
 * Falls back gracefully to direct iTunes search if run as a static bundle without middleware.
 */
export async function searchStreamingCatalogWithArtists(
  query: string,
  preferredSource: MusicSource,
  signal?: AbortSignal,
): Promise<{ tracks: Track[]; artists: ArtistSummary[] }> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { tracks: [], artists: [] };

  try {
    const res = await fetch(
      `/api/search?q=${encodeURIComponent(trimmed)}&source=${encodeURIComponent(preferredSource)}`,
      { signal },
    );
    if (res.ok) {
      const data = (await res.json()) as {
        results?: ApiSearchRow[];
        artists?: ArtistSummary[];
      };
      return {
        tracks: (data.results ?? []).map(mapApiRowToTrack),
        artists: Array.isArray(data.artists) ? data.artists : [],
      };
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  const tracks = await searchStreamingCatalog(trimmed, preferredSource, signal);
  return { tracks, artists: [] };
}

export async function fetchArtistProfile(
  params: { name?: string; id?: string; source?: string },
  signal?: AbortSignal,
): Promise<ArtistProfileData> {
  const qs = new URLSearchParams();
  if (params.name) qs.set('name', params.name);
  if (params.id) qs.set('id', params.id);
  if (params.source) qs.set('source', params.source);
  const res = await fetch(`/api/artist?${qs.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(res.status === 404 ? 'Artist not found' : `Artist lookup failed (${res.status})`);
  }
  const data = (await res.json()) as {
    artist: ArtistSummary;
    topTracks?: ApiSearchRow[];
    albums?: ArtistRelease[];
    eps?: ArtistRelease[];
    singles?: ArtistRelease[];
    feats?: ApiSearchRow[];
    relatedArtists?: ArtistSummary[];
  };
  return {
    artist: data.artist,
    topTracks: (data.topTracks ?? []).map(mapApiRowToTrack),
    albums: data.albums ?? [],
    eps: data.eps ?? [],
    singles: data.singles ?? [],
    feats: (data.feats ?? []).map(mapApiRowToTrack),
    relatedArtists: data.relatedArtists ?? [],
  };
}

export async function fetchAlbumTracklist(
  id: string,
  source: 'deezer' | 'apple' = 'deezer',
  signal?: AbortSignal,
): Promise<AlbumTracklistData> {
  const res = await fetch(
    `/api/album?id=${encodeURIComponent(id)}&source=${encodeURIComponent(source)}`,
    { signal },
  );
  if (!res.ok) {
    throw new Error(`Album lookup failed (${res.status})`);
  }
  const data = (await res.json()) as {
    album: ArtistRelease;
    tracks?: ApiSearchRow[];
  };
  return {
    album: data.album,
    tracks: (data.tracks ?? []).map(mapApiRowToTrack),
  };
}

export async function searchStreamingCatalog(
  query: string,
  preferredSource: MusicSource,
  signal?: AbortSignal,
): Promise<Track[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  try {
    const res = await fetch(
      `/api/search?q=${encodeURIComponent(trimmed)}&source=${encodeURIComponent(preferredSource)}`,
      { signal },
    );
    if (res.ok) {
      const data = (await res.json()) as { results?: ApiSearchRow[] };
      return (data.results ?? []).map(mapApiRowToTrack);
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  // Static fallback: multi-region Apple/iTunes
  const fallbackRes = await fetch(
    `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&country=RO&media=music&entity=song&limit=18`,
    { signal },
  );
  if (!fallbackRes.ok) throw new Error(`Catalog search failed (${fallbackRes.status})`);
  const fallbackData = (await fallbackRes.json()) as {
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
  return (fallbackData.results ?? [])
    .filter((r) => Boolean(r.trackName && r.artistName && r.previewUrl))
    .map((r) => {
      const title = r.trackName!.trim();
      const artist = r.artistName!.trim();
      const album = (r.collectionName ?? 'Single').trim();
      const palette = deterministicPalette(`${artist}-${title}-${album}`);
      return {
        id: `am-${r.trackId ?? Math.random().toString(36).slice(2, 8)}`,
        title,
        artist,
        album,
        year: r.releaseDate ? new Date(r.releaseDate).getFullYear() || 2025 : 2025,
        durationSec: 30,
        coverUrl: (r.artworkUrl100 ?? '').replace(/100x100bb/i, '600x600bb'),
        accentHex: palette.accentHex,
        secondaryHex: palette.secondaryHex,
        backdropGradient: palette.backdropGradient,
        source: 'apple',
        audioUrl: r.previewUrl,
        externalUrl: r.trackViewUrl,
        isPreview: true,
        lyrics: [],
        liked: false,
      };
    });
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?.*v=|music\.youtube\.com\/watch\?.*v=)([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = re.exec(trimmed);
    if (m) return m[1];
  }
  return null;
}

export function parseDirectStreamUrl(input: string): {
  isDirectAudio: boolean;
  youtubeVideoId: string | null;
  platform: MusicSource | null;
  searchHint: string | null;
} {
  const trimmed = input.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return { isDirectAudio: false, youtubeVideoId: null, platform: null, searchHint: null };
  }
  const ytId = extractYouTubeVideoId(trimmed);
  if (ytId) {
    return { isDirectAudio: false, youtubeVideoId: ytId, platform: 'youtube', searchHint: null };
  }
  if (/\.(mp3|wav|ogg|m4a|flac|aac)(\?.*)?$/i.test(trimmed)) {
    return { isDirectAudio: true, youtubeVideoId: null, platform: 'local', searchHint: null };
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes('spotify.com')) return { isDirectAudio: false, youtubeVideoId: null, platform: 'spotify', searchHint: trimmed };
  if (lower.includes('music.apple.com')) return { isDirectAudio: false, youtubeVideoId: null, platform: 'apple', searchHint: trimmed };
  if (lower.includes('soundcloud.com')) return { isDirectAudio: false, youtubeVideoId: null, platform: 'soundcloud', searchHint: trimmed };
  if (lower.includes('music.amazon.')) return { isDirectAudio: false, youtubeVideoId: null, platform: 'amazon', searchHint: trimmed };
  return { isDirectAudio: false, youtubeVideoId: null, platform: null, searchHint: null };
}
