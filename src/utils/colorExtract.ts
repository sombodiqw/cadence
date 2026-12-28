/**
 * Extracts vibrant primary and secondary hex colors from any artwork URL
 * (works on local covers, data URIs, and CORS-enabled streaming album art).
 */
function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function darkenHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) * factor;
  const g = parseInt(clean.slice(2, 4), 16) * factor;
  const b = parseInt(clean.slice(4, 6), 16) * factor;
  return rgbToHex(r, g, b);
}

export function deterministicPalette(seedText: string): {
  accentHex: string;
  secondaryHex: string;
  backdropGradient: [string, string, string];
} {
  let hash = 0;
  for (let i = 0; i < seedText.length; i++) {
    hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  const palettes: Array<[string, string]> = [
    ['#38bdf8', '#818cf8'],
    ['#f59e0b', '#fb7185'],
    ['#34d399', '#22d3ee'],
    ['#fb923c', '#f43f5e'],
    ['#a78bfa', '#38bdf8'],
    ['#facc15', '#f97316'],
    ['#60a5fa', '#f59e0b'],
  ];
  const [accentHex, secondaryHex] = palettes[hash % palettes.length];
  return {
    accentHex,
    secondaryHex,
    backdropGradient: [darkenHex(accentHex, 0.16), darkenHex(secondaryHex, 0.12), '#07090e'],
  };
}

export async function extractAlbumColors(imageUrl: string, seedFallback: string): Promise<{
  accentHex: string;
  secondaryHex: string;
  backdropGradient: [string, string, string];
}> {
  if (typeof document === 'undefined' || !imageUrl) {
    return deterministicPalette(seedFallback);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = window.setTimeout(() => resolve(deterministicPalette(seedFallback)), 2500);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(deterministicPalette(seedFallback));
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;

        const buckets: Array<{ r: number; g: number; b: number; sat: number; lum: number }> = [];
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 510;
          const sat = max === 0 ? 0 : (max - min) / max;
          if (lum > 0.14 && lum < 0.92) {
            buckets.push({ r, g, b, sat, lum });
          }
        }

        if (buckets.length === 0) {
          resolve(deterministicPalette(seedFallback));
          return;
        }

        buckets.sort((a, b) => b.sat * (1 - Math.abs(b.lum - 0.55)) - a.sat * (1 - Math.abs(a.lum - 0.55)));
        const top = buckets[0];
        // Pick a contrasting vibrant secondary color
        const second =
          buckets.find(
            (c) =>
              Math.abs(c.r - top.r) + Math.abs(c.g - top.g) + Math.abs(c.b - top.b) > 120 &&
              c.sat > 0.25,
          ) ?? buckets[Math.min(buckets.length - 1, Math.floor(buckets.length * 0.35))];

        // Lift slightly if too dark so neon edge light & glass clock shine
        const lift = (v: number) => Math.min(255, Math.round(v * 1.12 + 18));
        const accentHex = rgbToHex(lift(top.r), lift(top.g), lift(top.b));
        const secondaryHex = rgbToHex(lift(second.r), lift(second.g), lift(second.b));

        resolve({
          accentHex,
          secondaryHex,
          backdropGradient: [darkenHex(accentHex, 0.17), darkenHex(secondaryHex, 0.13), '#07090e'],
        });
      } catch {
        resolve(deterministicPalette(seedFallback));
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(deterministicPalette(seedFallback));
    };

    img.src = imageUrl;
  });
}
