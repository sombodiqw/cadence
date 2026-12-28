# Cadence v1.1.0

Cadence is a standalone local-first web music player with Liquid Glass themes, beat-reactive visual effects, live music-video wallpapers, universal catalog search, synced lyrics, and a 10-band Web Audio equalizer.

## Features

- **10 Player Layouts** — Switch between Albums, Arc, Pearl, Dial, Studio, Spotlight, Vision, Tile, Showcase, and Pocket skins (`[` / `]`).
- **6 Liquid Glass Themes** — Translucent glass surfaces with album-adaptive tinting (`T` to cycle themes).
- **22 Beat-Reactive Edge Lights & Bokeh Particles** — Audio-reactive perimeter lighting patterns paired with glowing bokeh particles driven by live playback energy.
- **Live Music-Video Wallpapers** — Search and play matching music videos as full-bleed background wallpapers (`V`).
- **Universal Search & Playlist Importer** — Search across YouTube, Spotify, Deezer, Apple Music, and local audio files (`/`), or import public playlists from YouTube, YouTube Music, Spotify, and Deezer URLs (`P`).
- **Synced Lyrics** — Time-synced lyrics overlay with fullscreen toggle (`L`).
- **First-Run Setup Guide** — Interactive 4-step walkthrough on first launch to pick a starter layout, link streaming platforms, style themes & glowing sides, and learn shortcuts (replayable anytime from Settings or `?`).
- **10-Band EQ & DSP FX** — Built-in 10-band graphic equalizer with presets and real-time audio processing.

## Quick Start

### Windows Installer (Recommended — No Node.js Required)

Run **`release/Cadence-Setup-1.1.0.exe`** to install Cadence as a native Windows desktop app with Start Menu & Desktop shortcuts and an uninstaller.

### Standalone Web Mode (Windows / macOS / Linux)

Requires **Node.js 18+** (uses built-in `fetch`; no extra runtime dependencies).

### Windows

Double-click `start-cadence.bat` (or run it from Command Prompt / PowerShell):

```bat
start-cadence.bat
```

### macOS / Linux

```bash
chmod +x start-cadence.sh
./start-cadence.sh
```

Both launchers start immediately when using a pre-built release archive (no `npm install` needed). From a source clone, they install dependencies and build `dist/` automatically on first run, then start the standalone server on `http://localhost:4173` and open your default browser.

### Manual CLI

```bash
npm install
npm run build
npm start
```

To use a custom port:

```bash
PORT=8080 npm start
```

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `ArrowLeft` / `ArrowRight` | Previous / Next track |
| `[` / `]` | Previous / Next player layout |
| `T` | Cycle Liquid Glass theme |
| `V` | Toggle music-video wallpaper switcher |
| `P` | Toggle playlists & URL importer |
| `G` | Toggle quick grid picker |
| `L` | Toggle synced lyrics |
| `D` | Toggle Clear Desk mode |
| `M` | Mute / Unmute |
| `/` | Open universal search |
| `?` | Open keyboard shortcuts & About dialog |
| `Escape` | Close active overlay, modal, lyrics, or Clear Desk mode |

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite development server with live API middleware |
| `npm run build` | Type-check (`tsc -b`) and build production assets to `dist/` |
| `npm start` | Serve `dist/` and live `/api/*` endpoints via `server/standalone.mjs` |
| `npm test` | Run unit tests with Vitest |
| `npm run replica:check` | Run WCAG contrast, feature parity, and brand hygiene checks |
| `npm run release` | Run full build, test suite, and release verification checks |
| `npm run dist:win` | Build Windows NSIS desktop installer (`release/Cadence-Setup-1.1.0.exe`) |

## Standalone Server API

`server/standalone.mjs` is a zero-dependency Node.js server that serves the built SPA from `dist/` and provides five endpoints:

- `GET /api/search?q=<query>&source=<all|youtube|spotify|deezer|apple|soundcloud|amazon>`
- `GET /api/video?q=<query>`
- `GET /api/import-playlist?url=<public-playlist-url>`
- `GET /api/resolve-track?q=<artist-and-title>`
- `GET /api/thumb?url=<https-image-url>` (restricted to an explicit HTTPS artwork host allowlist)

## License

MIT License — see [LICENSE](./LICENSE).
