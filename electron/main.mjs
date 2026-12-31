import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerSaveBlocker,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import { startCadenceServer } from '../server/standalone.mjs';
import { createElectronYtAudioEngine, registerYouTubeLiteWebContents } from './ytAudioEngine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICON_PATH = path.resolve(__dirname, '..', 'build', 'icon.png');
const PRELOAD_PATH = path.resolve(__dirname, 'preload.cjs');

const DEFAULT_DESKTOP_SETTINGS = {
  launchAtStartup: false,
  startMinimized: false,
  minimizeToTrayOnClose: true,
  alwaysOnTop: false,
  preventSleepWhilePlaying: true,
  globalMediaKeys: true,
  windowBounds: null,
  isMaximized: false,
  isFullscreen: false,
};

const PUBLIC_SETTING_KEYS = [
  'launchAtStartup',
  'startMinimized',
  'minimizeToTrayOnClose',
  'alwaysOnTop',
  'preventSleepWhilePlaying',
  'globalMediaKeys',
];

const MEDIA_SHORTCUTS = [
  ['MediaPlayPause', 'play-pause'],
  ['MediaNextTrack', 'next'],
  ['MediaPreviousTrack', 'prev'],
  ['MediaStop', 'stop'],
];

let mainWindow = null;
let serverHandle = null;
let tray = null;
let isQuitting = false;
let playbackActive = false;
let powerSaveBlockerId = null;
let boundsSaveTimer = null;
let pendingRestoreState = null;
let desktopSettings = { ...DEFAULT_DESKTOP_SETTINGS };
const activeAuthWindows = new Map();
const ytAudioEngine = createElectronYtAudioEngine(() => mainWindow);

// Allow autoplay without friction for ambient audio/video playback
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Keep Chromium V8, GPU cache, disk/media caches, and background services lean without disabling any feature
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=128');
app.commandLine.appendSwitch('force-gpu-mem-available-mb', '64');
app.commandLine.appendSwitch('disk-cache-size', String(16 * 1024 * 1024));
app.commandLine.appendSwitch('media-cache-size', String(16 * 1024 * 1024));
app.commandLine.appendSwitch('renderer-process-limit', '2');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-breakpad');
app.commandLine.appendSwitch('disable-speech-api');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch(
  'disable-features',
  'Translate,BackForwardCache,MediaRouter,OptimizationHints,AutofillServerCommunication,CertificateTransparencyComponentUpdater',
);

let hiddenTrimTimer = null;

function applyLeanSessionPermissions(ses) {
  if (!ses || ses.__cadencePermissionsApplied) return;
  ses.__cadencePermissionsApplied = true;
  // Deny unneeded camera/mic/capture permissions so Chromium never spawns VideoCaptureService
  ses.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });
  ses.setPermissionCheckHandler(() => false);
}

function notifyWindowVisibility(visible) {
  sendToRenderer('desktop:window-visibility', Boolean(visible));
  if (hiddenTrimTimer) {
    clearTimeout(hiddenTrimTimer);
    hiddenTrimTimer = null;
  }
  if (!visible) {
    hiddenTrimTimer = setTimeout(() => {
      hiddenTrimTimer = null;
      if (!mainWindow || mainWindow.isDestroyed() || (mainWindow.isVisible() && !mainWindow.isMinimized())) {
        return;
      }
      void session.defaultSession.clearCodeCaches({}).catch(() => {});
    }, 8000);
  }
}

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'desktop-settings.json');
}

function toPublicSettings(settings) {
  return {
    launchAtStartup: Boolean(settings.launchAtStartup),
    startMinimized: Boolean(settings.startMinimized),
    minimizeToTrayOnClose: Boolean(settings.minimizeToTrayOnClose),
    alwaysOnTop: Boolean(settings.alwaysOnTop),
    preventSleepWhilePlaying: Boolean(settings.preventSleepWhilePlaying),
    globalMediaKeys: Boolean(settings.globalMediaKeys),
  };
}

function loadDesktopSettings() {
  try {
    const raw = fs.readFileSync(getSettingsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      desktopSettings = {
        ...DEFAULT_DESKTOP_SETTINGS,
        ...parsed,
      };
      for (const key of PUBLIC_SETTING_KEYS) {
        desktopSettings[key] = Boolean(desktopSettings[key]);
      }
      desktopSettings.isMaximized = Boolean(desktopSettings.isMaximized);
      desktopSettings.isFullscreen = Boolean(desktopSettings.isFullscreen);
    }
  } catch {
    desktopSettings = { ...DEFAULT_DESKTOP_SETTINGS };
  }
  return desktopSettings;
}

function saveDesktopSettings() {
  try {
    const filePath = getSettingsPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(desktopSettings, null, 2), 'utf8');
  } catch {
    // Ignore disk write errors in restricted environments
  }
}

function applyLoginItemSettings() {
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(desktopSettings.launchAtStartup),
      path: process.execPath,
      args: desktopSettings.startMinimized ? ['--minimized'] : [],
    });
  } catch {
    // Ignore in dev or restricted environments
  }
}

function syncPowerSaveBlocker() {
  const shouldPreventSleep = playbackActive && Boolean(desktopSettings.preventSleepWhilePlaying);
  if (shouldPreventSleep) {
    if (powerSaveBlockerId === null || !powerSaveBlocker.isStarted(powerSaveBlockerId)) {
      powerSaveBlockerId = powerSaveBlocker.start('prevent-display-sleep');
    }
  } else if (powerSaveBlockerId !== null) {
    if (powerSaveBlocker.isStarted(powerSaveBlockerId)) {
      powerSaveBlocker.stop(powerSaveBlockerId);
    }
    powerSaveBlockerId = null;
  }
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    mainWindow.webContents.send(channel, payload);
  }
}

function sendMediaKey(action) {
  sendToRenderer('desktop:media-key', action);
}

function unregisterMediaKeys() {
  for (const [accelerator] of MEDIA_SHORTCUTS) {
    try {
      if (globalShortcut.isRegistered(accelerator)) {
        globalShortcut.unregister(accelerator);
      }
    } catch {
      // Ignore shortcut unregister errors
    }
  }
}

function syncGlobalMediaKeys() {
  unregisterMediaKeys();
  if (!desktopSettings.globalMediaKeys) return;
  for (const [accelerator, action] of MEDIA_SHORTCUTS) {
    try {
      globalShortcut.register(accelerator, () => sendMediaKey(action));
    } catch {
      // Ignore if shortcut is already claimed by another app
    }
  }
}

function updateDesktopSettings(patch) {
  if (!patch || typeof patch !== 'object') {
    return toPublicSettings(desktopSettings);
  }

  const prevLaunchAtStartup = desktopSettings.launchAtStartup;
  const prevStartMinimized = desktopSettings.startMinimized;
  const prevAlwaysOnTop = desktopSettings.alwaysOnTop;
  const prevPreventSleep = desktopSettings.preventSleepWhilePlaying;
  const prevGlobalMediaKeys = desktopSettings.globalMediaKeys;

  for (const key of PUBLIC_SETTING_KEYS) {
    if (typeof patch[key] === 'boolean') {
      desktopSettings[key] = patch[key];
    }
  }

  saveDesktopSettings();

  if (
    desktopSettings.launchAtStartup !== prevLaunchAtStartup ||
    desktopSettings.startMinimized !== prevStartMinimized
  ) {
    applyLoginItemSettings();
  }

  if (desktopSettings.alwaysOnTop !== prevAlwaysOnTop && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(Boolean(desktopSettings.alwaysOnTop));
  }

  if (desktopSettings.preventSleepWhilePlaying !== prevPreventSleep) {
    syncPowerSaveBlocker();
  }

  if (desktopSettings.globalMediaKeys !== prevGlobalMediaKeys) {
    syncGlobalMediaKeys();
  }

  updateTrayMenu();
  const publicSettings = toPublicSettings(desktopSettings);
  sendToRenderer('desktop:settings-changed', publicSettings);
  return publicSettings;
}

function getValidatedBounds(saved) {
  if (!saved || typeof saved !== 'object') return null;
  const { x, y, width, height } = saved;
  if (![x, y, width, height].every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return null;
  }

  const w = Math.max(420, Math.round(width));
  const h = Math.max(620, Math.round(height));
  const rect = { x: Math.round(x), y: Math.round(y), width: w, height: h };

  try {
    const display = screen.getDisplayMatching(rect);
    const wa = display?.workArea;
    if (!wa) return null;
    const overlapX = Math.min(rect.x + rect.width, wa.x + wa.width) - Math.max(rect.x, wa.x);
    const overlapY = Math.min(rect.y + rect.height, wa.y + wa.height) - Math.max(rect.y, wa.y);
    if (overlapX < 100 || overlapY < 80 || rect.y < wa.y - 20) {
      return { width: Math.min(w, wa.width), height: Math.min(h, wa.height) };
    }
    return rect;
  } catch {
    return null;
  }
}

function captureWindowBoundsNow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isMinimized() && !mainWindow.isMaximized() && !mainWindow.isFullScreen()) {
    desktopSettings.windowBounds = mainWindow.getBounds();
  }
  desktopSettings.isMaximized = mainWindow.isMaximized();
  desktopSettings.isFullscreen = mainWindow.isFullScreen();
  saveDesktopSettings();
}

function scheduleBoundsSave() {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null;
    captureWindowBoundsNow();
  }, 400);
}

function setFullscreen(flag) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const target = Boolean(flag);
  if (!mainWindow.isVisible() && target) {
    showAndFocusWindow();
  }
  mainWindow.setFullScreen(target);
  return mainWindow.isFullScreen();
}

function toggleFullscreen() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  return setFullscreen(!mainWindow.isFullScreen());
}

function showAndFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  if (pendingRestoreState) {
    const { maximize, fullscreen } = pendingRestoreState;
    pendingRestoreState = null;
    if (fullscreen) {
      mainWindow.setFullScreen(true);
    } else if (maximize) {
      mainWindow.maximize();
    }
  }
  mainWindow.focus();
  updateTrayMenu();
}

function toggleShowHideWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
    mainWindow.hide();
    updateTrayMenu();
  } else {
    showAndFocusWindow();
  }
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const isVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const menu = Menu.buildFromTemplate([
    {
      label: isVisible ? 'Hide Cadence' : 'Show Cadence',
      click: () => toggleShowHideWindow(),
    },
    { type: 'separator' },
    {
      label: 'Play / Pause',
      click: () => sendMediaKey('play-pause'),
    },
    {
      label: 'Previous Track',
      click: () => sendMediaKey('prev'),
    },
    {
      label: 'Next Track',
      click: () => sendMediaKey('next'),
    },
    { type: 'separator' },
    {
      label: 'Toggle Fullscreen',
      click: () => toggleFullscreen(),
    },
    {
      label: 'Launch at Startup',
      type: 'checkbox',
      checked: Boolean(desktopSettings.launchAtStartup),
      click: (item) => {
        updateDesktopSettings({ launchAtStartup: Boolean(item.checked) });
      },
    },
    {
      label: 'Start Minimized',
      type: 'checkbox',
      checked: Boolean(desktopSettings.startMinimized),
      click: (item) => {
        updateDesktopSettings({ startMinimized: Boolean(item.checked) });
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Cadence',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  if (tray && !tray.isDestroyed()) return tray;
  const icon = nativeImage.createFromPath(ICON_PATH);
  tray = new Tray(icon);
  tray.setToolTip('Cadence · Ambient Music Player');
  tray.on('click', () => showAndFocusWindow());
  tray.on('double-click', () => showAndFocusWindow());
  updateTrayMenu();
  return tray;
}

function getChromeUserAgent() {
  const chromeVersion = process.versions.chrome || '134.0.0.0';
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
}

function buildCookieHeader(cookies) {
  const byName = new Map();
  for (const cookie of cookies) {
    if (!cookie?.name || typeof cookie.value !== 'string' || !cookie.value) continue;
    byName.set(cookie.name, cookie.value);
  }
  return Array.from(byName.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

async function clearProviderAuthCookies(authSession, provider) {
  const namesToClear =
    provider === 'youtube'
      ? new Set(['SAPISID', '__Secure-3PAPISID', 'SID'])
      : new Set(['sp_dc']);
  try {
    const cookies = await authSession.cookies.get({});
    await Promise.all(
      cookies
        .filter((c) => c?.name && namesToClear.has(c.name))
        .map((c) => {
          const protocol = c.secure ? 'https:' : 'http:';
          const host = (c.domain || '').replace(/^\./, '');
          if (!host) return Promise.resolve();
          const cookieUrl = `${protocol}//${host}${c.path || '/'}`;
          return authSession.cookies.remove(cookieUrl, c.name).catch(() => {});
        }),
    );
  } catch {
    // Ignore cookie clear errors and proceed to sign-in
  }
}

function openProviderSignIn(provider) {
  if (provider === 'youtube') {
    return Promise.resolve({
      ok: false,
      provider: 'youtube',
      error:
        'Google blocks sign-in inside embedded app windows. Use System Browser Google Sign-In instead.',
    });
  }
  if (provider !== 'spotify') {
    return Promise.resolve({ ok: false, error: `Unsupported provider: ${String(provider)}` });
  }

  const existing = activeAuthWindows.get(provider);
  if (existing && !existing.isDestroyed()) {
    existing.focus();
    return Promise.resolve({ ok: false, error: 'Sign-in window is already open' });
  }

  const userDataDir = app.getPath('userData');
  const partition = `persist:cadence-auth-${provider}`;
  const authSession = session.fromPartition(partition);
  const chromeUA = getChromeUserAgent();
  authSession.setUserAgent(chromeUA);

  const startUrl =
    provider === 'youtube'
      ? 'https://music.youtube.com'
      : 'https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2F';

  return new Promise((resolve) => {
    let settled = false;
    let checking = false;
    let pollTimer = null;
    let settleTimer = null;

    const authWin = new BrowserWindow({
      width: 520,
      height: 700,
      minWidth: 420,
      minHeight: 540,
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      title:
        provider === 'youtube'
          ? 'Sign in to YouTube Music · Cadence'
          : 'Sign in to Spotify · Cadence',
      backgroundColor: '#0b0e14',
      autoHideMenuBar: true,
      icon: ICON_PATH,
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    activeAuthWindows.set(provider, authWin);
    authWin.setMenuBarVisibility(false);
    authWin.webContents.setUserAgent(chromeUA);

    // Keep OAuth popups inside the same auth window so sign-in finishes cleanly
    authWin.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        void authWin.loadURL(url, { userAgent: chromeUA });
      }
      return { action: 'deny' };
    });

    const cleanup = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (settleTimer) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
      authSession.cookies.removeListener('changed', onCookieChanged);
      if (activeAuthWindows.get(provider) === authWin) {
        activeAuthWindows.delete(provider);
      }
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!authWin.isDestroyed()) {
        authWin.close();
      }
      resolve(result);
    };

    const checkAuthCookies = async () => {
      if (settled || checking || authWin.isDestroyed()) return;
      checking = true;
      try {
        if (provider === 'youtube') {
          const currentUrl = authWin.webContents.getURL();
          let hostname = '';
          try {
            hostname = new URL(currentUrl).hostname.toLowerCase();
          } catch {
            hostname = '';
          }
          if (hostname !== 'music.youtube.com') return;

          const domainCookies = await authSession.cookies.get({ domain: 'youtube.com' });
          const sapisidCookie =
            domainCookies.find((c) => c.name === 'SAPISID' && c.value) ||
            domainCookies.find((c) => c.name === '__Secure-3PAPISID' && c.value);
          if (!sapisidCookie) return;

          const allCookies = await authSession.cookies.get({ url: 'https://music.youtube.com' });
          const cookieHeader = buildCookieHeader(allCookies.length ? allCookies : domainCookies);
          const { saveProviderAuth } = await import('../server/privateAuth.mjs');
          await saveProviderAuth(userDataDir, 'youtube', {
            cookieHeader,
            sapisid: sapisidCookie.value,
          });
          finish({ ok: true, provider: 'youtube' });
        } else {
          const currentUrl = authWin.webContents.getURL();
          let hostname = '';
          try {
            hostname = new URL(currentUrl).hostname.toLowerCase();
          } catch {
            hostname = '';
          }
          if (hostname !== 'open.spotify.com') return;

          const domainCookies = await authSession.cookies.get({ domain: 'spotify.com' });
          const spDcCookie = domainCookies.find((c) => c.name === 'sp_dc' && c.value);
          if (!spDcCookie) return;

          const allCookies = await authSession.cookies.get({ url: 'https://open.spotify.com' });
          const merged = allCookies.some((c) => c.name === 'sp_dc' && Boolean(c.value))
            ? allCookies
            : [...allCookies, spDcCookie];
          const cookieHeader = buildCookieHeader(merged);
          const { saveProviderAuth } = await import('../server/privateAuth.mjs');
          await saveProviderAuth(userDataDir, 'spotify', {
            cookieHeader,
            spDc: spDcCookie.value,
          });
          finish({ ok: true, provider: 'spotify' });
        }
      } catch (err) {
        finish({ ok: false, provider, error: err instanceof Error ? err.message : String(err) });
      } finally {
        checking = false;
      }
    };

    const scheduleCheck = () => {
      if (settled) return;
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = null;
        void checkAuthCookies();
      }, 300);
    };

    const onCookieChanged = (_event, cookie, _cause, removed) => {
      if (removed || settled) return;
      if (
        provider === 'youtube' &&
        (cookie.name === 'SAPISID' || cookie.name === '__Secure-3PAPISID')
      ) {
        scheduleCheck();
      } else if (provider === 'spotify' && cookie.name === 'sp_dc') {
        scheduleCheck();
      }
    };

    authWin.on('closed', () => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve({ ok: false, provider, cancelled: true });
      }
    });

    void (async () => {
      await clearProviderAuthCookies(authSession, provider);
      if (settled || authWin.isDestroyed()) return;
      authSession.cookies.on('changed', onCookieChanged);
      authWin.webContents.on('did-navigate', scheduleCheck);
      authWin.webContents.on('did-finish-load', scheduleCheck);
      pollTimer = setInterval(() => {
        void checkAuthCookies();
      }, 1000);
      await authWin.loadURL(startUrl, { userAgent: chromeUA });
    })().catch((err) => {
      finish({ ok: false, provider, error: err instanceof Error ? err.message : String(err) });
    });
  });
}

async function signOutProvider(provider) {
  if (provider !== 'youtube' && provider !== 'spotify') {
    return { ok: false, error: `Unsupported provider: ${String(provider)}` };
  }

  try {
    const existing = activeAuthWindows.get(provider);
    if (existing && !existing.isDestroyed()) {
      existing.close();
    }

    const authSession = session.fromPartition(`persist:cadence-auth-${provider}`);
    await authSession.clearStorageData({
      storages: ['cookies', 'localstorage', 'sessionstorage', 'indexdb', 'cachestorage'],
    });
    await authSession.clearCache();

    const { clearProviderAuth } = await import('../server/privateAuth.mjs');
    await clearProviderAuth(app.getPath('userData'), provider);
    return { ok: true, provider };
  } catch (err) {
    return { ok: false, provider, error: err instanceof Error ? err.message : String(err) };
  }
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:getSettings', () => toPublicSettings(desktopSettings));
  ipcMain.handle('desktop:updateSettings', (_event, patch) => updateDesktopSettings(patch));
  ipcMain.handle('desktop:isFullscreen', () =>
    Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()),
  );
  ipcMain.handle('desktop:toggleFullscreen', () => toggleFullscreen());
  ipcMain.handle('desktop:setFullscreen', (_event, flag) => setFullscreen(flag));
  ipcMain.handle('desktop:setPlaybackActive', (_event, playing) => {
    playbackActive = Boolean(playing);
    syncPowerSaveBlocker();
    return { active: powerSaveBlockerId !== null };
  });
  ipcMain.handle('desktop:minimizeToTray', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
      updateTrayMenu();
    }
    return true;
  });
  ipcMain.handle('auth:signIn', (_event, provider) => openProviderSignIn(provider));
  ipcMain.handle('auth:signOut', (_event, provider) => signOutProvider(provider));
  ipcMain.handle('desktop:openExternal', (_event, rawUrl) => {
    try {
      const parsed = new URL(String(rawUrl || ''));
      if (parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
        return true;
      }
    } catch {
      // ignore invalid URL
    }
    return false;
  });
  ipcMain.handle('yt-audio:load', (_event, { videoId, startSec, autoPlay }) =>
    ytAudioEngine.load(videoId, startSec, autoPlay),
  );
  ipcMain.handle('yt-audio:play', () => ytAudioEngine.play());
  ipcMain.handle('yt-audio:pause', () => ytAudioEngine.pause());
  ipcMain.handle('yt-audio:seek', (_event, sec) => ytAudioEngine.seek(sec));
  ipcMain.handle('yt-audio:stop', () => ytAudioEngine.stop());
  ipcMain.handle('yt-audio:setVolume', (_event, { volume, muted }) =>
    ytAudioEngine.setVolume(volume, muted),
  );
  ipcMain.handle('yt-audio:setDsp', (_event, patch) => ytAudioEngine.setDsp(patch));
}

function cleanupResources() {
  if (boundsSaveTimer) {
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = null;
  }
  if (hiddenTrimTimer) {
    clearTimeout(hiddenTrimTimer);
    hiddenTrimTimer = null;
  }

  try {
    globalShortcut.unregisterAll();
  } catch {
    // Ignore shortcut cleanup errors
  }

  if (powerSaveBlockerId !== null) {
    try {
      if (powerSaveBlocker.isStarted(powerSaveBlockerId)) {
        powerSaveBlocker.stop(powerSaveBlockerId);
      }
    } catch {
      // Ignore blocker cleanup errors
    }
    powerSaveBlockerId = null;
  }

  ytAudioEngine.destroy();

  if (tray && !tray.isDestroyed()) {
    tray.destroy();
    tray = null;
  }

  if (serverHandle?.server) {
    serverHandle.server.closeAllConnections?.();
    serverHandle.server.close();
    serverHandle = null;
  }
}

async function createWindow() {
  const distDir = path.resolve(__dirname, '..', 'dist');
  const userDataDir = app.getPath('userData');

  if (!serverHandle?.server?.listening) {
    try {
      serverHandle = await startCadenceServer({
        port: 4173,
        host: '0.0.0.0',
        distDir,
        stateDir: userDataDir,
        silent: true,
      });
    } catch (err) {
      if (err && err.code === 'EADDRINUSE') {
        serverHandle = await startCadenceServer({
          port: 0,
          host: '0.0.0.0',
          distDir,
          stateDir: userDataDir,
          silent: true,
        });
      } else {
        throw err;
      }
    }
  }

  const localUrl = `http://127.0.0.1:${serverHandle.port}`;
  const allowedOrigin = new URL(localUrl).origin;
  const isAllowedOrigin = (targetUrl) => {
    try {
      return new URL(targetUrl).origin === allowedOrigin;
    } catch {
      return false;
    }
  };
  const savedBounds = getValidatedBounds(desktopSettings.windowBounds);
  const launchedMinimizedArg = process.argv.includes('--minimized');
  const shouldStartMinimized = launchedMinimizedArg || Boolean(desktopSettings.startMinimized);

  mainWindow = new BrowserWindow({
    width: savedBounds?.width ?? 1360,
    height: savedBounds?.height ?? 860,
    ...(typeof savedBounds?.x === 'number' && typeof savedBounds?.y === 'number'
      ? { x: savedBounds.x, y: savedBounds.y }
      : {}),
    minWidth: 420,
    minHeight: 620,
    title: 'Cadence · Ambient Music Player',
    backgroundColor: '#08090d',
    autoHideMenuBar: true,
    icon: ICON_PATH,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false,
      backgroundThrottling: true,
      enableWebSQL: false,
    },
  });

  // Restrict embedded wallpaper <webview> strictly to muted YouTube watch URLs
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.spellcheck = false;
    webPreferences.backgroundThrottling = true;
    webPreferences.enableWebSQL = false;
    const target = String(params?.src || '');
    if (target === 'about:blank') return;
    try {
      const parsed = new URL(target);
      const host = parsed.hostname.toLowerCase();
      const isYt = host === 'www.youtube.com' || host === 'youtube.com';
      const v = parsed.searchParams.get('v') || '';
      if (isYt && parsed.pathname === '/watch' && /^[a-zA-Z0-9_-]{6,16}$/.test(v)) {
        return;
      }
    } catch {
      // fall through
    }
    event.preventDefault();
  });

  Menu.setApplicationMenu(null);
  mainWindow.setAlwaysOnTop(Boolean(desktopSettings.alwaysOnTop));

  // Lock mainWindow navigation to the local app origin and open external links in default browser
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedOrigin(url)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) {
        void shell.openExternal(url);
      }
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !isAllowedOrigin(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Wire F11 fullscreen toggle
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      input.key === 'F11' &&
      !input.control &&
      !input.alt &&
      !input.meta
    ) {
      event.preventDefault();
      toggleFullscreen();
    }
  });

  mainWindow.on('enter-full-screen', () => {
    desktopSettings.isFullscreen = true;
    saveDesktopSettings();
    sendToRenderer('desktop:fullscreen-changed', true);
    updateTrayMenu();
  });

  mainWindow.on('leave-full-screen', () => {
    desktopSettings.isFullscreen = false;
    saveDesktopSettings();
    sendToRenderer('desktop:fullscreen-changed', false);
    updateTrayMenu();
  });

  mainWindow.on('maximize', () => {
    desktopSettings.isMaximized = true;
    saveDesktopSettings();
  });

  mainWindow.on('unmaximize', () => {
    desktopSettings.isMaximized = false;
    saveDesktopSettings();
  });

  mainWindow.on('resize', scheduleBoundsSave);
  mainWindow.on('move', scheduleBoundsSave);

  mainWindow.on('show', () => {
    updateTrayMenu();
    notifyWindowVisibility(true);
  });
  mainWindow.on('hide', () => {
    updateTrayMenu();
    notifyWindowVisibility(false);
  });
  mainWindow.on('minimize', () => {
    notifyWindowVisibility(false);
  });
  mainWindow.on('restore', () => {
    notifyWindowVisibility(true);
  });

  mainWindow.on('close', (event) => {
    captureWindowBoundsNow();
    if (!isQuitting && desktopSettings.minimizeToTrayOnClose) {
      event.preventDefault();
      mainWindow?.hide();
      updateTrayMenu();
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (shouldStartMinimized) {
      pendingRestoreState = {
        maximize: Boolean(desktopSettings.isMaximized),
        fullscreen: Boolean(desktopSettings.isFullscreen),
      };
      updateTrayMenu();
      return;
    }

    if (desktopSettings.isFullscreen) {
      mainWindow?.show();
      mainWindow?.setFullScreen(true);
    } else if (desktopSettings.isMaximized) {
      mainWindow?.maximize();
      mainWindow?.show();
    } else {
      mainWindow?.show();
    }
    updateTrayMenu();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  createTray();
  await mainWindow.loadURL(localUrl);
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv?.includes('--minimized')) return;
    showAndFocusWindow();
  });

  app.whenReady().then(() => {
    applyLeanSessionPermissions(session.defaultSession);
    applyLeanSessionPermissions(session.fromPartition('persist:cadence-auth-youtube'));

    app.on('web-contents-created', (_event, contents) => {
      if (contents.getType() !== 'webview') return;
      contents.setAudioMuted(true);
      contents.setUserAgent(getChromeUserAgent());
      registerYouTubeLiteWebContents(contents);
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
      contents.on('will-navigate', (ev, navUrl) => {
        try {
          const parsed = new URL(navUrl);
          const host = parsed.hostname.toLowerCase();
          if ((host === 'www.youtube.com' || host === 'youtube.com') && parsed.pathname === '/watch') {
            return;
          }
        } catch {
          // block
        }
        ev.preventDefault();
      });
    });

    loadDesktopSettings();
    registerIpcHandlers();
    syncGlobalMediaKeys();
    createWindow().catch((err) => {
      console.error(err);
      app.quit();
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow().catch((err) => {
          console.error(err);
          app.quit();
        });
      } else {
        showAndFocusWindow();
      }
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    captureWindowBoundsNow();
    cleanupResources();
  });

  app.on('will-quit', () => {
    cleanupResources();
  });

  app.on('window-all-closed', () => {
    if (isQuitting || !desktopSettings.minimizeToTrayOnClose) {
      cleanupResources();
      if (process.platform !== 'darwin') {
        app.quit();
      }
    }
  });
}
