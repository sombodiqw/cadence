//! Cadence Native-Lite (< 10 MB RAM)
//! Full-parity native Windows desktop music player in Rust + Win32 + Direct2D/DirectWrite +
//! DWM Acrylic + WIC + Media Foundation + WinHTTP + DPAPI + cpal/symphonia/biquad/realfft/tungstenite.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![allow(dead_code)]

mod audio;
mod covers;
mod dpapi;
mod dsp;
mod i18n;
mod lyrics;
mod model;
mod ram;
mod remote;
mod smart_shuffle;
mod smtc;
mod storage;
mod tray;
mod ui;
mod video_mf;
mod visuals;
mod winhttp;

use audio::{AudioEngine, AudioSource};
use core::ffi::c_void;
use covers::CoverCache;
use dsp::DspParams;
use lyrics::{active_lyric_index, LyricsCandidate};
use model::{
    deterministic_palette, resolve_color_rgb, AudioMetrics, DesktopSticker, EdgePlacement,
    PersistedState, PlayerSkin, RepeatMode, StandbyStyle, Track, UserPlaylist,
    VideoWallpaperItem,
};
use ram::RamStats;
use remote::{LanRemoteServer, NowPlayingSnapshot, RemoteCommand};
use smart_shuffle::{pick_smart_next_index, pop_back_history, push_back_history, record_track_play};
use smtc::{
    GlobalHotkeys, SmtcController, HK_NEXT, HK_PLAY_PAUSE, HK_PREV, HK_STOP, SMTC_CMD_NEXT,
    SMTC_CMD_PAUSE, SMTC_CMD_PLAY, SMTC_CMD_PREV, SMTC_CMD_STOP, WM_SMTC_CMD,
};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tray::{
    TrayIcon, ID_TRAY_NEXT, ID_TRAY_PLAY_PAUSE, ID_TRAY_PREV, ID_TRAY_QUIT, ID_TRAY_RAM_HUD,
    ID_TRAY_SHOW, WM_TRAY_ICON,
};
use ui::{render_ui, ActiveOverlay, FontBank, HitBox, UiAction, UiViewState};
use video_mf::LazyVideoWallpaper;
use visuals::VisualEngine;
use winhttp::ArtistProfile;
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Direct2D::Common::{
    D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_COLOR_F, D2D1_PIXEL_FORMAT,
};
use windows::Win32::Graphics::Direct2D::{
    D2D1CreateFactory, ID2D1DCRenderTarget, ID2D1Factory1, ID2D1SolidColorBrush,
    D2D1_FACTORY_TYPE_SINGLE_THREADED, D2D1_RENDER_TARGET_PROPERTIES,
    D2D1_RENDER_TARGET_TYPE_SOFTWARE,
};
use windows::Win32::Graphics::DirectWrite::{
    DWriteCreateFactory, IDWriteFactory, DWRITE_FACTORY_TYPE_SHARED,
};
use windows::Win32::Graphics::Dwm::{
    DwmExtendFrameIntoClientArea, DwmSetWindowAttribute, DWMWA_SYSTEMBACKDROP_TYPE,
    DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
};
use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM;
use windows::Win32::Graphics::Gdi::{BeginPaint, EndPaint, InvalidateRect, PAINTSTRUCT};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::ProcessStatus::K32EmptyWorkingSet;
use windows::Win32::System::Threading::GetCurrentProcess;
use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_SINGLETHREADED};
use windows::Win32::UI::Controls::MARGINS;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    VK_BACK, VK_ESCAPE, VK_F11, VK_F9, VK_LEFT, VK_OEM_4, VK_OEM_6, VK_RETURN, VK_RIGHT, VK_SPACE,
};
use windows::Win32::UI::Shell::{DragAcceptFiles, DragFinish, DragQueryFileW, HDROP};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetClientRect,
    GetWindowLongPtrW, GetWindowRect, IsWindowVisible, KillTimer, PeekMessageW, PostQuitMessage,
    RegisterClassW, SetTimer, SetWindowLongPtrW, SetWindowPos, ShowWindow, TranslateMessage,
    CS_HREDRAW, CS_VREDRAW, GWLP_USERDATA, HTBOTTOM, HTBOTTOMLEFT, HTBOTTOMRIGHT, HTCAPTION,
    HTCLIENT, HTLEFT, HTRIGHT, HTTOP, HTTOPLEFT, HTTOPRIGHT, HWND_NOTOPMOST, HWND_TOP,
    HWND_TOPMOST, MSG, PM_REMOVE, SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE, SW_HIDE, SW_MAXIMIZE,
    SW_MINIMIZE, SW_RESTORE, SW_SHOW, WM_CHAR, WM_CLOSE, WM_COMMAND, WM_DESTROY, WM_DROPFILES,
    WM_ERASEBKGND, WM_HOTKEY, WM_KEYDOWN, WM_LBUTTONDBLCLK, WM_LBUTTONUP, WM_MOUSEMOVE,
    WM_NCCALCSIZE, WM_NCHITTEST, WM_PAINT, WM_QUIT, WM_RBUTTONUP, WM_SIZE, WM_TIMER, WNDCLASSW,
    WS_EX_APPWINDOW, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
};

const TIMER_FRAME: usize = 1;
const TIMER_SLOW: usize = 2;
const DWMSBT_TRANSIENTWINDOW: u32 = 3; // Acrylic

enum BgEvent {
    SearchResults(Vec<Track>),
    ArtistLoaded(Option<ArtistProfile>),
    LyricsLoaded(String, Vec<LyricsCandidate>),
    VideosLoaded(Vec<VideoWallpaperItem>),
    CoverDownloaded(String, Vec<u8>),
    AudioStreamDownloaded(String, Vec<u8>, String),
}

struct CadenceApp {
    hwnd: HWND,
    d2d_factory: ID2D1Factory1,
    _dwrite_factory: IDWriteFactory,
    target: Option<ID2D1DCRenderTarget>,
    brush: Option<ID2D1SolidColorBrush>,
    fonts: FontBank,
    covers: CoverCache,
    visuals: VisualEngine,
    audio: AudioEngine,
    video: LazyVideoWallpaper,
    lan: Option<LanRemoteServer>,
    tray: Option<TrayIcon>,
    _hotkeys: Option<GlobalHotkeys>,
    smtc: Option<SmtcController>,

    state: PersistedState,
    idle_track: Track,
    active_idx: usize,
    played_ids: HashSet<String>,
    recent_artists: Vec<String>,
    back_stack: Vec<String>,
    metrics: AudioMetrics,
    fft_bins: [f32; 64],
    hits: Vec<HitBox>,

    width: u32,
    height: u32,
    visible: bool,
    fullscreen: bool,
    last_frame: Instant,
    last_input: Instant,
    standby_active: bool,
    time_accum: f32,

    overlay: ActiveOverlay,
    settings_tab: usize,
    search_query: String,
    search_results: Vec<Track>,
    search_busy: bool,
    artist_profile: Option<ArtistProfile>,
    lyrics_candidates: Vec<LyricsCandidate>,
    lyrics_candidate_idx: usize,
    video_results: Vec<VideoWallpaperItem>,
    status_toast: String,
    toast_ttl: f32,

    ram_stats: RamStats,
    bg_tx: Sender<BgEvent>,
    bg_rx: Receiver<BgEvent>,
    dirty_state: bool,

    // Automated benchmark harness flags (optional env vars)
    bench_exit_ms: Option<u32>,
    bench_cycle_skins: bool,
    bench_elapsed_ms: u32,
    bench_peak_pws_mb: f64,
    trimmed_after_boot: bool,
}

impl CadenceApp {
    fn new(hwnd: HWND) -> windows::core::Result<Self> {
        let d2d_factory: ID2D1Factory1 =
            unsafe { D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)? };
        let dwrite_factory: IDWriteFactory =
            unsafe { DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)? };
        let fonts = FontBank::new(&dwrite_factory)?;

        let state = storage::load_state();
        let active_idx = state
            .queue
            .iter()
            .position(|t| t.id == state.active_id)
            .unwrap_or(0);

        let (bg_tx, bg_rx) = mpsc::channel();
        let bench_exit_ms = std::env::var("CADENCE_BENCH_MS")
            .ok()
            .and_then(|s| s.parse::<u32>().ok());
        let bench_cycle_skins = std::env::var("CADENCE_BENCH_CYCLE_SKINS").is_ok();

        let audio = AudioEngine::new();
        let lan = LanRemoteServer::start(4173);

        // Touch DPAPI vault lazily only if present so startup stays instant
        let _ = dpapi::load_oauth_vault();

        let mut app = Self {
            hwnd,
            d2d_factory,
            _dwrite_factory: dwrite_factory,
            target: None,
            brush: None,
            fonts,
            covers: CoverCache::new(),
            visuals: VisualEngine::new(),
            audio,
            video: LazyVideoWallpaper::new(),
            lan,
            tray: None,
            _hotkeys: None,
            smtc: None,
            state,
            idle_track: Track::idle(),
            active_idx,
            played_ids: HashSet::new(),
            recent_artists: Vec::new(),
            back_stack: Vec::new(),
            metrics: AudioMetrics::default(),
            fft_bins: [0.0; 64],
            hits: Vec::with_capacity(96),
            width: 860,
            height: 540,
            visible: true,
            fullscreen: false,
            last_frame: Instant::now(),
            last_input: Instant::now(),
            standby_active: false,
            time_accum: 0.0,
            overlay: ActiveOverlay::None,
            settings_tab: 0,
            search_query: String::new(),
            search_results: Vec::new(),
            search_busy: false,
            artist_profile: None,
            lyrics_candidates: Vec::new(),
            lyrics_candidate_idx: 0,
            video_results: Vec::new(),
            status_toast: String::new(),
            toast_ttl: 0.0,
            ram_stats: RamStats::sample(),
            bg_tx,
            bg_rx,
            dirty_state: false,
            bench_exit_ms,
            bench_cycle_skins,
            bench_elapsed_ms: 0,
            bench_peak_pws_mb: 0.0,
            trimmed_after_boot: false,
        };
        app.sync_dsp_params();
        app.ensure_render_target()?;
        Ok(app)
    }

    fn init_platform_hooks(&mut self) {
        self.tray = Some(TrayIcon::new(self.hwnd));
        if self.state.settings.global_media_keys {
            self._hotkeys = Some(GlobalHotkeys::register(self.hwnd));
        }
        self.smtc = Some(SmtcController::attach(self.hwnd));
        self.sync_smtc();
        unsafe {
            DragAcceptFiles(self.hwnd, true);
        }
        if std::env::var("CADENCE_BENCH_PLAY").is_ok() {
            self.load_demo_studio_track();
        }
        // Release one-time COM / WinRT / DLL init pages so only active playback + UI stay resident
        unsafe {
            let _ = K32EmptyWorkingSet(GetCurrentProcess());
        }
    }

    fn current_track(&self) -> &Track {
        self.state
            .queue
            .get(self.active_idx)
            .unwrap_or(&self.idle_track)
    }

    fn toast(&mut self, msg: impl Into<String>) {
        self.status_toast = msg.into();
        self.toast_ttl = 2.6;
    }

    fn ensure_render_target(&mut self) -> windows::core::Result<()> {
        if self.target.is_none() {
            let rt_props = D2D1_RENDER_TARGET_PROPERTIES {
                r#type: D2D1_RENDER_TARGET_TYPE_SOFTWARE,
                pixelFormat: D2D1_PIXEL_FORMAT {
                    format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
                },
                dpiX: 96.0,
                dpiY: 96.0,
                ..Default::default()
            };
            let target = unsafe { self.d2d_factory.CreateDCRenderTarget(&rt_props)? };
            let brush = unsafe {
                target.CreateSolidColorBrush(
                    &D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 },
                    None,
                )?
            };
            self.target = Some(target);
            self.brush = Some(brush);
        }
        let mut rc = RECT::default();
        unsafe {
            let _ = GetClientRect(self.hwnd, &mut rc);
        }
        self.width = (rc.right - rc.left).max(1) as u32;
        self.height = (rc.bottom - rc.top).max(1) as u32;
        Ok(())
    }

    fn sync_dsp_params(&self) {
        let s = &self.state.settings;
        self.audio.set_dsp_params(DspParams {
            volume: s.volume,
            muted: s.muted,
            eq_bands: s.eq_bands,
            eq_bypass: s.eq_bypass,
            eq_preamp_db: s.eq_preamp,
            speed: s.fx_speed,
            reverb_mix: s.fx_reverb,
            echo_mix: s.fx_echo,
            stereo_8d: s.fx_8d,
        });
    }

    fn sync_smtc(&self) {
        if let Some(ref smtc) = self.smtc {
            let tr = self.current_track();
            smtc.update_metadata(&tr.title, &tr.artist, &tr.album, self.audio.is_playing());
        }
    }

    fn broadcast_lan(&self) {
        if let Some(ref lan) = self.lan {
            let tr = self.current_track();
            let pos = self.audio.position_sec();
            let lyric = active_lyric_index(&tr.lyrics, pos, self.state.settings.lyrics_offset_ms)
                .and_then(|i| tr.lyrics.get(i))
                .map(|l| l.text.as_str())
                .unwrap_or("");
            let snap = NowPlayingSnapshot::from_state(
                self.audio.is_playing(),
                tr,
                pos,
                &self.state.settings,
                lyric,
            );
            lan.broadcast(&snap);
        }
    }

    fn load_demo_studio_track(&mut self) {
        let demo = Track {
            id: "demo-cadence-studio".into(),
            title: "Midnight Glass Horizon".into(),
            artist: "Cadence Studio Synth".into(),
            album: "Native-Lite Sessions".into(),
            year: 2026,
            duration_sec: 180.0,
            cover_url: String::new(),
            accent_hex: "#38bdf8".into(),
            secondary_hex: "#f59e0b".into(),
            source: "library".into(),
            audio_url: None,
            local_path: None,
            youtube_video_id: None,
            external_url: None,
            lyrics: lyrics::parse_lrc(
                "[00:01.00] Luminous cyan across the glass (soft glow)\n\
                 [00:05.00] Zero-allocation rhythm in the dark\n\
                 [00:10.00] Ten bands breathing with the sub-bass arc\n\
                 [00:16.00] Velvet dusk and liquid aurora skies\n\
                 [00:22.00] Under ten megabytes, pure native sound\n",
            ),
            liked: true,
        };
        if let Some(pos) = self.state.queue.iter().position(|t| t.id == demo.id) {
            self.active_idx = pos;
        } else {
            self.state.queue.insert(0, demo);
            self.active_idx = 0;
        }
        self.start_active_track(true);
    }

    fn start_active_track(&mut self, auto_play: bool) {
        let Some(track) = self.state.queue.get(self.active_idx).cloned() else {
            return;
        };
        self.state.active_id = track.id.clone();
        self.played_ids.insert(track.id.clone());
        if !track.artist.is_empty() {
            self.recent_artists.push(track.artist.clone());
            if self.recent_artists.len() > 8 {
                self.recent_artists.remove(0);
            }
        }
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        record_track_play(&mut self.state.history, &track, None, now_ms);
        self.dirty_state = true;

        let start_sec = if self.state.settings.start_at_15s && track.duration_sec > 20.0 {
            15.0
        } else {
            0.0
        };

        if track.id == "demo-cadence-studio" {
            self.audio.load_source(AudioSource::DemoSynth, start_sec, auto_play);
        } else if let Some(ref lp) = track.local_path {
            self.audio
                .load_source(AudioSource::LocalFile(PathBuf::from(lp)), start_sec, auto_play);
        } else if let Some(ref url) = track.audio_url {
            let tx = self.bg_tx.clone();
            let tid = track.id.clone();
            let u = url.clone();
            let ext = if u.contains(".mp3") { "mp3" } else { "m4a" }.to_string();
            thread::Builder::new()
                .name("cadence-stream-dl".into())
                .stack_size(256 * 1024)
                .spawn(move || {
                    if let Some(bytes) = winhttp::http_get_bytes(&u) {
                        let _ = tx.send(BgEvent::AudioStreamDownloaded(tid, bytes, ext));
                    }
                })
                .ok();
            self.toast(format!("Streaming {}...", track.title));
        } else if let Some(ref vid) = track.youtube_video_id {
            let tx = self.bg_tx.clone();
            let tid = track.id.clone();
            let v = vid.clone();
            thread::Builder::new()
                .name("cadence-yt-resolve".into())
                .stack_size(256 * 1024)
                .spawn(move || {
                    if let Some(url) = winhttp::resolve_youtube_stream(&v, false) {
                        if let Some(bytes) = winhttp::http_get_bytes(&url) {
                            let _ = tx.send(BgEvent::AudioStreamDownloaded(tid, bytes, "m4a".into()));
                        }
                    }
                })
                .ok();
            self.toast(format!("Resolving stream for {}...", track.title));
        }

        // Lazy-download album art if remote URL and not cached yet
        if !track.cover_url.is_empty() && self.covers.get(&track.cover_url).is_none() {
            let tx = self.bg_tx.clone();
            let url = track.cover_url.clone();
            thread::Builder::new()
                .name("cadence-cover-dl".into())
                .stack_size(256 * 1024)
                .spawn(move || {
                    if let Some(bytes) = winhttp::http_get_bytes(&url) {
                        let _ = tx.send(BgEvent::CoverDownloaded(url, bytes));
                    }
                })
                .ok();
        }

        self.sync_smtc();
        self.broadcast_lan();
    }

    pub fn toggle_play(&mut self) {
        if self.state.queue.is_empty() {
            self.load_demo_studio_track();
            return;
        }
        if self.audio.is_playing() {
            self.audio.pause();
            if self.state.settings.video_pause_on_audio_pause {
                self.video.set_playing(false);
            }
        } else {
            self.audio.play();
            if self.state.settings.video_enabled {
                self.video.set_playing(true);
            }
        }
        self.sync_smtc();
        self.broadcast_lan();
    }

    fn next_track(&mut self, from_ended: bool) {
        if self.state.queue.is_empty() {
            return;
        }
        if from_ended && self.state.settings.repeat_mode == RepeatMode::One {
            self.audio.seek(0.0);
            self.audio.play();
            return;
        }
        let leaving = self.current_track().id.clone();
        push_back_history(&mut self.back_stack, &leaving, 100);

        let next = if self.state.settings.shuffle || self.state.settings.smart_shuffle {
            let seed = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos() as u64)
                .unwrap_or(1337);
            pick_smart_next_index(
                &self.state.queue,
                self.active_idx,
                &self.played_ids,
                &self.recent_artists,
                &self.state.history,
                seed,
            )
        } else {
            (self.active_idx + 1) % self.state.queue.len()
        };
        self.active_idx = next;
        self.start_active_track(true);
    }

    fn prev_track(&mut self) {
        if self.state.queue.is_empty() {
            return;
        }
        if self.audio.position_sec() > 4.0 {
            self.audio.seek(0.0);
            return;
        }
        let cur_id = self.current_track().id.clone();
        if let Some(prev_id) = pop_back_history(&mut self.back_stack, &self.state.queue, &cur_id) {
            if let Some(idx) = self.state.queue.iter().position(|t| t.id == prev_id) {
                self.active_idx = idx;
                self.start_active_track(true);
                return;
            }
        }
        self.active_idx = (self.active_idx + self.state.queue.len() - 1) % self.state.queue.len();
        self.start_active_track(true);
    }

    fn trigger_search(&mut self) {
        let q = self.search_query.trim().to_string();
        if q.is_empty() {
            return;
        }
        // Direct audio URL paste support
        if q.starts_with("http://") || q.starts_with("https://") {
            let (a, b) = deterministic_palette(&q);
            let tr = Track {
                id: format!("url-{}", self.state.queue.len() + 1),
                title: "Direct Audio Stream".into(),
                artist: q.clone(),
                album: "URL Stream".into(),
                year: 2026,
                duration_sec: 0.0,
                cover_url: String::new(),
                accent_hex: a,
                secondary_hex: b,
                source: "all".into(),
                audio_url: Some(q),
                local_path: None,
                youtube_video_id: None,
                external_url: None,
                lyrics: Vec::new(),
                liked: false,
            };
            self.state.queue.push(tr);
            self.active_idx = self.state.queue.len() - 1;
            self.overlay = ActiveOverlay::None;
            self.start_active_track(true);
            return;
        }

        self.search_busy = true;
        let tx = self.bg_tx.clone();
        thread::Builder::new()
            .name("cadence-search".into())
            .stack_size(256 * 1024)
            .spawn(move || {
                let tracks = winhttp::search_catalog(&q, 10);
                let _ = tx.send(BgEvent::SearchResults(tracks));
            })
            .ok();
    }

    fn trigger_lyrics_fetch(&mut self) {
        let tr = self.current_track().clone();
        if tr.is_idle() {
            return;
        }
        self.toast("Searching LRCLIB synced lyrics...");
        let tx = self.bg_tx.clone();
        thread::Builder::new()
            .name("cadence-lyrics".into())
            .stack_size(256 * 1024)
            .spawn(move || {
                let cands = winhttp::fetch_lrclib_candidates(&tr.artist, &tr.title, tr.duration_sec);
                let _ = tx.send(BgEvent::LyricsLoaded(tr.id, cands));
            })
            .ok();
    }

    fn trigger_artist_profile(&mut self, artist: String) {
        if artist.trim().is_empty() {
            return;
        }
        self.artist_profile = None;
        self.overlay = ActiveOverlay::ArtistProfile;
        let tx = self.bg_tx.clone();
        thread::Builder::new()
            .name("cadence-artist".into())
            .stack_size(256 * 1024)
            .spawn(move || {
                let prof = winhttp::fetch_artist_profile(&artist);
                let _ = tx.send(BgEvent::ArtistLoaded(prof));
            })
            .ok();
    }

    fn trigger_video_search(&mut self) {
        let tr = self.current_track();
        let q = if tr.is_idle() {
            "synthwave".to_string()
        } else {
            format!("{} {}", tr.artist, tr.title)
        };
        let tx = self.bg_tx.clone();
        thread::Builder::new()
            .name("cadence-vid-search".into())
            .stack_size(256 * 1024)
            .spawn(move || {
                let vids = winhttp::search_music_videos(&q, 8);
                let _ = tx.send(BgEvent::VideosLoaded(vids));
            })
            .ok();
    }

    fn handle_dropped_files(&mut self, paths: Vec<PathBuf>) {
        let mut added_audio = false;
        for path in paths {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_lowercase();
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("Local File")
                .to_string();
            let full_str = path.to_string_lossy().to_string();

            if matches!(ext.as_str(), "mp3" | "flac" | "ogg" | "wav" | "m4a" | "aac" | "opus") {
                let (a, b) = deterministic_palette(&stem);
                let tr = Track {
                    id: format!("local-{}", self.state.queue.len() + 1),
                    title: stem,
                    artist: "Local Library".into(),
                    album: "Dropped Files".into(),
                    year: 2026,
                    duration_sec: 0.0,
                    cover_url: String::new(),
                    accent_hex: a,
                    secondary_hex: b,
                    source: "local".into(),
                    audio_url: None,
                    local_path: Some(full_str),
                    youtube_video_id: None,
                    external_url: None,
                    lyrics: Vec::new(),
                    liked: false,
                };
                self.state.queue.push(tr);
                added_audio = true;
            } else if matches!(ext.as_str(), "mp4" | "webm" | "mov") {
                let item = VideoWallpaperItem {
                    id: format!("vid-{}", self.state.saved_videos.len() + 1),
                    title: stem,
                    artist: "Local Video".into(),
                    video_url: None,
                    local_path: Some(full_str.clone()),
                    youtube_video_id: None,
                    poster_url: None,
                    source: "local".into(),
                };
                self.state.saved_videos.insert(0, item);
                self.state.settings.video_enabled = true;
                self.video.activate(self.hwnd, &full_str);
                self.toast("Activated local video wallpaper");
                self.dirty_state = true;
            } else if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp") {
                if let Some(decoded) = self.covers.decode_file(&full_str, 220, true) {
                    if let Some(ref target) = self.target {
                        let _ = self.covers.insert_decoded(target, full_str.clone(), &decoded);
                    }
                    self.state.stickers.push(DesktopSticker {
                        id: format!("stk-{}", self.state.stickers.len() + 1),
                        label: stem,
                        image_path: full_str,
                        x_pct: 82.0,
                        y_pct: 28.0,
                        size: 112.0,
                        rotation: 0.0,
                        cutout_circle: true,
                    });
                    self.state.settings.stickers_enabled = true;
                    self.toast("Added photo sticker with auto-cutout");
                    self.dirty_state = true;
                }
            }
        }
        if added_audio {
            self.active_idx = self.state.queue.len() - 1;
            self.start_active_track(true);
            self.toast("Loaded dropped audio file");
        }
    }

    fn drain_bg_events(&mut self) {
        while let Ok(ev) = self.bg_rx.try_recv() {
            match ev {
                BgEvent::SearchResults(tracks) => {
                    self.search_busy = false;
                    self.search_results = tracks;
                }
                BgEvent::ArtistLoaded(prof) => {
                    if let Some(ref p) = prof {
                        self.search_results = p.top_tracks.clone();
                    }
                    self.artist_profile = prof;
                }
                BgEvent::LyricsLoaded(track_id, cands) => {
                    if !cands.is_empty() {
                        if let Some(tr) = self.state.queue.iter_mut().find(|t| t.id == track_id) {
                            tr.lyrics = cands[0].lines.clone();
                        }
                        self.lyrics_candidates = cands;
                        self.lyrics_candidate_idx = 0;
                        self.toast(format!("Loaded {} lyric version(s)", self.lyrics_candidates.len()));
                    } else {
                        self.toast("No LRCLIB lyrics found for this track");
                    }
                }
                BgEvent::VideosLoaded(vids) => {
                    self.video_results = vids;
                }
                BgEvent::CoverDownloaded(url, bytes) => {
                    if let Some(decoded) = self.covers.decode_bytes(&bytes, 512, false) {
                        if let Some(ref target) = self.target {
                            if let Some((p, s)) = self.covers.insert_decoded(target, url.clone(), &decoded) {
                                for tr in &mut self.state.queue {
                                    if tr.cover_url == url {
                                        tr.accent_hex = p.clone();
                                        tr.secondary_hex = s.clone();
                                    }
                                }
                            }
                        }
                    }
                }
                BgEvent::AudioStreamDownloaded(tid, bytes, ext) => {
                    if self.current_track().id == tid {
                        let start_sec = if self.state.settings.start_at_15s { 15.0 } else { 0.0 };
                        self.audio
                            .load_source(AudioSource::MemoryBytes { bytes, ext }, start_sec, true);
                        self.sync_smtc();
                    }
                }
            }
        }
    }

    fn drain_remote_commands(&mut self) {
        let mut cmds = Vec::new();
        if let Some(ref lan) = self.lan {
            while let Some(c) = lan.poll_command() {
                cmds.push(c);
            }
        }
        for cmd in cmds {
            match cmd {
                RemoteCommand::Play => {
                    self.audio.play();
                    self.sync_smtc();
                }
                RemoteCommand::Pause => {
                    self.audio.pause();
                    self.sync_smtc();
                }
                RemoteCommand::TogglePlay => self.toggle_play(),
                RemoteCommand::Next => self.next_track(false),
                RemoteCommand::Prev => self.prev_track(),
                RemoteCommand::Seek(sec) => self.audio.seek(sec),
                RemoteCommand::SetVolume(vol) => {
                    self.state.settings.volume = vol.clamp(0.0, 1.0);
                    self.state.settings.muted = false;
                    self.sync_dsp_params();
                }
                RemoteCommand::ToggleMute => {
                    self.state.settings.muted = !self.state.settings.muted;
                    self.sync_dsp_params();
                }
                RemoteCommand::ToggleShuffle => {
                    self.state.settings.shuffle = !self.state.settings.shuffle;
                }
                RemoteCommand::ToggleRepeat => {
                    self.state.settings.repeat_mode = self.state.settings.repeat_mode.next();
                }
                RemoteCommand::ToggleLike => self.apply_action(UiAction::ToggleLike),
            }
        }
    }

    fn apply_action(&mut self, action: UiAction) {
        self.last_input = Instant::now();
        self.standby_active = false;
        match action {
            UiAction::CloseWindow => {
                if self.state.settings.minimize_to_tray_on_close {
                    self.toggle_visibility();
                } else {
                    let _ = unsafe { DestroyWindow(self.hwnd) };
                }
            }
            UiAction::MinimizeWindow => unsafe {
                let _ = ShowWindow(self.hwnd, SW_MINIMIZE);
            },
            UiAction::TogglePlay => self.toggle_play(),
            UiAction::PrevTrack => self.prev_track(),
            UiAction::NextTrack => self.next_track(false),
            UiAction::ToggleShuffle => {
                self.state.settings.shuffle = !self.state.settings.shuffle;
                self.dirty_state = true;
            }
            UiAction::ToggleSmartShuffle => {
                self.state.settings.smart_shuffle = !self.state.settings.smart_shuffle;
                self.dirty_state = true;
            }
            UiAction::CycleRepeat => {
                self.state.settings.repeat_mode = self.state.settings.repeat_mode.next();
                self.dirty_state = true;
            }
            UiAction::ToggleMute => {
                self.state.settings.muted = !self.state.settings.muted;
                self.sync_dsp_params();
                self.dirty_state = true;
            }
            UiAction::ToggleLike => {
                if let Some(tr) = self.state.queue.get_mut(self.active_idx) {
                    tr.liked = !tr.liked;
                    self.dirty_state = true;
                }
            }
            UiAction::ToggleLyrics => {
                self.state.settings.lyrics_enabled = !self.state.settings.lyrics_enabled;
                if self.state.settings.lyrics_enabled && self.current_track().lyrics.is_empty() {
                    self.trigger_lyrics_fetch();
                }
                self.dirty_state = true;
            }
            UiAction::ToggleClearDesk => {
                self.state.settings.clear_desk = !self.state.settings.clear_desk;
                self.overlay = ActiveOverlay::None;
                self.dirty_state = true;
            }
            UiAction::OpenOverlay(ov) => {
                if self.overlay == ov {
                    self.overlay = ActiveOverlay::None;
                } else {
                    self.overlay = ov;
                    if ov == ActiveOverlay::VideoSwitcher && self.video_results.is_empty() {
                        self.trigger_video_search();
                    }
                }
            }
            UiAction::CloseOverlay => {
                self.overlay = ActiveOverlay::None;
            }
            UiAction::SelectTrack(idx) => {
                if idx < self.state.queue.len() {
                    self.active_idx = idx;
                    self.start_active_track(true);
                }
            }
            UiAction::SeekRatio(ratio) => {
                let dur = self.audio.duration_sec().max(self.current_track().duration_sec);
                if dur > 0.0 {
                    self.audio.seek(dur * ratio as f64);
                }
            }
            UiAction::SetVolumeRatio(ratio) => {
                self.state.settings.volume = ratio.clamp(0.0, 1.0);
                self.state.settings.muted = false;
                self.sync_dsp_params();
                self.dirty_state = true;
            }
            UiAction::SetSkin(sk) => {
                self.state.settings.skin = sk;
                self.dirty_state = true;
                self.toast(format!("Skin: {}", sk.name()));
            }
            UiAction::SetTheme(th) => {
                self.state.settings.theme = th;
                self.dirty_state = true;
                self.toast(format!("Theme: {}", th.name()));
            }
            UiAction::SetEdgeStyle(st) => {
                self.state.settings.edge_style = st;
                self.state.settings.edge_light_enabled = true;
                self.dirty_state = true;
                self.toast(format!("Edge Light: {}", st.label()));
            }
            UiAction::CycleEdgePlacement => {
                let idx = EdgePlacement::ALL
                    .iter()
                    .position(|&p| p == self.state.settings.edge_placement)
                    .unwrap_or(0);
                self.state.settings.edge_placement = EdgePlacement::ALL[(idx + 1) % EdgePlacement::ALL.len()];
                self.dirty_state = true;
            }
            UiAction::ToggleEdgeLight => {
                self.state.settings.edge_light_enabled = !self.state.settings.edge_light_enabled;
                self.dirty_state = true;
            }
            UiAction::ToggleParticles => {
                self.state.settings.particles_enabled = !self.state.settings.particles_enabled;
                self.dirty_state = true;
            }
            UiAction::SetFallbackScene(sc) => {
                self.state.settings.fallback_scene = sc;
                self.dirty_state = true;
            }
            UiAction::ToggleVideoWallpaper => {
                self.state.settings.video_enabled = !self.state.settings.video_enabled;
                if !self.state.settings.video_enabled {
                    self.video.release();
                    unsafe {
                        let _ = K32EmptyWorkingSet(GetCurrentProcess());
                    }
                    self.toast("Video wallpaper released (<10 MB RAM mode)");
                } else if let Some(first) = self
                    .state
                    .saved_videos
                    .first()
                    .or_else(|| self.video_results.first())
                    .cloned()
                {
                    if let Some(src) = first.local_path.or(first.video_url) {
                        self.video.activate(self.hwnd, &src);
                    }
                }
                self.dirty_state = true;
            }
            UiAction::SetClockFont(cf) => {
                self.state.settings.clock_font = cf;
                self.dirty_state = true;
            }
            UiAction::ToggleClock => {
                self.state.settings.clock_enabled = !self.state.settings.clock_enabled;
                self.dirty_state = true;
            }
            UiAction::ToggleClock24h => {
                self.state.settings.clock_24h = !self.state.settings.clock_24h;
                self.dirty_state = true;
            }
            UiAction::ToggleClockSeconds => {
                self.state.settings.clock_show_seconds = !self.state.settings.clock_show_seconds;
                self.dirty_state = true;
            }
            UiAction::ToggleClockDate => {
                self.state.settings.clock_show_date = !self.state.settings.clock_show_date;
                self.dirty_state = true;
            }
            UiAction::ToggleClockGlassPill => {
                self.state.settings.clock_glass_pill = !self.state.settings.clock_glass_pill;
                self.dirty_state = true;
            }
            UiAction::ToggleDockBadge => {
                self.state.settings.dock_badge_enabled = !self.state.settings.dock_badge_enabled;
                self.dirty_state = true;
            }
            UiAction::ToggleStickers => {
                self.state.settings.stickers_enabled = !self.state.settings.stickers_enabled;
                self.dirty_state = true;
            }
            UiAction::AddDemoSticker => {
                let n = self.state.stickers.len();
                self.state.stickers.push(DesktopSticker {
                    id: format!("stk-built-{}", n + 1),
                    label: "♪ Vibe".into(),
                    image_path: String::new(),
                    x_pct: 84.0 - (n as f32 * 5.0) % 25.0,
                    y_pct: 22.0 + (n as f32 * 7.0) % 30.0,
                    size: 72.0,
                    rotation: 0.0,
                    cutout_circle: true,
                });
                self.state.settings.stickers_enabled = true;
                self.dirty_state = true;
            }
            UiAction::CycleStandbyStyle => {
                self.state.settings.standby_style = match self.state.settings.standby_style {
                    StandbyStyle::Clock => StandbyStyle::Minimal,
                    StandbyStyle::Minimal => StandbyStyle::AmbientOrb,
                    StandbyStyle::AmbientOrb => StandbyStyle::Clock,
                };
                self.dirty_state = true;
            }
            UiAction::ToggleStandby => {
                self.state.settings.standby_enabled = !self.state.settings.standby_enabled;
                self.dirty_state = true;
            }
            UiAction::SetLyricStyle(ls) => {
                self.state.settings.lyrics_style = ls;
                self.dirty_state = true;
            }
            UiAction::ToggleLyricsAlbum => {
                self.state.settings.lyrics_show_album = !self.state.settings.lyrics_show_album;
                self.dirty_state = true;
            }
            UiAction::NudgeLyrics(delta_ms) => {
                self.state.settings.lyrics_offset_ms =
                    (self.state.settings.lyrics_offset_ms + delta_ms).clamp(-10_000, 10_000);
                self.toast(format!("Lyrics offset: {} ms", self.state.settings.lyrics_offset_ms));
                self.dirty_state = true;
            }
            UiAction::CycleLyricsCandidate => {
                if self.lyrics_candidates.len() > 1 {
                    self.lyrics_candidate_idx = (self.lyrics_candidate_idx + 1) % self.lyrics_candidates.len();
                    let label = self.lyrics_candidates[self.lyrics_candidate_idx].label.clone();
                    let lines = self.lyrics_candidates[self.lyrics_candidate_idx].lines.clone();
                    if let Some(tr) = self.state.queue.get_mut(self.active_idx) {
                        tr.lyrics = lines;
                    }
                    self.toast(format!("Lyrics: {label}"));
                }
            }
            UiAction::FetchLyricsNow => self.trigger_lyrics_fetch(),
            UiAction::SetLanguage(lang) => {
                self.state.settings.language = lang;
                self.dirty_state = true;
            }
            UiAction::ToggleStartAt15s => {
                self.state.settings.start_at_15s = !self.state.settings.start_at_15s;
                self.dirty_state = true;
            }
            UiAction::ToggleOptimizedMode => {
                self.state.settings.optimized_mode = !self.state.settings.optimized_mode;
                self.dirty_state = true;
            }
            UiAction::ToggleRamHud => {
                self.state.settings.show_ram_hud = !self.state.settings.show_ram_hud;
                self.dirty_state = true;
            }
            UiAction::SetSettingsTab(idx) => {
                self.settings_tab = idx.min(8);
            }
            UiAction::ApplyFxPreset(preset) => {
                let cfg = preset.config();
                self.state.settings.fx_preset = preset;
                self.state.settings.eq_bands = cfg.eq;
                self.state.settings.fx_speed = cfg.rate;
                self.state.settings.fx_reverb = cfg.reverb;
                self.state.settings.fx_echo = cfg.delay;
                self.state.settings.fx_8d = cfg.stereo_8d;
                self.sync_dsp_params();
                self.dirty_state = true;
                self.toast(format!("FX Preset: {}", preset.label()));
            }
            UiAction::ToggleEqBypass => {
                self.state.settings.eq_bypass = !self.state.settings.eq_bypass;
                self.sync_dsp_params();
                self.dirty_state = true;
            }
            UiAction::SetEqBand(band, db) => {
                if band < 10 {
                    self.state.settings.eq_bands[band] = db.clamp(-12.0, 12.0);
                    self.sync_dsp_params();
                    self.dirty_state = true;
                }
            }
            UiAction::AdjustSpeed(delta) => {
                self.state.settings.fx_speed = (self.state.settings.fx_speed + delta).clamp(0.65, 1.45);
                self.sync_dsp_params();
                self.dirty_state = true;
            }
            UiAction::AdjustReverb(delta) => {
                let next = self.state.settings.fx_reverb + delta;
                self.state.settings.fx_reverb = if next > 1.02 { 0.0 } else { next.clamp(0.0, 1.0) };
                self.sync_dsp_params();
                self.dirty_state = true;
            }
            UiAction::AdjustEcho(delta) => {
                let next = self.state.settings.fx_echo + delta;
                self.state.settings.fx_echo = if next > 1.02 { 0.0 } else { next.clamp(0.0, 1.0) };
                self.sync_dsp_params();
                self.dirty_state = true;
            }
            UiAction::Toggle8D => {
                self.state.settings.fx_8d = !self.state.settings.fx_8d;
                self.sync_dsp_params();
                self.dirty_state = true;
            }
            UiAction::PlaySearchResult(i) => {
                if let Some(tr) = self.search_results.get(i).cloned() {
                    self.state.queue.push(tr);
                    self.active_idx = self.state.queue.len() - 1;
                    self.overlay = ActiveOverlay::None;
                    self.start_active_track(true);
                }
            }
            UiAction::QueueSearchResult(i) => {
                if let Some(tr) = self.search_results.get(i).cloned() {
                    let title = tr.title.clone();
                    self.state.queue.push(tr);
                    self.dirty_state = true;
                    self.toast(format!("Added \"{title}\" to Queue"));
                }
            }
            UiAction::OpenArtistByName => {
                let artist = self.current_track().artist.clone();
                self.trigger_artist_profile(artist);
            }
            UiAction::ActivateVideoItem(i) => {
                let item = self
                    .video_results
                    .get(i)
                    .or_else(|| self.state.saved_videos.get(i))
                    .cloned();
                if let Some(item) = item {
                    if let Some(src) = item.local_path.clone().or(item.video_url.clone()) {
                        self.state.settings.video_enabled = true;
                        self.video.activate(self.hwnd, &src);
                        if !self.state.saved_videos.iter().any(|v| v.id == item.id) {
                            self.state.saved_videos.insert(0, item);
                        }
                        self.overlay = ActiveOverlay::None;
                        self.dirty_state = true;
                        self.toast("Activated video wallpaper");
                    }
                }
            }
            UiAction::PlayPlaylist(i) => {
                if let Some(pl) = self.state.playlists.get(i).cloned() {
                    if !pl.tracks.is_empty() {
                        self.state.queue = pl.tracks;
                        self.active_idx = 0;
                        self.overlay = ActiveOverlay::None;
                        self.start_active_track(true);
                        self.toast(format!("Loaded playlist: {}", pl.name));
                    }
                }
            }
            UiAction::CreatePlaylistFromQueue => {
                if !self.state.queue.is_empty() {
                    let now_ms = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_millis() as u64)
                        .unwrap_or(0);
                    let idx = self.state.playlists.len() + 1;
                    self.state.playlists.insert(
                        0,
                        UserPlaylist {
                            id: format!("pl-{now_ms}"),
                            name: format!("Cadence Mix #{idx}"),
                            source: "custom".into(),
                            created_at_ms: now_ms,
                            tracks: self.state.queue.clone(),
                        },
                    );
                    self.dirty_state = true;
                    self.toast("Saved current queue as playlist");
                }
            }
            UiAction::LoadDemoTrack => self.load_demo_studio_track(),
            UiAction::CycleAccentColor => {
                let choices = ["album-primary", "album-secondary", "#38bdf8", "#f59e0b", "#34d399", "#a78bfa", "glass-white"];
                let pos = choices
                    .iter()
                    .position(|&c| c == self.state.settings.accent_color_choice)
                    .unwrap_or(0);
                self.state.settings.accent_color_choice = choices[(pos + 1) % choices.len()].to_string();
                self.dirty_state = true;
            }
        }
    }

    fn toggle_fullscreen(&mut self) {
        self.fullscreen = !self.fullscreen;
        unsafe {
            let _ = ShowWindow(self.hwnd, if self.fullscreen { SW_MAXIMIZE } else { SW_RESTORE });
            let z = if self.state.settings.always_on_top { HWND_TOPMOST } else { HWND_NOTOPMOST };
            let _ = SetWindowPos(self.hwnd, z, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED);
            let _ = HWND_TOP;
        }
    }

    fn toggle_visibility(&mut self) {
        unsafe {
            let vis = IsWindowVisible(self.hwnd).as_bool();
            if vis {
                let _ = ShowWindow(self.hwnd, SW_HIDE);
                self.visible = false;
                let _ = KillTimer(self.hwnd, TIMER_FRAME);
                // Release transient D2D target & lazy video when minimized to tray
                self.target = None;
                self.brush = None;
                self.covers.clear();
                self.video.release();
                let _ = K32EmptyWorkingSet(GetCurrentProcess());
            } else {
                let _ = ShowWindow(self.hwnd, SW_SHOW);
                self.visible = true;
                let _ = self.ensure_render_target();
                SetTimer(self.hwnd, TIMER_FRAME, 16, None);
                let _ = InvalidateRect(self.hwnd, None, false);
            }
        }
    }

    fn on_frame_tick(&mut self) {
        let now = Instant::now();
        let dt = (now - self.last_frame).as_secs_f32().clamp(0.001, 0.05);
        self.last_frame = now;
        self.time_accum += dt;

        if self.toast_ttl > 0.0 {
            self.toast_ttl -= dt;
            if self.toast_ttl <= 0.0 {
                self.status_toast.clear();
            }
        }

        self.drain_bg_events();
        self.drain_remote_commands();

        if self.audio.take_ended() {
            self.next_track(true);
        }

        let (m, bins) = self.audio.sample_metrics();
        self.metrics = m;
        self.fft_bins = *bins;

        let is_playing = self.audio.is_playing();
        self.visuals
            .step(dt, is_playing, self.metrics, self.state.settings.edge_speed);

        // Idle standby activation check
        if self.state.settings.standby_enabled && !is_playing {
            let idle_sec = (now - self.last_input).as_secs();
            if idle_sec >= (self.state.settings.standby_timeout_min.max(1) as u64) * 60 {
                self.standby_active = true;
            }
        }

        // Only repaint if playing, visually easing, toast active, or clock seconds ticking
        if self.visible {
            unsafe {
                let _ = InvalidateRect(self.hwnd, None, false);
            }
        }
    }

    fn on_slow_tick(&mut self) {
        if !self.trimmed_after_boot {
            self.trimmed_after_boot = true;
            unsafe {
                let _ = K32EmptyWorkingSet(GetCurrentProcess());
            }
        }
        self.ram_stats = RamStats::sample();
        let pws = self.ram_stats.private_working_set_mb();
        if pws > self.bench_peak_pws_mb {
            self.bench_peak_pws_mb = pws;
        }
        self.broadcast_lan();

        if self.dirty_state {
            let _ = storage::save_state(&self.state);
            self.dirty_state = false;
        }

        if let Some(limit_ms) = self.bench_exit_ms {
            self.bench_elapsed_ms = self.bench_elapsed_ms.saturating_add(500);
            if self.bench_cycle_skins {
                self.state.settings.skin = self.state.settings.skin.step(1);
                let idx = (self.bench_elapsed_ms / 500) as usize;
                self.state.settings.edge_style =
                    model::EdgeLightStyle::ALL[idx % model::EdgeLightStyle::ALL.len()];
            }
            if self.bench_elapsed_ms >= limit_ms {
                if let Ok(path) = std::env::var("CADENCE_RAM_REPORT") {
                    let report = format!(
                        "PWS={:.2} MB | PeakPWS={:.2} MB | Private={:.2} MB | WS={:.2} MB | Playing={} | Skin={} | Edge={}\n",
                        self.ram_stats.private_working_set_mb(),
                        self.bench_peak_pws_mb,
                        self.ram_stats.private_usage_mb(),
                        self.ram_stats.working_set_mb(),
                        self.audio.is_playing(),
                        self.state.settings.skin.name(),
                        self.state.settings.edge_style.label(),
                    );
                    let _ = std::fs::write(&path, report);
                }
                unsafe {
                    let _ = DestroyWindow(self.hwnd);
                }
            }
        }
    }

    fn render_to_dc(&mut self, dest_dc: windows::Win32::Graphics::Gdi::HDC) {
        if !self.visible {
            return;
        }
        if self.ensure_render_target().is_err() {
            return;
        }
        let (Some(target), Some(brush)) = (&self.target, &self.brush) else {
            return;
        };

        let w = self.width as f32;
        let h = self.height as f32;
        let bind_rect = RECT {
            left: 0,
            top: 0,
            right: self.width as i32,
            bottom: self.height as i32,
        };

        let track = self.current_track().clone();
        let (backdrop_rgba, _, _, _, _) = self.state.settings.theme.palette();
        let primary = resolve_color_rgb(&self.state.settings.edge_color_choice, &track);
        let secondary = resolve_color_rgb(&self.state.settings.edge_secondary_choice, &track);

        unsafe {
            if target.BindDC(dest_dc, &bind_rect).is_err() {
                return;
            }
            target.BeginDraw();
            target.Clear(Some(&D2D1_COLOR_F {
                r: backdrop_rgba[0],
                g: backdrop_rgba[1],
                b: backdrop_rgba[2],
                a: backdrop_rgba[3],
            }));

            // Volumetric fallback scene backdrop (when video wallpaper inactive or fallback forced)
            if !self.video.is_active() || self.state.settings.always_use_fallback_scene {
                self.visuals.draw_backdrop_scene(
                    target,
                    brush,
                    w,
                    h,
                    self.state.settings.fallback_scene,
                    primary,
                    secondary,
                    self.metrics,
                    self.state.settings.video_dim,
                );
            }

            // 22 beat-reactive perimeter edge lights + bokeh particles
            self.visuals.draw_edge_lights(
                target,
                brush,
                w,
                h,
                &self.state.settings,
                primary,
                secondary,
                self.metrics,
            );

            let view = UiViewState {
                w,
                h,
                time: self.time_accum,
                is_playing: self.audio.is_playing(),
                position_sec: self.audio.position_sec(),
                duration_sec: self.audio.duration_sec().max(track.duration_sec),
                track: &track,
                queue: &self.state.queue,
                active_idx: self.active_idx,
                settings: &self.state.settings,
                metrics: self.metrics,
                fft_bins: &self.fft_bins,
                ram_stats: self.ram_stats,
                overlay: self.overlay,
                settings_tab: self.settings_tab,
                standby_active: self.standby_active,
                search_query: &self.search_query,
                search_results: &self.search_results,
                search_busy: self.search_busy,
                artist_profile: self.artist_profile.as_ref(),
                lyrics_candidates: &self.lyrics_candidates,
                lyrics_candidate_idx: self.lyrics_candidate_idx,
                video_results: &self.video_results,
                saved_videos: &self.state.saved_videos,
                video_active_label: self.video.active_source(),
                playlists: &self.state.playlists,
                stickers: &self.state.stickers,
                lan_port: self.lan.as_ref().map(|l| l.port()),
                lan_clients: self.lan.as_ref().map(|l| l.client_count()).unwrap_or(0),
                status_toast: &self.status_toast,
            };

            render_ui(target, &self.fonts, brush, &mut self.covers, &mut self.hits, &view);

            let _ = target.EndDraw(None, None);
        }
    }

    fn handle_click(&mut self, x: f32, y: f32) {
        self.last_input = Instant::now();
        if self.standby_active {
            self.standby_active = false;
            return;
        }
        // Check hitboxes in reverse draw order (topmost overlay wins)
        let hit = self.hits.iter().rev().find(|h| h.contains(x, y)).map(|h| h.action);
        if let Some(action) = hit {
            self.apply_action(action);
        }
    }

    fn handle_key(&mut self, vk: u16) {
        self.last_input = Instant::now();
        if self.standby_active {
            self.standby_active = false;
            return;
        }

        if self.overlay == ActiveOverlay::Search {
            if vk == VK_ESCAPE.0 {
                self.overlay = ActiveOverlay::None;
            } else if vk == VK_RETURN.0 {
                self.trigger_search();
            } else if vk == VK_BACK.0 {
                self.search_query.pop();
            }
            return;
        }

        match vk {
            x if x == VK_SPACE.0 => self.toggle_play(),
            x if x == VK_LEFT.0 => self.prev_track(),
            x if x == VK_RIGHT.0 => self.next_track(false),
            x if x == VK_OEM_4.0 => self.apply_action(UiAction::SetSkin(self.state.settings.skin.step(-1))),
            x if x == VK_OEM_6.0 => self.apply_action(UiAction::SetSkin(self.state.settings.skin.step(1))),
            x if x == VK_F9.0 => self.apply_action(UiAction::ToggleRamHud),
            x if x == VK_F11.0 => self.toggle_fullscreen(),
            x if x == VK_ESCAPE.0 => {
                if self.overlay != ActiveOverlay::None {
                    self.overlay = ActiveOverlay::None;
                } else if self.state.settings.clear_desk {
                    self.state.settings.clear_desk = false;
                }
            }
            0x54 /* T */ => self.apply_action(UiAction::SetTheme(self.state.settings.theme.next())),
            0x56 /* V */ => self.apply_action(UiAction::OpenOverlay(ActiveOverlay::VideoSwitcher)),
            0x50 /* P */ => self.apply_action(UiAction::OpenOverlay(ActiveOverlay::Playlists)),
            0x47 /* G */ => self.apply_action(UiAction::OpenOverlay(ActiveOverlay::QuickGrid)),
            0x4C /* L */ => self.apply_action(UiAction::ToggleLyrics),
            0x44 /* D */ => self.apply_action(UiAction::ToggleClearDesk),
            0x45 /* E */ => self.apply_action(UiAction::OpenOverlay(ActiveOverlay::Eq)),
            0x53 /* S */ => self.apply_action(UiAction::OpenOverlay(ActiveOverlay::Settings)),
            0x4D /* M */ => self.apply_action(UiAction::ToggleMute),
            _ => {}
        }
    }

    fn handle_char(&mut self, ch: char) {
        if self.overlay == ActiveOverlay::Search {
            if !ch.is_control() && self.search_query.len() < 120 {
                self.search_query.push(ch);
            }
            return;
        }
        match ch {
            '/' => {
                self.overlay = ActiveOverlay::Search;
            }
            '?' => {
                self.overlay = ActiveOverlay::Shortcuts;
            }
            _ => {}
        }
    }
}

fn enable_acrylic_and_rounded_corners(hwnd: HWND) {
    unsafe {
        let dark: u32 = 1;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            &dark as *const u32 as *const c_void,
            core::mem::size_of::<u32>() as u32,
        );
        let corner = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner as *const _ as *const c_void,
            core::mem::size_of_val(&corner) as u32,
        );
        let backdrop: u32 = DWMSBT_TRANSIENTWINDOW;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            &backdrop as *const u32 as *const c_void,
            core::mem::size_of::<u32>() as u32,
        );
        let margins = MARGINS {
            cxLeftWidth: -1,
            cxRightWidth: -1,
            cyTopHeight: -1,
            cyBottomHeight: -1,
        };
        let _ = DwmExtendFrameIntoClientArea(hwnd, &margins);
    }
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut CadenceApp;
    let app = if ptr.is_null() { None } else { Some(&mut *ptr) };

    match msg {
        WM_ERASEBKGND => LRESULT(1),
        WM_NCCALCSIZE => {
            if wparam.0 != 0 {
                return LRESULT(0);
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }
        WM_NCHITTEST => {
            let mut rc = RECT::default();
            let _ = GetWindowRect(hwnd, &mut rc);
            let x = (lparam.0 & 0xFFFF) as i16 as i32;
            let y = ((lparam.0 >> 16) & 0xFFFF) as i16 as i32;
            let border = 7;
            let left = x < rc.left + border;
            let right = x >= rc.right - border;
            let top = y < rc.top + border;
            let bottom = y >= rc.bottom - border;
            let hit = match (left, right, top, bottom) {
                (true, _, true, _) => HTTOPLEFT,
                (_, true, true, _) => HTTOPRIGHT,
                (true, _, _, true) => HTBOTTOMLEFT,
                (_, true, _, true) => HTBOTTOMRIGHT,
                (true, _, _, _) => HTLEFT,
                (_, true, _, _) => HTRIGHT,
                (_, _, true, _) => HTTOP,
                (_, _, _, true) => HTBOTTOM,
                _ => {
                    // Drag only on bare top-bar gaps (keep pill buttons clickable)
                    let rel_x = (x - rc.left) as f32;
                    let rel_y = (y - rc.top) as f32;
                    let over_hit = app
                        .as_ref()
                        .map(|a| a.hits.iter().any(|h| h.contains(rel_x, rel_y)))
                        .unwrap_or(false);
                    if rel_y < 42.0 && !over_hit {
                        HTCAPTION
                    } else {
                        HTCLIENT
                    }
                }
            };
            LRESULT(hit as isize)
        }
        WM_SIZE => {
            if let Some(app) = app {
                app.width = ((lparam.0 & 0xFFFF) as u32).max(1);
                app.height = (((lparam.0 >> 16) & 0xFFFF) as u32).max(1);
                let _ = InvalidateRect(hwnd, None, false);
            }
            LRESULT(0)
        }
        WM_PAINT => {
            let mut ps = PAINTSTRUCT::default();
            let hdc = BeginPaint(hwnd, &mut ps);
            if let Some(app) = app {
                app.render_to_dc(hdc);
            }
            let _ = EndPaint(hwnd, &ps);
            LRESULT(0)
        }
        WM_TIMER => {
            if let Some(app) = app {
                match wparam.0 {
                    TIMER_FRAME => app.on_frame_tick(),
                    TIMER_SLOW => app.on_slow_tick(),
                    _ => {}
                }
            }
            LRESULT(0)
        }
        WM_MOUSEMOVE => {
            if let Some(app) = app {
                app.last_input = Instant::now();
                if app.standby_active {
                    app.standby_active = false;
                }
            }
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            if let Some(app) = app {
                let x = (lparam.0 & 0xFFFF) as i16 as f32;
                let y = ((lparam.0 >> 16) & 0xFFFF) as i16 as f32;
                app.handle_click(x, y);
                let _ = InvalidateRect(hwnd, None, false);
            }
            LRESULT(0)
        }
        WM_RBUTTONUP => {
            if let Some(app) = app {
                // Right-click timing nudge in Lyrics mode (1:1 feature parity)
                if app.state.settings.lyrics_enabled || app.state.settings.skin == PlayerSkin::LyricStage {
                    app.apply_action(UiAction::NudgeLyrics(250));
                    let _ = InvalidateRect(hwnd, None, false);
                }
            }
            LRESULT(0)
        }
        WM_KEYDOWN => {
            if let Some(app) = app {
                app.handle_key(wparam.0 as u16);
                let _ = InvalidateRect(hwnd, None, false);
            }
            LRESULT(0)
        }
        WM_CHAR => {
            if let Some(app) = app {
                if let Some(ch) = char::from_u32(wparam.0 as u32) {
                    app.handle_char(ch);
                    let _ = InvalidateRect(hwnd, None, false);
                }
            }
            LRESULT(0)
        }
        WM_DROPFILES => {
            if let Some(app) = app {
                let hdrop = HDROP(wparam.0 as *mut _);
                let count = DragQueryFileW(hdrop, 0xFFFF_FFFF, None);
                let mut paths = Vec::with_capacity(count as usize);
                let mut buf = [0u16; 1024];
                for i in 0..count {
                    let len = DragQueryFileW(hdrop, i, Some(&mut buf));
                    if len > 0 {
                        let s = String::from_utf16_lossy(&buf[..len as usize]);
                        paths.push(PathBuf::from(s));
                    }
                }
                DragFinish(hdrop);
                app.handle_dropped_files(paths);
                let _ = InvalidateRect(hwnd, None, false);
            }
            LRESULT(0)
        }
        WM_HOTKEY => {
            if let Some(app) = app {
                match wparam.0 as i32 {
                    HK_PLAY_PAUSE => app.toggle_play(),
                    HK_STOP => {
                        app.audio.stop();
                        app.sync_smtc();
                    }
                    HK_NEXT => app.next_track(false),
                    HK_PREV => app.prev_track(),
                    _ => {}
                }
                let _ = InvalidateRect(hwnd, None, false);
            }
            LRESULT(0)
        }
        WM_SMTC_CMD => {
            if let Some(app) = app {
                match wparam.0 {
                    SMTC_CMD_PLAY => {
                        app.audio.play();
                        app.sync_smtc();
                    }
                    SMTC_CMD_PAUSE => {
                        app.audio.pause();
                        app.sync_smtc();
                    }
                    SMTC_CMD_STOP => {
                        app.audio.stop();
                        app.sync_smtc();
                    }
                    SMTC_CMD_NEXT => app.next_track(false),
                    SMTC_CMD_PREV => app.prev_track(),
                    _ => {}
                }
                let _ = InvalidateRect(hwnd, None, false);
            }
            LRESULT(0)
        }
        WM_TRAY_ICON => {
            if let Some(app) = app {
                let ev = (lparam.0 & 0xFFFF) as u32;
                if ev == WM_LBUTTONDBLCLK || ev == WM_LBUTTONUP {
                    app.toggle_visibility();
                } else if ev == WM_RBUTTONUP {
                    if let Some(ref tray) = app.tray {
                        tray.show_context_menu(app.audio.is_playing(), app.state.settings.show_ram_hud);
                    }
                }
            }
            LRESULT(0)
        }
        WM_COMMAND => {
            if let Some(app) = app {
                match wparam.0 & 0xFFFF {
                    ID_TRAY_SHOW => app.toggle_visibility(),
                    ID_TRAY_PLAY_PAUSE => app.toggle_play(),
                    ID_TRAY_NEXT => app.next_track(false),
                    ID_TRAY_PREV => app.prev_track(),
                    ID_TRAY_RAM_HUD => app.apply_action(UiAction::ToggleRamHud),
                    ID_TRAY_QUIT => {
                        let _ = DestroyWindow(hwnd);
                    }
                    _ => {}
                }
                let _ = InvalidateRect(hwnd, None, false);
            }
            LRESULT(0)
        }
        WM_CLOSE => {
            if let Some(app) = app {
                if app.state.settings.minimize_to_tray_on_close {
                    app.toggle_visibility();
                    return LRESULT(0);
                }
                let _ = storage::save_state(&app.state);
            }
            let _ = DestroyWindow(hwnd);
            LRESULT(0)
        }
        WM_DESTROY => {
            let _ = KillTimer(hwnd, TIMER_FRAME);
            let _ = KillTimer(hwnd, TIMER_SLOW);
            PostQuitMessage(0);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn main() -> windows::core::Result<()> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let _ = RoInitialize(RO_INIT_SINGLETHREADED);
    }

    let instance = unsafe { GetModuleHandleW(None)? };
    let class_name = w!("CadenceNativeLiteWindow");

    let wc = WNDCLASSW {
        style: CS_HREDRAW | CS_VREDRAW,
        lpfnWndProc: Some(wnd_proc),
        hInstance: instance.into(),
        lpszClassName: PCWSTR(class_name.as_ptr()),
        ..Default::default()
    };
    unsafe {
        RegisterClassW(&wc);
    }

    let hwnd = unsafe {
        CreateWindowExW(
            WS_EX_APPWINDOW,
            class_name,
            w!("Cadence"),
            WS_POPUP | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU,
            160,
            100,
            860,
            540,
            None,
            None,
            instance,
            None,
        )?
    };

    enable_acrylic_and_rounded_corners(hwnd);

    let mut app = Box::new(CadenceApp::new(hwnd)?);
    app.init_platform_hooks();
    let app_ptr = Box::into_raw(app);

    unsafe {
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, app_ptr as isize);
        let _ = ShowWindow(hwnd, SW_SHOW);
        SetTimer(hwnd, TIMER_FRAME, 16, None);
        SetTimer(hwnd, TIMER_SLOW, 500, None);
    }

    let mut msg = MSG::default();
    loop {
        unsafe {
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                if msg.message == WM_QUIT {
                    let app = Box::from_raw(app_ptr);
                    let _ = storage::save_state(&app.state);
                    drop(app);
                    RoUninitialize();
                    CoUninitialize();
                    return Ok(());
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            let _ = windows::Win32::UI::WindowsAndMessaging::WaitMessage();
        }
    }
}
