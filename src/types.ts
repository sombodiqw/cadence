export type PlayerSkin =
  | 'albums'
  | 'arc'
  | 'pearl'
  | 'dial'
  | 'studio'
  | 'spotlight'
  | 'vision'
  | 'tile'
  | 'showcase'
  | 'pocket'
  | 'lyric-stage';

export type ThemeId =
  | 'liquid-glass'
  | 'obsidian-glass'
  | 'frosted-ice'
  | 'neon-midnight'
  | 'velvet-dusk'
  | 'minimal-matte';

export type ClockFontStyle =
  | 'glass'
  | 'condensed'
  | 'serif'
  | 'mono'
  | 'rounded'
  | 'outline';

export type ClockPosition = 'auto' | 'center' | 'right' | 'left';
export type ColorChoice = 'album-primary' | 'album-secondary' | 'glass-white' | string;

export type EdgeLightStyle =
  | 'ambient'
  | 'pulse'
  | 'snakes'
  | 'lava'
  | 'hearts'
  | 'snow'
  | 'fire'
  | 'fireworks'
  | 'aurora'
  | 'beat-flash'
  | 'sparkles'
  | 'rain'
  | 'confetti'
  | 'ocean'
  | 'prism'
  | 'laser'
  | 'bubbles'
  | 'lightning'
  | 'petals'
  | 'matrix'
  | 'orbit'
  | 'breathing';

export type EdgePlacement = 'all' | 'top' | 'bottom' | 'corners' | 'sides';
export type WallpaperStyle =
  | 'video'
  | 'light-beams'
  | 'stage-spotlights'
  | 'liquid-aurora'
  | 'prism-waves'
  | 'cosmic-nebula'
  | 'vinyl-halo'
  | 'cinema'
  | 'nebula'
  | 'prism'
  | 'minimal';

export type FallbackSceneId =
  | 'light-beams'
  | 'stage-spotlights'
  | 'liquid-aurora'
  | 'prism-waves'
  | 'cosmic-nebula'
  | 'vinyl-halo';

export type VideoFxMode = 'auto' | 'always' | 'off';
export type VideoFxStyle =
  | 'parallax-beams'
  | 'light-beams'
  | 'cinematic-drift'
  | 'prism-sweep'
  | 'beat-zoom';

export interface DesktopWindowSettings {
  launchAtStartup: boolean;
  startMinimized: boolean;
  minimizeToTrayOnClose: boolean;
  alwaysOnTop: boolean;
  preventSleepWhilePlaying: boolean;
  globalMediaKeys: boolean;
}

export type LyricStyle =
  | 'fisheye'
  | 'spread'
  | 'karaoke'
  | 'typewriter'
  | 'neon'
  | 'echo'
  | 'glitch'
  | 'cinema'
  | 'wave'
  | 'spotlight'
  | 'blur-reveal'
  | 'flip-3d'
  | 'pulse-beat'
  | 'subtitles';

export type FxPreset =
  | 'flat'
  | 'bass-boost'
  | 'vocal'
  | 'club'
  | 'acoustic'
  | 'late-night'
  | 'electronic'
  | 'nightcore'
  | 'slowed-reverb'
  | '8d'
  | 'echo';

export type MusicSource =
  | 'all'
  | 'youtube'
  | 'deezer'
  | 'spotify'
  | 'apple'
  | 'soundcloud'
  | 'amazon'
  | 'local'
  | 'library';

export type AppLanguage = 'en' | 'es' | 'fr' | 'de' | 'pt' | 'ja' | 'ko' | 'zh' | 'tr';

export interface LyricLine {
  timeSec: number;
  text: string;
  adlib?: string;
}

export interface SynthSpec {
  bpm: number;
  chords: number[][];
  bassNotes: number[];
  leadNotes: number[];
  waveform: OscillatorType;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number;
  durationSec: number;
  coverUrl: string;
  accentHex: string;
  secondaryHex: string;
  backdropGradient: [string, string, string];
  source: MusicSource;
  audioUrl?: string;
  youtubeVideoId?: string;
  externalUrl?: string;
  isPreview?: boolean;
  synth?: SynthSpec;
  lyrics: LyricLine[];
  liked?: boolean;
  addedBy?: 'user' | 'playlist' | 'smart-shuffle';
}

export type StandbyStyle = 'clock' | 'minimal' | 'ambient-orb';
export type SettingsFocusTarget =
  | null
  | 'look'
  | 'glow'
  | 'clock'
  | 'video'
  | 'lyrics'
  | 'standby'
  | 'playback'
  | 'accounts';

export const IDLE_TRACK: Track = {
  id: '__idle__',
  title: 'Nothing playing',
  artist: 'Search music or connect an account',
  album: 'Cadence',
  year: new Date().getFullYear(),
  durationSec: 0,
  coverUrl: '',
  accentHex: '#38bdf8',
  secondaryHex: '#f59e0b',
  backdropGradient: ['#0c1220', '#0a0d16', '#06070b'],
  source: 'all',
  lyrics: [],
  liked: false,
};

export interface VideoWallpaperItem {
  id: string;
  title: string;
  artist: string;
  videoUrl?: string;
  youtubeVideoId?: string;
  posterUrl?: string;
  source: 'music-video' | 'local' | 'saved';
}

export interface DesktopSticker {
  id: string;
  label: string;
  imageUrl: string;
  xPct: number; // 5..95
  yPct: number; // 5..95
  size: number; // 48..220
  rotation: number; // -45..45
  cutoutCircle?: boolean;
}

export interface UserPlaylist {
  id: string;
  name: string;
  source: 'custom' | 'youtube' | 'spotify' | 'deezer' | 'file';
  sourceUrl?: string;
  createdAt: number;
  tracks: Track[];
}

export interface AudioMetrics {
  bass: number;
  mid: number;
  treble: number;
  energy: number;
  peak: boolean;
}

export interface VideoEdgePalette {
  primary: [number, number, number];
  secondary: [number, number, number];
  top: [number, number, number];
  bottom: [number, number, number];
  left: [number, number, number];
  right: [number, number, number];
}

export interface PlayerSettings {
  skin: PlayerSkin;
  theme: ThemeId;
  language: AppLanguage;
  uiZoom: number; // 0.75..1.5

  // Color controls (every one supports 'album-primary' | 'album-secondary' | custom hex)
  accentColorChoice: ColorChoice;
  edgeColorChoice: ColorChoice;
  edgeSecondaryChoice: ColorChoice;
  clockColorChoice: ColorChoice;
  lyricsColorChoice: ColorChoice;

  // Edge glow customization (22 effects, high-FPS)
  edgeLightEnabled: boolean;
  edgeSyncToVideo: boolean;
  edgeStyle: EdgeLightStyle;
  edgePlacement: EdgePlacement;
  edgeThickness: number;
  edgeIntensity: number;
  edgeSpeed: number;
  edgeReactivity: number;
  edgeSoftness: number;
  edgeParticles: number;
  particlesEnabled: boolean;
  particleGlowSize: number; // 0.6..2.2

  // Video live wallpaper & animated fallbacks
  videoEnabled: boolean;
  videoAutoMatch: boolean;
  videoPauseOnAudioPause: boolean;
  videoDim: number; // 0.15..0.85
  videoBlur: number; // 0..16
  fallbackScene: FallbackSceneId;
  alwaysUseFallbackScene: boolean;
  videoFxMode: VideoFxMode;
  videoFxStyle: VideoFxStyle;

  // Clock customization
  clockEnabled: boolean;
  clock24h: boolean;
  clockShowDate: boolean;
  clockShowSeconds: boolean;
  clockFont: ClockFontStyle;
  clockSize: number;
  clockOpacity: number;
  clockGlassPill: boolean;
  clockPosition: ClockPosition;

  // Standby screen (idle timer when music is paused/stopped)
  standbyEnabled: boolean;
  standbyTimeoutMin: number;
  standbyStyle: StandbyStyle;

  // Dock, stickers, wallpaper, lyrics, playback & audio FX
  dockBadgeEnabled: boolean;
  stickersEnabled: boolean;
  wallpaperStyle: WallpaperStyle;
  lyricsEnabled: boolean;
  lyricsStyle: LyricStyle;
  lyricsShowAlbum: boolean;
  clearDesk: boolean;
  optimizedMode: boolean;
  startAt15s: boolean;
  volume: number;
  muted: boolean;
  repeatMode: 'off' | 'all' | 'one';
  shuffle: boolean;
  smartShuffle: boolean;
  eqBands: number[];
  eqBypass: boolean;
  eqPreamp: number; // -12..12 dB
  fxPreset: FxPreset;
  fxSpeed: number; // 0.65..1.45
  fxReverb: number; // 0..1
  fxEcho: number; // 0..1
  fx8D: boolean;
  activeSource: MusicSource;
  linkedPlatforms: Record<'spotify' | 'youtube' | 'apple' | 'soundcloud' | 'amazon', boolean>;
}

export const SKIN_META: Array<{ id: PlayerSkin; name: string; subtitle: string }> = [
  { id: 'albums', name: 'Albums', subtitle: '3D Cover Flow · Core glass player' },
  { id: 'arc', name: 'Arc', subtitle: 'Curved horizon · Fanned deck' },
  { id: 'pearl', name: 'Pearl', subtitle: 'Flat gallery · Clean silhouette' },
  { id: 'dial', name: 'Dial', subtitle: 'Rotary disc · Orbital selector' },
  { id: 'studio', name: 'Studio', subtitle: 'Control room · Docked tracklist' },
  { id: 'spotlight', name: 'Spotlight', subtitle: 'Bento showcase · Editorial hero' },
  { id: 'vision', name: 'Vision', subtitle: 'Spatial triptych · Artist hub' },
  { id: 'tile', name: 'Tile', subtitle: 'Corner glass · Inline lyrics' },
  { id: 'showcase', name: 'Showcase', subtitle: 'Corner banner · Accent frame' },
  { id: 'pocket', name: 'Pocket', subtitle: 'Ultra-compact floating mini pill' },
  { id: 'lyric-stage', name: 'Lyrics', subtitle: 'Album cover & live synced lyrics' },
];

export const EDGE_LIGHT_META: Array<{ id: EdgeLightStyle; label: string }> = [
  { id: 'ambient', label: 'Ambient' },
  { id: 'pulse', label: 'Bass Pulse' },
  { id: 'snakes', label: 'Snakes' },
  { id: 'lava', label: 'Lava' },
  { id: 'hearts', label: 'Hearts' },
  { id: 'snow', label: 'Snow' },
  { id: 'fire', label: 'Fire' },
  { id: 'fireworks', label: 'Fireworks' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'beat-flash', label: 'Beat Flash' },
  { id: 'sparkles', label: 'Sparkles' },
  { id: 'rain', label: 'Neon Rain' },
  { id: 'confetti', label: 'Confetti' },
  { id: 'ocean', label: 'Ocean Wave' },
  { id: 'prism', label: 'Prism' },
  { id: 'laser', label: 'Lasers' },
  { id: 'bubbles', label: 'Bubbles' },
  { id: 'lightning', label: 'Lightning' },
  { id: 'petals', label: 'Petals' },
  { id: 'matrix', label: 'Matrix' },
  { id: 'orbit', label: 'Orbit' },
  { id: 'breathing', label: 'Breathing' },
];

export const THEME_META: Array<{
  id: ThemeId;
  name: string;
  subtitle: string;
  preview: [string, string];
}> = [
  { id: 'liquid-glass', name: 'Liquid Glass', subtitle: 'Crystalline refraction · Specular rims', preview: ['#1e293b', '#38bdf8'] },
  { id: 'obsidian-glass', name: 'Obsidian Glass', subtitle: 'Deep smoked crystal · Razor edges', preview: ['#090b10', '#94a3b8'] },
  { id: 'frosted-ice', name: 'Frosted Ice', subtitle: 'Airy bright frost · High diffusion', preview: ['#334155', '#e2e8f0'] },
  { id: 'neon-midnight', name: 'Neon Midnight', subtitle: 'Electric rims · Deep indigo glass', preview: ['#0f172a', '#22d3ee'] },
  { id: 'velvet-dusk', name: 'Velvet Dusk', subtitle: 'Warm cinema tint · Soft glow', preview: ['#1f1210', '#f59e0b'] },
  { id: 'minimal-matte', name: 'Minimal Matte', subtitle: 'Low-blur architectural surfaces', preview: ['#111318', '#64748b'] },
];

export const CLOCK_FONT_META: Array<{ id: ClockFontStyle; label: string; note: string }> = [
  { id: 'glass', label: 'Liquid Glass', note: 'Frosted glass numerals' },
  { id: 'condensed', label: 'Editorial Tall', note: 'Tall condensed display' },
  { id: 'serif', label: 'Cinema Serif', note: 'Refined editorial serif' },
  { id: 'mono', label: 'Studio Mono', note: 'Precision tabular mono' },
  { id: 'rounded', label: 'Modern Bold', note: 'Clean geometric bold' },
  { id: 'outline', label: 'Neon Outline', note: 'Hollow luminous stroke' },
];

export const STREAMING_PLATFORMS: Array<{
  id: 'spotify' | 'youtube' | 'apple' | 'soundcloud' | 'amazon';
  name: string;
  badge: string;
  brandHex: string;
  searchUrl: (q: string) => string;
}> = [
  {
    id: 'spotify',
    name: 'Spotify',
    badge: 'SP',
    brandHex: '#1db954',
    searchUrl: (q) => `https://open.spotify.com/search/${encodeURIComponent(q)}`,
  },
  {
    id: 'youtube',
    name: 'YouTube Music',
    badge: 'YT',
    brandHex: '#ff3b30',
    searchUrl: (q) => `https://music.youtube.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'apple',
    name: 'Apple Music',
    badge: 'AM',
    brandHex: '#fa243c',
    searchUrl: (q) => `https://music.apple.com/us/search?term=${encodeURIComponent(q)}`,
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    badge: 'SC',
    brandHex: '#ff6b00',
    searchUrl: (q) => `https://soundcloud.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'amazon',
    name: 'Amazon Music',
    badge: 'AZ',
    brandHex: '#00a8e1',
    searchUrl: (q) => `https://music.amazon.com/search/${encodeURIComponent(q)}`,
  },
];

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const LYRIC_STYLES: Array<{ id: LyricStyle; label: string }> = [
  { id: 'fisheye', label: 'Fisheye' },
  { id: 'spread', label: 'Spread' },
  { id: 'karaoke', label: 'Karaoke' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'neon', label: 'Neon' },
  { id: 'echo', label: 'Echo' },
  { id: 'glitch', label: 'Glitch' },
  { id: 'cinema', label: 'Cinema' },
  { id: 'wave', label: 'Wave' },
  { id: 'spotlight', label: 'Spotlight' },
  { id: 'blur-reveal', label: 'Blur Reveal' },
  { id: 'flip-3d', label: '3D Flip' },
  { id: 'pulse-beat', label: 'Pulse Beat' },
  { id: 'subtitles', label: 'Subtitles' },
];

export const LANGUAGE_META: Array<{ id: AppLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'pt', label: 'Português (BR)' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' },
  { id: 'zh', label: '简体中文' },
  { id: 'tr', label: 'Türkçe' },
];

export const FALLBACK_SCENE_META: Array<{ id: FallbackSceneId; label: string; subtitle: string }> = [
  { id: 'light-beams', label: 'Light Beams', subtitle: 'Volumetric sweeping concert shafts' },
  { id: 'stage-spotlights', label: 'Stage Spotlights', subtitle: 'Crossed volumetric beams & haze' },
  { id: 'liquid-aurora', label: 'Liquid Aurora', subtitle: 'Silky northern ribbon currents' },
  { id: 'prism-waves', label: 'Prism Waves', subtitle: 'Refracted harmonic light bands' },
  { id: 'cosmic-nebula', label: 'Cosmic Nebula', subtitle: 'Deep multi-layer starlight clouds' },
  { id: 'vinyl-halo', label: 'Vinyl Halo', subtitle: 'Beat-pulsing acoustic rings & glow' },
];

export const VIDEO_FX_META: Array<{ id: VideoFxStyle; label: string; subtitle: string }> = [
  { id: 'parallax-beams', label: 'Parallax + Beams', subtitle: '3D tilt drift & volumetric shafts' },
  { id: 'light-beams', label: 'Light Beams', subtitle: 'Sweeping atmospheric light rays' },
  { id: 'cinematic-drift', label: 'Cinematic Drift', subtitle: 'Ken Burns motion & bokeh dust' },
  { id: 'prism-sweep', label: 'Prism Sweep', subtitle: 'Anamorphic lens streak & flare' },
  { id: 'beat-zoom', label: 'Beat Pulse', subtitle: 'Subtle bass-locked camera pulse' },
];

export const DEFAULT_DESKTOP_SETTINGS: DesktopWindowSettings = {
  launchAtStartup: false,
  startMinimized: false,
  minimizeToTrayOnClose: true,
  alwaysOnTop: false,
  preventSleepWhilePlaying: true,
  globalMediaKeys: true,
};

export const DEFAULT_SETTINGS: PlayerSettings = {
  skin: 'albums',
  theme: 'liquid-glass',
  language: 'en',
  uiZoom: 1,

  accentColorChoice: 'album-primary',
  edgeColorChoice: 'album-primary',
  edgeSecondaryChoice: 'album-secondary',
  clockColorChoice: 'album-primary',
  lyricsColorChoice: 'album-primary',

  edgeLightEnabled: true,
  edgeSyncToVideo: true,
  edgeStyle: 'ambient',
  edgePlacement: 'all',
  edgeThickness: 26,
  edgeIntensity: 1.05,
  edgeSpeed: 1.35,
  edgeReactivity: 1.4,
  edgeSoftness: 32,
  edgeParticles: 50,
  particlesEnabled: true,
  particleGlowSize: 1.25,

  videoEnabled: true,
  videoAutoMatch: true,
  videoPauseOnAudioPause: true,
  videoDim: 0.42,
  videoBlur: 0,
  fallbackScene: 'light-beams',
  alwaysUseFallbackScene: false,
  videoFxMode: 'auto',
  videoFxStyle: 'parallax-beams',

  clockEnabled: true,
  clock24h: false,
  clockShowDate: true,
  clockShowSeconds: false,
  clockFont: 'glass',
  clockSize: 122,
  clockOpacity: 0.92,
  clockGlassPill: false,
  clockPosition: 'auto',

  standbyEnabled: true,
  standbyTimeoutMin: 5,
  standbyStyle: 'clock',

  dockBadgeEnabled: true,
  stickersEnabled: true,
  wallpaperStyle: 'video',
  lyricsEnabled: false,
  lyricsStyle: 'fisheye',
  lyricsShowAlbum: true,
  clearDesk: false,
  optimizedMode: false,
  startAt15s: false,
  volume: 0.78,
  muted: false,
  repeatMode: 'all',
  shuffle: false,
  smartShuffle: true,
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  eqBypass: false,
  eqPreamp: 0,
  fxPreset: 'flat',
  fxSpeed: 1.0,
  fxReverb: 0,
  fxEcho: 0,
  fx8D: false,
  activeSource: 'all',
  linkedPlatforms: {
    spotify: true,
    youtube: true,
    apple: true,
    soundcloud: true,
    amazon: true,
  },
};

export function resolveColorChoice(
  choice: ColorChoice,
  track: Track,
  fallbackHex = '#38bdf8',
): string {
  if (choice === 'album-primary') return track.accentHex || fallbackHex;
  if (choice === 'album-secondary') return track.secondaryHex || track.accentHex || fallbackHex;
  if (choice === 'glass-white') return '#f4f7ff';
  if (choice.startsWith('#')) return choice;
  return track.accentHex || fallbackHex;
}
