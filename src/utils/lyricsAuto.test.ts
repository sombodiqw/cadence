import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanTrackQuery,
  clearLyricsCache,
  fetchLyricsCandidates,
  plainLyricsToLines,
} from './lyricsAuto';

afterEach(() => {
  clearLyricsCache();
  vi.restoreAllMocks();
});

describe('cleanTrackQuery', () => {
  it('strips YouTube video, audio, lyrics, visualizer, and resolution tags', () => {
    expect(cleanTrackQuery('The Weeknd - Topic', 'Blinding Lights (Official Video)')).toEqual({
      artist: 'The Weeknd',
      title: 'Blinding Lights',
    });

    expect(cleanTrackQuery('Daft Punk', 'Instant Crush [Official Music Video] (HD) [4K]')).toEqual({
      artist: 'Daft Punk',
      title: 'Instant Crush',
    });

    expect(cleanTrackQuery('Dua Lipa', 'Levitating (Official Audio) [Lyrics]')).toEqual({
      artist: 'Dua Lipa',
      title: 'Levitating',
    });

    expect(cleanTrackQuery('Tame Impala', 'Borderline (Visualizer) | Official Video')).toEqual({
      artist: 'Tame Impala',
      title: 'Borderline',
    });
  });

  it('strips featuring credits and duplicate leading artist prefixes', () => {
    expect(
      cleanTrackQuery('Daft Punk', 'Daft Punk - Get Lucky (feat. Pharrell Williams) (Official Video)'),
    ).toEqual({
      artist: 'Daft Punk',
      title: 'Get Lucky',
    });

    expect(cleanTrackQuery('Calvin Harris ft. Dua Lipa', 'One Kiss ft. Dua Lipa')).toEqual({
      artist: 'Calvin Harris',
      title: 'One Kiss',
    });
  });

  it('preserves clean artist and title strings unchanged', () => {
    expect(cleanTrackQuery('Radiohead', 'Weird Fishes / Arpeggi')).toEqual({
      artist: 'Radiohead',
      title: 'Weird Fishes / Arpeggi',
    });
  });
});

describe('plainLyricsToLines', () => {
  it('distributes plain lyrics evenly across track duration in ascending order', () => {
    const raw = `
First line of the verse

Second line of the verse
Third line into chorus
Fourth final line
`;
    const lines = plainLyricsToLines(raw, 200);
    expect(lines).toHaveLength(4);
    expect(lines.map((l) => l.text)).toEqual([
      'First line of the verse',
      'Second line of the verse',
      'Third line into chorus',
      'Fourth final line',
    ]);

    for (let i = 1; i < lines.length; i++) {
      expect(lines[i].timeSec).toBeGreaterThan(lines[i - 1].timeSec);
    }
    expect(lines[0].timeSec).toBeGreaterThanOrEqual(0);
    expect(lines[lines.length - 1].timeSec).toBeLessThanOrEqual(200);

    // Verify even spacing
    const gap1 = lines[1].timeSec - lines[0].timeSec;
    const gap2 = lines[2].timeSec - lines[1].timeSec;
    expect(gap1).toBeCloseTo(gap2, 1);
  });

  it('handles empty and single-line plain lyrics gracefully', () => {
    expect(plainLyricsToLines('   \n\n  ', 180)).toEqual([]);
    const single = plainLyricsToLines('Just one line', 120);
    expect(single).toHaveLength(1);
    expect(single[0].text).toBe('Just one line');
    expect(single[0].timeSec).toBeGreaterThanOrEqual(0);
    expect(single[0].timeSec).toBeLessThan(120);
  });
});

describe('fetchLyricsCandidates', () => {
  it('deduplicates concurrent in-flight fetches, ranks by duration, and caches results', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/lyrics')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(
        JSON.stringify([
          {
            id: 101,
            trackName: 'Blinding Lights',
            artistName: 'The Weeknd',
            duration: 245,
            syncedLyrics: '[00:05.00] Extended mix line',
          },
          {
            id: 202,
            trackName: 'Blinding Lights',
            artistName: 'The Weeknd',
            duration: 200,
            syncedLyrics: '[00:02.00] Radio edit line',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const track = {
      id: 't1',
      artist: 'The Weeknd - Topic',
      title: 'Blinding Lights (Official Video)',
      durationSec: 201,
    };

    const [a, b] = await Promise.all([
      fetchLyricsCandidates(track),
      fetchLyricsCandidates(track),
    ]);

    expect(a).toHaveLength(2);
    expect(a[0].id).toBe(202);
    expect(b[0].id).toBe(202);
    // 1 call to /api/lyrics + 1 fallback call to lrclib.net (shared across both callers)
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Subsequent call hits cache without extra network requests
    const c = await fetchLyricsCandidates(track);
    expect(c[0].id).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to plain lyrics distributed over duration when no synced lyrics exist', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/lyrics')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(
        JSON.stringify([
          {
            id: 303,
            trackName: 'Acoustic Demo',
            artistName: 'Indie Artist',
            duration: 180,
            syncedLyrics: null,
            plainLyrics: 'Line one\nLine two\nLine three',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = await fetchLyricsCandidates({
      id: 't2',
      artist: 'Indie Artist',
      title: 'Acoustic Demo',
      durationSec: 180,
    });

    expect(results).toHaveLength(1);
    expect(results[0].lines).toHaveLength(3);
    expect(results[0].lines[1].timeSec).toBeGreaterThan(results[0].lines[0].timeSec);
  });
});
