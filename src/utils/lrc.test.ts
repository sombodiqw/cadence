import { describe, expect, it } from 'vitest';
import { formatTime, getActiveLyricIndex, parseLrc } from './lrc';

describe('lrc utilities', () => {
  it('parses synced LRC timestamps and parenthetical adlibs', () => {
    const raw = `
[00:02.50] First line here (yeah)
[00:10.00] Second line without adlib
[01:05.25] Third line
`;
    const lines = parseLrc(raw);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual({ timeSec: 2.5, text: 'First line here', adlib: '(yeah)' });
    expect(lines[1]).toEqual({ timeSec: 10, text: 'Second line without adlib' });
    expect(lines[2].timeSec).toBeCloseTo(65.25, 2);
  });

  it('finds active lyric index with timing offset nudge', () => {
    const lines = [
      { timeSec: 2, text: 'Intro' },
      { timeSec: 8, text: 'Verse' },
      { timeSec: 15, text: 'Chorus' },
    ];
    expect(getActiveLyricIndex(lines, 1.5, 0)).toBe(-1);
    expect(getActiveLyricIndex(lines, 1.5, 600)).toBe(0);
    expect(getActiveLyricIndex(lines, 8.2, 0)).toBe(1);
    expect(getActiveLyricIndex(lines, 8.2, -500)).toBe(0);
  });

  it('formats durations safely', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(65)).toBe('01:05');
    expect(formatTime(-10)).toBe('00:00');
    expect(formatTime(Number.NaN)).toBe('00:00');
  });
});
