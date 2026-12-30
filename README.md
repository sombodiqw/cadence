<div align="center">

<img src="./docs/assets/cadence-hero.jpg" alt="Cadence — Ambient Desktop Music Player" width="100%" />

# Cadence

**Ambient desktop music player with Liquid Glass themes, beat-reactive edge lights, live video wallpapers, synced lyrics, Flow Smart Shuffle, and a 10-band Web Audio EQ.**

[![Release](https://img.shields.io/github/v/release/sombodiqw/cadence?style=flat-square&color=38bdf8)](https://github.com/sombodiqw/cadence/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b.svg?style=flat-square)](./LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20Web%20%7C%20Android%20Remote-6366f1?style=flat-square)](#download--quick-start)
[![Privacy](https://img.shields.io/badge/Telemetry-Zero-10b981?style=flat-square)](#privacy--security)

[Download Latest Release](https://github.com/sombodiqw/cadence/releases/latest) · [Changelog](./CHANGELOG.md) · [Security Policy](./SECURITY.md) · [License](./LICENSE)

</div>

---

## Highlights

- **11 Player Layouts** — Switch smoothly between *Albums*, *Arc*, *Pearl*, *Dial*, *Studio*, *Spotlight*, *Vision*, *Tile*, *Showcase*, *Pocket*, and *Lyric Stage* (`[` / `]`).
- **6 Liquid Glass Themes** — Translucent glass surfaces with automatic album-art color adaptation (`T` to cycle).
- **22 Beat-Reactive Edge Lights & Particles** — Real-time FFT audio-reactive perimeter lighting, video-synced Ambilight, and parallax bokeh particles.
- **Live Video Wallpapers & Animated Scenes** — Auto-matched music video wallpapers (`V`), local MP4/WebM support, and 6 volumetric fallback scenes (*Light Beams*, *Stage Spotlights*, *Liquid Aurora*, *Prism Waves*, *Cosmic Nebula*, *Vinyl Halo*).
- **10-Band EQ & Real-Time DSP FX** — Graphic equalizer, preamp, bypass, and live presets (*Bass Boost*, *Vocal*, *Club*, *Acoustic*, *Late Night*, *Electronic*, *Nightcore*, *Slowed + Reverb*, *8D Audio*, *Echo*).
- **Universal Search & Artist Profiles** — Search tracks across catalogs (`/`), open full artist discographies (Songs, Albums, EPs, Singles, Similar Artists), and play local audio files (drag & drop).
- **Flow Smart Shuffle & Play History** — Artist/album-separated no-repeat shuffle with skip/completion learning and reverse-order **Back** history.
- **Synced Lyrics & Clear Desk / Standby** — Time-synced inline and fullscreen lyrics (`L`) with offset fine-tuning, plus Clear Desk clock mode (`D`) and idle Standby screen.
- **Wi-Fi / Android Remote** — Control playback, queue, volume, and EQ from your phone on the same local network.
- **Lightweight v2.1.1 Engine** — Persistent video webview, stripped non-player page overhead, adaptive polling, and automatic canvas pause when covered or minimized to tray.

---

## Download & Quick Start

### Windows Desktop App (Recommended — No Node.js Required)

1. Download **`Cadence-Setup-2.1.1.exe`** from the [Latest GitHub Release](https://github.com/sombodiqw/cadence/releases/latest).
2. *(Optional)* Verify the file integrity using the SHA-256 checksum listed on the release page:
   ```powershell
   Get-FileHash .\Cadence-Setup-2.1.1.exe -Algorithm SHA256
   ```
3. Run the installer to install Cadence with Start Menu & Desktop shortcuts, Windows tray support, global media keys, and a clean uninstaller.

> **Note about Windows SmartScreen:** Cadence is a free, open-source community release and the Windows installer is currently **not code-signed** with a paid commercial certificate. Windows Defender SmartScreen may display *"Windows protected your PC"*. Click **More info → Run anyway** (or build directly from source below).

### Run from Source (Windows / macOS / Linux)

Requires **Node.js 18+**.

```bash
git clone https://github.com/sombodiqw/cadence.git
cd cadence
npm install
npm run build
npm start
```

Open `http://localhost:4173` in your browser, or run the desktop Electron app directly:

```bash
npm run desktop
```

Quick launchers are also included for standalone web mode:
- **Windows:** `start-cadence.bat`
- **macOS / Linux:** `chmod +x start-cadence.sh && ./start-cadence.sh`

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `←` / `→` | Previous / Next track |
| `[` / `]` | Previous / Next player layout |
| `T` | Cycle Liquid Glass theme |
| `V` | Open live video wallpaper switcher |
| `P` | Open playlists & library manager |
| `G` | Open 3×3 quick visual grid |
| `L` | Toggle synced lyrics |
| `D` | Toggle Clear Desk clock mode |
| `F11` | Toggle fullscreen |
| `M` | Mute / Unmute |
| `Ctrl +` / `Ctrl −` / `Ctrl 0` | Zoom UI in / out / reset |
| `/` | Open universal search |
| `?` | Keyboard shortcuts & About |
| `Esc` | Close active overlay or panel |

---

## Development Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server with live API middleware |
| `npm run build` | Type-check (`tsc -b`) and build production bundle to `dist/` |
| `npm start` | Run zero-dependency standalone Node server (`server/standalone.mjs`) |
| `npm test` | Run unit tests (Vitest) |
| `npm run desktop` | Build and launch Electron desktop app locally |
| `npm run dist:win` | Build Windows NSIS installer (`release/Cadence-Setup-<version>.exe`) |

---

## Privacy & Security

- **100% Local-First:** All settings, playlists, likes, and listening history stay on your device. Cadence includes **zero telemetry, analytics, or tracking**.
- **No Bundled Secrets:** Public releases do not ship with developer API keys or OAuth client secrets. Optional private account connections are encrypted locally on disk.
- See [SECURITY.md](./SECURITY.md) for full details and vulnerability reporting.

---

## Legal Disclaimer & License

- **Independent Community Project:** Cadence is an independent, open-source software project. It is **not affiliated with, endorsed by, sponsored by, or officially connected to** YouTube, Google, Spotify, Apple, or Deezer. All product names, logos, and trademarks are the property of their respective owners.
- **User Responsibility:** Cadence acts as a local desktop/web interface for your own audio files and publicly accessible third-party services. Users are solely responsible for complying with the Terms of Service of any third-party platform they access and with applicable copyright laws in their jurisdiction.
- **No Warranty / Limitation of Liability:** This software is provided **"AS IS"**, without warranty of any kind, express or implied. In no event shall the authors or copyright holders be liable for any claim, damages, or other liability arising from the use of this software.

Licensed under the **MIT License** — see [LICENSE](./LICENSE) for the full text.
