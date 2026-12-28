import { describe, expect, it } from 'vitest';
import { IDLE_TRACK, resolveColorChoice, Track } from '../types';
import { extractYouTubeVideoId, parseDirectStreamUrl } from './streamingSearch';

describe('streamingSearch & album color resolution', () => {
  it('resolves album-primary, album-secondary, glass-white, and custom hex cleanly', () => {
    const track: Track = {
      ...IDLE_TRACK,
      id: 'sample-track',
      title: 'Sample',
      artist: 'Artist',
      accentHex: '#f59e0b',
      secondaryHex: '#fb923c',
    };
    expect(resolveColorChoice('album-primary', track)).toBe(track.accentHex);
    expect(resolveColorChoice('album-secondary', track)).toBe(track.secondaryHex);
    expect(resolveColorChoice('glass-white', track)).toBe('#f4f7ff');
    expect(resolveColorChoice('#22d3ee', track)).toBe('#22d3ee');
  });

  it('detects direct audio URLs, YouTube URLs, and streaming platform links', () => {
    expect(parseDirectStreamUrl('https://cdn.example.com/song.mp3').isDirectAudio).toBe(true);
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=V4uY5AZSI80')).toBe('V4uY5AZSI80');
    expect(extractYouTubeVideoId('https://music.youtube.com/watch?v=lgNwAEigVfE&list=RD')).toBe('lgNwAEigVfE');
    expect(extractYouTubeVideoId('https://youtu.be/v1knU2de-bw')).toBe('v1knU2de-bw');
    expect(parseDirectStreamUrl('https://open.spotify.com/track/123').platform).toBe('spotify');
    expect(parseDirectStreamUrl('https://soundcloud.com/artist/track').platform).toBe('soundcloud');
    expect(parseDirectStreamUrl('https://music.amazon.com/albums/1').platform).toBe('amazon');
    expect(parseDirectStreamUrl('Aerozen').platform).toBeNull();
  });
});
