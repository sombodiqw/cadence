import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, shell } from 'electron';
import { startCadenceServer } from '../server/standalone.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let mainWindow = null;
let serverHandle = null;

// Allow autoplay without friction for ambient audio/video playback
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function createWindow() {
  const distDir = path.resolve(__dirname, '..', 'dist');
  serverHandle = await startCadenceServer({
    port: 0,
    host: '127.0.0.1',
    distDir,
    silent: true,
  });

  const iconPath = path.resolve(__dirname, '..', 'build', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 420,
    minHeight: 620,
    title: 'Cadence · Ambient Music Player',
    backgroundColor: '#08090d',
    autoHideMenuBar: true,
    icon: iconPath,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  // Open external streaming links (Spotify, YouTube Music, Apple, etc.) in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(serverHandle.url)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(serverHandle.url);
}

app.whenReady().then(() => {
  void createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (serverHandle?.server) {
    serverHandle.server.close();
    serverHandle = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
