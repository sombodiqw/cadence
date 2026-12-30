import { describe, expect, it } from 'vitest';
import { IDLE_TRACK, UserPlaylist } from '../types';
import {
  generatePkceChallenge,
  generatePkceVerifier,
  mergeSyncedPlaylists,
  normalizeAccountHandle,
} from './accountSync';

describe('accountSync utilities', () => {
  it('normalizes YouTube, Deezer, and Spotify handles and profile URLs', () => {
    expect(normalizeAccountHandle('youtube', 'lofigirl')).toBe('@lofigirl');
    expect(normalizeAccountHandle('youtube', '@lofigirl')).toBe('@lofigirl');
    expect(normalizeAccountHandle('youtube', 'https://www.youtube.com/@lofigirl/playlists')).toBe('@lofigirl');
    expect(normalizeAccountHandle('youtube', 'https://www.youtube.com/channel/UCSJ4gkVC6NrvII8umztf0Ow')).toBe(
      'UCSJ4gkVC6NrvII8umztf0Ow',
    );
    expect(normalizeAccountHandle('youtube', 'UCSJ4gkVC6NrvII8umztf0Ow')).toBe('UCSJ4gkVC6NrvII8umztf0Ow');

    expect(normalizeAccountHandle('deezer', 'https://www.deezer.com/en/profile/123456789')).toBe('123456789');
    expect(normalizeAccountHandle('deezer', '987654')).toBe('987654');
    expect(normalizeAccountHandle('deezer', 'alex_music')).toBe('alex_music');

    expect(normalizeAccountHandle('spotify', 'https://open.spotify.com/user/spotifyuser123?si=abc')).toBe(
      'spotifyuser123',
    );
    expect(normalizeAccountHandle('spotify', '@myhandle')).toBe('myhandle');
  });

  it('merges synced playlists in place by stable ID without duplicating existing playlists', () => {
    const trackA = { ...IDLE_TRACK, id: 'yt-1', title: 'Track A', artist: 'Artist A' };
    const trackB = { ...IDLE_TRACK, id: 'yt-2', title: 'Track B', artist: 'Artist B' };

    const existing: UserPlaylist[] = [
      {
        id: 'custom-1',
        name: 'My Custom Mix',
        source: 'custom',
        createdAt: 1000,
        tracks: [trackA],
      },
      {
        id: 'acct-youtube-PL123',
        name: 'Chill Old Name',
        source: 'youtube',
        sourceUrl: 'https://www.youtube.com/playlist?list=PL123',
        createdAt: 2000,
        tracks: [trackA],
      },
    ];

    const synced: UserPlaylist[] = [
      {
        id: 'acct-youtube-PL123',
        name: 'Chill Updated',
        source: 'youtube',
        sourceUrl: 'https://www.youtube.com/playlist?list=PL123',
        createdAt: 9000,
        tracks: [trackA, trackB],
      },
      {
        id: 'acct-youtube-PL999',
        name: 'New Gym List',
        source: 'youtube',
        sourceUrl: 'https://www.youtube.com/playlist?list=PL999',
        createdAt: 9000,
        tracks: [trackB],
      },
    ];

    const merged = mergeSyncedPlaylists(existing, synced);
    expect(merged).toHaveLength(3);
    expect(merged[0].id).toBe('custom-1');
    expect(merged[1].id).toBe('acct-youtube-PL123');
    expect(merged[1].name).toBe('Chill Updated');
    expect(merged[1].tracks).toHaveLength(2);
    expect(merged[1].createdAt).toBe(2000);
    expect(merged[2].id).toBe('acct-youtube-PL999');

    const pruned = mergeSyncedPlaylists(merged, [synced[1]], 'acct-youtube-');
    expect(pruned.map((p) => p.id)).toEqual(['custom-1', 'acct-youtube-PL999']);
  });

  it('generates RFC 7636 PKCE verifier and SHA-256 base64url code challenge', async () => {
    const verifier = generatePkceVerifier(64);
    expect(verifier).toHaveLength(64);
    expect(/^[A-Za-z0-9\-._~]+$/.test(verifier)).toBe(true);

    // Known RFC 7636 Appendix B test vector:
    // verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    // expected S256 challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    const rfcChallenge = await generatePkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(rfcChallenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');

    const challenge = await generatePkceChallenge(verifier);
    expect(challenge.length).toBe(43);
    expect(challenge).not.toMatch(/[+/=]/);
  });
});
