import { Track } from '../types';

function makeArtSvg(
  c1: string,
  c2: string,
  c3: string,
  motif: 'sun' | 'grid' | 'waves' | 'ring' | 'prism' | 'arch' | 'rain' | 'dusk',
  label: string,
): string {
  let shapes = '';
  switch (motif) {
    case 'sun':
      shapes = `
        <circle cx="200" cy="175" r="96" fill="url(#g2)" opacity="0.92"/>
        <rect x="0" y="245" width="400" height="155" fill="#080a10" opacity="0.52"/>
        <line x1="40" y1="265" x2="360" y2="265" stroke="${c1}" stroke-opacity="0.45" stroke-width="2"/>
        <line x1="75" y1="286" x2="325" y2="286" stroke="${c2}" stroke-opacity="0.35" stroke-width="2"/>
        <line x1="115" y1="308" x2="285" y2="308" stroke="${c1}" stroke-opacity="0.25" stroke-width="2"/>
      `;
      break;
    case 'grid':
      shapes = `
        <rect x="64" y="64" width="272" height="272" rx="34" fill="none" stroke="${c1}" stroke-opacity="0.5" stroke-width="2"/>
        <circle cx="200" cy="200" r="88" fill="url(#g2)" opacity="0.88"/>
        <path d="M40 310 Q200 220 360 310" fill="none" stroke="#ffffff" stroke-opacity="0.4" stroke-width="3"/>
      `;
      break;
    case 'waves':
      shapes = `
        <path d="M0 240 C90 160, 170 300, 260 220 C320 165, 360 210, 400 185 L400 400 L0 400 Z" fill="${c2}" opacity="0.55"/>
        <path d="M0 285 C100 215, 200 340, 310 250 C350 220, 380 245, 400 230 L400 400 L0 400 Z" fill="${c1}" opacity="0.45"/>
        <circle cx="290" cy="112" r="54" fill="#ffffff" opacity="0.16"/>
      `;
      break;
    case 'ring':
      shapes = `
        <circle cx="200" cy="200" r="126" fill="none" stroke="${c1}" stroke-width="22" stroke-opacity="0.4"/>
        <circle cx="200" cy="200" r="84" fill="url(#g2)" opacity="0.92"/>
        <circle cx="200" cy="200" r="24" fill="#090b10"/>
      `;
      break;
    case 'prism':
      shapes = `
        <polygon points="200,52 340,320 60,320" fill="url(#g2)" opacity="0.85"/>
        <polygon points="200,96 296,294 104,294" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="2"/>
      `;
      break;
    case 'arch':
      shapes = `
        <path d="M88 340 L88 185 A112 112 0 0 1 312 185 L312 340 Z" fill="url(#g2)" opacity="0.88"/>
        <circle cx="200" cy="180" r="46" fill="#090b10" opacity="0.42"/>
      `;
      break;
    case 'rain':
      shapes = `
        <circle cx="200" cy="175" r="110" fill="url(#g2)" opacity="0.72"/>
        <line x1="95" y1="60" x2="72" y2="170" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2"/>
        <line x1="168" y1="44" x2="145" y2="190" stroke="#ffffff" stroke-opacity="0.45" stroke-width="2"/>
        <line x1="254" y1="70" x2="230" y2="210" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2"/>
        <line x1="316" y1="54" x2="294" y2="180" stroke="#ffffff" stroke-opacity="0.3" stroke-width="2"/>
      `;
      break;
    case 'dusk':
      shapes = `
        <rect x="46" y="46" width="308" height="308" rx="28" fill="url(#g2)" opacity="0.78"/>
        <circle cx="200" cy="200" r="72" fill="#080a0f" opacity="0.5"/>
        <circle cx="200" cy="200" r="34" fill="${c1}" opacity="0.9"/>
      `;
      break;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
    <defs>
      <linearGradient id="g1" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c3}"/>
        <stop offset="55%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c1}"/>
      </linearGradient>
      <radialGradient id="g2" cx="45%" cy="38%" r="65%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.88"/>
        <stop offset="32%" stop-color="${c1}" stop-opacity="0.95"/>
        <stop offset="100%" stop-color="${c3}" stop-opacity="0.25"/>
      </radialGradient>
    </defs>
    <rect width="400" height="400" fill="url(#g1)"/>
    ${shapes}
    <text x="28" y="372" fill="#ffffff" fill-opacity="0.78" font-family="system-ui, sans-serif" font-size="14" font-weight="600" letter-spacing="3">${label.toUpperCase()}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const DEMO_TRACKS: Track[] = [
  {
    id: 'amber-avenue',
    title: 'Amber Avenue',
    artist: 'Kaelen Vance',
    album: 'After Midnight',
    year: 2025,
    durationSec: 194,
    coverUrl: makeArtSvg('#f59e0b', '#9a3412', '#17100c', 'sun', 'After Midnight'),
    accentHex: '#f59e0b',
    secondaryHex: '#fb923c',
    backdropGradient: ['#23140b', '#0d141c', '#09090d'],
    source: 'library',
    liked: true,
    synth: {
      bpm: 108,
      chords: [
        [220, 261.63, 329.63, 392],
        [174.61, 220, 261.63, 329.63],
        [196, 246.94, 293.66, 392],
        [164.81, 196, 246.94, 329.63],
      ],
      bassNotes: [110, 87.31, 98, 82.41],
      leadNotes: [440, 523.25, 493.88, 392, 440, 329.63, 392, 493.88],
      waveform: 'triangle',
    },
    lyrics: [
      { timeSec: 2, text: 'Streetlights pooling across the brick wall', adlib: '(late night)' },
      { timeSec: 8, text: 'Warm amber glow tracing every corner of the room' },
      { timeSec: 15, text: 'We left the static behind on the avenue', adlib: '(keep it slow)' },
      { timeSec: 22, text: 'Counting the pulse while the city drifts to sleep' },
      { timeSec: 30, text: 'Every chord lingers in the glass between us' },
      { timeSec: 38, text: 'Hold the tempo right here till morning breaks', adlib: '(hold on)' },
      { timeSec: 46, text: 'Low bass hums through the midnight haze' },
      { timeSec: 54, text: 'Golden embers rising on the beat' },
      { timeSec: 63, text: 'No rush at all, just the rhythm and the dark' },
      { timeSec: 72, text: 'Amber avenue carries us all the way home' },
    ],
  },
  {
    id: 'neon-horizon',
    title: 'Neon Horizon',
    artist: 'Sora Lin',
    album: 'Glass Transit',
    year: 2025,
    durationSec: 176,
    coverUrl: makeArtSvg('#38bdf8', '#1d4ed8', '#09111f', 'rain', 'Glass Transit'),
    accentHex: '#38bdf8',
    secondaryHex: '#818cf8',
    backdropGradient: ['#0c1c2e', '#111428', '#07090f'],
    source: 'library',
    liked: false,
    synth: {
      bpm: 118,
      chords: [
        [246.94, 293.66, 369.99, 440],
        [196, 246.94, 293.66, 369.99],
        [220, 277.18, 329.63, 440],
        [185, 220, 277.18, 369.99],
      ],
      bassNotes: [123.47, 98, 110, 92.5],
      leadNotes: [493.88, 587.33, 554.37, 440, 493.88, 369.99, 440, 554.37],
      waveform: 'sine',
    },
    lyrics: [
      { timeSec: 2, text: 'Raindrops bending blue across the rooftop glass', adlib: '(echoes)' },
      { timeSec: 9, text: 'Subway lights humming underneath the avenue' },
      { timeSec: 16, text: 'Watch the skyline ripple in electric cyan' },
      { timeSec: 24, text: 'We move in half-time through the midnight mist', adlib: '(slow motion)' },
      { timeSec: 32, text: 'Every window turns into a lantern in the storm' },
      { timeSec: 40, text: 'Stay on this wavelength until the clouds clear' },
      { timeSec: 49, text: 'Neon horizon pulling us forward' },
    ],
  },
  {
    id: 'velvet-orbit',
    title: 'Velvet Orbit',
    artist: 'Milo Reyes',
    album: 'Coral Tapes',
    year: 2024,
    durationSec: 162,
    coverUrl: makeArtSvg('#fb7185', '#ea580c', '#1c0b10', 'ring', 'Coral Tapes'),
    accentHex: '#fb7185',
    secondaryHex: '#f97316',
    backdropGradient: ['#280e16', '#1c110d', '#09090d'],
    source: 'library',
    liked: true,
    synth: {
      bpm: 102,
      chords: [
        [261.63, 329.63, 392, 493.88],
        [220, 261.63, 329.63, 392],
        [174.61, 220, 261.63, 349.23],
        [196, 246.94, 293.66, 392],
      ],
      bassNotes: [130.81, 110, 87.31, 98],
      leadNotes: [523.25, 659.25, 587.33, 493.88, 440, 392, 440, 493.88],
      waveform: 'triangle',
    },
    lyrics: [
      { timeSec: 2, text: 'Spinning slow inside a coral halo' },
      { timeSec: 9, text: 'Tape hiss warming up the quiet edge of sound', adlib: '(analog)' },
      { timeSec: 17, text: 'Circles turning while the needle finds the groove' },
      { timeSec: 25, text: 'No gravity tonight, just velvet orbit' },
      { timeSec: 34, text: 'Let the chorus wash the walls in peach and gold' },
      { timeSec: 43, text: 'Round and round until the last bar fades' },
    ],
  },
  {
    id: 'emerald-static',
    title: 'Emerald Static',
    artist: 'Nadia Cole',
    album: 'Night Sessions',
    year: 2026,
    durationSec: 208,
    coverUrl: makeArtSvg('#4ade80', '#0d9488', '#081812', 'waves', 'Night Sessions'),
    accentHex: '#4ade80',
    secondaryHex: '#2dd4bf',
    backdropGradient: ['#0a2117', '#0a191f', '#070a0b'],
    source: 'library',
    liked: false,
    synth: {
      bpm: 124,
      chords: [
        [196, 233.08, 293.66, 349.23],
        [155.56, 196, 233.08, 311.13],
        [174.61, 220, 261.63, 349.23],
        [146.83, 174.61, 220, 293.66],
      ],
      bassNotes: [98, 77.78, 87.31, 73.42],
      leadNotes: [392, 466.16, 587.33, 523.25, 466.16, 392, 349.23, 440],
      waveform: 'sawtooth',
    },
    lyrics: [
      { timeSec: 2, text: 'Green phosphor flickering along the studio console' },
      { timeSec: 10, text: 'Late session energy climbing bar by bar', adlib: '(turn it up)' },
      { timeSec: 18, text: 'Bassline rolling under emerald static' },
      { timeSec: 26, text: 'Clean lines, open space, zero distraction' },
      { timeSec: 35, text: 'Let the room breathe with every snare hit' },
    ],
  },
  {
    id: 'solar-drift',
    title: 'Solar Drift',
    artist: 'Devon Mercer',
    album: 'Gold Coastline',
    year: 2025,
    durationSec: 185,
    coverUrl: makeArtSvg('#facc15', '#dc2626', '#1c0f0a', 'prism', 'Gold Coastline'),
    accentHex: '#facc15',
    secondaryHex: '#ef4444',
    backdropGradient: ['#26140c', '#1f0e12', '#09090d'],
    source: 'library',
    liked: true,
    synth: {
      bpm: 112,
      chords: [
        [293.66, 349.23, 440, 523.25],
        [233.08, 293.66, 349.23, 440],
        [261.63, 329.63, 392, 493.88],
        [220, 261.63, 329.63, 392],
      ],
      bassNotes: [146.83, 116.54, 130.81, 110],
      leadNotes: [587.33, 523.25, 440, 392, 440, 523.25, 587.33, 659.25],
      waveform: 'triangle',
    },
    lyrics: [
      { timeSec: 2, text: 'Heat shimmer rising off the golden coast' },
      { timeSec: 10, text: 'Crimson sunset melting into amber light', adlib: '(drift away)' },
      { timeSec: 18, text: 'Windows down while the horizon burns bright' },
      { timeSec: 27, text: 'Every kick drum pushing color to the edge' },
      { timeSec: 36, text: 'Stay weightless in the solar drift' },
    ],
  },
  {
    id: 'cobalt-echo',
    title: 'Cobalt Echo',
    artist: 'Kaelen Vance',
    album: 'Blue Hour',
    year: 2024,
    durationSec: 169,
    coverUrl: makeArtSvg('#60a5fa', '#d97706', '#0b1224', 'arch', 'Blue Hour'),
    accentHex: '#60a5fa',
    secondaryHex: '#f59e0b',
    backdropGradient: ['#0d182d', '#1c150c', '#08090d'],
    source: 'library',
    liked: false,
    synth: {
      bpm: 96,
      chords: [
        [220, 261.63, 329.63, 392],
        [196, 246.94, 293.66, 392],
        [174.61, 220, 261.63, 329.63],
        [164.81, 196, 246.94, 329.63],
      ],
      bassNotes: [110, 98, 87.31, 82.41],
      leadNotes: [392, 440, 493.88, 523.25, 493.88, 440, 392, 329.63],
      waveform: 'sine',
    },
    lyrics: [
      { timeSec: 2, text: 'Blue hour settling across the quiet desk' },
      { timeSec: 9, text: 'Cobalt reflections meeting golden light below', adlib: '(blue hour)' },
      { timeSec: 18, text: 'One soft echo answering the last refrain' },
      { timeSec: 27, text: 'Turn the lamps off and let the song lead' },
    ],
  },
  {
    id: 'terracotta-haze',
    title: 'Terracotta Haze',
    artist: 'Talia Brooks',
    album: 'Warm Signal',
    year: 2026,
    durationSec: 158,
    coverUrl: makeArtSvg('#fb923c', '#b45309', '#1c110b', 'dusk', 'Warm Signal'),
    accentHex: '#fb923c',
    secondaryHex: '#f43f5e',
    backdropGradient: ['#25140d', '#1d0d12', '#09090d'],
    source: 'library',
    liked: false,
    synth: {
      bpm: 105,
      chords: [
        [246.94, 311.13, 369.99, 440],
        [207.65, 246.94, 311.13, 369.99],
        [185, 220, 277.18, 369.99],
        [164.81, 207.65, 246.94, 329.63],
      ],
      bassNotes: [123.47, 103.83, 92.5, 82.41],
      leadNotes: [493.88, 440, 369.99, 329.63, 369.99, 440, 493.88, 554.37],
      waveform: 'triangle',
    },
    lyrics: [
      { timeSec: 2, text: 'Terracotta dusk fading into midnight air' },
      { timeSec: 10, text: 'Warm signal steady in the corner glass', adlib: '(feel the warmth)' },
      { timeSec: 18, text: 'Quiet focus, every detail in its place' },
      { timeSec: 27, text: 'Breathe in the cadence and let it loop' },
    ],
  },
];

export function makeLocalCover(title: string, seedIndex: number): {
  coverUrl: string;
  accentHex: string;
  secondaryHex: string;
  backdropGradient: [string, string, string];
} {
  const palettes: Array<[string, string, string, [string, string, string]]> = [
    ['#38bdf8', '#0284c7', '#081523', ['#0a1d2e', '#0d1424', '#08090d']],
    ['#f59e0b', '#c2410c', '#1a0f09', ['#24140a', '#160f12', '#08090d']],
    ['#34d399', '#0f766e', '#071a16', ['#09211c', '#0b1620', '#08090d']],
    ['#fb7185', '#be123c', '#1d0a11', ['#270e17', '#191016', '#08090d']],
    ['#a78bfa', '#6d28d9', '#130c24', ['#1a112e', '#111122', '#08090d']],
  ];
  const motifs = ['sun', 'grid', 'waves', 'ring', 'prism', 'arch', 'rain', 'dusk'] as const;
  const [accentHex, secondaryHex, dark, backdropGradient] = palettes[seedIndex % palettes.length];
  const motif = motifs[seedIndex % motifs.length];
  return {
    coverUrl: makeArtSvg(accentHex, secondaryHex, dark, motif, title.slice(0, 14)),
    accentHex,
    secondaryHex,
    backdropGradient,
  };
}
