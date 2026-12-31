# Cadence Native-Lite (< 10 MB RAM) — Engineering Handoff

## 1. Objective & Hard Constraints

Rebuild **Cadence** with **full feature parity** (all features in `README.md` and `replica/features.csv`) as a native Windows desktop application in `native/` on branch `native-lite`.

- **Primary target:** `< 10 MB` private working set RAM during normal audio playback with Liquid Glass UI and beat-reactive edge lights active (measured via Win32 `GetProcessMemoryInfo` / `PrivateUsage`).
- **Strictly forbidden in core binary:** Electron/Chromium, Tauri/WebView2, `wgpu`, `egui`/`iced`/`gpui`, Skia, Flutter, Qt, `.NET`, `tokio`, `reqwest`, `openssl`/`rustls`, and bundled `ffmpeg`.
- **Keep reference intact:** Do not delete the existing Electron/React app on `main` (and keep it alongside `native/` on `native-lite` during porting for 1:1 behavior comparison).

---

## 2. Repo & Machine State

- **Workspace:** `d:\Projects\cadence`
- **Active branch:** `native-lite` (cleanly branched from `main` at `083f33f`)
- **Installed tools verified:**
  - `rustc 1.100.1` (`D:\Scoop\persist\rustup\.cargo\bin\rustc.exe`)
  - `cargo 1.100.1` (`D:\Scoop\persist\rustup\.cargo\bin\cargo.exe`)
  - Installed Rust target: `x86_64-pc-windows-msvc`
  - `yt-dlp` (`D:\Scoop\shims\yt-dlp.exe`)
- **Unverified prerequisite:** MSVC linker (`link.exe`) was not in default PATH. On first `cargo build`, verify MSVC Build Tools are detected by `cargo` (or install VS C++ Build Tools / switch to `x86_64-pc-windows-gnu` if needed).

---

## 3. Recommended Architecture & Stack

Use **Rust** calling **Windows built-in system DLLs** directly via `windows` (`windows-rs`) plus minimal pure-Rust audio/FFT/WS crates.

### Core Crates (`native/Cargo.toml`)
- **`windows`** — Win32 windowing, `Shell_NotifyIconW` tray, `RegisterHotKey`, WinRT `SystemMediaTransportControls` (SMTC), **Direct2D 1.1**, **DirectWrite**, **DirectComposition**, **DWM** (Acrylic/Mica), **WIC** (image decode/resize), **Media Foundation** (`IMFMediaEngine`), **WinHTTP** (TLS/HTTP2), **DPAPI** (`CryptProtectData`), and `K32GetProcessMemoryInfo` (live RAM HUD).
- **`cpal`** — WASAPI audio output stream.
- **`symphonia`** — Pure-Rust streaming decoders (MP3, FLAC, OGG, AAC/M4A, WAV, Opus).
- **`biquad`** — 10-band graphic EQ + preamp + Bass Boost filters.
- **`realfft`** — 512-sample real FFT on audio tap for beat-reactive edge lights & singing dock badge.
- **`tungstenite`** — Blocking WebSocket on `std::net` (single background thread for Android/Wi-Fi LAN remote; zero async runtime).
- **`serde` + `serde_json`** (or `miniserde` if binary/heap trimming is needed) — Config, playlists, history, API JSON parsing.

### Release Build Profile (Minimize RAM & Binary Size)
```toml
[profile.release]
opt-level = "z"
lto = true
codegen-units = 1
strip = true
panic = "abort"
```

---

## 4. RAM Budget & Non-Negotiable Invariants

### Target Resident Breakdown (Audio + UI + Edge Lights)
| Subsystem | Budget |
| --- | --- |
| Win32 + Direct2D / DirectWrite / DWM Acrylic + HLSL shaders | 3.5–5.0 MB |
| `cpal` + `symphonia` + 10-band EQ/DSP + `realfft` | 1.0–1.5 MB |
| Bounded cover-art & sticker bitmap cache | 1.5–2.5 MB |
| Queue, lyrics, settings state + LAN remote thread | 0.5–1.0 MB |
| **Total** | **6.5–10.0 MB** |

### Mandatory Memory Rules
1. **Zero per-frame allocations** in the 60fps Direct2D render loop and WASAPI audio callback (pre-allocate ring buffers, FFT scratch buffers, and particle arrays).
2. **Bounded image cache:** Decode/downscale album covers via WIC to `<= 512x512` and cap the LRU cache at **8 bitmaps** (~2–3 MB max).
3. **Lazy video wallpapers:** Only initialize Media Foundation (`IMFMediaEngine` → DirectComposition visual, hardware GPU decode) when Video Wallpaper is actively playing. Release COM objects (`Close()` + `Drop`) when toggled off, paused, or minimized to tray so RAM returns under 10 MB.
4. **On-demand `yt-dlp`:** Spawn `yt-dlp` only to resolve stream URLs when direct InnerTube HTTP resolution is insufficient; exit immediately (0 MB resident).
5. **Static i18n:** Store all 9 languages as compile-time `&'static str` lookup tables in `.rdata` (0 heap).
6. **Pause/tray throttling:** Halt render timer and release transient buffers when minimized to tray or occluded.

---

## 5. Full Feature Parity & Reference Map

Port behavior 1:1 from these existing files in this repository:

- **Feature checklist & design tokens:**
  - `replica/features.csv` — Master feature checklist
  - `replica/design/tokens.json` & `replica/design/tokens.css` — Colors, typography, spacing, radii
- **11 Player Skins (Direct2D + `D2D1_EFFECT_3D_TRANSFORM` for 3D Cover Flow & Vision triptych):**
  - `src/components/skins/CoreSkins.tsx` (Albums, Arc, Pearl, Dial, Studio, Spotlight)
  - `src/components/skins/SpatialAndCornerSkins.tsx` (Vision, Tile, Showcase, Pocket, Lyric Stage)
- **22 Beat-Reactive Edge Lights, Particles & 6 Volumetric Scenes (Direct2D custom HLSL pixel shaders / batched geometry):**
  - `src/components/EdgeLightCanvas.tsx`
  - `src/components/BackdropCanvas.tsx`
- **Audio Engine, 10-Band EQ, Live DSP FX (Speed/Pitch, Reverb, Echo, 8D Audio):**
  - `src/audio/AudioEngine.ts`
- **Lyrics (LRC, 14 animation styles, adlibs, right-click timing nudge, LRCLIB switcher):**
  - `src/utils/lrc.ts`, `src/utils/lyricsAuto.ts`, `src/components/LyricsOverlay.tsx`, `src/components/InlineStageLyrics.tsx`
- **Queue, Flow Smart Shuffle, Album Color Extraction, Local Covers, i18n (9 langs):**
  - `src/utils/smartShuffle.ts`, `src/utils/colorExtract.ts`, `src/utils/localCover.ts`, `src/utils/i18n.ts`
- **Desktop Features (Glass Clock, Clear Desk, Standby, Stickers + Photo Cutout, Live Dock Badge, 9-tab Settings, Shortcuts):**
  - `src/components/DesktopClock.tsx`, `src/components/StandbyScreen.tsx`, `src/components/StickersLayer.tsx`, `src/components/LiveDockBadge.tsx`, `src/components/SettingsDrawer.tsx`, `src/App.tsx`
- **Network, Streaming Search, Artist Profiles, OAuth, LAN/Android Remote:**
  - `server/artistProfile.mjs`, `server/mediaStream.mjs`, `server/musicFilter.mjs`, `server/nowPlayingWs.mjs`, `server/privateAuth.mjs`, `electron/ytAudioEngine.mjs`, `src/utils/lanRemote.ts`, `src/utils/streamingSearch.ts`, `src/utils/videoSearch.ts`

---

## 6. Phased Implementation Plan & Verification Gates

### T1 — Native Shell & RAM Harness *(Start Here)*
- Scaffold `native/` Rust crate with `windows` + release profile above.
- Implement frameless Win32 window with DWM Acrylic Liquid Glass backdrop, Direct2D 1.1 + DirectWrite render loop, system tray icon, global hotkeys, and WinRT SMTC hook.
- Add a toggleable live RAM HUD (`K32GetProcessMemoryInfo` → Private Working Set in MB).
- **Gate:** `cargo build --release` succeeds; idle Liquid Glass window runs at **< 5 MB RAM**.

### T2 — Audio, 10-Band EQ, Live DSP FX & FFT
- Implement `cpal` + `symphonia` streaming playback (local files + drag-and-drop + direct URLs).
- Port 10-band EQ (`biquad`), preamp, bypass, presets, and live Speed/Pitch, Reverb, Echo, and 8D Audio DSP.
- Add 512-sample `realfft` beat tap + Flow Smart Shuffle + queue/reverse-order Back history + flat JSON state persistence.
- **Gate:** Local FLAC/MP3 playback with EQ + DSP + FFT runs at **< 7 MB RAM** with zero audio dropouts.

### T3 — Direct2D UI, 11 Skins, 22 Edge Lights & Desktop Widgets
- Build shared Liquid Glass layout primitives, 6 themes, WIC cover-art LRU cache (≤ 512px, max 8) + dominant color extraction.
- Implement all 11 player skins, 22 beat-reactive edge-light effects (with smooth pause decay), and 6 volumetric fallback scenes.
- Implement Glass Clock (6 fonts), Clear Desk (`D`), Standby, Desktop Stickers (with CPU cutout pass on upload), and Live Singing Dock badge.
- **Gate:** Active playback + skin switching + edge lights runs at **< 10 MB RAM**.

### T4 — Search, Lyrics, Video Wallpapers, OAuth, LAN Remote & Settings
- Implement WinHTTP clients for universal search, artist profiles, LRCLIB multi-version lyrics (14 styles + timing nudge), and InnerTube + on-demand `yt-dlp` stream resolution.
- Implement lazy Media Foundation (`IMFMediaEngine` → DirectComposition) live video wallpapers + Video Switcher + saved history + Ambilight sampling.
- Implement DPAPI-encrypted OAuth storage, `std::net` + `tungstenite` LAN/Android remote (compatible with `server/nowPlayingWs.mjs`), 9-language static i18n, and 9-tab Settings drawer.
- **Gate:** All `replica/features.csv` `must`/`should` items passing; audio-only mode stays **< 10 MB RAM** after toggling video wallpaper off.

---

## 7. Next Action

Start **T1**: create `native/Cargo.toml` and `native/src/main.rs` on branch `native-lite`, verify `cargo build --release` works with the local MSVC linker, and measure the baseline Private Working Set RAM of the Acrylic + Direct2D window.
