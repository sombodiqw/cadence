import { LyricLine } from '../types';
import { apiUrl } from './apiBase';
import { parseLrc } from './lrc';

export interface LyricsCandidate {
  id: string | number;
  label: string;
  lines: LyricLine[];
}

export interface LyricsTrackQuery {
  id: string;
  artist: string;
  title: string;
  durationSec?: number;
}

interface RawLyricsRow {
  id?: string | number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  lines?: LyricLine[];
  label?: string;
}

const BRACKET_NOISE_RE =
  /\s*[\(\[]\s*(?:(?:official\s*)?(?:music\s*|lyric\s*|hd\s*|4k\s*)?(?:video|audio|mv|visualizer|visualiser)|lyrics?(?:\s*video)?|audio\s*only|hd|4k|uhd|hq|1080p|720p|(?:feat\.?|ft\.?|featuring|prod\.?|with)\b[^\)\]]*)\s*[\)\]]/gi;

const PIPE_NOISE_RE =
  /\s*\|\s*(?:official\s*(?:music\s*)?(?:video|audio)|lyrics?(?:\s*video)?|visualizer|visualiser|hd|4k).*$/i;

const TRAILING_FEAT_RE = /\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i;

const TRAILING_TAG_RE =
  /\s*(?:[-–—]\s*)?(?:official\s*(?:music\s*)?(?:video|audio)|lyric\s*video|visualizer|visualiser|\b(?:hd|4k|uhd)\b)\s*$/i;

const TOPIC_SUFFIX_RE = /\s*[-–—]\s*topic\s*$/i;

const lyricsCache = new Map<string, LyricsCandidate[]>();
const inFlightRequests = new Map<string, Promise<LyricsCandidate[]>>();

function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips common YouTube/streaming noise tags ("(Official Video)", "- Topic",
 * "feat. ...", "HD", "4K", etc.) to maximize synced lyrics match rates.
 */
export function cleanTrackQuery(artist: string, title: string): { artist: string; title: string } {
  const rawArtist = collapseSpaces(artist);
  const rawTitle = collapseSpaces(title);

  let cleanedArtist = rawArtist
    .replace(TOPIC_SUFFIX_RE, '')
    .replace(BRACKET_NOISE_RE, '')
    .replace(TRAILING_FEAT_RE, '');
  cleanedArtist = collapseSpaces(cleanedArtist.replace(/[-–—|]+\s*$/, ''));

  let cleanedTitle = rawTitle
    .replace(PIPE_NOISE_RE, '')
    .replace(BRACKET_NOISE_RE, '');

  // Iteratively strip trailing tags in case multiple appear (e.g. "Song feat. X Official Video 4K")
  let prev = '';
  while (cleanedTitle !== prev) {
    prev = cleanedTitle;
    cleanedTitle = cleanedTitle
      .replace(TRAILING_TAG_RE, '')
      .replace(TRAILING_FEAT_RE, '')
      .replace(BRACKET_NOISE_RE, '')
      .replace(/\s*[-–—|]+\s*$/, '')
      .trim();
  }

  // Strip duplicate leading "Artist - " prefix from titles when artist is known
  if (cleanedArtist) {
    const prefixRe = new RegExp(`^${escapeRegExp(cleanedArtist)}\\s*[-–—:]\\s+`, 'i');
    const stripped = cleanedTitle.replace(prefixRe, '').trim();
    if (stripped) {
      cleanedTitle = stripped;
    }
  }

  cleanedTitle = collapseSpaces(cleanedTitle);

  return {
    artist: cleanedArtist || rawArtist,
    title: cleanedTitle || rawTitle,
  };
}

/**
 * Converts plain (unsynced) lyrics into evenly spaced LyricLine entries across
 * the track duration so users still get readable timed lyrics instead of an empty stage.
 */
export function plainLyricsToLines(plainLyrics: string, durationSec?: number): LyricLine[] {
  const textLines = plainLyrics
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (textLines.length === 0) return [];

  const hasDuration = typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0;
  const totalSec = hasDuration ? Math.max(10, durationSec) : Math.max(30, textLines.length * 4);

  if (textLines.length === 1) {
    const t = Math.round(Math.min(4, totalSec * 0.05) * 100) / 100;
    return [{ timeSec: t, text: textLines[0] }];
  }

  const startSec = Math.min(6, totalSec * 0.05);
  const endSec = Math.max(startSec + 1, totalSec * 0.94);
  const step = (endSec - startSec) / (textLines.length - 1);

  return textLines.map((text, idx) => ({
    timeSec: Math.round((startSec + step * idx) * 100) / 100,
    text,
  }));
}

function makeCacheKey(artist: string, title: string): string {
  const cleaned = cleanTrackQuery(artist, title);
  return `${cleaned.artist.toLowerCase()}::${cleaned.title.toLowerCase()}`;
}

export function getCachedLyricsCandidates(track: Pick<LyricsTrackQuery, 'artist' | 'title'>): LyricsCandidate[] | null {
  const key = makeCacheKey(track.artist, track.title);
  return lyricsCache.get(key) ?? null;
}

export function clearLyricsCache(): void {
  lyricsCache.clear();
  inFlightRequests.clear();
}

function extractRawRows(payload: unknown): RawLyricsRow[] {
  if (!payload || typeof payload !== 'object') return [];
  if (Array.isArray(payload)) {
    return payload.filter((item): item is RawLyricsRow => Boolean(item) && typeof item === 'object');
  }
  const obj = payload as Record<string, unknown>;
  for (const field of ['candidates', 'results', 'items', 'rows', 'data']) {
    if (Array.isArray(obj[field])) {
      return (obj[field] as unknown[]).filter(
        (item): item is RawLyricsRow => Boolean(item) && typeof item === 'object',
      );
    }
  }
  if ('syncedLyrics' in obj || 'plainLyrics' in obj || 'lines' in obj) {
    return [obj as RawLyricsRow];
  }
  return [];
}

function isValidLyricLineArray(lines: unknown): lines is LyricLine[] {
  return (
    Array.isArray(lines) &&
    lines.length > 0 &&
    lines.every(
      (item) =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as LyricLine).timeSec === 'number' &&
        typeof (item as LyricLine).text === 'string',
    )
  );
}

function rankRows(
  rows: RawLyricsRow[],
  cleaned: { artist: string; title: string },
  durationSec?: number,
): RawLyricsRow[] {
  const targetDur = typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : null;
  const targetArtist = cleaned.artist.toLowerCase();

  const scoreRow = (row: RawLyricsRow): number => {
    let penalty = 0;
    if (targetDur !== null) {
      if (typeof row.duration === 'number' && Number.isFinite(row.duration) && row.duration > 0) {
        penalty += Math.abs(row.duration - targetDur);
      } else {
        penalty += 18;
      }
    }
    if (targetArtist && typeof row.artistName === 'string') {
      const rowArtist = row.artistName.toLowerCase();
      if (!rowArtist.includes(targetArtist) && !targetArtist.includes(rowArtist)) {
        penalty += 12;
      }
    }
    return penalty;
  };

  return [...rows].sort((a, b) => scoreRow(a) - scoreRow(b));
}

function buildCandidates(
  rows: RawLyricsRow[],
  track: LyricsTrackQuery,
  cleaned: { artist: string; title: string },
): LyricsCandidate[] {
  const ranked = rankRows(rows, cleaned, track.durationSec);
  const syncedCandidates: LyricsCandidate[] = [];
  const plainCandidates: LyricsCandidate[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < ranked.length; i++) {
    const row = ranked[i];
    const baseId = row.id ?? `row-${i}`;
    const baseLabel =
      row.label ||
      `${row.trackName ?? track.title}${row.albumName || row.artistName ? ` · ${row.albumName ?? row.artistName}` : ''}`.trim();

    let syncedLines: LyricLine[] = [];
    if (typeof row.syncedLyrics === 'string' && row.syncedLyrics.trim()) {
      syncedLines = parseLrc(row.syncedLyrics);
    } else if (isValidLyricLineArray(row.lines)) {
      syncedLines = row.lines;
    }

    if (syncedLines.length > 0) {
      const dedupeKey = `s:${syncedLines.length}:${syncedLines[0].text}:${syncedLines[0].timeSec}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        syncedCandidates.push({
          id: baseId,
          label: baseLabel,
          lines: syncedLines,
        });
      }
      continue;
    }

    if (typeof row.plainLyrics === 'string' && row.plainLyrics.trim()) {
      const lines = plainLyricsToLines(row.plainLyrics, row.duration ?? track.durationSec);
      if (lines.length > 0) {
        const dedupeKey = `p:${lines.length}:${lines[0].text}`;
        if (!seen.has(dedupeKey)) {
          seen.add(dedupeKey);
          plainCandidates.push({
            id: `${baseId}-plain`,
            label: `${baseLabel} · Plain`,
            lines,
          });
        }
      }
    }
  }

  return syncedCandidates.length > 0 ? syncedCandidates : plainCandidates;
}

async function fetchJsonSafe(url: string): Promise<{ ok: boolean; rows: RawLyricsRow[] }> {
  try {
    const res = await fetch(url);
    if (!res.ok) return { ok: false, rows: [] };
    const data: unknown = await res.json();
    return { ok: true, rows: extractRawRows(data) };
  } catch {
    return { ok: false, rows: [] };
  }
}

async function fetchUpstreamCandidates(
  track: LyricsTrackQuery,
  cleaned: { artist: string; title: string },
): Promise<{ candidates: LyricsCandidate[]; reachedUpstream: boolean }> {
  let reachedUpstream = false;

  // 1. Try same-origin / LAN /api/lyrics first
  const localParams = new URLSearchParams();
  if (cleaned.artist) localParams.set('artist', cleaned.artist);
  if (cleaned.title) localParams.set('title', cleaned.title);
  if (track.durationSec && Number.isFinite(track.durationSec) && track.durationSec > 0) {
    localParams.set('duration', String(Math.round(track.durationSec)));
  }

  const localResult = await fetchJsonSafe(apiUrl(`/api/lyrics?${localParams.toString()}`));
  if (localResult.ok) {
    reachedUpstream = true;
    const fromLocal = buildCandidates(localResult.rows, track, cleaned);
    if (fromLocal.length > 0) {
      return { candidates: fromLocal, reachedUpstream: true };
    }
  }

  // 2. Fall back directly to LRCLIB search: cleaned "artist title", then cleaned "title"
  const queries: string[] = [];
  const combined = collapseSpaces(`${cleaned.artist} ${cleaned.title}`);
  if (combined) queries.push(combined);
  if (cleaned.title && cleaned.title.toLowerCase() !== combined.toLowerCase()) {
    queries.push(cleaned.title);
  }

  const collectedRows: RawLyricsRow[] = [];
  for (const query of queries) {
    const params = new URLSearchParams({ q: query });
    const lrcResult = await fetchJsonSafe(`https://lrclib.net/api/search?${params.toString()}`);
    if (lrcResult.ok) {
      reachedUpstream = true;
      collectedRows.push(...lrcResult.rows);
      // Stop early once we have at least one true synced candidate
      const hasSynced = lrcResult.rows.some(
        (r) => (typeof r.syncedLyrics === 'string' && parseLrc(r.syncedLyrics).length > 0) || isValidLyricLineArray(r.lines),
      );
      if (hasSynced) break;
    }
  }

  return {
    candidates: buildCandidates(collectedRows, track, cleaned),
    reachedUpstream,
  };
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

/**
 * Fetches ranked synced (or plain-fallback) lyrics candidates for a track.
 * Deduplicates concurrent in-flight requests and caches results by normalized artist::title.
 */
export async function fetchLyricsCandidates(
  track: LyricsTrackQuery,
  signal?: AbortSignal,
  options?: { force?: boolean },
): Promise<Array<{ id: string | number; label: string; lines: LyricLine[] }>> {
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }

  const cleaned = cleanTrackQuery(track.artist, track.title);
  if (!cleaned.title && !cleaned.artist) return [];

  const key = `${cleaned.artist.toLowerCase()}::${cleaned.title.toLowerCase()}`;

  if (!options?.force && lyricsCache.has(key)) {
    return lyricsCache.get(key)!;
  }

  let shared = !options?.force ? inFlightRequests.get(key) : undefined;
  if (!shared) {
    shared = fetchUpstreamCandidates(track, cleaned)
      .then(({ candidates, reachedUpstream }) => {
        if (candidates.length > 0 || reachedUpstream) {
          lyricsCache.set(key, candidates);
        }
        return candidates;
      })
      .finally(() => {
        if (inFlightRequests.get(key) === shared) {
          inFlightRequests.delete(key);
        }
      });
    inFlightRequests.set(key, shared);
  }

  return raceWithSignal(shared, signal);
}
