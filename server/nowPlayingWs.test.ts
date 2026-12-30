import { describe, expect, it } from 'vitest';
import {
  buildNowPlayingPayload,
  formatMmSs,
  parseWnpCommand,
  parseWsNowPlayingCommand,
} from './nowPlayingWs.mjs';
import { startCadenceServer } from './standalone.mjs';

describe('WebSocket Now Playing & WebNowPlaying utilities', () => {
  it('formats mm:ss durations and builds normalized now-playing snapshots', () => {
    expect(formatMmSs(0)).toBe('0:00');
    expect(formatMmSs(125.9)).toBe('2:05');

    const stopped = buildNowPlayingPayload(null);
    expect(stopped.state).toBe('stopped');
    expect(stopped.isPlaying).toBe(false);
    expect(stopped.title).toBe('');

    const playing = buildNowPlayingPayload({
      updatedAt: 123456,
      isPlaying: true,
      currentTime: 45,
      activeId: 'yt-abc12345678',
      activeLyric: 'Midnight lights on the avenue',
      tracks: [
        {
          id: 'yt-abc12345678',
          title: 'Nightcall',
          artist: 'Kavinsky',
          album: 'OutRun',
          durationSec: 200,
          coverUrl: 'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
          youtubeVideoId: 'abc12345678',
          liked: true,
          accentHex: '#38bdf8',
          secondaryHex: '#f59e0b',
        },
      ],
      settings: {
        volume: 0.72,
        muted: false,
        shuffle: true,
        smartShuffle: true,
        repeatMode: 'all',
      },
    });

    expect(playing.state).toBe('playing');
    expect(playing.isPlaying).toBe(true);
    expect(playing.title).toBe('Nightcall');
    expect(playing.artist).toBe('Kavinsky');
    expect(playing.album).toBe('OutRun');
    expect(playing.positionSec).toBe(45);
    expect(playing.durationSec).toBe(200);
    expect(playing.progress).toBeCloseTo(0.225, 3);
    expect(playing.volume).toBe(72);
    expect(playing.liked).toBe(true);
    expect(playing.shuffle).toBe(true);
    expect(playing.repeat).toBe('all');
    expect(playing.activeLyric).toBe('Midnight lights on the avenue');
  });

  it('parses WebNowPlaying plain-text commands and JSON WS commands', () => {
    expect(parseWnpCommand('PLAYPAUSE')).toEqual({ type: 'togglePlay', payload: {} });
    expect(parseWnpCommand('NEXT')).toEqual({ type: 'next', payload: {} });
    expect(parseWnpCommand('PREVIOUS')).toEqual({ type: 'prev', payload: {} });
    expect(parseWnpCommand('SETVOLUME 65')).toEqual({ type: 'setVolume', payload: { volume: 0.65 } });
    expect(parseWnpCommand('SETPOSITION 42:0.25')).toEqual({ type: 'seek', payload: { sec: 42 } });
    expect(parseWnpCommand('TOGGLESHUFFLE')).toEqual({ type: 'toggleShuffle', payload: {} });
    expect(parseWnpCommand('TOGGLEREPEAT')).toEqual({ type: 'toggleRepeat', payload: {} });
    expect(parseWnpCommand('UNKNOWN_CMD')).toBeNull();

    expect(parseWsNowPlayingCommand('{"command":"play"}')).toEqual({ type: 'play', payload: {} });
    expect(parseWsNowPlayingCommand('{"command":"seek","positionSec":90}')).toEqual({
      type: 'seek',
      payload: { sec: 90 },
    });
    expect(parseWsNowPlayingCommand('{"command":"setVolume","volume":50}')).toEqual({
      type: 'setVolume',
      payload: { volume: 0.5 },
    });
    expect(parseWsNowPlayingCommand('NEXT')).toEqual({ type: 'next', payload: {} });
  });

  it('streams live now-playing updates and routes commands over /ws/now-playing', async () => {
    const handle = await startCadenceServer({
      port: 0,
      host: '127.0.0.1',
      silent: true,
      enableWnp: false,
    });

    const receivedMessages: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${handle.port}/ws/now-playing`);

    try {
      const firstMsg = await new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS initial message timeout')), 4000);
        ws.addEventListener('message', (ev) => {
          const parsed = JSON.parse(String(ev.data)) as Record<string, unknown>;
          receivedMessages.push(parsed);
          if (receivedMessages.length === 1) {
            clearTimeout(timer);
            resolve(parsed);
          }
        });
        ws.addEventListener('error', () => {
          clearTimeout(timer);
          reject(new Error('WS error'));
        });
      });

      expect(firstMsg.type).toBe('now-playing');
      expect(firstMsg.state).toBe('stopped');

      // Subscribe a host SSE stream so we can verify WS -> host command routing
      const sseAbort = new AbortController();
      const sseRes = await fetch(`http://127.0.0.1:${handle.port}/api/remote/events?role=host`, {
        signal: sseAbort.signal,
      });
      expect(sseRes.ok).toBe(true);
      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();

      // Push a playing track snapshot and expect the WS client to receive it
      const nextMsgPromise = new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS update timeout')), 4000);
        const onMsg = (ev: MessageEvent) => {
          const parsed = JSON.parse(String(ev.data)) as Record<string, unknown>;
          if (parsed.state === 'playing') {
            clearTimeout(timer);
            ws.removeEventListener('message', onMsg);
            resolve(parsed);
          }
        };
        ws.addEventListener('message', onMsg);
      });

      const postRes = await fetch(`http://127.0.0.1:${handle.port}/api/remote/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updatedAt: Date.now(),
          isPlaying: true,
          currentTime: 18,
          activeId: 'yt-test1234567',
          activeLyric: 'Live synced line',
          tracks: [
            {
              id: 'yt-test1234567',
              title: 'Starboy',
              artist: 'The Weeknd',
              album: 'Starboy',
              durationSec: 230,
              coverUrl: 'https://i.ytimg.com/vi/test1234567/hqdefault.jpg',
              youtubeVideoId: 'test1234567',
            },
          ],
          settings: { volume: 0.8, muted: false, shuffle: true, repeatMode: 'off' },
        }),
      });
      expect(postRes.ok).toBe(true);

      const update = await nextMsgPromise;
      expect(update.title).toBe('Starboy');
      expect(update.artist).toBe('The Weeknd');
      expect(update.activeLyric).toBe('Live synced line');
      expect(update.volume).toBe(80);

      // Verify REST /api/now-playing matches
      const restRes = await fetch(`http://127.0.0.1:${handle.port}/api/now-playing`);
      const restData = (await restRes.json()) as Record<string, unknown>;
      expect(restData.title).toBe('Starboy');
      expect(restData.state).toBe('playing');

      // Send a playback command over WebSocket and verify host SSE receives it
      ws.send(JSON.stringify({ command: 'next' }));

      let sseBuffer = '';
      const deadline = Date.now() + 4000;
      let gotNextCmd = false;
      while (Date.now() < deadline && !gotNextCmd) {
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        if (sseBuffer.includes('event: command') && sseBuffer.includes('"type":"next"')) {
          gotNextCmd = true;
        }
      }
      sseAbort.abort();
      expect(gotNextCmd).toBe(true);
    } finally {
      ws.close();
      handle.server.closeAllConnections?.();
      await new Promise<void>((resolve) => handle.server.close(() => resolve()));
    }
  });
});
