# Changelog

All notable changes to Cadence are documented in this file.

## [1.0.0] - 2026-12-28

### Added

- **Player & Visual Engine**: 10 switchable player layouts, 6 Liquid Glass themes, Clear Desk mode, quick grid picker, and album-adaptive color extraction.
- **Reactive Lighting & Wallpapers**: 22 beat-reactive edge light patterns, glowing bokeh particle layer, and live music-video wallpaper switcher.
- **Universal Search & Playlists**: Multi-source search across YouTube, Spotify, Deezer, Apple Music, and local files, plus public playlist import from YouTube, YouTube Music, Spotify, and Deezer URLs.
- **Audio & Lyrics**: Time-synced lyrics overlay (inline and fullscreen), 10-band equalizer, and DSP audio effects.
- **Standalone Production Server**: Zero-dependency `server/standalone.mjs` serving `dist/` with SPA fallback, static MIME handling, and all five `/api/*` catalog and SSRF-restricted thumbnail proxy routes.
- **One-Click Launchers**: `start-cadence.bat` (Windows) and `start-cadence.sh` (macOS/Linux) with automatic dependency install, production build check, and browser launch.
- **Release Tooling**: `npm start` and `npm run release` scripts, MIT `LICENSE`, and `README.md` documentation.
