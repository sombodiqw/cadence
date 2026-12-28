function makeGeometricCoverSvg(
  c1: string,
  c2: string,
  c3: string,
  label: string,
): string {
  const safeLabel = label.replace(/[<>&"']/g, '').slice(0, 18);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c3}"/>
        <stop offset="60%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c1}"/>
      </linearGradient>
    </defs>
    <rect width="400" height="400" fill="url(#bg)"/>
    <circle cx="200" cy="186" r="92" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2"/>
    <circle cx="200" cy="186" r="32" fill="#090b10" fill-opacity="0.55" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1.5"/>
    <text x="28" y="366" fill="#ffffff" fill-opacity="0.72" font-family="system-ui, sans-serif" font-size="14" font-weight="500" letter-spacing="1">${safeLabel}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function makeLocalCover(title: string, seedIndex: number): {
  coverUrl: string;
  accentHex: string;
  secondaryHex: string;
  backdropGradient: [string, string, string];
} {
  const palettes: Array<[string, string, string, [string, string, string]]> = [
    ['#38bdf8', '#0c4a6e', '#08101c', ['#0a1826', '#0c1220', '#07080c']],
    ['#f59e0b', '#7c2d12', '#170e09', ['#20120a', '#140e12', '#07080c']],
    ['#34d399', '#065f46', '#071713', ['#091d19', '#0b141d', '#07080c']],
    ['#fb7185', '#881337', '#1a0a10', ['#220d15', '#170f15', '#07080c']],
    ['#a78bfa', '#4c1d95', '#110b20', ['#171028', '#10101e', '#07080c']],
  ];
  const [accentHex, secondaryHex, dark, backdropGradient] = palettes[seedIndex % palettes.length];
  return {
    coverUrl: makeGeometricCoverSvg(accentHex, secondaryHex, dark, title),
    accentHex,
    secondaryHex,
    backdropGradient,
  };
}
