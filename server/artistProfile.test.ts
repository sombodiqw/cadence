import { describe, expect, it } from 'vitest';
import {
  classifyReleaseType,
  extractPrimaryArtistName,
  normalizeArtistName,
} from './artistProfile.mjs';
import { parseBrowserSessionInput } from './privateAuth.mjs';

describe('artistProfile helpers', () => {
  it('normalizes artist names with diacritics and Topic suffix', () => {
    expect(normalizeArtistName('Șatra B.E.N.Z. - Topic')).toBe('satra b e n z');
    expect(normalizeArtistName('Marko Glass')).toBe('marko glass');
  });

  it('extracts primary artist from collaboration strings', () => {
    expect(extractPrimaryArtistName('Marko Glass x Bvcovia')).toBe('Marko Glass');
    expect(extractPrimaryArtistName('Travis Scott feat. Playboi Carti')).toBe('Travis Scott');
    expect(extractPrimaryArtistName('Drake, 21 Savage')).toBe('Drake');
    expect(extractPrimaryArtistName('Marko Glass - Topic')).toBe('Marko Glass');
  });

  it('classifies albums, EPs, and singles consistently', () => {
    expect(classifyReleaseType('album', 'BANDO 4')).toBe('album');
    expect(classifyReleaseType('ep', 'Summer Tape')).toBe('ep');
    expect(classifyReleaseType('single', 'Savana')).toBe('single');
    expect(classifyReleaseType('Album', 'Night Vibes - EP', 5)).toBe('ep');
    expect(classifyReleaseType('Album', 'Solo Drop - Single', 1)).toBe('single');
    expect(classifyReleaseType('', 'Untitled Tape', 4)).toBe('ep');
    expect(classifyReleaseType('', 'Full LP', 12)).toBe('album');
  });
});

describe('parseBrowserSessionInput', () => {
  it('extracts SAPISID from YouTube Music cURL command', () => {
    const curl = `curl 'https://music.youtube.com/youtubei/v1/browse' -H 'cookie: VISITOR_INFO1_LIVE=abc; SAPISID=123456/ABCDEF; LOGIN_INFO=xyz'`;
    const res = parseBrowserSessionInput('youtube', curl);
    expect(res.sapisid).toBe('123456/ABCDEF');
    expect(res.cookieHeader).toContain('SAPISID=123456/ABCDEF');
  });

  it('extracts sp_dc from Spotify cURL -b flag or raw token', () => {
    const curl = `curl 'https://api-partner.spotify.com/pathfinder' -b 'sp_t=foo; sp_dc=AQD1234567890abcdef1234567890abcdef'`;
    expect(parseBrowserSessionInput('spotify', curl).spDc).toBe('AQD1234567890abcdef1234567890abcdef');
    expect(
      parseBrowserSessionInput('spotify', 'AQD1234567890abcdef1234567890abcdef').spDc,
    ).toBe('AQD1234567890abcdef1234567890abcdef');
  });

  it('rejects unsigned input with a clear 400 error', () => {
    expect(() => parseBrowserSessionInput('youtube', 'VISITOR_INFO1_LIVE=only')).toThrow(/SAPISID/i);
  });
});
