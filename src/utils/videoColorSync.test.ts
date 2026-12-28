import { describe, expect, it } from 'vitest';
import {
  extractEdgePaletteFromImageData,
  interpolateVideoPalette,
  VideoTimelineData,
} from './videoColorSync';

describe('videoColorSync Ambilight color extraction & interpolation', () => {
  it('extracts distinct left/right edge colors while ignoring black letterbox bars', () => {
    const w = 20;
    const h = 20;
    const data = new Uint8ClampedArray(w * h * 4);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        // Top & bottom 2 rows are pure black letterbox bars
        if (y < 2 || y >= h - 2) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 255;
        } else if (x < w / 2) {
          // Left half vivid cyan-blue
          data[idx] = 20;
          data[idx + 1] = 175;
          data[idx + 2] = 245;
          data[idx + 3] = 255;
        } else {
          // Right half warm amber-red
          data[idx] = 245;
          data[idx + 1] = 85;
          data[idx + 2] = 30;
          data[idx + 3] = 255;
        }
      }
    }

    const palette = extractEdgePaletteFromImageData(data, w, h);
    // Left edge should be strongly blue-dominant; right edge strongly red-dominant
    expect(palette.left[2]).toBeGreaterThan(palette.left[0] + 60);
    expect(palette.right[0]).toBeGreaterThan(palette.right[2] + 60);
  });

  it('smoothly interpolates between video storyboard frames along playback time', () => {
    const timeline: VideoTimelineData = {
      durationSec: 100,
      intervalSec: 10,
      frames: [
        {
          primary: [0, 100, 200],
          secondary: [200, 100, 0],
          top: [0, 100, 200],
          bottom: [200, 100, 0],
          left: [0, 100, 200],
          right: [200, 100, 0],
        },
        {
          primary: [200, 200, 0],
          secondary: [0, 200, 200],
          top: [200, 200, 0],
          bottom: [0, 200, 200],
          left: [200, 200, 0],
          right: [0, 200, 200],
        },
      ],
    };

    const mid = interpolateVideoPalette(timeline, 5);
    expect(mid).not.toBeNull();
    expect(mid!.left).toEqual([100, 150, 100]);
    expect(mid!.right).toEqual([100, 150, 100]);
  });
});
