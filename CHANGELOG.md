# Changelog

All notable changes to Cadence are documented in this file.

## [1.1.0] - 2026-12-28

### Added

- **Video-Adaptive Ambilight Edge Lights**: Syncs all 4 screen edges (`top`, `bottom`, `left`, `right`) and bokeh particles live to the playing music video — sampling local MP4/WebM `<video>` frames directly and interpolating YouTube storyboard mosaic frames (`/api/video-storyboard`) with a toggle in **Settings → Glow**.
- **Smart Shuffle Auto-Radio & Auto-Linked Queue**: Automatically discovers and links taste-matched upcoming songs (`/api/smart-next`) based on the active track and listening history without manual queueing, paired with an always-visible clickable **Next / Queue** pill and full interactive Queue drawer (`Now playing`, `Up next`, `Smart` badges, `Refresh picks`, track removal).
- **Personal Account Sync**: Connect personal **YouTube / YouTube Music** (`@handle` or channel URL), **Deezer** (username/ID + Loved Tracks), and **Spotify** (public profile or full OAuth 2.0 PKCE for private playlists & Liked Songs) accounts in **Playlists → Connected accounts** with automatic background re-sync on launch (`/api/account/playlists`).
- **Idle Standby Screen & Smooth Transitions**: Automatic idle Standby screen (`Clock`, `Minimal`, `Ambient orb`) with configurable timeout (`1`–`30` min, default `5` min), smooth layout crossfades, and stage focus camera transitions.
- **Settings Live Inspector Dock**: Replaced the blocking centered modal with a non-blocking frosted right-side Live Inspector Dock (`Look`, `Glow`, `Clock`, `Media`, `Standby`, `App`) that dynamically spotlights the Clock, Edge Glows (with live groove preview even when paused), Lyrics, and Standby screen as you edit them.
- **Minimal Blurred Spotlight Search**: Rebuilt Search into a compact, heavily blurred command palette with an inline source dropdown, keyboard navigation (`↑`/`↓`/`Enter`/`Esc`), recent tracks with real durations, and drag-over-only local file drop overlay.

### Changed

- **Removed Default AI-Created Albums**: Deleted built-in placeholder demo albums (`demoLibrary.ts`) in favor of a clean `EmptyStage` (`Search music`, `Connect account`, `Import files`, or `Resume with Smart Shuffle`) and persisted real user queues.
- **High-Craft Glowing Side Animations**: Rebuilt all 22 `EdgeLightCanvas` animations around a 3-layer motion architecture — continuous tapered spline ribbons for `Snakes`, persistent branched recursive midpoint-displacement plasma bolts with strike/hold/decay envelopes for `Lightning`, feathered `Aurora` curtains, physics-based `Fire`/`Ocean`/`Fireworks`/`Rain`/`Matrix`/`Laser`, and 3-plane parallax particles.
- **Unified Frosted Glass Overlays**: Standardized `EqPopover`, `VideoSwitcherModal`, `QuickGridPicker`, `SourcePopover`, `PlaylistsModal`, `SearchModal`, `OnboardingModal`, and lyrics controls onto high-legibility frosted blur surfaces (`menu-backdrop` + `command-surface`).

### Fixed

- Fixed YouTube playlist import and YouTube account sync returning empty track lists by adding `lockupViewModel` and `thumbnailBottomOverlayViewModel` duration parsing across both servers.
- Fixed `YouTubeStage` permanently losing playback after `videoId` cleared and resolved cold-load `onReady` races.
- Fixed duplicate local file imports when dropping audio onto `EmptyStage` or `SearchModal`.
- Fixed orphaned/dual audio playback when removing the currently playing track from the queue.
- Fixed 150ms `currentTime` polling churn re-registering global `keydown` and `MediaSession` listeners, and routed OS Media Session play/pause to YouTube tracks.
- Fixed `Settings → Glow` `All 22 edge styles` disclosure collapsing to zero height inside flexbox.
- Fixed `/` and `V` keyboard shortcuts leaking characters into Search and Video Switcher inputs, fixed waking Standby with a key also firing shortcuts, and changed `Escape` to close only the topmost open layer.
- Fixed 1–4 track queues duplicating album covers across `Albums`, `Arc`, `Pearl`, and `Studio` carousels, prevented carousel/sidebar/header overlap with Settings open, moved `EdgeLightCanvas` behind UI chrome to stop text washout, fixed inline lyrics overlapping the Clock pill, and hardened `/api/thumb` against 3xx redirect SSRF.

## [1.0.0] - 2026-12-28

### Added

- **Player & Visual Engine**: 10 switchable player layouts, 6 Liquid Glass themes, Clear Desk mode, quick grid picker, and album-adaptive color extraction.
- **Reactive Lighting & Wallpapers**: 22 beat-reactive edge light patterns, glowing bokeh particle layer, and live music-video wallpaper switcher.
- **Universal Search & Playlists**: Multi-source search across YouTube, Spotify, Deezer, Apple Music, and local files, plus public playlist import from YouTube, YouTube Music, Spotify, and Deezer URLs.
- **Audio & Lyrics**: Time-synced lyrics overlay (inline and fullscreen), 10-band equalizer, and DSP audio effects.
- **First-Run Onboarding Tutorial**: Interactive 4-step setup guide shown on first launch to choose a starter layout, link streaming platforms, customize themes and glowing sides, and learn shortcuts (replayable anytime).
- **Windows Desktop Installer**: Native Electron desktop app and NSIS `.exe` installer (`Cadence-Setup-1.0.0.exe`) with custom icon, Start Menu & Desktop shortcuts, and uninstaller.
- **Standalone Production Server**: Zero-dependency `server/standalone.mjs` serving `dist/` with SPA fallback, static MIME handling, and all five `/api/*` catalog and SSRF-restricted thumbnail proxy routes.
- **One-Click Launchers**: `start-cadence.bat` (Windows) and `start-cadence.sh` (macOS/Linux) with automatic dependency install, production build check, and browser launch.
- **Release Tooling**: `npm start` and `npm run release` scripts, MIT `LICENSE`, and `README.md` documentation.
