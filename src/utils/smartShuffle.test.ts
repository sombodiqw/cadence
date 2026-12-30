import { describe, expect, it, vi } from 'vitest';
import { IDLE_TRACK, Track } from '../types';
import {
  deduplicateSmartTracks,
  fetchSmartNextTracks,
  getTopSeedArtists,
  ListeningHistoryEntry,
  pickSmartNextIndex,
  popBackHistory,
  pushBackHistory,
  recordTrackPlay,
} from './smartShuffle';

function makeTrack(overrides: Partial<Track>): Track {
  return {
    ...IDLE_TRACK,
    id: 'yt-abc12345678',
    title: 'Midnight Drive',
    artist: 'Aerozen',
    album: 'Nocturne',
    youtubeVideoId: 'abc12345678',
    source: 'youtube',
    ...overrides,
  };
}

describe('smartShuffle utilities', () => {
  it('records track plays, increments playCount on repeats, and caps at 120 entries', () => {
    const t1 = makeTrack({ id: 'yt-11111111111', youtubeVideoId: '11111111111', title: 'One', artist: 'Alpha' });
    const t2 = makeTrack({ id: 'yt-22222222222', youtubeVideoId: '22222222222', title: 'Two', artist: 'Beta' });

    let history = recordTrackPlay([], IDLE_TRACK, 1, 1000);
    expect(history).toHaveLength(0);

    history = recordTrackPlay(history, t1, 0.9, 1000);
    history = recordTrackPlay(history, t2, 0.5, 2000);
    history = recordTrackPlay(history, t1, 1.0, 3000);

    expect(history).toHaveLength(2);
    expect(history[0].trackId).toBe(t1.id);
    expect(history[0].playCount).toBe(2);
    expect(history[0].completedRatio).toBeCloseTo(0.95, 5);
    expect(history[0].playedAt).toBe(3000);

    // Cap at 120
    let bigHistory: ListeningHistoryEntry[] = [];
    for (let i = 0; i < 135; i++) {
      const id = `yt-vid${String(i).padStart(8, '0')}`;
      bigHistory = recordTrackPlay(
        bigHistory,
        makeTrack({ id, youtubeVideoId: id.slice(3), title: `Song ${i}` }),
        1,
        10_000 + i,
      );
    }
    expect(bigHistory).toHaveLength(120);
    expect(bigHistory[0].title).toBe('Song 134');
  });

  it('weights top seed artists by playCount, recency decay, completion ratio, and likes', () => {
    const now = 1_700_000_000_000;
    const dayMs = 24 * 60 * 60 * 1000;

    const history: ListeningHistoryEntry[] = [
      // Old plays should decay heavily
      {
        trackId: 't-old',
        title: 'Old Hit',
        artist: 'Stale Artist',
        album: 'Old',
        coverUrl: '',
        playedAt: now - 60 * dayMs,
        playCount: 10,
        liked: false,
        completedRatio: 1,
      },
      // Recent skipped artist gets penalized by low completionRatio
      {
        trackId: 't-skip',
        title: 'Skipped Song',
        artist: 'Skipped Artist',
        album: 'Skip',
        coverUrl: '',
        playedAt: now - 1 * dayMs,
        playCount: 3,
        liked: false,
        completedRatio: 0.05,
      },
      // Recent liked artist with full listens should rank #1
      {
        trackId: 't-fav',
        title: 'Favorite',
        artist: 'Top Artist',
        album: 'Fav',
        coverUrl: '',
        playedAt: now - 0.5 * dayMs,
        playCount: 5,
        liked: true,
        completedRatio: 0.98,
      },
      // Generic artists must be ignored
      {
        trackId: 't-gen',
        title: 'Clip',
        artist: 'YouTube',
        album: 'YT',
        coverUrl: '',
        playedAt: now,
        playCount: 50,
        liked: true,
        completedRatio: 1,
      },
    ];

    const seeds = getTopSeedArtists(history, 'Current Vibe', 4, now);
    expect(seeds[0]).toBe('Top Artist');
    expect(seeds).not.toContain('YouTube');
    expect(seeds).toContain('Current Vibe');
    expect(seeds.indexOf('Top Artist')).toBeLessThan(seeds.indexOf('Skipped Artist'));
    expect(seeds.indexOf('Skipped Artist')).toBeLessThan(seeds.indexOf('Stale Artist'));
  });

  it('deduplicates candidates by videoId, yt- prefix, and normalized artist+title', () => {
    const current = makeTrack({
      id: 'yt-curr1111111',
      youtubeVideoId: 'curr1111111',
      artist: 'The Weeknd',
      title: 'Blinding Lights',
    });

    const candidates: Track[] = [
      // Same as current by videoId
      makeTrack({ id: 'yt-curr1111111', youtubeVideoId: 'curr1111111', artist: 'The Weeknd', title: 'Blinding Lights' }),
      // Already in queue (passed without yt- prefix)
      makeTrack({ id: 'yt-queued22222', youtubeVideoId: 'queued22222', artist: 'Daft Punk', title: 'Instant Crush' }),
      // Duplicate of current by normalized title (with Official Video suffix)
      makeTrack({ id: 'yt-diff3333333', youtubeVideoId: 'diff3333333', artist: 'The Weeknd', title: 'Blinding Lights (Official Video)' }),
      // Fresh unique track
      makeTrack({ id: 'yt-fresh444444', youtubeVideoId: 'fresh444444', artist: 'Kavinsky', title: 'Nightcall' }),
      // Duplicate of fresh track by normalized artist+title
      makeTrack({ id: 'yt-fresh555555', youtubeVideoId: 'fresh555555', artist: 'Kavinsky', title: 'Nightcall [Lyrics]' }),
    ];

    const result = deduplicateSmartTracks(candidates, ['queued22222'], current);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('yt-fresh444444');
  });

  it('scopes fetchSmartNextTracks to the active track and queue artists instead of unrelated history', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ tracks: [] }), { status: 200 }),
    );
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ results: [] }), { status: 200 }),
    );

    const current = makeTrack({
      id: 'yt-curr1111111',
      youtubeVideoId: 'curr1111111',
      artist: 'Deftones',
      title: 'Sextape',
    });
    const queueTrack = makeTrack({
      id: 'yt-q2222222222',
      youtubeVideoId: 'q2222222222',
      artist: 'Loathe',
      title: 'Is It Really You?',
    });
    const unrelatedHistory: ListeningHistoryEntry[] = [
      {
        trackId: 'yt-old99999999',
        title: 'Pop Hit',
        artist: 'Unrelated Pop Star',
        album: 'Pop',
        coverUrl: '',
        playedAt: Date.now(),
        playCount: 25,
        liked: true,
        completedRatio: 1,
      },
    ];

    try {
      await fetchSmartNextTracks({
        currentTrack: current,
        history: unrelatedHistory,
        queueTracks: [current, queueTrack],
        existingQueueIds: [current.id, queueTrack.id],
      });

      const firstUrl = new URL(String(fetchSpy.mock.calls[0]?.[0]), 'http://localhost');
      expect(firstUrl.pathname).toBe('/api/smart-next');
      expect(firstUrl.searchParams.get('artist')).toBe('Deftones');
      expect(firstUrl.searchParams.get('seedArtists')).toBe('Deftones,Loathe');
      expect(firstUrl.searchParams.get('seedArtists')).not.toContain('Unrelated Pop Star');
      expect(firstUrl.searchParams.get('excludeIds')).not.toContain('yt-old99999999');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('picks artist-spaced, no-repeat, skip-aware next index in pickSmartNextIndex', () => {
    const queue: Track[] = [
      makeTrack({ id: 't0', artist: 'Artist A', album: 'Alb A', title: 'Song 1' }),
      makeTrack({ id: 't1', artist: 'Artist A', album: 'Alb A', title: 'Song 2' }),
      makeTrack({ id: 't2', artist: 'Skipped Artist', album: 'Alb S', title: 'Skipped' }),
      makeTrack({ id: 't3', artist: 'Artist B', album: 'Alb B', title: 'Loved Song', liked: true }),
      makeTrack({ id: 't4', artist: 'Artist C', album: 'Alb C', title: 'Already Played' }),
    ];

    const history: ListeningHistoryEntry[] = [
      {
        trackId: 't2',
        title: 'Skipped',
        artist: 'Skipped Artist',
        album: 'Alb S',
        coverUrl: '',
        playedAt: Date.now(),
        playCount: 2,
        completedRatio: 0.08,
      },
    ];

    const nextIdx = pickSmartNextIndex(queue, 0, {
      playedIds: new Set(['t0', 't4']),
      recentArtists: ['Artist A'],
      history,
      rng: () => 0,
    });

    // Must prefer Artist B (liked, unplayed, different artist) over same Artist A, skipped Artist, and already-played t4
    expect(nextIdx).toBe(3);
  });

  it('tracks shuffle back-navigation history in exact reverse play order and skips removed tracks', () => {
    const queue: Track[] = [
      makeTrack({ id: 't1', title: 'First' }),
      makeTrack({ id: 't2', title: 'Second' }),
      makeTrack({ id: 't3', title: 'Third' }),
      makeTrack({ id: 't4', title: 'Fourth' }),
    ];

    let stack: string[] = [];
    stack = pushBackHistory(stack, IDLE_TRACK.id);
    expect(stack).toEqual([]);

    // Played t1 -> t4 -> t2 (duplicate consecutive pushes ignored)
    stack = pushBackHistory(stack, 't1');
    stack = pushBackHistory(stack, 't1');
    stack = pushBackHistory(stack, 't4');
    stack = pushBackHistory(stack, 't-removed');
    expect(stack).toEqual(['t1', 't4', 't-removed']);

    // Pressing Back from t2 skips t-removed and returns t4, then t1
    const firstBack = popBackHistory(stack, queue, 't2');
    expect(firstBack.prevId).toBe('t4');
    expect(firstBack.nextStack).toEqual(['t1']);

    const secondBack = popBackHistory(firstBack.nextStack, queue, 't4');
    expect(secondBack.prevId).toBe('t1');
    expect(secondBack.nextStack).toEqual([]);

    const emptyBack = popBackHistory(secondBack.nextStack, queue, 't1');
    expect(emptyBack.prevId).toBeNull();
  });
});
