import { AudioMetrics, DEFAULT_DESKTOP_SETTINGS, type DesktopWindowSettings } from '../types';

export type DesktopMediaKey = 'play-pause' | 'next' | 'prev' | 'stop';
export type DesktopAuthProvider = 'youtube' | 'spotify';

export interface DesktopAuthResult {
  ok: boolean;
  provider?: DesktopAuthProvider;
  cancelled?: boolean;
  error?: string;
}

export interface DesktopYtAudioDspPatch {
  eqBands?: number[];
  eqBypass?: boolean;
  preampDb?: number;
  speed?: number;
  reverb?: number;
  echo?: number;
  stereo8D?: boolean;
}

export interface DesktopYtAudioStateEvent {
  videoId: string;
  currentTime: number;
  duration: number;
  paused: boolean;
  metrics?: AudioMetrics;
  bins?: number[];
}

export interface CadenceDesktopAPI {
  isElectron: true;
  isTauri?: boolean;
  hasYtAudioEngine?: boolean;
  getSettings: () => Promise<DesktopWindowSettings>;
  updateSettings: (patch: Partial<DesktopWindowSettings>) => Promise<DesktopWindowSettings>;
  isFullscreen: () => Promise<boolean>;
  toggleFullscreen: () => Promise<boolean>;
  setFullscreen: (flag: boolean) => Promise<boolean>;
  setPlaybackActive: (playing: boolean) => Promise<{ active: boolean } | void>;
  minimizeToTray: () => Promise<boolean | void>;
  setZoomFactor?: (factor: number) => number;
  openExternalUrl?: (url: string) => Promise<boolean>;
  signInAccount: (provider: DesktopAuthProvider) => Promise<DesktopAuthResult>;
  signOutAccount: (provider: DesktopAuthProvider) => Promise<DesktopAuthResult>;
  ytAudioLoad: (videoId: string, startSec?: number, autoPlay?: boolean) => Promise<{ ok: boolean }>;
  ytAudioPlay: () => Promise<void>;
  ytAudioPause: () => Promise<void>;
  ytAudioSeek: (sec: number) => Promise<void>;
  ytAudioStop: () => Promise<void>;
  ytAudioSetVolume: (volume: number, muted: boolean) => Promise<void>;
  ytAudioSetDsp: (patch: DesktopYtAudioDspPatch) => Promise<void>;
  onFullscreenChange: (cb: (isFullscreen: boolean) => void) => () => void;
  onWindowVisibility?: (cb: (visible: boolean) => void) => () => void;
  onMediaKey: (cb: (key: DesktopMediaKey) => void) => () => void;
  onSettingsChange: (cb: (settings: DesktopWindowSettings) => void) => () => void;
  onYtAudioState: (cb: (ev: DesktopYtAudioStateEvent) => void) => () => void;
  onYtAudioEnded: (cb: (ev: { videoId: string }) => void) => () => void;
  onYtAudioError: (cb: (ev: { videoId: string; message: string }) => void) => () => void;
}

declare global {
  interface Window {
    cadenceDesktop?: CadenceDesktopAPI;
  }
}

function getNativeBridge(): CadenceDesktopAPI | null {
  if (typeof window === 'undefined') return null;
  return window.cadenceDesktop?.isElectron ? window.cadenceDesktop : null;
}

export function isDesktopApp(): boolean {
  return getNativeBridge() !== null;
}

export function hasDesktopYtAudioEngine(): boolean {
  const native = getNativeBridge();
  if (!native) return false;
  return native.hasYtAudioEngine !== false;
}

export async function getDesktopSettings(): Promise<DesktopWindowSettings> {
  const native = getNativeBridge();
  if (native) {
    return native.getSettings();
  }
  return { ...DEFAULT_DESKTOP_SETTINGS };
}

export async function updateDesktopSettings(
  patch: Partial<DesktopWindowSettings>,
): Promise<DesktopWindowSettings> {
  const native = getNativeBridge();
  if (native) {
    return native.updateSettings(patch);
  }
  return { ...DEFAULT_DESKTOP_SETTINGS, ...patch };
}

export async function isFullscreen(): Promise<boolean> {
  const native = getNativeBridge();
  if (native) {
    return native.isFullscreen();
  }
  if (typeof document === 'undefined') return false;
  return Boolean(document.fullscreenElement);
}

export async function setFullscreen(flag: boolean): Promise<boolean> {
  const native = getNativeBridge();
  if (native) {
    return native.setFullscreen(flag);
  }
  if (typeof document === 'undefined') return false;
  try {
    if (flag) {
      if (!document.fullscreenElement && document.documentElement?.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch {
    // Browser fullscreen may be blocked outside a user gesture
  }
  return Boolean(document.fullscreenElement);
}

export async function toggleFullscreen(): Promise<boolean> {
  const native = getNativeBridge();
  if (native) {
    return native.toggleFullscreen();
  }
  const current = await isFullscreen();
  return setFullscreen(!current);
}

export async function setPlaybackActive(playing: boolean): Promise<void> {
  const native = getNativeBridge();
  if (native) {
    await native.setPlaybackActive(playing);
  }
}

export async function minimizeToTray(): Promise<void> {
  const native = getNativeBridge();
  if (native) {
    await native.minimizeToTray();
  }
}

export async function openExternalUrl(url: string): Promise<boolean> {
  const native = getNativeBridge();
  if (native?.openExternalUrl) {
    return native.openExternalUrl(url);
  }
  if (typeof window !== 'undefined' && /^https:\/\//i.test(url)) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

export async function signInAccount(provider: DesktopAuthProvider): Promise<DesktopAuthResult> {
  const native = getNativeBridge();
  if (native) {
    return native.signInAccount(provider);
  }
  return {
    ok: false,
    provider,
    error: 'Native 1-click sign-in is only available in the Cadence desktop app.',
  };
}

export async function signOutAccount(provider: DesktopAuthProvider): Promise<DesktopAuthResult> {
  const native = getNativeBridge();
  if (native) {
    return native.signOutAccount(provider);
  }
  return {
    ok: false,
    provider,
    error: 'Native desktop sign-out is only available in the Cadence desktop app.',
  };
}

export function onFullscreenChange(cb: (isFullscreen: boolean) => void): () => void {
  const native = getNativeBridge();
  if (native) {
    return native.onFullscreenChange(cb);
  }
  if (typeof document === 'undefined') {
    return () => {};
  }
  const handler = () => cb(Boolean(document.fullscreenElement));
  document.addEventListener('fullscreenchange', handler);
  return () => document.removeEventListener('fullscreenchange', handler);
}

export function onWindowVisibility(cb: (visible: boolean) => void): () => void {
  const native = getNativeBridge();
  if (native?.onWindowVisibility) {
    return native.onWindowVisibility(cb);
  }
  if (typeof document === 'undefined') {
    return () => {};
  }
  const handler = () => cb(!document.hidden);
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}

export function onMediaKey(cb: (key: DesktopMediaKey) => void): () => void {
  const native = getNativeBridge();
  if (native) {
    return native.onMediaKey(cb);
  }
  return () => {};
}

export function onSettingsChange(cb: (settings: DesktopWindowSettings) => void): () => void {
  const native = getNativeBridge();
  if (native) {
    return native.onSettingsChange(cb);
  }
  return () => {};
}

export async function ytAudioLoad(
  videoId: string,
  startSec = 0,
  autoPlay = true,
): Promise<{ ok: boolean }> {
  const native = getNativeBridge();
  if (!native?.ytAudioLoad) return { ok: false };
  return native.ytAudioLoad(videoId, startSec, autoPlay);
}

export async function ytAudioPlay(): Promise<void> {
  await getNativeBridge()?.ytAudioPlay?.();
}

export async function ytAudioPause(): Promise<void> {
  await getNativeBridge()?.ytAudioPause?.();
}

export async function ytAudioSeek(sec: number): Promise<void> {
  await getNativeBridge()?.ytAudioSeek?.(sec);
}

export async function ytAudioStop(): Promise<void> {
  await getNativeBridge()?.ytAudioStop?.();
}

export async function ytAudioSetVolume(volume: number, muted: boolean): Promise<void> {
  await getNativeBridge()?.ytAudioSetVolume?.(volume, muted);
}

export async function ytAudioSetDsp(patch: DesktopYtAudioDspPatch): Promise<void> {
  await getNativeBridge()?.ytAudioSetDsp?.(patch);
}

export function onYtAudioState(cb: (ev: DesktopYtAudioStateEvent) => void): () => void {
  const native = getNativeBridge();
  return native?.onYtAudioState ? native.onYtAudioState(cb) : () => {};
}

export function onYtAudioEnded(cb: (ev: { videoId: string }) => void): () => void {
  const native = getNativeBridge();
  return native?.onYtAudioEnded ? native.onYtAudioEnded(cb) : () => {};
}

export function onYtAudioError(cb: (ev: { videoId: string; message: string }) => void): () => void {
  const native = getNativeBridge();
  return native?.onYtAudioError ? native.onYtAudioError(cb) : () => {};
}

export function setZoomFactor(factor: number): number {
  const clamped = Math.round(Math.max(0.75, Math.min(1.5, Number.isFinite(factor) ? factor : 1)) * 100) / 100;
  const native = getNativeBridge();
  if (native?.setZoomFactor) {
    return native.setZoomFactor(clamped);
  }
  if (typeof document !== 'undefined') {
    document.documentElement.style.zoom = clamped === 1 ? '' : String(clamped);
  }
  return clamped;
}

export const desktopBridge = {
  get isElectron() {
    return isDesktopApp();
  },
  get hasYtAudioEngine() {
    return hasDesktopYtAudioEngine();
  },
  getSettings: getDesktopSettings,
  updateSettings: updateDesktopSettings,
  isFullscreen,
  toggleFullscreen,
  setFullscreen,
  setPlaybackActive,
  minimizeToTray,
  setZoomFactor,
  openExternalUrl,
  signInAccount,
  signOutAccount,
  ytAudioLoad,
  ytAudioPlay,
  ytAudioPause,
  ytAudioSeek,
  ytAudioStop,
  ytAudioSetVolume,
  ytAudioSetDsp,
  onFullscreenChange,
  onWindowVisibility,
  onMediaKey,
  onSettingsChange,
  onYtAudioState,
  onYtAudioEnded,
  onYtAudioError,
};
