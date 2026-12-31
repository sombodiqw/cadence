# Changelog

All notable changes to Cadence are documented in this file.

## [2.2.0] - 2026-12-31

### Added & Changed

- **Tauri v2 + Windows WebView2 Desktop Edition (`src-tauri/`)**:
  - Replaced the 251 MB Electron binary with a **4.4 MB native Rust Tauri v2 host** rendering the **exact same React + Tailwind + Liquid Glass frontend** via Windows 11's built-in Microsoft Edge WebView2 runtime — preserving 100% of all 11 skins, 6 themes, 22 edge lights, live video wallpapers, 10-band EQ + DSP FX, synced lyrics, search, artist profiles, Flow Smart Shuffle, OAuth/account sync, and LAN/Android remote.
  - Native Win32 desktop integrations with zero extra plugin bloat: System Tray media menu, global hardware media keys (`RegisterHotKey`), Launch at Windows Startup (`HKCU\...\Run\Cadence`), Start Minimized (`--minimized`), Minimize to Tray on Close, Always on Top, Prevent Display Sleep while playing (`SetThreadExecutionState`), saved window bounds, `F11` fullscreen, native WebView2 zoom (`set_zoom`), and single-instance lock.
  - Shared `%APPDATA%\cadence-player\` state & `http://127.0.0.1:4173` origin so existing settings, playlists, and auth tokens migrate seamlessly.
  - **Self-contained NSIS Installer shrunk 4.6×**: `Cadence_2.2.0_x64-setup.exe` is **25.55 MB** (down from 119.02 MB Electron).
  - **3× Lower Active Playback CPU**: Measured **50.0% of 1 core (~3% total CPU)** during active YouTube playback + video + Edge Lights + EQ (down from 147.2% of 1 core on Electron v2.1.3), and **115.6–189.6 MB** idle RAM (1–5% of 1 core).
- **Fixed Hidden Video Watchdog & Paused Fallback Mounting**: Prevented `VideoBackdrop` from triggering its 8s stall fallback while minimized/hidden in tray, and skipped mounting fallback `<YouTubeStage>` wallpaper iframes while paused or hidden.

## [2.1.3] - 2026-12-31

### Fixed

- **Direct YouTube Audio & Video Streaming Without Spawning Extra Chromium Renderers**: Fixed `proxyMediaRange()` in `server/mediaStream.mjs` to cap open-ended Chromium media requests (`Range: bytes=0-` / missing `Range`) to bounded 2 MB chunks (`bytes=start-(start+2MB-1)`) when proxying `googlevideo.com`. YouTube rejects open-ended ranges with HTTP 403, which previously caused Electron `<audio>` and `<video>` to fail and spawn 4–5 extra YouTube renderer processes + `VideoCaptureService` (~750 MB RAM). Native direct streaming now plays full-length tracks and 720p HD video wallpapers inside the single main renderer (~140–230 MB RAM total).

## [2.1.2] - 2026-12-31

### Changed & Optimized

- **Deep Electron RAM & CPU Optimization (All Features & Visuals Preserved)**:
  - **Direct-First Desktop Media Pipeline**: Routes YouTube audio (`/api/audio-stream` + local Web Audio 10-band EQ/DSP) and 720p HD video wallpapers (`/api/video-stream` + live pixel-sampled Ambilight + all 5 Video Motion FX) natively inside the single main renderer process, eliminating two separate 150–350 MB YouTube Chromium renderers while keeping automatic seamless fallback to `electron/ytAudioEngine.mjs` (now with 45s idle auto-destroy) and `<ElectronYouTubeWallpaper>` whenever a stream is restricted.
  - **Eliminated Hidden Idle GPU/CPU Spin (`-99%` Idle CPU)**: Unmounted `StandbyScreen` when inactive (fixing a permanent full-screen `backdrop-blur-xl` + 60 FPS `.standby-orb` animation while hidden), halted `BackdropCanvas` RAF while paused and unmounted its blurred album-art echo when covered by video, and stopped unnecessary 1 Hz clock re-renders when seconds are disabled.
  - **Lean Chromium Engine & Zero `VideoCaptureService`**: Added memory/cache caps (`--js-flags=--max-old-space-size=128`, `--force-gpu-mem-available-mb=64`, 16 MB disk/media caches, `--renderer-process-limit=2`, disabled spellcheck/Translate/MediaRouter/BackForwardCache), denied unused camera/mic permissions so Chromium never spawns `VideoCaptureService`, and wired `desktop:window-visibility` IPC + delayed code-cache trimming on minimize/tray hide.
  - **Lazy DSP & GPU Compositor Tuning**: Lazily allocate and connect Web Audio `ConvolverNode` and `DelayNode` only when Reverb/Echo > 0 (zero convolution CPU on dry presets), unlocked Windows DirectComposition hardware video overlay when blur is 0, throttled Ambilight pixel sampling to ~3.5 Hz, scaled `EdgeLightCanvas` smoothly (`0.65×` / `0.5×` optimized) at ~24 FPS, calibrated Liquid Glass blur kernels (`14–18px`), and throttled non-lyrics UI time ticks to 2 Hz.
  - **Measured Results (Windows Task Manager Private Working Set)**: Idle RAM **136.5 MB** (4 processes) at **0.6% of 1 core (~0.05% total CPU)**; Active YouTube audio + 720p HD video wallpaper + Edge Lights + EQ dropped from **617.7 MB (8 processes)** down to **290.2 MB (5 processes)**.

## [2.1.1] - 2026-12-30

### Changed & Optimized

- **Major RAM & CPU Reduction (All Features & Visuals Preserved)**:
  - Stripped YouTube page bloat (comments, sidebar recommendations, thumbnails, avatars, ads, and telemetry) on both the hidden audio engine and desktop wallpaper `<webview>`.
  - Kept a single persistent `<webview>` for `ElectronYouTubeWallpaper` (switching videos in-place via `movie_player.loadVideoById()` instead of destroying/spawning a new Chromium process on every track) and capped wallpaper resolution to `720p` (`480p` when blurred).
  - Forced minimal `tiny` (144p) video quality on the hidden audio window (full audio stream preserved) with a `160×90` surface and `paintWhenInitiallyHidden: false`.
  - Paused `BackdropCanvas` when covered by an active video wallpaper and paused all canvas animation loops (`BackdropCanvas`, `EdgeLightCanvas`, `VideoBackdrop` FX) when hidden/minimized to tray.
  - Throttled React `currentTime` state updates to ~4 Hz while keeping live FFT spectrum telemetry, and switched Electron audio polling to adaptive intervals (`95ms` active / `450ms` paused or minimized, skipping FFT when hidden).

### Fixed

- **YouTube ~10-Second Playback Error & Faster Track Startup**: Matched the YouTube audio engine User-Agent to Electron's real Chromium version (eliminating `sec-ch-ua` mismatches), fixed false 10s stall timeouts during loading/ads, lowered unmute threshold to `readyState >= 2`, added automatic error recovery in both audio and wallpaper players, and deferred secondary lyrics/alternate-video fetches by 450ms so audio starts first.
- **Shuffle + Previous (Back) History**: Added a play-history stack (`pushBackHistory` / `popBackHistory`) so pressing Back while Shuffle is enabled returns to the previously played tracks in exact reverse order, while Next continues picking shuffled tracks.

## [2.1.0] - 2026-12-30

### Added

- **Global Cross-Platform UI Zoom**: Added persistent interface zoom (`0.75×`–`1.50×`) designed for portable/tablet-sized displays and future Android sync, with a dedicated **Interface zoom** slider and `−` / `100%` / `+` controls in **Settings → Look**, keyboard shortcuts (`Ctrl +`, `Ctrl −`, `Ctrl 0`), `Ctrl + Scroll` support, native Chromium `webFrame.setZoomFactor()` in Electron, and CSS zoom fallback on Web/Android.
- **Flow-Based Smart Shuffle (Apple Music / YouTube Music / Deezer Flow Style)**: Replaced naive random shuffling with `pickSmartNextIndex()` — a no-repeat shuffle deck with artist/album separation, real listen-completion & skip-ratio feedback (`recordTrackPlay`), and server-side recommendations combining YouTube Watch-Next with Deezer Related Artists DNA (`artist/{id}/related`) plus per-batch artist diversity.
- **Fast Local-Only Update Script**: Added `scripts/update-local.ps1` (`npm run local:update`) for instant local builds and in-place updates of installed desktop builds without uninstall/reinstall.

### Fixed

- **30-Second Preview Auto-Skip & Premature Electron Track End**: Tracks marked `isPreview` (Deezer/Apple/Spotify previews without a `youtubeVideoId`) now automatically resolve to full-length YouTube audio instead of playing 30-second clips and skipping; `/api/audio-stream` no longer silently degrades a YouTube track to a 30s preview; added a `loadGraceUntil` transition guard in `electron/ytAudioEngine.mjs` to prevent false `ended` events during in-place video switches.
- **Strict Music-Only Filtering for Google/YouTube Sync & Playlists**: Upgraded `syncYouTubeOAuthPlaylists()` to batch-verify YouTube Data API `videos?part=snippet,contentDetails` metadata (enforcing official `categoryId === "10"` Music category and real durations), applied strict music filtering across private YouTube browse, HTML fallback, oEmbed, and public playlist imports, and added stale playlist pruning (`prunePrefix`) on re-sync so previously saved non-music playlists are automatically removed.

## [2.0.0] - 2026-12-30

### Added

- **Universal Artist Profiles**: Search any artist (e.g. Marko Glass, international, or underground artists) or click any artist name to open a full discography profile (`src/components/ArtistProfileModal.tsx`, `server/artistProfile.mjs`) featuring a soft-vignetted artist banner + portrait, **Songs**, **Albums**, **EPs**, **Singles**, **Feats / Appears On**, **Similar Artists**, clickable album/EP/single tracklist drill-down, **Play All / Shuffle / Queue All**, and automatic full-length playback resolution.
- **1-Click "Sign in with Google" for Private YouTube Playlists**: Built-in Desktop OAuth 2.0 PKCE support (`server/privateAuth.mjs`) opens Google's standard login in your system browser and syncs all private YouTube playlists and Liked Music automatically without requiring Client ID/Secret entry or making playlists public/unlisted.
- **Streamlined Quick Connect (Zero-API-Key Fallback)**: Added loopback-only `POST /api/auth/session` with a smart browser session parser (`Copy as cURL`, `Copy as fetch`, raw `Cookie` header, `sp_dc`, `cookies.txt`) and a 1-click **Paste & Connect** button in `PlaylistsModal.tsx`.

## [1.2.2] - 2026-12-30

### Added

- **Transparent Mini Library Menu**: Added a frosted-transparent YouTube-style Library popover (`src/components/MiniLibraryPopover.tsx`) anchored to the header **Library** button for instant playlist playback, quick playlist creation, saving the current queue, and jumping to the full playlist/account manager.
- **Header Clear Queue & Smart Shuffle Reset**: Added a one-click Clear Queue button in the top bar that stops playback, clears the queue, aborts in-flight Smart Shuffle fetches, and resets Smart Shuffle state.
- **Music-Only YouTube Filter**: Added a shared filter (`server/musicFilter.mjs`) across YouTube search, watch-related recommendations, and Smart Shuffle to enforce song-length bounds and filter out news broadcasts, ads/commercials, full movies, trailers, podcasts, vlogs, and talk shows (diacritic-aware for Romanian & English).

### Fixed

- **Smart Shuffle Current-Queue Scoping**: Scoped Smart Shuffle strictly to the active playing track and current queue (querying same-artist and similar-artist vibe matches alongside YouTube Watch Related instead of unrelated global listening history), triggering only while actively playing in the current queue.
- **Faster Seamless Track Startup & No Startup Noise**: Upgraded Electron's YouTube Audio Engine (`electron/ytAudioEngine.mjs`) to switch videos in-place via `movie_player.loadVideoById()` (~200–400ms instead of full page reloads), added a silent startup gate + 35ms fade-in (and 25ms anti-pop fade-in + pre-seek mute in `AudioEngine.ts`), and added background prefetching for the next track in the queue.
- **Official Music Video Playback**: Routed Electron Desktop YouTube wallpapers directly to `<ElectronYouTubeWallpaper>` so official VEVO/label videos play without `/api/video-stream` 403s or embed `101/150` blocks, added `ANDROID_VR` InnerTube and `yt-dlp` MP4 video fallbacks for browser mode, ranked official music videos ahead of lyric/Topic uploads, and prevented manually selected official videos from being silently overridden.

## [1.2.1] - 2026-12-28

### Fixed

- **Android APK Dual-Playback & Song Lockup Fix**: Enforced a strict single-active-audio-backend invariant across Electron's YouTube Audio Engine (`electron/ytAudioEngine.mjs`), Web Audio `AudioEngine`, and `YouTubeStage` — muting and unloading (`about:blank`) on `stop()`/transitions, honoring mid-load pauses, preventing YouTube SPA autoplay drift and `ERR_ABORTED` fallthrough, adding a 10-second unplayable/stall failover watchdog, adding `AudioEngine.stop()` to kill delayed error events, delivering `/api/remote/command` strictly to the single active host SSE stream, and throttling/deduplicating rapid APK remote taps and volume drags.
- **Google Private YouTube Sign-In Compatibility**: Replaced the embedded Electron Google login window (blocked by Google's `"This browser or app may not be secure"` policy) with official RFC 8252 **System Browser Google OAuth 2.0 PKCE** (`/api/auth/youtube/start`, `/api/auth/youtube/callback`, YouTube Data API v3 `mine=true` + Liked Videos) plus zero-setup **Google Takeout YouTube CSV** playlist import (`/api/resolve-video-ids`).

## [1.2.0] - 2026-12-28

### Added

- **Embed-Free Core Music Playback & Native Electron DSP Engine**: Full-length music playback now runs completely independent of YouTube video embeds — powered by Electron's native hidden YouTube Audio + Web Audio API DSP engine (`electron/ytAudioEngine.mjs`) on desktop and `/api/audio-stream` HTTP Range proxy on web, eliminating YouTube embed restriction errors ("This video is unavailable") across imported playlists and official label tracks.
- **6 Animated Fallback Visual Scenes (Always Available)**: Added 6 beat-reactive canvas scenes (`Light Beams`, `Stage Spotlights`, `Liquid Aurora`, `Prism Waves`, `Cosmic Nebula`, `Vinyl Halo`) with an **"Always use animated scene"** toggle in **Settings → Media** so rich visuals play automatically when a video is missing, unavailable, or even when a video exists.
- **1-Click Private Account Sign-In**: Native Electron sign-in windows for **YouTube Music** and **Spotify** sync private playlists, unlisted playlists, and Liked Songs directly (`/api/auth/sync-private` + encrypted local cookie store) without ever making playlists public or unlisted.
- **Multi-Source Video Backdrops & Animated Video Motion FX**: Combines direct `/api/video-stream` MP4 streams and iTunes Music Videos with automatic basic/static video detection and 5 selectable overlays (`Parallax + Beams`, `Light Beams`, `Cinematic Drift`, `Prism Sweep`, `Beat Pulse`) in **Settings → Media**.
- **Studio-Grade Working 10-Band Equalizer**: Real-time Web Audio 10-band EQ, `-12..+12 dB` preamp trim, instant A/B Bypass, 11 curated EQ/FX presets (`Flat`, `Bass Boost`, `Vocal`, `Club`, `Acoustic`, `Late Night`, `Electronic`, `Nightcore`, `Slowed + Reverb`, `8D Audio`, `Echo`), and an interactive 60fps Canvas frequency-response curve with live FFT spectrum bars that works on every YouTube, streaming, and local track.
- **Windows Desktop Settings & System Tray**: Added Fullscreen toggle (`F11` + header button), Launch at Windows Startup, Start Minimized to Tray (`--minimized`), Minimize to Tray on Close, Always on Top, Keep Screen Awake While Playing, Global Hardware Media Keys, persistent window bounds, and System Tray media controls.
- **New `Lyrics` (`lyric-stage`) Album + Synced Lyrics Aspect Mode**: Dedicated 11th player layout showing a prominent square album cover with track meta and inline lyric controls on the left alongside a soft-masked, auto-scrolling synced lyrics stage on the right (supporting all 14 lyric styles, click-to-seek, timing nudge, version switching, and responsive Settings-dock framing).
- **Android Companion App & Responsive Phone/Tablet Wi-Fi Remote**: Added a real signed native Android APK (`Cadence-Remote-1.2.0.apk`) with automatic UDP LAN PC discovery (port `4174`), hardware volume rocker control, WebView origin isolation, and an adaptive Phone (4-tab) / Tablet (dual-pane) Wi-Fi remote UI (`/?remote=1` + PWA manifest) for playback, volume, search, playlists, queue, visuals, and EQ control over the same Wi-Fi.

### Fixed

- **YouTube Background Captions Eliminated**: Direct `<video>` backdrop streaming avoids YouTube captions completely, and `YouTubeStage` explicitly disables captions (`cc_load_policy: 0`, `iv_load_policy: 3`, `unloadModule('captions')`, `unloadModule('cc')`) and auto-falls back on unavailable errors.
- **Automatic Synced Lyrics**: Background auto-fetching (`src/utils/lyricsAuto.ts` + `/api/lyrics`) cleans track metadata, caches/deduplicates lookups, ranks synced LRCLIB candidates by duration, and loads lyrics automatically without pressing "Find lyrics".
- **Lyrics + Skin Switching Layout Bug**: Fixed ghosted cards (`opacity-15`), vertical collisions with the Clock/ControlsBar, and unclickable controls across all 10 skins (`Albums`, `Arc`, `Pearl`, `Dial`, `Studio`, `Spotlight`, `Vision`, `Tile`, `Showcase`, `Pocket`) when switching layouts with Lyrics active.
- **First-Run Onboarding Persistence**: Persisted onboarding completion both in `localStorage` and on disk (`/api/app-state` in `%APPDATA%/Cadence`) so the setup tutorial runs strictly once and never reappears across relaunches or port changes.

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
