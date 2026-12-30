import { Track } from '../types';
import { deterministicPalette } from './colorExtract';

export interface ListeningHistoryEntry {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  durationSec?: number;
  youtubeVideoId?: string;
  coverUrl: string;
  playedAt: number;
  playCount: number;
  liked?: boolean;
  completedRatio?: number;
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

const HISTORY_STORAGE_KEY = 'cadence.listeningHistory.v1';
const MAX_HISTORY_ENTRIES = 120;

const GENERIC_ARTISTS = new Set([
  '',
  'youtube',
  'unknown artist',
  'local file',
  'cadence',
  'search music or connect an account',
]);

function normalizeKey(artist: string, title: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
      .replace(/\b(?:feat|ft|featuring)\.?\b.*$/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return `${clean(artist)}::${clean(title)}`;
}

function buildExcludeSet(ids: string[]): Set<string> {
  const set = new Set<string>();
  for (const raw of ids) {
    const id = raw.trim();
    if (!id) continue;
    set.add(id);
    if (id.startsWith('yt-')) {
      set.add(id.slice(3));
    } else {
      set.add(`yt-${id}`);
    }
  }
  return set;
}

function mapApiRowToSmartTrack(row: ApiTrackRow): Track {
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
    addedBy: 'smart-shuffle',
  };
}

export function loadListeningHistory(): ListeningHistoryEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ListeningHistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES) : [];
  } catch {
    return [];
  }
}

export function saveListeningHistory(history: ListeningHistoryEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(history.slice(0, MAX_HISTORY_ENTRIES)),
    );
  } catch {
    // storage quota or private mode
  }
}

export function recordTrackPlay(
  history: ListeningHistoryEntry[],
  track: Track,
  completedRatio?: number,
  now = Date.now(),
): ListeningHistoryEntry[] {
  if (!track || !track.id || track.id === '__idle__') return history;

  const clampedRatio =
    typeof completedRatio === 'number' && Number.isFinite(completedRatio)
      ? Math.max(0, Math.min(1, completedRatio))
      : undefined;

  const existingIdx = history.findIndex(
    (entry) =>
      entry.trackId === track.id ||
      (Boolean(track.youtubeVideoId) && entry.youtubeVideoId === track.youtubeVideoId),
  );

  const validDurationSec =
    typeof track.durationSec === 'number' && Number.isFinite(track.durationSec) && track.durationSec > 0
      ? track.durationSec
      : undefined;

  let updatedEntry: ListeningHistoryEntry;
  if (existingIdx >= 0) {
    const prev = history[existingIdx];
    const blendedRatio =
      clampedRatio === undefined
        ? prev.completedRatio
        : prev.completedRatio === undefined
          ? clampedRatio
          : (prev.completedRatio + clampedRatio) / 2;
    updatedEntry = {
      ...prev,
      trackId: track.id,
      title: track.title || prev.title,
      artist: track.artist || prev.artist,
      album: track.album || prev.album,
      durationSec: validDurationSec ?? prev.durationSec,
      youtubeVideoId: track.youtubeVideoId ?? prev.youtubeVideoId,
      coverUrl: track.coverUrl || prev.coverUrl,
      playedAt: now,
      playCount: prev.playCount + 1,
      liked: track.liked ?? prev.liked,
      completedRatio: blendedRatio,
    };
  } else {
    updatedEntry = {
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      durationSec: validDurationSec,
      youtubeVideoId: track.youtubeVideoId,
      coverUrl: track.coverUrl,
      playedAt: now,
      playCount: 1,
      liked: track.liked,
      completedRatio: clampedRatio,
    };
  }

  const rest = existingIdx >= 0 ? history.filter((_, idx) => idx !== existingIdx) : history;
  return [updatedEntry, ...rest].slice(0, MAX_HISTORY_ENTRIES);
}

export function getTopSeedArtists(
  history: ListeningHistoryEntry[],
  currentArtist?: string,
  max = 4,
  now = Date.now(),
): string[] {
  const scores = new Map<string, { name: string; score: number }>();

  for (const entry of history) {
    const rawArtist = entry.artist?.trim() ?? '';
    const key = rawArtist.toLowerCase();
    if (GENERIC_ARTISTS.has(key)) continue;

    const ageDays = Math.max(0, (now - entry.playedAt) / (1000 * 60 * 60 * 24));
    const recencyDecay = Math.exp(-ageDays / 14);
    const playWeight = 1 + Math.min(Math.max(1, entry.playCount), 20) * 1.4;
    const completionFactor =
      entry.completedRatio === undefined
        ? 0.85
        : 0.35 + 0.9 * Math.max(0, Math.min(1, entry.completedRatio));
    const likeBoost = entry.liked ? 1.55 : 1.0;

    const delta = playWeight * recencyDecay * completionFactor * likeBoost;
    const prev = scores.get(key);
    if (prev) {
      prev.score += delta;
    } else {
      scores.set(key, { name: rawArtist, score: delta });
    }
  }

  const trimmedCurrent = currentArtist?.trim() ?? '';
  const currentKey = trimmedCurrent.toLowerCase();
  if (trimmedCurrent && !GENERIC_ARTISTS.has(currentKey)) {
    const prev = scores.get(currentKey);
    if (prev) {
      prev.score += 1.25;
    } else {
      scores.set(currentKey, { name: trimmedCurrent, score: 1.25 });
    }
  }

  return Array.from(scores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, max))
    .map((item) => item.name);
}

export function deduplicateSmartTracks(
  candidates: Track[],
  existingQueueIds: string[],
  currentTrack?: Track | null,
): Track[] {
  const excludeSet = buildExcludeSet(existingQueueIds);
  if (currentTrack?.id) {
    for (const id of buildExcludeSet([currentTrack.id])) excludeSet.add(id);
  }
  if (currentTrack?.youtubeVideoId) {
    for (const id of buildExcludeSet([currentTrack.youtubeVideoId])) excludeSet.add(id);
  }

  const seenKeys = new Set<string>();
  if (currentTrack?.artist && currentTrack?.title) {
    seenKeys.add(normalizeKey(currentTrack.artist, currentTrack.title));
  }

  const out: Track[] = [];
  const seenIds = new Set<string>();
  for (const track of candidates) {
    const vid = track.youtubeVideoId ?? '';
    if (excludeSet.has(track.id) || (vid && excludeSet.has(vid))) continue;
    if (seenIds.has(track.id) || (vid && seenIds.has(vid))) continue;
    const key = normalizeKey(track.artist, track.title);
    if (seenKeys.has(key)) continue;

    seenIds.add(track.id);
    if (vid) seenIds.add(vid);
    seenKeys.add(key);
    out.push(track);
  }
  return out;
}

/**
 * Apple Music / Deezer Flow inspired smart shuffle selector:
 * - No-repeat cycle until every track in the queue has been played
 * - Separates same artist & same album so artists never cluster back-to-back
 * - Weights by session feedback (boosts liked/completed tracks, demotes skipped ones)
 */
export function pickSmartNextIndex(
  tracks: Track[],
  activeIndex: number,
  options: {
    playedIds?: Set<string>;
    recentArtists?: string[];
    history?: ListeningHistoryEntry[];
    rng?: () => number;
  } = {},
): number {
  if (tracks.length <= 1) return 0;

  const current = activeIndex >= 0 && activeIndex < tracks.length ? tracks[activeIndex] : null;
  const playedIds = options.playedIds ?? new Set<string>();
  const recentArtists = (options.recentArtists ?? [])
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a && !GENERIC_ARTISTS.has(a));
  const currentArtist = current?.artist?.trim().toLowerCase() ?? '';
  const currentAlbum = current?.album?.trim().toLowerCase() ?? '';
  const rng = options.rng ?? Math.random;

  const historyByTrack = new Map<string, ListeningHistoryEntry>();
  const artistSkipPenalty = new Map<string, number>();
  for (const h of options.history ?? []) {
    historyByTrack.set(h.trackId, h);
    if (h.youtubeVideoId) historyByTrack.set(`yt-${h.youtubeVideoId}`, h);
    const aKey = h.artist?.trim().toLowerCase() ?? '';
    if (aKey && !GENERIC_ARTISTS.has(aKey) && h.completedRatio !== undefined && h.completedRatio < 0.25) {
      artistSkipPenalty.set(aKey, (artistSkipPenalty.get(aKey) ?? 0) + 1);
    }
  }

  let candidates: number[] = [];
  for (let i = 0; i < tracks.length; i++) {
    if (i === activeIndex) continue;
    if (!playedIds.has(tracks[i].id)) candidates.push(i);
  }
  // Full cycle completed: reset pool to all other tracks
  if (candidates.length === 0) {
    for (let i = 0; i < tracks.length; i++) {
      if (i !== activeIndex) candidates.push(i);
    }
  }

  const scored = candidates.map((idx) => {
    const t = tracks[idx];
    const artistKey = t.artist?.trim().toLowerCase() ?? '';
    const albumKey = t.album?.trim().toLowerCase() ?? '';
    let score = 10;

    // Strong artist & album separation (Apple Music / iPod Smart Shuffle rule)
    if (artistKey && !GENERIC_ARTISTS.has(artistKey)) {
      if (artistKey === currentArtist) score -= 6.5;
      const recIdx = recentArtists.lastIndexOf(artistKey);
      if (recIdx >= 0) {
        const distance = recentArtists.length - recIdx;
        if (distance === 1) score -= 4.0;
        else if (distance === 2) score -= 2.2;
        else if (distance === 3) score -= 1.0;
      }
      const skips = artistSkipPenalty.get(artistKey) ?? 0;
      if (skips > 0) score -= Math.min(2.5, skips * 0.9);
    }
    if (albumKey && albumKey === currentAlbum) {
      score -= 1.5;
    }

    // Session & history feedback (likes + listen completion ratio)
    if (t.liked) score += 1.6;
    const h = historyByTrack.get(t.id);
    if (h) {
      if (h.liked) score += 1.2;
      if (h.completedRatio !== undefined) {
        if (h.completedRatio >= 0.75) score += 0.9;
        else if (h.completedRatio < 0.25) score -= 2.4;
      }
    }

    // Small organic jitter so repeated sessions stay fresh
    score += rng() * 1.4;
    return { idx, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const topBand = scored.slice(0, Math.min(3, scored.length));
  return topBand[Math.floor(rng() * topBand.length)].idx;
}

/**
 * Push the track we are leaving onto the back-navigation stack (used by Shuffle + Previous).
 */
export function pushBackHistory(stack: string[], leavingId: string, maxSize = 100): string[] {
  if (!leavingId || leavingId === '__idle__') return stack;
  if (stack[stack.length - 1] === leavingId) return stack;
  const next = [...stack, leavingId];
  return next.length > maxSize ? next.slice(next.length - maxSize) : next;
}

/**
 * Pop the most recent playable track ID from the back-navigation stack that still exists in the queue
 * and is not the currently playing track.
 */
export function popBackHistory(
  stack: string[],
  tracks: Track[],
  activeId: string,
): { prevId: string | null; nextStack: string[] } {
  if (stack.length === 0 || tracks.length === 0) {
    return { prevId: null, nextStack: stack };
  }
  const validIds = new Set(tracks.map((t) => t.id));
  const nextStack = stack.slice();
  while (nextStack.length > 0) {
    const candidate = nextStack.pop()!;
    if (candidate !== activeId && validIds.has(candidate)) {
      return { prevId: candidate, nextStack };
    }
  }
  return { prevId: null, nextStack };
}

export async function fetchSmartNextTracks(params: {
  currentTrack?: Track | null;
  history: ListeningHistoryEntry[];
  existingQueueIds: string[];
  queueTracks?: Track[];
  limit?: number;
  signal?: AbortSignal;
}): Promise<Track[]> {
  const { currentTrack, history, existingQueueIds, queueTracks = [], limit = 6, signal } = params;
  const currentArtist = currentTrack?.artist?.trim() ?? '';
  const hasCurrentArtist = Boolean(currentArtist) && !GENERIC_ARTISTS.has(currentArtist.toLowerCase());

  // Scope Smart Shuffle to the currently playing track / current queue.
  // Only fall back to listening history when explicitly invoked without a current track (e.g. EmptyStage radio).
  const seedArtists = hasCurrentArtist
    ? Array.from(
        new Set(
          [
            currentArtist,
            ...queueTracks
              .map((t) => t.artist?.trim() ?? '')
              .filter((a) => a && !GENERIC_ARTISTS.has(a.toLowerCase())),
          ].slice(0, 4),
        ),
      )
    : getTopSeedArtists(history, currentArtist, 4);

  const combinedExclude = Array.from(
    new Set([
      ...existingQueueIds,
      ...(currentTrack?.id && currentTrack.id !== '__idle__' ? [currentTrack.id] : []),
      ...(currentTrack?.youtubeVideoId ? [currentTrack.youtubeVideoId] : []),
      ...(!hasCurrentArtist
        ? history
            .slice(0, 25)
            .flatMap((h) => (h.youtubeVideoId ? [h.trackId, h.youtubeVideoId] : [h.trackId]))
        : []),
    ]),
  ).slice(0, 60);

  const qs = new URLSearchParams();
  if (currentTrack?.youtubeVideoId) qs.set('videoId', currentTrack.youtubeVideoId);
  if (hasCurrentArtist) {
    qs.set('artist', currentArtist);
  }
  if (currentTrack?.title && currentTrack.id !== '__idle__') {
    qs.set('title', currentTrack.title);
  }
  if (seedArtists.length > 0) qs.set('seedArtists', seedArtists.join(','));
  if (combinedExclude.length > 0) qs.set('excludeIds', combinedExclude.join(','));
  qs.set('limit', String(limit));

  try {
    const res = await fetch(`/api/smart-next?${qs.toString()}`, { signal });
    if (res.ok) {
      const data = (await res.json()) as { tracks?: ApiTrackRow[] };
      const mapped = (data.tracks ?? []).map(mapApiRowToSmartTrack);
      const unique = deduplicateSmartTracks(mapped, existingQueueIds, currentTrack);
      if (unique.length > 0) return unique.slice(0, limit);
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  // Graceful fallback to /api/search using current artist (or top seed when idle)
  const fallbackSeed = hasCurrentArtist ? currentArtist : seedArtists[0] || '';
  if (!fallbackSeed || GENERIC_ARTISTS.has(fallbackSeed.toLowerCase())) return [];

  try {
    const searchRes = await fetch(
      `/api/search?q=${encodeURIComponent(`${fallbackSeed} music`)}&source=youtube`,
      { signal },
    );
    if (!searchRes.ok) return [];
    const searchData = (await searchRes.json()) as { results?: ApiTrackRow[] };
    const mapped = (searchData.results ?? []).map(mapApiRowToSmartTrack);
    return deduplicateSmartTracks(mapped, existingQueueIds, currentTrack).slice(0, limit);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return [];
  }
}
