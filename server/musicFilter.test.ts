import { describe, expect, it } from 'vitest';
import { isLikelyMusicVideo, parseIso8601DurationSec } from './musicFilter.mjs';

describe('musicFilter', () => {
  it('parses ISO-8601 YouTube durations into seconds', () => {
    expect(parseIso8601DurationSec('PT3M42S')).toBe(222);
    expect(parseIso8601DurationSec('PT1H2M5S')).toBe(3725);
    expect(parseIso8601DurationSec('PT28S')).toBe(28);
    expect(parseIso8601DurationSec('')).toBe(0);
  });

  it('enforces YouTube Music categoryId=10 when provided', () => {
    expect(
      isLikelyMusicVideo('The Weeknd - Blinding Lights', 'TheWeekndVEVO', 200, { categoryId: '10' }),
    ).toBe(true);
    expect(
      isLikelyMusicVideo('The Weeknd - Blinding Lights', 'Some Channel', 200, { categoryId: '20' }),
    ).toBe(false);
    expect(
      isLikelyMusicVideo('My Daily Vlog', 'Creator', 240, { categoryId: '22' }),
    ).toBe(false);
  });

  it('rejects short clips (<45s) and non-music videos in strict mode', () => {
    expect(isLikelyMusicVideo('Cool Artist - Track', 'Artist - Topic', 29)).toBe(false);
    expect(isLikelyMusicVideo('Random Tech Review 2026', 'TechChannel', 320, { strict: true })).toBe(false);
    expect(isLikelyMusicVideo('Just a random clip', 'RandomUser', 180, { strict: true })).toBe(false);
    expect(isLikelyMusicVideo('Daft Punk - Instant Crush (Official Video)', 'Daft Punk', 338, { strict: true })).toBe(true);
  });
});
