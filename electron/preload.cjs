'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') {
    return () => {};
  }
  const listener = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

contextBridge.exposeInMainWorld('cadenceDesktop', {
  isElectron: true,
  getSettings: () => ipcRenderer.invoke('desktop:getSettings'),
  updateSettings: (patch) => ipcRenderer.invoke('desktop:updateSettings', patch),
  isFullscreen: () => ipcRenderer.invoke('desktop:isFullscreen'),
  toggleFullscreen: () => ipcRenderer.invoke('desktop:toggleFullscreen'),
  setFullscreen: (flag) => ipcRenderer.invoke('desktop:setFullscreen', Boolean(flag)),
  setPlaybackActive: (playing) => ipcRenderer.invoke('desktop:setPlaybackActive', Boolean(playing)),
  minimizeToTray: () => ipcRenderer.invoke('desktop:minimizeToTray'),
  setZoomFactor: (factor) => {
    const clamped = Math.max(0.75, Math.min(1.5, Number(factor) || 1));
    webFrame.setZoomFactor(clamped);
    return clamped;
  },
  openExternalUrl: (url) => ipcRenderer.invoke('desktop:openExternal', String(url || '')),
  signInAccount: (provider) => ipcRenderer.invoke('auth:signIn', provider),
  signOutAccount: (provider) => ipcRenderer.invoke('auth:signOut', provider),
  ytAudioLoad: (videoId, startSec, autoPlay) =>
    ipcRenderer.invoke('yt-audio:load', { videoId, startSec, autoPlay }),
  ytAudioPlay: () => ipcRenderer.invoke('yt-audio:play'),
  ytAudioPause: () => ipcRenderer.invoke('yt-audio:pause'),
  ytAudioSeek: (sec) => ipcRenderer.invoke('yt-audio:seek', sec),
  ytAudioStop: () => ipcRenderer.invoke('yt-audio:stop'),
  ytAudioSetVolume: (volume, muted) => ipcRenderer.invoke('yt-audio:setVolume', { volume, muted }),
  ytAudioSetDsp: (patch) => ipcRenderer.invoke('yt-audio:setDsp', patch),
  onFullscreenChange: (cb) => subscribe('desktop:fullscreen-changed', cb),
  onWindowVisibility: (cb) => subscribe('desktop:window-visibility', cb),
  onMediaKey: (cb) => subscribe('desktop:media-key', cb),
  onSettingsChange: (cb) => subscribe('desktop:settings-changed', cb),
  onYtAudioState: (cb) => subscribe('desktop:yt-audio-state', cb),
  onYtAudioEnded: (cb) => subscribe('desktop:yt-audio-ended', cb),
  onYtAudioError: (cb) => subscribe('desktop:yt-audio-error', cb),
});
