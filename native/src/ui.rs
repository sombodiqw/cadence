//! Direct2D Liquid Glass UI Renderer & Hit-Test Layout Engine.
//! Implements:
//! - All 11 Player Skins (Albums, Arc, Pearl, Dial, Studio, Spotlight, Vision, Tile, Showcase, Pocket, LyricStage)
//! - Glass Clock (6 fonts, 12/24h, seconds, date, glass pill, album color)
//! - Clear Desk & Standby Screen (clock / minimal / ambient-orb)
//! - Desktop Stickers + Live Singing Dock Badge
//! - Synced Lyrics Overlay (all 14 animation styles + adlibs + nudge indicator + version switcher)
//! - 9-Tab Settings Drawer, 10-Band EQ + Live DSP FX Popover, Universal Search & Artist Profile Modal,
//!   Video Switcher Modal, Playlists Manager, 3x3 Quick Visual Grid, and Shortcuts Modal.

use crate::covers::CoverCache;
use crate::i18n::{get_strings, UiStrings};
use crate::lyrics::{active_lyric_index, format_time, LyricsCandidate};
use crate::model::{
    resolve_color_rgb, AppLanguage, AudioMetrics, ClockFontStyle, ClockPosition, DesktopSticker,
    EdgeLightStyle, FallbackSceneId, FxPreset, LyricStyle, PlayerSettings,
    PlayerSkin, RepeatMode, StandbyStyle, ThemeId, Track, UserPlaylist, VideoWallpaperItem,
    EQ_FREQUENCIES,
};
use crate::ram::RamStats;
use crate::visuals::{mix_rgb, rgba};
use crate::winhttp::ArtistProfile;
use core::fmt::Write as _;
use windows::core::w;
use windows::Win32::Graphics::Direct2D::Common::{D2D1_COLOR_F, D2D_POINT_2F, D2D_RECT_F};
use windows::Win32::Graphics::Direct2D::{
    ID2D1DCRenderTarget, ID2D1SolidColorBrush, D2D1_BITMAP_INTERPOLATION_MODE_LINEAR,
    D2D1_DRAW_TEXT_OPTIONS_CLIP, D2D1_DRAW_TEXT_OPTIONS_NONE, D2D1_ELLIPSE, D2D1_ROUNDED_RECT,
};
use windows::Win32::Graphics::DirectWrite::{
    IDWriteFactory, IDWriteTextFormat, DWRITE_FONT_STRETCH_CONDENSED, DWRITE_FONT_STRETCH_NORMAL,
    DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_WEIGHT_BOLD, DWRITE_FONT_WEIGHT_LIGHT,
    DWRITE_FONT_WEIGHT_MEDIUM, DWRITE_FONT_WEIGHT_NORMAL, DWRITE_MEASURING_MODE_NATURAL,
    DWRITE_TEXT_ALIGNMENT_CENTER, DWRITE_TEXT_ALIGNMENT_LEADING, DWRITE_TEXT_ALIGNMENT_TRAILING,
};
use windows::Win32::System::SystemInformation::GetLocalTime;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActiveOverlay {
    None,
    Settings,
    Eq,
    Search,
    ArtistProfile,
    VideoSwitcher,
    Playlists,
    QuickGrid,
    Shortcuts,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum UiAction {
    CloseWindow,
    MinimizeWindow,
    TogglePlay,
    PrevTrack,
    NextTrack,
    ToggleShuffle,
    ToggleSmartShuffle,
    CycleRepeat,
    ToggleMute,
    ToggleLike,
    ToggleLyrics,
    ToggleClearDesk,
    OpenOverlay(ActiveOverlay),
    CloseOverlay,
    SelectTrack(usize),
    SeekRatio(f32),
    SetVolumeRatio(f32),
    SetSkin(PlayerSkin),
    SetTheme(ThemeId),
    SetEdgeStyle(EdgeLightStyle),
    CycleEdgePlacement,
    ToggleEdgeLight,
    ToggleParticles,
    SetFallbackScene(FallbackSceneId),
    ToggleVideoWallpaper,
    SetClockFont(ClockFontStyle),
    ToggleClock,
    ToggleClock24h,
    ToggleClockSeconds,
    ToggleClockDate,
    ToggleClockGlassPill,
    ToggleDockBadge,
    ToggleStickers,
    AddDemoSticker,
    CycleStandbyStyle,
    ToggleStandby,
    SetLyricStyle(LyricStyle),
    ToggleLyricsAlbum,
    NudgeLyrics(i32),
    CycleLyricsCandidate,
    FetchLyricsNow,
    SetLanguage(AppLanguage),
    ToggleStartAt15s,
    ToggleOptimizedMode,
    ToggleRamHud,
    SetSettingsTab(usize),
    ApplyFxPreset(FxPreset),
    ToggleEqBypass,
    SetEqBand(usize, f32),
    AdjustSpeed(f32),
    AdjustReverb(f32),
    AdjustEcho(f32),
    Toggle8D,
    PlaySearchResult(usize),
    QueueSearchResult(usize),
    OpenArtistByName,
    ActivateVideoItem(usize),
    PlayPlaylist(usize),
    CreatePlaylistFromQueue,
    LoadDemoTrack,
    CycleAccentColor,
}

#[derive(Debug, Clone, Copy)]
pub struct HitBox {
    pub rect: D2D_RECT_F,
    pub action: UiAction,
}

impl HitBox {
    pub fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.rect.left && x <= self.rect.right && y >= self.rect.top && y <= self.rect.bottom
    }
}

pub struct FontBank {
    dw: IDWriteFactory,
    pub title: IDWriteTextFormat,
    pub title_left: IDWriteTextFormat,
    pub sub: IDWriteTextFormat,
    pub sub_left: IDWriteTextFormat,
    pub small: IDWriteTextFormat,
    pub small_center: IDWriteTextFormat,
    pub mono: IDWriteTextFormat,
    pub lyric_active: IDWriteTextFormat,
    pub lyric_dim: IDWriteTextFormat,
    clock_cache_style: core::cell::Cell<ClockFontStyle>,
    clock_cache_fmt: core::cell::RefCell<Option<IDWriteTextFormat>>,
}

impl FontBank {
    pub fn new(dw: &IDWriteFactory) -> windows::core::Result<Self> {
        let mk = |family: windows::core::PCWSTR,
                  weight,
                  stretch,
                  size: f32,
                  align|
         -> windows::core::Result<IDWriteTextFormat> {
            unsafe {
                let f = dw.CreateTextFormat(
                    family,
                    None,
                    weight,
                    DWRITE_FONT_STYLE_NORMAL,
                    stretch,
                    size,
                    w!("en-US"),
                )?;
                let _ = f.SetTextAlignment(align);
                Ok(f)
            }
        };

        Ok(Self {
            dw: dw.clone(),
            title: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_BOLD, DWRITE_FONT_STRETCH_NORMAL, 20.0, DWRITE_TEXT_ALIGNMENT_CENTER)?,
            title_left: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_BOLD, DWRITE_FONT_STRETCH_NORMAL, 18.0, DWRITE_TEXT_ALIGNMENT_LEADING)?,
            sub: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_STRETCH_NORMAL, 13.0, DWRITE_TEXT_ALIGNMENT_CENTER)?,
            sub_left: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_STRETCH_NORMAL, 13.0, DWRITE_TEXT_ALIGNMENT_LEADING)?,
            small: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_MEDIUM, DWRITE_FONT_STRETCH_NORMAL, 11.5, DWRITE_TEXT_ALIGNMENT_LEADING)?,
            small_center: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_MEDIUM, DWRITE_FONT_STRETCH_NORMAL, 11.5, DWRITE_TEXT_ALIGNMENT_CENTER)?,
            mono: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_MEDIUM, DWRITE_FONT_STRETCH_NORMAL, 11.5, DWRITE_TEXT_ALIGNMENT_LEADING)?,
            lyric_active: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_BOLD, DWRITE_FONT_STRETCH_NORMAL, 26.0, DWRITE_TEXT_ALIGNMENT_CENTER)?,
            lyric_dim: mk(w!("Segoe UI"), DWRITE_FONT_WEIGHT_MEDIUM, DWRITE_FONT_STRETCH_NORMAL, 17.0, DWRITE_TEXT_ALIGNMENT_CENTER)?,
            clock_cache_style: core::cell::Cell::new(ClockFontStyle::Glass),
            clock_cache_fmt: core::cell::RefCell::new(None),
        })
    }

    pub fn clock_font(&self, style: ClockFontStyle) -> IDWriteTextFormat {
        if self.clock_cache_style.get() != style || self.clock_cache_fmt.borrow().is_none() {
            let (fam, weight, stretch, size) = match style {
                ClockFontStyle::Glass => (w!("Segoe UI"), DWRITE_FONT_WEIGHT_LIGHT, DWRITE_FONT_STRETCH_NORMAL, 72.0),
                ClockFontStyle::Condensed => (w!("Arial Narrow"), DWRITE_FONT_WEIGHT_BOLD, DWRITE_FONT_STRETCH_CONDENSED, 80.0),
                ClockFontStyle::Serif => (w!("Georgia"), DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_STRETCH_NORMAL, 70.0),
                ClockFontStyle::Mono => (w!("Consolas"), DWRITE_FONT_WEIGHT_BOLD, DWRITE_FONT_STRETCH_NORMAL, 64.0),
                ClockFontStyle::Rounded => (w!("Segoe UI"), DWRITE_FONT_WEIGHT_BOLD, DWRITE_FONT_STRETCH_NORMAL, 72.0),
                ClockFontStyle::Outline => (w!("Segoe UI"), DWRITE_FONT_WEIGHT_LIGHT, DWRITE_FONT_STRETCH_NORMAL, 74.0),
            };
            if let Ok(f) = unsafe {
                self.dw.CreateTextFormat(fam, None, weight, DWRITE_FONT_STYLE_NORMAL, stretch, size, w!("en-US"))
            } {
                unsafe {
                    let _ = f.SetTextAlignment(DWRITE_TEXT_ALIGNMENT_CENTER);
                }
                self.clock_cache_style.set(style);
                *self.clock_cache_fmt.borrow_mut() = Some(f);
            }
        }
        self.clock_cache_fmt
            .borrow()
            .as_ref()
            .cloned()
            .unwrap_or_else(|| self.title.clone())
    }
}

pub struct UiViewState<'a> {
    pub w: f32,
    pub h: f32,
    pub time: f32,
    pub is_playing: bool,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub track: &'a Track,
    pub queue: &'a [Track],
    pub active_idx: usize,
    pub settings: &'a PlayerSettings,
    pub metrics: AudioMetrics,
    pub fft_bins: &'a [f32; 64],
    pub ram_stats: RamStats,
    pub overlay: ActiveOverlay,
    pub settings_tab: usize,
    pub standby_active: bool,
    pub search_query: &'a str,
    pub search_results: &'a [Track],
    pub search_busy: bool,
    pub artist_profile: Option<&'a ArtistProfile>,
    pub lyrics_candidates: &'a [LyricsCandidate],
    pub lyrics_candidate_idx: usize,
    pub video_results: &'a [VideoWallpaperItem],
    pub saved_videos: &'a [VideoWallpaperItem],
    pub video_active_label: &'a str,
    pub playlists: &'a [UserPlaylist],
    pub stickers: &'a [DesktopSticker],
    pub lan_port: Option<u16>,
    pub lan_clients: usize,
    pub status_toast: &'a str,
}

/// Zero-allocation UTF-16 text draw using a stack buffer.
pub unsafe fn draw_str(
    target: &ID2D1DCRenderTarget,
    font: &IDWriteTextFormat,
    brush: &ID2D1SolidColorBrush,
    text: &str,
    rect: D2D_RECT_F,
) {
    let mut buf = [0u16; 256];
    let mut len = 0usize;
    for cu in text.encode_utf16() {
        if len >= buf.len() {
            break;
        }
        buf[len] = cu;
        len += 1;
    }
    if len == 0 {
        return;
    }
    target.DrawText(
        &buf[..len],
        font,
        &rect,
        brush,
        D2D1_DRAW_TEXT_OPTIONS_CLIP,
        DWRITE_MEASURING_MODE_NATURAL,
    );
}

unsafe fn draw_glass_card(
    target: &ID2D1DCRenderTarget,
    brush: &ID2D1SolidColorBrush,
    rect: D2D_RECT_F,
    radius: f32,
    surface: [f32; 4],
    rim: [f32; 4],
) {
    let rr = D2D1_ROUNDED_RECT {
        rect,
        radiusX: radius,
        radiusY: radius,
    };
    brush.SetColor(&D2D1_COLOR_F {
        r: surface[0],
        g: surface[1],
        b: surface[2],
        a: surface[3],
    });
    target.FillRoundedRectangle(&rr, brush);
    brush.SetColor(&D2D1_COLOR_F {
        r: rim[0],
        g: rim[1],
        b: rim[2],
        a: rim[3],
    });
    target.DrawRoundedRectangle(&rr, brush, 1.0, None);
}

unsafe fn draw_pill_button(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    rect: D2D_RECT_F,
    label: &str,
    active: bool,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    action: UiAction,
) {
    let radius = ((rect.bottom - rect.top) * 0.5).min(14.0);
    let fill = if active {
        [accent[0], accent[1], accent[2], 0.88]
    } else {
        surface
    };
    let border = if active {
        [1.0, 1.0, 1.0, 0.35]
    } else {
        rim
    };
    draw_glass_card(target, brush, rect, radius, fill, border);
    let tc = if active {
        D2D1_COLOR_F { r: 0.03, g: 0.07, b: 0.11, a: 1.0 }
    } else {
        D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: text_c[3] }
    };
    brush.SetColor(&tc);
    draw_str(
        target,
        &fonts.small_center,
        brush,
        label,
        D2D_RECT_F {
            left: rect.left + 4.0,
            top: rect.top + ((rect.bottom - rect.top) - 16.0) * 0.5,
            right: rect.right - 4.0,
            bottom: rect.bottom,
        },
    );
    hits.push(HitBox { rect, action });
}

unsafe fn draw_cover_art(
    target: &ID2D1DCRenderTarget,
    brush: &ID2D1SolidColorBrush,
    covers: &mut CoverCache,
    track: &Track,
    rect: D2D_RECT_F,
    radius: f32,
    accent: [f32; 3],
    secondary: [f32; 3],
    circle: bool,
) {
    if !track.cover_url.is_empty() {
        if let Some(bmp) = covers.get(&track.cover_url) {
            target.DrawBitmap(
                bmp,
                Some(&rect),
                1.0,
                D2D1_BITMAP_INTERPOLATION_MODE_LINEAR,
                None,
            );
            brush.SetColor(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.18 });
            if circle {
                let cx = (rect.left + rect.right) * 0.5;
                let cy = (rect.top + rect.bottom) * 0.5;
                let rad = (rect.right - rect.left).min(rect.bottom - rect.top) * 0.5;
                target.DrawEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: rad, radiusY: rad }, brush, 1.5, None);
            } else {
                target.DrawRoundedRectangle(&D2D1_ROUNDED_RECT { rect, radiusX: radius, radiusY: radius }, brush, 1.2, None);
            }
            return;
        }
    }

    // Procedural Liquid Glass album cover placeholder (zero heap)
    let cx = (rect.left + rect.right) * 0.5;
    let cy = (rect.top + rect.bottom) * 0.5;
    let rw = (rect.right - rect.left) * 0.5;
    let rh = (rect.bottom - rect.top) * 0.5;

    if circle {
        brush.SetColor(&rgba(mix_rgb(accent, [0.05, 0.06, 0.09], 0.55), 0.92));
        target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: rw, radiusY: rh }, brush);
        brush.SetColor(&rgba(secondary, 0.42));
        target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: rw * 0.55, radiusY: rh * 0.55 }, brush);
        brush.SetColor(&D2D1_COLOR_F { r: 0.05, g: 0.06, b: 0.09, a: 0.95 });
        target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: rw * 0.18, radiusY: rh * 0.18 }, brush);
        brush.SetColor(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.25 });
        target.DrawEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: rw, radiusY: rh }, brush, 1.5, None);
    } else {
        let rr = D2D1_ROUNDED_RECT { rect, radiusX: radius, radiusY: radius };
        brush.SetColor(&rgba(mix_rgb(accent, [0.06, 0.08, 0.12], 0.52), 0.92));
        target.FillRoundedRectangle(&rr, brush);
        brush.SetColor(&rgba(secondary, 0.32));
        target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx + rw * 0.28, y: cy - rh * 0.22 }, radiusX: rw * 0.55, radiusY: rh * 0.55 }, brush);
        brush.SetColor(&rgba(accent, 0.38));
        target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx - rw * 0.25, y: cy + rh * 0.25 }, radiusX: rw * 0.48, radiusY: rh * 0.48 }, brush);
        brush.SetColor(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.22 });
        target.DrawRoundedRectangle(&rr, brush, 1.2, None);
    }
}

pub unsafe fn render_ui(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    covers: &mut CoverCache,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
) {
    hits.clear();
    let (_, surface, rim, text_c, muted_c) = v.settings.theme.palette();
    let accent = resolve_color_rgb(&v.settings.accent_color_choice, v.track);
    let secondary = resolve_color_rgb(&v.settings.edge_secondary_choice, v.track);
    let strings = get_strings(v.settings.language);

    // 1. Standby Screen overrides normal chrome when idle timeout elapsed
    if v.standby_active && v.settings.standby_enabled {
        draw_standby_screen(target, fonts, brush, v, accent, secondary, text_c, muted_c);
        draw_top_window_chrome(target, fonts, brush, hits, v, accent, surface, rim, text_c, strings);
        return;
    }

    // 2. Desktop Stickers layer
    if v.settings.stickers_enabled && !v.stickers.is_empty() {
        draw_stickers(target, fonts, brush, covers, v, accent, surface, rim, text_c);
    }

    // 3. Glass Clock (always visible in Clear Desk or when clock_enabled)
    if v.settings.clock_enabled || v.settings.clear_desk {
        draw_glass_clock(target, fonts, brush, v, surface, rim);
    }

    // 4. Clear Desk mode hides player chrome while keeping edge lights, clock & video active
    if v.settings.clear_desk {
        let hint_rect = D2D_RECT_F {
            left: (v.w - 460.0) * 0.5,
            top: v.h - 46.0,
            right: (v.w + 460.0) * 0.5,
            bottom: v.h - 18.0,
        };
        draw_glass_card(target, brush, hint_rect, 14.0, surface, rim);
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.95 });
        draw_str(target, &fonts.small_center, brush, strings.clear_desk_active, D2D_RECT_F { top: hint_rect.top + 6.0, ..hint_rect });
        hits.push(HitBox { rect: D2D_RECT_F { left: 0.0, top: 44.0, right: v.w, bottom: v.h }, action: UiAction::ToggleClearDesk });
        draw_top_window_chrome(target, fonts, brush, hits, v, accent, surface, rim, text_c, strings);
        return;
    }

    // 5. Fullscreen Synced Lyrics overlay OR active Player Skin (11 layouts)
    if v.settings.lyrics_enabled && v.settings.skin != PlayerSkin::LyricStage {
        draw_lyrics_stage(target, fonts, brush, covers, hits, v, accent, secondary, surface, rim, text_c, muted_c, strings);
    } else {
        draw_active_skin(target, fonts, brush, covers, hits, v, accent, secondary, surface, rim, text_c, muted_c, strings);
    }

    // 6. Live Singing Dock Badge (bottom-left)
    if v.settings.dock_badge_enabled {
        draw_live_dock_badge(target, brush, covers, v, accent, secondary);
    }

    // 7. Top bar (RAM HUD + quick nav pills + window controls)
    draw_top_window_chrome(target, fonts, brush, hits, v, accent, surface, rim, text_c, strings);

    // 8. Active Overlay Modal / Drawer (Settings, EQ, Search, Artist, Video, Playlists, QuickGrid, Shortcuts)
    match v.overlay {
        ActiveOverlay::None => {}
        ActiveOverlay::Settings => draw_settings_drawer(target, fonts, brush, hits, v, accent, surface, rim, text_c, muted_c, strings),
        ActiveOverlay::Eq => draw_eq_popover(target, fonts, brush, hits, v, accent, surface, rim, text_c, muted_c),
        ActiveOverlay::Search => draw_search_modal(target, fonts, brush, hits, v, accent, surface, rim, text_c, muted_c),
        ActiveOverlay::ArtistProfile => draw_artist_modal(target, fonts, brush, hits, v, accent, surface, rim, text_c, muted_c),
        ActiveOverlay::VideoSwitcher => draw_video_modal(target, fonts, brush, hits, v, accent, surface, rim, text_c, muted_c),
        ActiveOverlay::Playlists => draw_playlists_modal(target, fonts, brush, hits, v, accent, surface, rim, text_c, muted_c),
        ActiveOverlay::QuickGrid => draw_quick_grid_modal(target, fonts, brush, hits, v, accent, surface, rim, text_c, muted_c),
        ActiveOverlay::Shortcuts => draw_shortcuts_modal(target, fonts, brush, hits, v, accent, surface, rim, text_c, muted_c),
    }

    // 9. Status toast (bottom-center transient feedback)
    if !v.status_toast.is_empty() {
        let tw = 360.0f32.min(v.w - 40.0);
        let tr = D2D_RECT_F {
            left: (v.w - tw) * 0.5,
            top: 48.0,
            right: (v.w + tw) * 0.5,
            bottom: 76.0,
        };
        draw_glass_card(target, brush, tr, 14.0, [0.05, 0.08, 0.13, 0.88], [accent[0], accent[1], accent[2], 0.55]);
        brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
        draw_str(target, &fonts.small_center, brush, v.status_toast, D2D_RECT_F { top: tr.top + 6.0, ..tr });
    }
}

unsafe fn draw_top_window_chrome(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    strings: &UiStrings,
) {
    // RAM HUD pill (top-left)
    let mut x = 14.0f32;
    if v.settings.show_ram_hud {
        let mut ram_s = String::new();
        let _ = write!(
            &mut ram_s,
            "RAM {:.2} MB PWS  |  {:.2} MB Priv",
            v.ram_stats.private_working_set_mb(),
            v.ram_stats.private_usage_mb()
        );
        let hud = D2D_RECT_F { left: x, top: 10.0, right: x + 236.0, bottom: 34.0 };
        let ok = v.ram_stats.private_working_set_mb() < 10.0;
        let col = if ok { [0.20, 0.83, 0.60, 0.9] } else { [0.97, 0.44, 0.44, 0.9] };
        draw_glass_card(target, brush, hud, 12.0, [0.04, 0.06, 0.10, 0.78], col);
        brush.SetColor(&D2D1_COLOR_F { r: col[0], g: col[1], b: col[2], a: 1.0 });
        draw_str(target, &fonts.mono, brush, &ram_s, D2D_RECT_F { left: hud.left + 10.0, top: hud.top + 5.0, right: hud.right - 6.0, bottom: hud.bottom });
        hits.push(HitBox { rect: hud, action: UiAction::ToggleRamHud });
        x = hud.right + 8.0;
    }

    // Top quick-action pills (Search, EQ, Video, Lyrics, Clear Desk, Grid, Playlists, Settings)
    let buttons: [(&str, UiAction, bool); 8] = [
        (strings.search_short, UiAction::OpenOverlay(ActiveOverlay::Search), v.overlay == ActiveOverlay::Search),
        ("EQ", UiAction::OpenOverlay(ActiveOverlay::Eq), v.overlay == ActiveOverlay::Eq),
        (strings.video_wallpaper, UiAction::OpenOverlay(ActiveOverlay::VideoSwitcher), v.overlay == ActiveOverlay::VideoSwitcher || v.settings.video_enabled),
        ("Lyrics", UiAction::ToggleLyrics, v.settings.lyrics_enabled),
        ("Desk", UiAction::ToggleClearDesk, v.settings.clear_desk),
        ("Grid", UiAction::OpenOverlay(ActiveOverlay::QuickGrid), v.overlay == ActiveOverlay::QuickGrid),
        ("Lists", UiAction::OpenOverlay(ActiveOverlay::Playlists), v.overlay == ActiveOverlay::Playlists),
        ("Settings", UiAction::OpenOverlay(ActiveOverlay::Settings), v.overlay == ActiveOverlay::Settings),
    ];

    for (label, action, active) in buttons {
        let bw = (label.len() as f32 * 6.8 + 20.0).clamp(46.0, 84.0);
        if x + bw > v.w - 96.0 {
            break;
        }
        draw_pill_button(
            target,
            fonts,
            brush,
            hits,
            D2D_RECT_F { left: x, top: 10.0, right: x + bw, bottom: 34.0 },
            label,
            active,
            accent,
            surface,
            rim,
            text_c,
            action,
        );
        x += bw + 6.0;
    }

    // Window minimize & close buttons (top-right)
    let min_r = D2D_RECT_F { left: v.w - 72.0, top: 10.0, right: v.w - 44.0, bottom: 34.0 };
    let cls_r = D2D_RECT_F { left: v.w - 40.0, top: 10.0, right: v.w - 12.0, bottom: 34.0 };
    draw_pill_button(target, fonts, brush, hits, min_r, "—", false, accent, surface, rim, text_c, UiAction::MinimizeWindow);
    draw_pill_button(target, fonts, brush, hits, cls_r, "✕", false, [0.97, 0.44, 0.44], surface, rim, text_c, UiAction::CloseWindow);
}

unsafe fn draw_glass_clock(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    v: &UiViewState<'_>,
    surface: [f32; 4],
    rim: [f32; 4],
) {
    let st = GetLocalTime();
    let (hour, ampm) = if v.settings.clock_24h {
        (st.wHour, "")
    } else {
        let h12 = match st.wHour % 12 {
            0 => 12,
            h => h,
        };
        (h12, if st.wHour >= 12 { " PM" } else { " AM" })
    };

    let mut time_s = String::with_capacity(16);
    if v.settings.clock_show_seconds {
        let _ = write!(&mut time_s, "{:02}:{:02}:{:02}{}", hour, st.wMinute, st.wSecond, ampm);
    } else {
        let _ = write!(&mut time_s, "{:02}:{:02}{}", hour, st.wMinute, ampm);
    }

    let cx = match v.settings.clock_position {
        ClockPosition::Left => v.w * 0.25,
        ClockPosition::Right => v.w * 0.75,
        _ => v.w * 0.5,
    };
    let top_y = if v.settings.clear_desk { v.h * 0.34 } else { 44.0 };
    let rect = D2D_RECT_F {
        left: cx - 220.0,
        top: top_y,
        right: cx + 220.0,
        bottom: top_y + 94.0,
    };

    if v.settings.clock_glass_pill {
        draw_glass_card(target, brush, rect, 24.0, surface, rim);
    }

    let clk_col = resolve_color_rgb(&v.settings.clock_color_choice, v.track);
    let alpha = v.settings.clock_opacity.clamp(0.2, 1.0);
    let font = fonts.clock_font(v.settings.clock_font);

    // Subtle glass shadow / refraction offset for Liquid Glass font
    if matches!(v.settings.clock_font, ClockFontStyle::Glass | ClockFontStyle::Outline) {
        brush.SetColor(&rgba(clk_col, alpha * 0.35));
        draw_str(
            target,
            &font,
            brush,
            &time_s,
            D2D_RECT_F {
                left: rect.left + 2.0,
                top: rect.top + 3.0,
                right: rect.right + 2.0,
                bottom: rect.bottom + 3.0,
            },
        );
    }
    let face_col = if v.settings.clock_font == ClockFontStyle::Glass {
        mix_rgb([0.96, 0.98, 1.0], clk_col, 0.28)
    } else {
        clk_col
    };
    brush.SetColor(&rgba(face_col, alpha));
    draw_str(target, &font, brush, &time_s, rect);

    if v.settings.clock_show_date {
        let mut date_s = String::with_capacity(24);
        let weekday = match st.wDayOfWeek {
            0 => "Sun",
            1 => "Mon",
            2 => "Tue",
            3 => "Wed",
            4 => "Thu",
            5 => "Fri",
            _ => "Sat",
        };
        let _ = write!(&mut date_s, "{}  {:04}-{:02}-{:02}", weekday, st.wYear, st.wMonth, st.wDay);
        brush.SetColor(&rgba([0.82, 0.87, 0.95], alpha * 0.78));
        draw_str(
            target,
            &fonts.small_center,
            brush,
            &date_s,
            D2D_RECT_F {
                left: rect.left,
                top: rect.bottom - 14.0,
                right: rect.right,
                bottom: rect.bottom + 8.0,
            },
        );
    }
}

unsafe fn draw_standby_screen(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    secondary: [f32; 3],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    let cx = v.w * 0.5;
    let cy = v.h * 0.5;
    match v.settings.standby_style {
        StandbyStyle::AmbientOrb => {
            let r = 110.0 + (v.time * 0.8).sin() * 14.0;
            brush.SetColor(&rgba(accent, 0.22));
            target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: r * 1.4, radiusY: r * 1.4 }, brush);
            brush.SetColor(&rgba(secondary, 0.30));
            target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: r * 0.75, radiusY: r * 0.75 }, brush);
        }
        StandbyStyle::Minimal => {}
        StandbyStyle::Clock => {
            draw_glass_clock(target, fonts, brush, v, [0.06, 0.08, 0.12, 0.5], [1.0, 1.0, 1.0, 0.14]);
        }
    }
    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 0.75 });
    draw_str(target, &fonts.title, brush, "Standby", D2D_RECT_F { left: 0.0, top: cy + 72.0, right: v.w, bottom: cy + 104.0 });
    brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.8 });
    draw_str(target, &fonts.sub, brush, "Press any key or move mouse to wake Cadence", D2D_RECT_F { left: 0.0, top: cy + 108.0, right: v.w, bottom: cy + 132.0 });
}

unsafe fn draw_live_dock_badge(
    target: &ID2D1DCRenderTarget,
    brush: &ID2D1SolidColorBrush,
    covers: &mut CoverCache,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    secondary: [f32; 3],
) {
    let r = 24.0;
    let cx = 40.0;
    let cy = v.h - 40.0;
    let ring = r + 4.0 + v.metrics.bass * 9.0;
    brush.SetColor(&rgba(accent, 0.25 + v.metrics.energy * 0.55));
    target.DrawEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: ring, radiusY: ring }, brush, 2.5 + v.metrics.bass * 3.0, None);
    draw_cover_art(
        target,
        brush,
        covers,
        v.track,
        D2D_RECT_F { left: cx - r, top: cy - r, right: cx + r, bottom: cy + r },
        r,
        accent,
        secondary,
        true,
    );
}

unsafe fn draw_stickers(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    covers: &mut CoverCache,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
) {
    for st in v.stickers {
        let sx = (st.x_pct / 100.0) * v.w;
        let sy = (st.y_pct / 100.0) * v.h;
        let half = st.size * 0.5;
        let rect = D2D_RECT_F { left: sx - half, top: sy - half, right: sx + half, bottom: sy + half };
        if !st.image_path.is_empty() {
            if let Some(bmp) = covers.get(&st.image_path) {
                target.DrawBitmap(bmp, Some(&rect), 0.96, D2D1_BITMAP_INTERPOLATION_MODE_LINEAR, None);
                continue;
            }
        }
        draw_glass_card(target, brush, rect, if st.cutout_circle { half } else { 18.0 }, surface, [accent[0], accent[1], accent[2], 0.55]);
        let _ = rim;
        brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 0.95 });
        draw_str(target, &fonts.small_center, brush, &st.label, D2D_RECT_F { top: sy - 9.0, ..rect });
    }
}

/// Shared bottom Liquid Glass control pill (transport + scrub progress bar + volume + skin switcher).
unsafe fn draw_transport_pill(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    rect: D2D_RECT_F,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    draw_glass_card(target, brush, rect, 22.0, surface, rim);

    let pad = 16.0;
    let bar_y = rect.top + 14.0;
    let bar_l = rect.left + 58.0;
    let bar_r = rect.right - 58.0;
    let bar_w = (bar_r - bar_l).max(40.0);
    let dur = if v.duration_sec > 0.0 { v.duration_sec } else { v.track.duration_sec };
    let prog = if dur > 0.0 { (v.position_sec / dur).clamp(0.0, 1.0) as f32 } else { 0.0 };

    // Timestamps
    let mut pos_s = String::with_capacity(8);
    let mut dur_s = String::with_capacity(8);
    format_time(v.position_sec, &mut pos_s);
    format_time(dur, &mut dur_s);
    brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.95 });
    draw_str(target, &fonts.mono, brush, &pos_s, D2D_RECT_F { left: rect.left + pad, top: bar_y - 5.0, right: bar_l - 4.0, bottom: bar_y + 12.0 });
    draw_str(target, &fonts.mono, brush, &dur_s, D2D_RECT_F { left: bar_r + 6.0, top: bar_y - 5.0, right: rect.right - pad + 4.0, bottom: bar_y + 12.0 });

    // Progress track + fill
    let track_r = D2D_RECT_F { left: bar_l, top: bar_y, right: bar_r, bottom: bar_y + 5.0 };
    brush.SetColor(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.14 });
    target.FillRoundedRectangle(&D2D1_ROUNDED_RECT { rect: track_r, radiusX: 2.5, radiusY: 2.5 }, brush);
    brush.SetColor(&rgba(accent, 0.95));
    target.FillRoundedRectangle(
        &D2D1_ROUNDED_RECT {
            rect: D2D_RECT_F { right: bar_l + bar_w * prog, ..track_r },
            radiusX: 2.5,
            radiusY: 2.5,
        },
        brush,
    );
    // Clickable seek hit-buckets (20 segments so any click maps cleanly)
    for seg in 0..20 {
        let s0 = seg as f32 / 20.0;
        let s1 = (seg + 1) as f32 / 20.0;
        hits.push(HitBox {
            rect: D2D_RECT_F { left: bar_l + bar_w * s0, top: bar_y - 6.0, right: bar_l + bar_w * s1, bottom: bar_y + 12.0 },
            action: UiAction::SeekRatio((s0 + s1) * 0.5),
        });
    }

    // Center transport buttons
    let cy = rect.top + 48.0;
    let cx = (rect.left + rect.right) * 0.5;
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: cx - 156.0, top: cy - 14.0, right: cx - 110.0, bottom: cy + 14.0 }, if v.settings.smart_shuffle { "Flow" } else { "Shuf" }, v.settings.shuffle || v.settings.smart_shuffle, accent, surface, rim, text_c, UiAction::ToggleShuffle);
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: cx - 102.0, top: cy - 14.0, right: cx - 56.0, bottom: cy + 14.0 }, "Prev", false, accent, surface, rim, text_c, UiAction::PrevTrack);
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: cx - 48.0, top: cy - 16.0, right: cx + 48.0, bottom: cy + 16.0 }, if v.is_playing { "Pause" } else { "Play" }, true, accent, surface, rim, text_c, UiAction::TogglePlay);
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: cx + 56.0, top: cy - 14.0, right: cx + 102.0, bottom: cy + 14.0 }, "Next", false, accent, surface, rim, text_c, UiAction::NextTrack);
    let rep_lbl = match v.settings.repeat_mode { RepeatMode::Off => "Rep", RepeatMode::All => "All", RepeatMode::One => "1x" };
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: cx + 110.0, top: cy - 14.0, right: cx + 156.0, bottom: cy + 14.0 }, rep_lbl, v.settings.repeat_mode != RepeatMode::Off, accent, surface, rim, text_c, UiAction::CycleRepeat);

    // Left: Like + Skin pill
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: rect.left + pad, top: cy - 13.0, right: rect.left + pad + 42.0, bottom: cy + 13.0 }, if v.track.liked { "♥" } else { "♡" }, v.track.liked, [0.98, 0.44, 0.52], surface, rim, text_c, UiAction::ToggleLike);
    if rect.right - rect.left > 500.0 {
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: rect.left + pad + 48.0, top: cy - 13.0, right: rect.left + pad + 124.0, bottom: cy + 13.0 }, v.settings.skin.name(), false, accent, surface, rim, text_c, UiAction::SetSkin(v.settings.skin.step(1)));
    }

    // Right: Mute + Volume bar
    if rect.right - rect.left > 520.0 {
        let vol_r = rect.right - pad;
        let vol_l = vol_r - 78.0;
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: vol_l - 44.0, top: cy - 13.0, right: vol_l - 6.0, bottom: cy + 13.0 }, if v.settings.muted { "Mute" } else { "Vol" }, v.settings.muted, accent, surface, rim, text_c, UiAction::ToggleMute);
        let vr = D2D_RECT_F { left: vol_l, top: cy - 3.0, right: vol_r, bottom: cy + 3.0 };
        brush.SetColor(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.16 });
        target.FillRoundedRectangle(&D2D1_ROUNDED_RECT { rect: vr, radiusX: 3.0, radiusY: 3.0 }, brush);
        let fill_v = if v.settings.muted { 0.0 } else { v.settings.volume.clamp(0.0, 1.0) };
        brush.SetColor(&rgba(accent, 0.9));
        target.FillRoundedRectangle(&D2D1_ROUNDED_RECT { rect: D2D_RECT_F { right: vol_l + (vol_r - vol_l) * fill_v, ..vr }, radiusX: 3.0, radiusY: 3.0 }, brush);
        for seg in 0..10 {
            let s0 = seg as f32 / 10.0;
            let s1 = (seg + 1) as f32 / 10.0;
            hits.push(HitBox {
                rect: D2D_RECT_F { left: vol_l + (vol_r - vol_l) * s0, top: cy - 12.0, right: vol_l + (vol_r - vol_l) * s1, bottom: cy + 12.0 },
                action: UiAction::SetVolumeRatio(s1),
            });
        }
    }
}

/// Queue sidebar panel with active animated level meter + click-to-play.
unsafe fn draw_queue_panel(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    rect: D2D_RECT_F,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
    strings: &UiStrings,
) {
    draw_glass_card(target, brush, rect, 18.0, surface, rim);
    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 0.95 });
    draw_str(target, &fonts.small, brush, strings.continue_playing, D2D_RECT_F { left: rect.left + 14.0, top: rect.top + 12.0, right: rect.right - 14.0, bottom: rect.top + 30.0 });

    if v.queue.is_empty() {
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.85 });
        draw_str(target, &fonts.small, brush, "Drop MP3/FLAC/WAV/OGG\nor press / to search", D2D_RECT_F { left: rect.left + 14.0, top: rect.top + 42.0, right: rect.right - 14.0, bottom: rect.top + 96.0 });
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: rect.left + 14.0, top: rect.top + 102.0, right: rect.right - 14.0, bottom: rect.top + 130.0 }, "Load Studio Demo", false, accent, surface, rim, text_c, UiAction::LoadDemoTrack);
        return;
    }

    let row_h = 34.0;
    let max_rows = (((rect.bottom - rect.top) - 42.0) / row_h).max(1.0) as usize;
    let start = v.active_idx.saturating_sub(2);
    for (slot, (idx, tr)) in v.queue.iter().enumerate().skip(start).take(max_rows).enumerate() {
        let ry = rect.top + 36.0 + slot as f32 * row_h;
        let row_r = D2D_RECT_F { left: rect.left + 8.0, top: ry, right: rect.right - 8.0, bottom: ry + row_h - 4.0 };
        let is_cur = idx == v.active_idx;
        if is_cur {
            draw_glass_card(target, brush, row_r, 10.0, [accent[0], accent[1], accent[2], 0.22], [accent[0], accent[1], accent[2], 0.55]);
            // Live animated 3-bar level meter
            for b in 0..3 {
                let lv = if v.is_playing {
                    (v.fft_bins[b * 5 + 1] * 14.0 + 3.0).clamp(3.0, 16.0)
                } else {
                    4.0
                };
                brush.SetColor(&rgba(accent, 0.95));
                target.FillRectangle(
                    &D2D_RECT_F {
                        left: row_r.right - 22.0 + b as f32 * 5.0,
                        top: row_r.bottom - 7.0 - lv,
                        right: row_r.right - 19.0 + b as f32 * 5.0,
                        bottom: row_r.bottom - 7.0,
                    },
                    brush,
                );
            }
        }
        brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: if is_cur { 1.0 } else { 0.88 } });
        draw_str(target, &fonts.small, brush, &tr.title, D2D_RECT_F { left: row_r.left + 8.0, top: row_r.top + 2.0, right: row_r.right - 26.0, bottom: row_r.top + 17.0 });
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.85 });
        draw_str(target, &fonts.small, brush, &tr.artist, D2D_RECT_F { left: row_r.left + 8.0, top: row_r.top + 15.0, right: row_r.right - 26.0, bottom: row_r.bottom });
        hits.push(HitBox { rect: row_r, action: UiAction::SelectTrack(idx) });
    }
}

/// Dispatch all 11 Player Skins.
unsafe fn draw_active_skin(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    covers: &mut CoverCache,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    secondary: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
    strings: &UiStrings,
) {
    let pill_w = (v.w - 140.0).clamp(440.0, 680.0);
    let default_pill = D2D_RECT_F {
        left: (v.w - pill_w) * 0.5,
        top: v.h - 92.0,
        right: (v.w + pill_w) * 0.5,
        bottom: v.h - 18.0,
    };

    match v.settings.skin {
        PlayerSkin::Albums => {
            // S01: 3D Cover Flow stack + left glass queue + bottom glass control pill
            let q_rect = D2D_RECT_F { left: 22.0, top: 152.0, right: 232.0, bottom: v.h - 112.0 };
            draw_queue_panel(target, fonts, brush, hits, v, q_rect, accent, surface, rim, text_c, muted_c, strings);

            let stage_cx = (q_rect.right + v.w - 22.0) * 0.5;
            let stage_cy = v.h * 0.50;
            // Side cover flow neighbors
            for offset in [-2i32, -1, 1, 2] {
                let dist = offset.abs() as f32;
                let sz = (176.0 - dist * 30.0).max(92.0);
                let ox = stage_cx + offset as f32 * (120.0 - dist * 14.0);
                let oy = stage_cy + dist * 6.0;
                let n_idx = if v.queue.is_empty() {
                    None
                } else {
                    Some((v.active_idx as isize + offset as isize).rem_euclid(v.queue.len() as isize) as usize)
                };
                let tr = n_idx.and_then(|i| v.queue.get(i)).unwrap_or(v.track);
                let r = D2D_RECT_F { left: ox - sz * 0.42, top: oy - sz * 0.5, right: ox + sz * 0.42, bottom: oy + sz * 0.5 };
                draw_cover_art(target, brush, covers, tr, r, 14.0, accent, secondary, false);
                if let Some(i) = n_idx {
                    hits.push(HitBox { rect: r, action: UiAction::SelectTrack(i) });
                }
            }
            // Center hero cover
            let hero = 216.0 + v.metrics.bass * 8.0;
            let hr = D2D_RECT_F { left: stage_cx - hero * 0.5, top: stage_cy - hero * 0.5 - 12.0, right: stage_cx + hero * 0.5, bottom: stage_cy + hero * 0.5 - 12.0 };
            draw_cover_art(target, brush, covers, v.track, hr, 20.0, accent, secondary, false);
            draw_track_meta_centered(target, fonts, brush, hits, v.track, stage_cx, hr.bottom + 12.0, text_c, muted_c);
            draw_transport_pill(target, fonts, brush, hits, v, default_pill, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Arc => {
            // S02: Fanned strip + curved progress arc + solid accent center button
            let cx = v.w * 0.5;
            let cy = v.h * 0.52;
            for offset in [-2i32, -1, 0, 1, 2] {
                let f = offset as f32;
                let sz = 186.0 - f.abs() * 26.0;
                let x = cx + f * 124.0;
                let y = cy + f * f * 14.0 - 24.0;
                let tr = if !v.queue.is_empty() {
                    let i = (v.active_idx as isize + offset as isize).rem_euclid(v.queue.len() as isize) as usize;
                    &v.queue[i]
                } else {
                    v.track
                };
                draw_cover_art(target, brush, covers, tr, D2D_RECT_F { left: x - sz * 0.5, top: y - sz * 0.5, right: x + sz * 0.5, bottom: y + sz * 0.5 }, 18.0, accent, secondary, false);
            }
            // Curved horizon arc underneath
            brush.SetColor(&rgba(accent, 0.55));
            target.DrawEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy + 310.0 }, radiusX: 390.0, radiusY: 220.0 }, brush, 3.0, None);
            draw_track_meta_centered(target, fonts, brush, hits, v.track, cx, cy + 92.0, text_c, muted_c);
            draw_transport_pill(target, fonts, brush, hits, v, default_pill, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Pearl => {
            // S03: Flat 7-cover gallery + centered editorial header + clean bare transport
            let cx = v.w * 0.5;
            let cy = v.h * 0.52;
            draw_track_meta_centered(target, fonts, brush, hits, v.track, cx, 146.0, text_c, muted_c);
            for offset in -3i32..=3 {
                let f = offset as f32;
                let sz = if offset == 0 { 164.0 } else { 112.0 };
                let x = cx + f * 126.0;
                let tr = if !v.queue.is_empty() {
                    let i = (v.active_idx as isize + offset as isize).rem_euclid(v.queue.len() as isize) as usize;
                    &v.queue[i]
                } else {
                    v.track
                };
                let r = D2D_RECT_F { left: x - sz * 0.5, top: cy - sz * 0.5, right: x + sz * 0.5, bottom: cy + sz * 0.5 };
                draw_cover_art(target, brush, covers, tr, r, 14.0, accent, secondary, false);
            }
            draw_transport_pill(target, fonts, brush, hits, v, default_pill, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Dial => {
            // S04: Circular vinyl cover + beat-reactive progress ring + radial orbital nodes
            let cx = v.w * 0.5;
            let cy = v.h * 0.49;
            let rad = 114.0 + v.metrics.bass * 7.0;
            // Outer orbital ring + satellite covers
            brush.SetColor(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.14 });
            target.DrawEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: rad + 52.0, radiusY: rad + 52.0 }, brush, 1.5, None);
            for k in 0..6 {
                let ang = v.time * 0.18 + (k as f32) * (core::f32::consts::TAU / 6.0);
                let nx = cx + ang.cos() * (rad + 52.0);
                let ny = cy + ang.sin() * (rad + 52.0);
                brush.SetColor(&rgba(if k % 2 == 0 { accent } else { secondary }, 0.72));
                target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: nx, y: ny }, radiusX: 11.0, radiusY: 11.0 }, brush);
            }
            // Progress halo
            brush.SetColor(&rgba(accent, 0.78));
            target.DrawEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: cy }, radiusX: rad + 10.0, radiusY: rad + 10.0 }, brush, 4.0, None);
            draw_cover_art(target, brush, covers, v.track, D2D_RECT_F { left: cx - rad, top: cy - rad, right: cx + rad, bottom: cy + rad }, rad, accent, secondary, true);
            draw_track_meta_centered(target, fonts, brush, hits, v.track, cx, cy + rad + 20.0, text_c, muted_c);
            draw_transport_pill(target, fonts, brush, hits, v, default_pill, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Studio => {
            // S05: Left 5-cover vertical strip + center deck + opaque dark right numbered queue panel
            for i in 0..5 {
                let y = 152.0 + i as f32 * 76.0;
                let tr = v.queue.get(i).unwrap_or(v.track);
                let r = D2D_RECT_F { left: 26.0, top: y, right: 90.0, bottom: y + 64.0 };
                draw_cover_art(target, brush, covers, tr, r, 10.0, accent, secondary, false);
                if i < v.queue.len() {
                    hits.push(HitBox { rect: r, action: UiAction::SelectTrack(i) });
                }
            }
            let q_rect = D2D_RECT_F { left: v.w - 280.0, top: 148.0, right: v.w - 22.0, bottom: v.h - 110.0 };
            draw_queue_panel(target, fonts, brush, hits, v, q_rect, accent, [0.05, 0.06, 0.09, 0.90], rim, text_c, muted_c, strings);

            let cx = (104.0 + q_rect.left) * 0.5;
            let cy = v.h * 0.48;
            let sz = 210.0;
            draw_cover_art(target, brush, covers, v.track, D2D_RECT_F { left: cx - sz * 0.5, top: cy - sz * 0.5, right: cx + sz * 0.5, bottom: cy + sz * 0.5 }, 18.0, accent, secondary, false);
            draw_track_meta_centered(target, fonts, brush, hits, v.track, cx, cy + sz * 0.5 + 12.0, text_c, muted_c);
            draw_transport_pill(target, fonts, brush, hits, v, default_pill, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Spotlight => {
            // S06: NOW PLAYING editorial bento hero + album grid + right queue
            let hero_r = D2D_RECT_F { left: 24.0, top: 148.0, right: v.w - 296.0, bottom: 348.0 };
            draw_glass_card(target, brush, hero_r, 22.0, surface, rim);
            draw_cover_art(target, brush, covers, v.track, D2D_RECT_F { left: hero_r.left + 18.0, top: hero_r.top + 18.0, right: hero_r.left + 182.0, bottom: hero_r.top + 182.0 }, 16.0, accent, secondary, false);
            brush.SetColor(&rgba(accent, 0.95));
            draw_str(target, &fonts.small, brush, strings.now_playing, D2D_RECT_F { left: hero_r.left + 202.0, top: hero_r.top + 28.0, right: hero_r.right - 16.0, bottom: hero_r.top + 48.0 });
            brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
            draw_str(target, &fonts.title_left, brush, &v.track.title, D2D_RECT_F { left: hero_r.left + 202.0, top: hero_r.top + 54.0, right: hero_r.right - 16.0, bottom: hero_r.top + 96.0 });
            brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 1.0 });
            draw_str(target, &fonts.sub_left, brush, &v.track.artist, D2D_RECT_F { left: hero_r.left + 202.0, top: hero_r.top + 100.0, right: hero_r.right - 16.0, bottom: hero_r.top + 126.0 });

            // Mini album bento cards underneath
            let grid_y = 362.0;
            let cols = 4;
            let cw = ((hero_r.right - hero_r.left) - 36.0) / cols as f32;
            for c in 0..cols {
                let x = hero_r.left + c as f32 * (cw + 12.0);
                let card = D2D_RECT_F { left: x, top: grid_y, right: x + cw, bottom: (v.h - 110.0).max(grid_y + 72.0) };
                draw_glass_card(target, brush, card, 14.0, surface, rim);
                if let Some(tr) = v.queue.get(c) {
                    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 0.92 });
                    draw_str(target, &fonts.small, brush, &tr.title, D2D_RECT_F { left: card.left + 10.0, top: card.top + 10.0, right: card.right - 10.0, bottom: card.top + 30.0 });
                    hits.push(HitBox { rect: card, action: UiAction::SelectTrack(c) });
                }
            }

            let q_rect = D2D_RECT_F { left: v.w - 280.0, top: 148.0, right: v.w - 22.0, bottom: v.h - 110.0 };
            draw_queue_panel(target, fonts, brush, hits, v, q_rect, accent, surface, rim, text_c, muted_c, strings);
            draw_transport_pill(target, fonts, brush, hits, v, default_pill, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Vision => {
            // S07: Spatial triptych (Left Queue + Center Artist Hub + Right Now Playing)
            let gap = 14.0;
            let usable = v.w - 48.0 - gap * 2.0;
            let left_r = D2D_RECT_F { left: 24.0, top: 152.0, right: 24.0 + usable * 0.27, bottom: v.h - 110.0 };
            let mid_r = D2D_RECT_F { left: left_r.right + gap, top: 144.0, right: left_r.right + gap + usable * 0.42, bottom: v.h - 104.0 };
            let right_r = D2D_RECT_F { left: mid_r.right + gap, top: 152.0, right: v.w - 24.0, bottom: v.h - 110.0 };

            draw_queue_panel(target, fonts, brush, hits, v, left_r, accent, surface, rim, text_c, muted_c, strings);

            // Center Spatial Artist Hub
            draw_glass_card(target, brush, mid_r, 24.0, surface, [accent[0], accent[1], accent[2], 0.42]);
            let mcx = (mid_r.left + mid_r.right) * 0.5;
            let cov = 178.0;
            draw_cover_art(target, brush, covers, v.track, D2D_RECT_F { left: mcx - cov * 0.5, top: mid_r.top + 26.0, right: mcx + cov * 0.5, bottom: mid_r.top + 26.0 + cov }, 20.0, accent, secondary, false);
            draw_track_meta_centered(target, fonts, brush, hits, v.track, mcx, mid_r.top + cov + 38.0, text_c, muted_c);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: mcx - 68.0, top: mid_r.bottom - 44.0, right: mcx + 68.0, bottom: mid_r.bottom - 16.0 }, "Artist Profile", false, accent, surface, rim, text_c, UiAction::OpenArtistByName);

            // Right Live Spectrum + Info card
            draw_glass_card(target, brush, right_r, 20.0, surface, rim);
            brush.SetColor(&rgba(accent, 0.9));
            draw_str(target, &fonts.small, brush, "Live Spectrum", D2D_RECT_F { left: right_r.left + 14.0, top: right_r.top + 14.0, right: right_r.right - 14.0, bottom: right_r.top + 34.0 });
            let bar_count = 16;
            let bw = ((right_r.right - right_r.left) - 36.0) / bar_count as f32;
            for b in 0..bar_count {
                let lv = (v.fft_bins[b * 3] * 120.0 + 6.0).min(130.0);
                brush.SetColor(&rgba(mix_rgb(accent, secondary, b as f32 / bar_count as f32), 0.85));
                target.FillRoundedRectangle(
                    &D2D1_ROUNDED_RECT {
                        rect: D2D_RECT_F {
                            left: right_r.left + 18.0 + b as f32 * bw,
                            top: right_r.bottom - 24.0 - lv,
                            right: right_r.left + 18.0 + (b as f32 + 0.72) * bw,
                            bottom: right_r.bottom - 24.0,
                        },
                        radiusX: 3.0,
                        radiusY: 3.0,
                    },
                    brush,
                );
            }
            draw_transport_pill(target, fonts, brush, hits, v, default_pill, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Tile => {
            // S08: Full-bleed backdrop + compact bottom-right square tile with inline lyrics
            let card = D2D_RECT_F { left: v.w - 340.0, top: v.h - 280.0, right: v.w - 24.0, bottom: v.h - 24.0 };
            draw_glass_card(target, brush, card, 22.0, surface, rim);
            draw_cover_art(target, brush, covers, v.track, D2D_RECT_F { left: card.left + 16.0, top: card.top + 16.0, right: card.left + 104.0, bottom: card.top + 104.0 }, 14.0, accent, secondary, false);
            brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
            draw_str(target, &fonts.title_left, brush, &v.track.title, D2D_RECT_F { left: card.left + 116.0, top: card.top + 22.0, right: card.right - 14.0, bottom: card.top + 52.0 });
            brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.9 });
            draw_str(target, &fonts.sub_left, brush, &v.track.artist, D2D_RECT_F { left: card.left + 116.0, top: card.top + 54.0, right: card.right - 14.0, bottom: card.top + 78.0 });
            // Inline current lyric snippet
            let lyric = active_lyric_index(&v.track.lyrics, v.position_sec, v.settings.lyrics_offset_ms)
                .and_then(|i| v.track.lyrics.get(i))
                .map(|l| l.text.as_str())
                .unwrap_or("♪ Press L for synced lyrics");
            brush.SetColor(&rgba(accent, 0.92));
            draw_str(target, &fonts.small, brush, lyric, D2D_RECT_F { left: card.left + 16.0, top: card.top + 118.0, right: card.right - 16.0, bottom: card.top + 158.0 });
            draw_transport_pill(target, fonts, brush, hits, v, D2D_RECT_F { left: card.left + 10.0, top: card.bottom - 76.0, right: card.right - 10.0, bottom: card.bottom - 10.0 }, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Showcase => {
            // S09: Bottom-right accent-bordered banner card
            let card = D2D_RECT_F { left: v.w - 490.0, top: v.h - 172.0, right: v.w - 24.0, bottom: v.h - 24.0 };
            draw_glass_card(target, brush, card, 20.0, surface, [accent[0], accent[1], accent[2], 0.80]);
            draw_cover_art(target, brush, covers, v.track, D2D_RECT_F { left: card.left + 14.0, top: card.top + 14.0, right: card.left + 126.0, bottom: card.top + 126.0 }, 14.0, accent, secondary, false);
            brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
            draw_str(target, &fonts.title_left, brush, &v.track.title, D2D_RECT_F { left: card.left + 140.0, top: card.top + 18.0, right: card.right - 16.0, bottom: card.top + 48.0 });
            brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.92 });
            draw_str(target, &fonts.sub_left, brush, &v.track.artist, D2D_RECT_F { left: card.left + 140.0, top: card.top + 48.0, right: card.right - 16.0, bottom: card.top + 70.0 });
            draw_transport_pill(target, fonts, brush, hits, v, D2D_RECT_F { left: card.left + 136.0, top: card.bottom - 74.0, right: card.right - 10.0, bottom: card.bottom - 10.0 }, accent, surface, rim, text_c, muted_c);
        }

        PlayerSkin::Pocket => {
            // S10: Ultra-compact floating mini pill player
            let pw = 420.0;
            let pill = D2D_RECT_F { left: (v.w - pw) * 0.5, top: v.h - 104.0, right: (v.w + pw) * 0.5, bottom: v.h - 28.0 };
            draw_glass_card(target, brush, pill, 38.0, surface, [accent[0], accent[1], accent[2], 0.45]);
            draw_cover_art(target, brush, covers, v.track, D2D_RECT_F { left: pill.left + 12.0, top: pill.top + 12.0, right: pill.left + 64.0, bottom: pill.top + 64.0 }, 26.0, accent, secondary, true);
            brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
            draw_str(target, &fonts.small, brush, &v.track.title, D2D_RECT_F { left: pill.left + 74.0, top: pill.top + 18.0, right: pill.left + 236.0, bottom: pill.top + 38.0 });
            brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.9 });
            draw_str(target, &fonts.small, brush, &v.track.artist, D2D_RECT_F { left: pill.left + 74.0, top: pill.top + 38.0, right: pill.left + 236.0, bottom: pill.top + 56.0 });
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: pill.right - 164.0, top: pill.top + 22.0, right: pill.right - 120.0, bottom: pill.top + 54.0 }, "Prev", false, accent, surface, rim, text_c, UiAction::PrevTrack);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: pill.right - 114.0, top: pill.top + 20.0, right: pill.right - 56.0, bottom: pill.top + 56.0 }, if v.is_playing { "❚❚" } else { "▶" }, true, accent, surface, rim, text_c, UiAction::TogglePlay);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: pill.right - 50.0, top: pill.top + 22.0, right: pill.right - 12.0, bottom: pill.top + 54.0 }, "Next", false, accent, surface, rim, text_c, UiAction::NextTrack);
        }

        PlayerSkin::LyricStage => {
            // S11: Album cover & live synced lyrics stage
            draw_lyrics_stage(target, fonts, brush, covers, hits, v, accent, secondary, surface, rim, text_c, muted_c, strings);
        }
    }
}

unsafe fn draw_track_meta_centered(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    track: &Track,
    cx: f32,
    top_y: f32,
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title, brush, &track.title, D2D_RECT_F { left: cx - 240.0, top: top_y, right: cx + 240.0, bottom: top_y + 28.0 });
    brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.95 });
    let ar = D2D_RECT_F { left: cx - 220.0, top: top_y + 28.0, right: cx + 220.0, bottom: top_y + 50.0 };
    draw_str(target, &fonts.sub, brush, &track.artist, ar);
    if !track.is_idle() {
        hits.push(HitBox { rect: ar, action: UiAction::OpenArtistByName });
    }
}

/// Synced Lyrics Stage (all 14 animation styles + adlibs + right-click timing nudge + version switcher).
unsafe fn draw_lyrics_stage(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    covers: &mut CoverCache,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    secondary: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
    strings: &UiStrings,
) {
    let lyric_col = resolve_color_rgb(&v.settings.lyrics_color_choice, v.track);
    let left_edge = if v.settings.lyrics_show_album {
        let cov_x = 44.0;
        let cov_y = (v.h - 240.0) * 0.5;
        draw_cover_art(target, brush, covers, v.track, D2D_RECT_F { left: cov_x, top: cov_y, right: cov_x + 210.0, bottom: cov_y + 210.0 }, 20.0, accent, secondary, false);
        draw_track_meta_centered(target, fonts, brush, hits, v.track, cov_x + 105.0, cov_y + 220.0, text_c, muted_c);
        280.0
    } else {
        48.0
    };
    let right_edge = v.w - 48.0;
    let center_y = v.h * 0.48;

    // Top-right lyric controls (Style, Nudge -/+250ms, Switch Version, Find Lyrics)
    let mut bx = left_edge;
    let by = 140.0;
    let style_next = {
        let i = LyricStyle::ALL.iter().position(|&s| s == v.settings.lyrics_style).unwrap_or(0);
        LyricStyle::ALL[(i + 1) % LyricStyle::ALL.len()]
    };
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + 98.0, bottom: by + 26.0 }, v.settings.lyrics_style.label(), true, lyric_col, surface, rim, text_c, UiAction::SetLyricStyle(style_next));
    bx += 104.0;
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + 54.0, bottom: by + 26.0 }, "-250ms", false, accent, surface, rim, text_c, UiAction::NudgeLyrics(-250));
    bx += 60.0;
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + 54.0, bottom: by + 26.0 }, "+250ms", false, accent, surface, rim, text_c, UiAction::NudgeLyrics(250));
    bx += 60.0;
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + 84.0, bottom: by + 26.0 }, strings.find_lyrics, false, accent, surface, rim, text_c, UiAction::FetchLyricsNow);
    bx += 90.0;
    if v.lyrics_candidates.len() > 1 {
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + 100.0, bottom: by + 26.0 }, "Other Lyrics", false, accent, surface, rim, text_c, UiAction::CycleLyricsCandidate);
    }

    if v.track.lyrics.is_empty() {
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.9 });
        draw_str(target, &fonts.title, brush, "No synced lyrics loaded — click Find Lyrics", D2D_RECT_F { left: left_edge, top: center_y - 20.0, right: right_edge, bottom: center_y + 24.0 });
    } else {
        let active = active_lyric_index(&v.track.lyrics, v.position_sec, v.settings.lyrics_offset_ms).unwrap_or(0);
        for rel in -2i32..=2 {
            let idx = active as isize + rel as isize;
            if idx < 0 || idx as usize >= v.track.lyrics.len() {
                continue;
            }
            let line = &v.track.lyrics[idx as usize];
            let is_cur = rel == 0;
            // Style-driven motion offset (14 distinct visual moods)
            let wave_dx = match v.settings.lyrics_style {
                LyricStyle::Wave => (v.time * 3.0 + rel as f32).sin() * 14.0,
                LyricStyle::Glitch if is_cur => if v.metrics.peak { 5.0 } else { 0.0 },
                LyricStyle::Spread => rel as f32 * 8.0,
                _ => 0.0,
            };
            let spacing = match v.settings.lyrics_style {
                LyricStyle::Spread | LyricStyle::Cinema => 56.0,
                LyricStyle::Subtitles => 42.0,
                _ => 48.0,
            };
            let y = if v.settings.lyrics_style == LyricStyle::Subtitles {
                v.h - 160.0 + rel as f32 * 30.0
            } else {
                center_y + rel as f32 * spacing
            };
            let rect = D2D_RECT_F {
                left: left_edge + wave_dx,
                top: y - 20.0,
                right: right_edge + wave_dx,
                bottom: y + 26.0,
            };
            if is_cur {
                if matches!(v.settings.lyrics_style, LyricStyle::Neon | LyricStyle::Echo | LyricStyle::PulseBeat | LyricStyle::Spotlight) {
                    brush.SetColor(&rgba(lyric_col, 0.35 + v.metrics.bass * 0.4));
                    draw_str(target, &fonts.lyric_active, brush, &line.text, D2D_RECT_F { left: rect.left + 2.0, top: rect.top + 2.0, right: rect.right + 2.0, bottom: rect.bottom + 2.0 });
                }
                let col = match v.settings.lyrics_style {
                    LyricStyle::Karaoke | LyricStyle::Neon | LyricStyle::PulseBeat => lyric_col,
                    _ => [text_c[0], text_c[1], text_c[2]],
                };
                brush.SetColor(&rgba(col, 1.0));
                draw_str(target, &fonts.lyric_active, brush, &line.text, rect);
                if let Some(ref adlib) = line.adlib {
                    brush.SetColor(&rgba(secondary, 0.85));
                    draw_str(target, &fonts.small_center, brush, adlib, D2D_RECT_F { top: rect.bottom - 4.0, bottom: rect.bottom + 18.0, ..rect });
                }
            } else {
                let fade = (0.58 - rel.abs() as f32 * 0.18).max(0.18);
                brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: fade });
                draw_str(target, &fonts.lyric_dim, brush, &line.text, rect);
            }
        }
    }

    let pill_w = (v.w - 140.0).clamp(440.0, 680.0);
    draw_transport_pill(
        target,
        fonts,
        brush,
        hits,
        v,
        D2D_RECT_F { left: (v.w - pill_w) * 0.5, top: v.h - 92.0, right: (v.w + pill_w) * 0.5, bottom: v.h - 18.0 },
        accent,
        surface,
        rim,
        text_c,
        muted_c,
    );
}

/// 9-Tab Settings Drawer (Themes, Light, Video, Clock, Colors, Desktop, Stickers, Lyrics, General).
unsafe fn draw_settings_drawer(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
    strings: &UiStrings,
) {
    let drawer = D2D_RECT_F { left: v.w - 460.0, top: 44.0, right: v.w - 14.0, bottom: v.h - 18.0 };
    draw_glass_card(target, brush, drawer, 20.0, [surface[0], surface[1], surface[2], 0.94], [accent[0], accent[1], accent[2], 0.45]);

    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title_left, brush, strings.settings, D2D_RECT_F { left: drawer.left + 16.0, top: drawer.top + 12.0, right: drawer.right - 46.0, bottom: drawer.top + 38.0 });
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: drawer.right - 38.0, top: drawer.top + 10.0, right: drawer.right - 12.0, bottom: drawer.top + 34.0 }, "✕", false, accent, surface, rim, text_c, UiAction::CloseOverlay);

    // 9 Tabs wrapped neatly in 2 rows
    for (idx, tab_lbl) in strings.tabs.iter().enumerate() {
        let row = idx / 5;
        let col = idx % 5;
        let tw = 80.0;
        let tx = drawer.left + 14.0 + col as f32 * (tw + 5.0);
        let ty = drawer.top + 44.0 + row as f32 * 30.0;
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: tx, top: ty, right: tx + tw, bottom: ty + 25.0 }, tab_lbl, v.settings_tab == idx, accent, surface, rim, text_c, UiAction::SetSettingsTab(idx));
    }

    let body_l = drawer.left + 16.0;
    let body_r = drawer.right - 16.0;
    let mut y = drawer.top + 114.0;

    match v.settings_tab {
        0 => {
            // Themes + 11 Skins
            brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 1.0 });
            draw_str(target, &fonts.small, brush, "6 Liquid Glass Themes", D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 18.0 });
            y += 22.0;
            for (i, th) in ThemeId::ALL.iter().enumerate() {
                let col = i % 2;
                let row = i / 2;
                let bw = (body_r - body_l - 8.0) * 0.5;
                let bx = body_l + col as f32 * (bw + 8.0);
                let by = y + row as f32 * 32.0;
                draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + bw, bottom: by + 26.0 }, th.name(), v.settings.theme == *th, accent, surface, rim, text_c, UiAction::SetTheme(*th));
            }
            y += 108.0;
            brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 1.0 });
            draw_str(target, &fonts.small, brush, "11 Player Skins", D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 18.0 });
            y += 22.0;
            for (i, sk) in PlayerSkin::ALL.iter().enumerate() {
                let col = i % 3;
                let row = i / 3;
                let bw = (body_r - body_l - 12.0) / 3.0;
                let bx = body_l + col as f32 * (bw + 6.0);
                let by = y + row as f32 * 30.0;
                draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + bw, bottom: by + 25.0 }, sk.name(), v.settings.skin == *sk, accent, surface, rim, text_c, UiAction::SetSkin(*sk));
            }
        }
        1 => {
            // Light (22 Edge Lights + Placement + Particles)
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_l + 130.0, bottom: y + 26.0 }, if v.settings.edge_light_enabled { "Edge Light: ON" } else { "Edge Light: OFF" }, v.settings.edge_light_enabled, accent, surface, rim, text_c, UiAction::ToggleEdgeLight);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l + 138.0, top: y, right: body_l + 268.0, bottom: y + 26.0 }, "Cycle Placement", false, accent, surface, rim, text_c, UiAction::CycleEdgePlacement);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l + 276.0, top: y, right: body_r, bottom: y + 26.0 }, if v.settings.particles_enabled { "Bokeh: ON" } else { "Bokeh: OFF" }, v.settings.particles_enabled, accent, surface, rim, text_c, UiAction::ToggleParticles);
            y += 36.0;
            for (i, st) in EdgeLightStyle::ALL.iter().enumerate() {
                let col = i % 3;
                let row = i / 3;
                let bw = (body_r - body_l - 12.0) / 3.0;
                let bx = body_l + col as f32 * (bw + 6.0);
                let by = y + row as f32 * 28.0;
                draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + bw, bottom: by + 23.0 }, st.label(), v.settings.edge_style == *st, accent, surface, rim, text_c, UiAction::SetEdgeStyle(*st));
            }
        }
        2 => {
            // Video & 6 Volumetric Fallback Scenes
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 30.0 }, if v.settings.video_enabled { "Live Video Wallpaper: ON (MF)" } else { "Live Video Wallpaper: OFF (<10MB)" }, v.settings.video_enabled, accent, surface, rim, text_c, UiAction::ToggleVideoWallpaper);
            y += 42.0;
            brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 1.0 });
            draw_str(target, &fonts.small, brush, "6 Volumetric Fallback Scenes", D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 18.0 });
            y += 24.0;
            for (i, sc) in FallbackSceneId::ALL.iter().enumerate() {
                let col = i % 2;
                let row = i / 2;
                let bw = (body_r - body_l - 8.0) * 0.5;
                let bx = body_l + col as f32 * (bw + 8.0);
                let by = y + row as f32 * 34.0;
                draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + bw, bottom: by + 28.0 }, sc.label(), v.settings.fallback_scene == *sc, accent, surface, rim, text_c, UiAction::SetFallbackScene(*sc));
            }
        }
        3 => {
            // Clock (6 Fonts + toggles)
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_l + 125.0, bottom: y + 26.0 }, if v.settings.clock_enabled { "Clock: ON" } else { "Clock: OFF" }, v.settings.clock_enabled, accent, surface, rim, text_c, UiAction::ToggleClock);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l + 132.0, top: y, right: body_l + 220.0, bottom: y + 26.0 }, if v.settings.clock_24h { "24-Hour" } else { "12-Hour" }, v.settings.clock_24h, accent, surface, rim, text_c, UiAction::ToggleClock24h);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l + 228.0, top: y, right: body_r, bottom: y + 26.0 }, if v.settings.clock_glass_pill { "Glass Pill: ON" } else { "Glass Pill: OFF" }, v.settings.clock_glass_pill, accent, surface, rim, text_c, UiAction::ToggleClockGlassPill);
            y += 34.0;
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_l + 195.0, bottom: y + 26.0 }, if v.settings.clock_show_seconds { "Seconds: ON" } else { "Seconds: OFF" }, v.settings.clock_show_seconds, accent, surface, rim, text_c, UiAction::ToggleClockSeconds);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l + 205.0, top: y, right: body_r, bottom: y + 26.0 }, if v.settings.clock_show_date { "Date: ON" } else { "Date: OFF" }, v.settings.clock_show_date, accent, surface, rim, text_c, UiAction::ToggleClockDate);
            y += 40.0;
            for (i, cf) in ClockFontStyle::ALL.iter().enumerate() {
                let col = i % 2;
                let row = i / 2;
                let bw = (body_r - body_l - 8.0) * 0.5;
                let bx = body_l + col as f32 * (bw + 8.0);
                let by = y + row as f32 * 34.0;
                draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + bw, bottom: by + 28.0 }, cf.label(), v.settings.clock_font == *cf, accent, surface, rim, text_c, UiAction::SetClockFont(*cf));
            }
        }
        4 => {
            // Colors (Album Color + presets)
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 32.0 }, &format!("Accent Mode: {} (Click to Cycle)", v.settings.accent_color_choice), true, accent, surface, rim, text_c, UiAction::CycleAccentColor);
        }
        5 => {
            // Desktop (Dock Badge, Clear Desk, Standby)
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 30.0 }, if v.settings.dock_badge_enabled { "Live Singing Dock Badge: ON" } else { "Live Singing Dock Badge: OFF" }, v.settings.dock_badge_enabled, accent, surface, rim, text_c, UiAction::ToggleDockBadge);
            y += 38.0;
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 30.0 }, if v.settings.standby_enabled { "Idle Standby Screen: ON" } else { "Idle Standby Screen: OFF" }, v.settings.standby_enabled, accent, surface, rim, text_c, UiAction::ToggleStandby);
            y += 38.0;
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 30.0 }, "Cycle Standby Style (Clock / Minimal / Orb)", false, accent, surface, rim, text_c, UiAction::CycleStandbyStyle);
            y += 38.0;
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 30.0 }, "Open Shortcuts & About (?)", false, accent, surface, rim, text_c, UiAction::OpenOverlay(ActiveOverlay::Shortcuts));
        }
        6 => {
            // Stickers
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 30.0 }, if v.settings.stickers_enabled { "Desktop Stickers: ON" } else { "Desktop Stickers: OFF" }, v.settings.stickers_enabled, accent, surface, rim, text_c, UiAction::ToggleStickers);
            y += 38.0;
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 30.0 }, "Add Built-in Glass Sticker (or drop PNG/JPG)", false, accent, surface, rim, text_c, UiAction::AddDemoSticker);
        }
        7 => {
            // Lyrics (14 styles + Hide Album + Nudge)
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_l + 195.0, bottom: y + 26.0 }, if v.settings.lyrics_show_album { "Side Album: Shown" } else { "Side Album: Hidden" }, v.settings.lyrics_show_album, accent, surface, rim, text_c, UiAction::ToggleLyricsAlbum);
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l + 205.0, top: y, right: body_r, bottom: y + 26.0 }, strings.find_lyrics, false, accent, surface, rim, text_c, UiAction::FetchLyricsNow);
            y += 36.0;
            for (i, ls) in LyricStyle::ALL.iter().enumerate() {
                let col = i % 3;
                let row = i / 3;
                let bw = (body_r - body_l - 12.0) / 3.0;
                let bx = body_l + col as f32 * (bw + 6.0);
                let by = y + row as f32 * 30.0;
                draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + bw, bottom: by + 25.0 }, ls.label(), v.settings.lyrics_style == *ls, accent, surface, rim, text_c, UiAction::SetLyricStyle(*ls));
            }
        }
        _ => {
            // General (9 Languages + Start at 0:15 + Optimized + RAM HUD + LAN Remote status)
            brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 1.0 });
            draw_str(target, &fonts.small, brush, "Language (9 Static Zero-Heap Locales)", D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 18.0 });
            y += 22.0;
            for (i, lang) in AppLanguage::ALL.iter().enumerate() {
                let col = i % 3;
                let row = i / 3;
                let bw = (body_r - body_l - 12.0) / 3.0;
                let bx = body_l + col as f32 * (bw + 6.0);
                let by = y + row as f32 * 30.0;
                draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + bw, bottom: by + 25.0 }, lang.label(), v.settings.language == *lang, accent, surface, rim, text_c, UiAction::SetLanguage(*lang));
            }
            y += 102.0;
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 28.0 }, if v.settings.start_at_15s { "Start Every Track at 0:15: ON" } else { "Start Every Track at 0:15: OFF" }, v.settings.start_at_15s, accent, surface, rim, text_c, UiAction::ToggleStartAt15s);
            y += 34.0;
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 28.0 }, if v.settings.optimized_mode { "Optimized Low-CPU Mode: ON" } else { "Optimized Low-CPU Mode: OFF" }, v.settings.optimized_mode, accent, surface, rim, text_c, UiAction::ToggleOptimizedMode);
            y += 34.0;
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 28.0 }, if v.settings.smart_shuffle { "Flow Smart Shuffle: ON" } else { "Flow Smart Shuffle: OFF" }, v.settings.smart_shuffle, accent, surface, rim, text_c, UiAction::ToggleSmartShuffle);
            y += 38.0;
            let mut lan_s = String::new();
            if let Some(port) = v.lan_port {
                let _ = write!(&mut lan_s, "LAN / Android WS: ws://0.0.0.0:{}/ws/now-playing ({} clients)", port, v.lan_clients);
            } else {
                lan_s.push_str("LAN / Android WS: offline");
            }
            brush.SetColor(&rgba(accent, 0.92));
            draw_str(target, &fonts.mono, brush, &lan_s, D2D_RECT_F { left: body_l, top: y, right: body_r, bottom: y + 24.0 });
        }
    }
}

/// 10-Band Real-Time EQ + 11 Sound FX Presets + Live Speed/Reverb/Echo/8D Popover.
unsafe fn draw_eq_popover(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    let pw = 620.0f32.min(v.w - 40.0);
    let ph = 420.0f32.min(v.h - 90.0);
    let card = D2D_RECT_F { left: (v.w - pw) * 0.5, top: (v.h - ph) * 0.5, right: (v.w + pw) * 0.5, bottom: (v.h + ph) * 0.5 };
    draw_glass_card(target, brush, card, 22.0, [surface[0], surface[1], surface[2], 0.95], [accent[0], accent[1], accent[2], 0.55]);

    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title_left, brush, "10-Band EQ & Live DSP FX", D2D_RECT_F { left: card.left + 18.0, top: card.top + 14.0, right: card.right - 140.0, bottom: card.top + 40.0 });
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.right - 134.0, top: card.top + 12.0, right: card.right - 50.0, bottom: card.top + 36.0 }, if v.settings.eq_bypass { "Bypassed" } else { "EQ Active" }, !v.settings.eq_bypass, accent, surface, rim, text_c, UiAction::ToggleEqBypass);
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.right - 42.0, top: card.top + 12.0, right: card.right - 14.0, bottom: card.top + 36.0 }, "✕", false, accent, surface, rim, text_c, UiAction::CloseOverlay);

    // 11 Presets row
    for (i, pr) in FxPreset::ALL.iter().enumerate() {
        let row = i / 6;
        let col = i % 6;
        let bw = (pw - 56.0) / 6.0;
        let bx = card.left + 18.0 + col as f32 * (bw + 4.0);
        let by = card.top + 48.0 + row as f32 * 28.0;
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: bx, top: by, right: bx + bw, bottom: by + 23.0 }, pr.label(), v.settings.fx_preset == *pr, accent, surface, rim, text_c, UiAction::ApplyFxPreset(*pr));
    }

    // 10-band interactive vertical sliders
    let eq_top = card.top + 116.0;
    let eq_bot = card.top + 272.0;
    let eq_h = eq_bot - eq_top;
    let col_w = (pw - 36.0) / 10.0;
    for b in 0..10 {
        let cx = card.left + 18.0 + (b as f32 + 0.5) * col_w;
        // Track line
        brush.SetColor(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 0.14 });
        target.FillRoundedRectangle(&D2D1_ROUNDED_RECT { rect: D2D_RECT_F { left: cx - 3.0, top: eq_top, right: cx + 3.0, bottom: eq_bot }, radiusX: 3.0, radiusY: 3.0 }, brush);
        let db = v.settings.eq_bands[b].clamp(-12.0, 12.0);
        let norm = (db + 12.0) / 24.0;
        let knob_y = eq_bot - norm * eq_h;
        brush.SetColor(&rgba(accent, 0.92));
        target.FillEllipse(&D2D1_ELLIPSE { point: D2D_POINT_2F { x: cx, y: knob_y }, radiusX: 7.0, radiusY: 7.0 }, brush);

        let mut lbl = String::with_capacity(8);
        let hz = EQ_FREQUENCIES[b] as u32;
        if hz >= 1000 { let _ = write!(&mut lbl, "{}k", hz / 1000); } else { let _ = write!(&mut lbl, "{}", hz); }
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.9 });
        draw_str(target, &fonts.small_center, brush, &lbl, D2D_RECT_F { left: cx - 22.0, top: eq_bot + 6.0, right: cx + 22.0, bottom: eq_bot + 24.0 });

        // 5 vertical click buckets (+12, +6, 0, -6, -12 dB)
        for step in 0..5 {
            let db_val = 12.0 - step as f32 * 6.0;
            let sy0 = eq_top + (step as f32 / 5.0) * eq_h;
            let sy1 = eq_top + ((step + 1) as f32 / 5.0) * eq_h;
            hits.push(HitBox {
                rect: D2D_RECT_F { left: cx - col_w * 0.45, top: sy0, right: cx + col_w * 0.45, bottom: sy1 },
                action: UiAction::SetEqBand(b, db_val),
            });
        }
    }

    // Live DSP FX controls row (Speed, Reverb, Echo, 8D Audio)
    let fy = eq_bot + 36.0;
    let mut sp_s = String::new();
    let _ = write!(&mut sp_s, "Speed {:.2}x", v.settings.fx_speed);
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.left + 18.0, top: fy, right: card.left + 106.0, bottom: fy + 28.0 }, &sp_s, (v.settings.fx_speed - 1.0).abs() > 0.02, accent, surface, rim, text_c, UiAction::AdjustSpeed(0.08));
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.left + 112.0, top: fy, right: card.left + 150.0, bottom: fy + 28.0 }, "−", false, accent, surface, rim, text_c, UiAction::AdjustSpeed(-0.08));

    let mut rv_s = String::new();
    let _ = write!(&mut rv_s, "Reverb {}%", (v.settings.fx_reverb * 100.0) as u32);
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.left + 162.0, top: fy, right: card.left + 264.0, bottom: fy + 28.0 }, &rv_s, v.settings.fx_reverb > 0.02, accent, surface, rim, text_c, UiAction::AdjustReverb(0.20));

    let mut ec_s = String::new();
    let _ = write!(&mut ec_s, "Echo {}%", (v.settings.fx_echo * 100.0) as u32);
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.left + 276.0, top: fy, right: card.left + 374.0, bottom: fy + 28.0 }, &ec_s, v.settings.fx_echo > 0.02, accent, surface, rim, text_c, UiAction::AdjustEcho(0.20));

    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.left + 386.0, top: fy, right: card.right - 18.0, bottom: fy + 28.0 }, if v.settings.fx_8d { "8D Audio: ON" } else { "8D Audio: OFF" }, v.settings.fx_8d, accent, surface, rim, text_c, UiAction::Toggle8D);
}

unsafe fn draw_search_modal(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    let mw = 620.0f32.min(v.w - 40.0);
    let mh = 440.0f32.min(v.h - 90.0);
    let card = D2D_RECT_F { left: (v.w - mw) * 0.5, top: (v.h - mh) * 0.5, right: (v.w + mw) * 0.5, bottom: (v.h + mh) * 0.5 };
    draw_glass_card(target, brush, card, 22.0, [surface[0], surface[1], surface[2], 0.96], [accent[0], accent[1], accent[2], 0.55]);

    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title_left, brush, "Universal Music Search (Type & press Enter)", D2D_RECT_F { left: card.left + 18.0, top: card.top + 14.0, right: card.right - 46.0, bottom: card.top + 40.0 });
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.right - 40.0, top: card.top + 12.0, right: card.right - 14.0, bottom: card.top + 36.0 }, "✕", false, accent, surface, rim, text_c, UiAction::CloseOverlay);

    // Search input box
    let inp = D2D_RECT_F { left: card.left + 18.0, top: card.top + 48.0, right: card.right - 18.0, bottom: card.top + 84.0 };
    draw_glass_card(target, brush, inp, 12.0, [0.04, 0.06, 0.10, 0.85], [accent[0], accent[1], accent[2], 0.65]);
    let display = if v.search_query.is_empty() {
        "Search artist, song, or paste direct audio URL... (Enter)"
    } else {
        v.search_query
    };
    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: if v.search_query.is_empty() { 0.55 } else { 1.0 } });
    draw_str(target, &fonts.sub_left, brush, display, D2D_RECT_F { left: inp.left + 12.0, top: inp.top + 8.0, right: inp.right - 12.0, bottom: inp.bottom });

    if v.search_busy {
        brush.SetColor(&rgba(accent, 0.95));
        draw_str(target, &fonts.sub, brush, "Searching catalog via WinHTTP...", D2D_RECT_F { left: card.left, top: card.top + 120.0, right: card.right, bottom: card.top + 150.0 });
        return;
    }

    for (i, tr) in v.search_results.iter().take(8).enumerate() {
        let ry = card.top + 96.0 + i as f32 * 40.0;
        let row = D2D_RECT_F { left: card.left + 18.0, top: ry, right: card.right - 18.0, bottom: ry + 34.0 };
        draw_glass_card(target, brush, row, 10.0, [0.09, 0.12, 0.18, 0.65], rim);
        brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
        draw_str(target, &fonts.small, brush, &tr.title, D2D_RECT_F { left: row.left + 10.0, top: row.top + 3.0, right: row.right - 140.0, bottom: row.top + 18.0 });
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.9 });
        draw_str(target, &fonts.small, brush, &tr.artist, D2D_RECT_F { left: row.left + 10.0, top: row.top + 16.0, right: row.right - 140.0, bottom: row.bottom });
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: row.right - 130.0, top: row.top + 5.0, right: row.right - 72.0, bottom: row.bottom - 5.0 }, "Play", true, accent, surface, rim, text_c, UiAction::PlaySearchResult(i));
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: row.right - 66.0, top: row.top + 5.0, right: row.right - 8.0, bottom: row.bottom - 5.0 }, "+Queue", false, accent, surface, rim, text_c, UiAction::QueueSearchResult(i));
    }
}

unsafe fn draw_artist_modal(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    let mw = 600.0f32.min(v.w - 40.0);
    let mh = 430.0f32.min(v.h - 90.0);
    let card = D2D_RECT_F { left: (v.w - mw) * 0.5, top: (v.h - mh) * 0.5, right: (v.w + mw) * 0.5, bottom: (v.h + mh) * 0.5 };
    draw_glass_card(target, brush, card, 22.0, [surface[0], surface[1], surface[2], 0.96], [accent[0], accent[1], accent[2], 0.55]);
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.right - 40.0, top: card.top + 12.0, right: card.right - 14.0, bottom: card.top + 36.0 }, "✕", false, accent, surface, rim, text_c, UiAction::CloseOverlay);

    let Some(prof) = v.artist_profile else {
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 1.0 });
        draw_str(target, &fonts.title, brush, "Loading Artist Profile...", D2D_RECT_F { left: card.left, top: card.top + 160.0, right: card.right, bottom: card.top + 200.0 });
        return;
    };

    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title_left, brush, &prof.name, D2D_RECT_F { left: card.left + 20.0, top: card.top + 16.0, right: card.right - 50.0, bottom: card.top + 44.0 });
    let mut fans_s = String::new();
    let _ = write!(&mut fans_s, "{} fans · {} releases · Similar: {}", prof.fans, prof.releases.len(), prof.similar_artists.join(", "));
    brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.95 });
    draw_str(target, &fonts.small, brush, &fans_s, D2D_RECT_F { left: card.left + 20.0, top: card.top + 46.0, right: card.right - 20.0, bottom: card.top + 66.0 });

    for (i, tr) in prof.top_tracks.iter().take(7).enumerate() {
        let ry = card.top + 78.0 + i as f32 * 38.0;
        let row = D2D_RECT_F { left: card.left + 20.0, top: ry, right: card.right - 20.0, bottom: ry + 32.0 };
        draw_glass_card(target, brush, row, 10.0, [0.09, 0.12, 0.18, 0.65], rim);
        brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
        draw_str(target, &fonts.small, brush, &tr.title, D2D_RECT_F { left: row.left + 10.0, top: row.top + 8.0, right: row.right - 80.0, bottom: row.bottom });
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: row.right - 68.0, top: row.top + 4.0, right: row.right - 8.0, bottom: row.bottom - 4.0 }, "Play", true, accent, surface, rim, text_c, UiAction::PlaySearchResult(i));
    }
}

unsafe fn draw_video_modal(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    let mw = 580.0f32.min(v.w - 40.0);
    let mh = 400.0f32.min(v.h - 90.0);
    let card = D2D_RECT_F { left: (v.w - mw) * 0.5, top: (v.h - mh) * 0.5, right: (v.w + mw) * 0.5, bottom: (v.h + mh) * 0.5 };
    draw_glass_card(target, brush, card, 22.0, [surface[0], surface[1], surface[2], 0.96], [accent[0], accent[1], accent[2], 0.55]);
    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title_left, brush, "Live Video Wallpaper Switcher & History", D2D_RECT_F { left: card.left + 18.0, top: card.top + 14.0, right: card.right - 46.0, bottom: card.top + 40.0 });
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.right - 40.0, top: card.top + 12.0, right: card.right - 14.0, bottom: card.top + 36.0 }, "✕", false, accent, surface, rim, text_c, UiAction::CloseOverlay);

    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.left + 18.0, top: card.top + 48.0, right: card.right - 18.0, bottom: card.top + 78.0 }, if v.settings.video_enabled { "Release Media Foundation Video (Return <10 MB RAM)" } else { "Enable Lazy Video Wallpaper (Drop MP4 or Pick Below)" }, v.settings.video_enabled, accent, surface, rim, text_c, UiAction::ToggleVideoWallpaper);

    let items = if !v.video_results.is_empty() { v.video_results } else { v.saved_videos };
    if items.is_empty() {
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.9 });
        draw_str(target, &fonts.sub, brush, "Drag & drop any local .mp4/.webm video onto Cadence\nor play a track to auto-match public Music Videos.", D2D_RECT_F { left: card.left + 20.0, top: card.top + 110.0, right: card.right - 20.0, bottom: card.top + 170.0 });
    } else {
        for (i, item) in items.iter().take(6).enumerate() {
            let ry = card.top + 92.0 + i as f32 * 40.0;
            let row = D2D_RECT_F { left: card.left + 18.0, top: ry, right: card.right - 18.0, bottom: ry + 34.0 };
            draw_glass_card(target, brush, row, 10.0, [0.09, 0.12, 0.18, 0.65], rim);
            brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
            draw_str(target, &fonts.small, brush, &item.title, D2D_RECT_F { left: row.left + 10.0, top: row.top + 8.0, right: row.right - 84.0, bottom: row.bottom });
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: row.right - 74.0, top: row.top + 5.0, right: row.right - 8.0, bottom: row.bottom - 5.0 }, "Use", false, accent, surface, rim, text_c, UiAction::ActivateVideoItem(i));
        }
    }
    if !v.video_active_label.is_empty() {
        brush.SetColor(&rgba(accent, 0.9));
        draw_str(target, &fonts.small, brush, v.video_active_label, D2D_RECT_F { left: card.left + 18.0, top: card.bottom - 28.0, right: card.right - 18.0, bottom: card.bottom - 8.0 });
    }
}

unsafe fn draw_playlists_modal(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    let mw = 540.0f32.min(v.w - 40.0);
    let mh = 380.0f32.min(v.h - 90.0);
    let card = D2D_RECT_F { left: (v.w - mw) * 0.5, top: (v.h - mh) * 0.5, right: (v.w + mw) * 0.5, bottom: (v.h + mh) * 0.5 };
    draw_glass_card(target, brush, card, 22.0, [surface[0], surface[1], surface[2], 0.96], [accent[0], accent[1], accent[2], 0.55]);
    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title_left, brush, "Playlists & Local Library", D2D_RECT_F { left: card.left + 18.0, top: card.top + 14.0, right: card.right - 46.0, bottom: card.top + 40.0 });
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.right - 40.0, top: card.top + 12.0, right: card.right - 14.0, bottom: card.top + 36.0 }, "✕", false, accent, surface, rim, text_c, UiAction::CloseOverlay);

    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.left + 18.0, top: card.top + 48.0, right: card.right - 18.0, bottom: card.top + 78.0 }, "Save Current Queue as Playlist", true, accent, surface, rim, text_c, UiAction::CreatePlaylistFromQueue);

    if v.playlists.is_empty() {
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.9 });
        draw_str(target, &fonts.sub, brush, "No saved playlists yet.", D2D_RECT_F { left: card.left, top: card.top + 120.0, right: card.right, bottom: card.top + 150.0 });
    } else {
        for (i, pl) in v.playlists.iter().take(6).enumerate() {
            let ry = card.top + 90.0 + i as f32 * 40.0;
            let row = D2D_RECT_F { left: card.left + 18.0, top: ry, right: card.right - 18.0, bottom: ry + 34.0 };
            draw_glass_card(target, brush, row, 10.0, [0.09, 0.12, 0.18, 0.65], rim);
            let mut lbl = String::new();
            let _ = write!(&mut lbl, "{} ({} tracks)", pl.name, pl.tracks.len());
            brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
            draw_str(target, &fonts.small, brush, &lbl, D2D_RECT_F { left: row.left + 10.0, top: row.top + 8.0, right: row.right - 84.0, bottom: row.bottom });
            draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: row.right - 74.0, top: row.top + 5.0, right: row.right - 8.0, bottom: row.bottom - 5.0 }, "Load", false, accent, surface, rim, text_c, UiAction::PlayPlaylist(i));
        }
    }
}

unsafe fn draw_quick_grid_modal(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    let mw = 540.0f32.min(v.w - 40.0);
    let mh = 360.0f32.min(v.h - 90.0);
    let card = D2D_RECT_F { left: (v.w - mw) * 0.5, top: (v.h - mh) * 0.5, right: (v.w + mw) * 0.5, bottom: (v.h + mh) * 0.5 };
    draw_glass_card(target, brush, card, 22.0, [surface[0], surface[1], surface[2], 0.96], [accent[0], accent[1], accent[2], 0.55]);
    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title_left, brush, "3×3 Quick Visual Grid", D2D_RECT_F { left: card.left + 18.0, top: card.top + 14.0, right: card.right - 46.0, bottom: card.top + 40.0 });
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.right - 40.0, top: card.top + 12.0, right: card.right - 14.0, bottom: card.top + 36.0 }, "✕", false, accent, surface, rim, text_c, UiAction::CloseOverlay);

    let presets: [(&str, EdgeLightStyle); 9] = [
        ("Ambient", EdgeLightStyle::Ambient),
        ("Bass Pulse", EdgeLightStyle::Pulse),
        ("Aurora", EdgeLightStyle::Aurora),
        ("Prism", EdgeLightStyle::Prism),
        ("Snakes", EdgeLightStyle::Snakes),
        ("Fire", EdgeLightStyle::Fire),
        ("Ocean", EdgeLightStyle::Ocean),
        ("Lasers", EdgeLightStyle::Laser),
        ("Matrix", EdgeLightStyle::Matrix),
    ];
    let cell_w = (mw - 52.0) / 3.0;
    let cell_h = (mh - 84.0) / 3.0;
    for (i, (label, style)) in presets.iter().enumerate() {
        let r = i / 3;
        let c = i % 3;
        let x = card.left + 18.0 + c as f32 * (cell_w + 8.0);
        let y = card.top + 54.0 + r as f32 * (cell_h + 8.0);
        draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: x, top: y, right: x + cell_w, bottom: y + cell_h }, label, v.settings.edge_style == *style, accent, surface, rim, text_c, UiAction::SetEdgeStyle(*style));
    }
    let _ = muted_c;
}

unsafe fn draw_shortcuts_modal(
    target: &ID2D1DCRenderTarget,
    fonts: &FontBank,
    brush: &ID2D1SolidColorBrush,
    hits: &mut Vec<HitBox>,
    v: &UiViewState<'_>,
    accent: [f32; 3],
    surface: [f32; 4],
    rim: [f32; 4],
    text_c: [f32; 4],
    muted_c: [f32; 4],
) {
    let mw = 520.0f32.min(v.w - 40.0);
    let mh = 390.0f32.min(v.h - 90.0);
    let card = D2D_RECT_F { left: (v.w - mw) * 0.5, top: (v.h - mh) * 0.5, right: (v.w + mw) * 0.5, bottom: (v.h + mh) * 0.5 };
    draw_glass_card(target, brush, card, 22.0, [surface[0], surface[1], surface[2], 0.96], [accent[0], accent[1], accent[2], 0.55]);
    brush.SetColor(&D2D1_COLOR_F { r: text_c[0], g: text_c[1], b: text_c[2], a: 1.0 });
    draw_str(target, &fonts.title_left, brush, "Cadence Native-Lite — Keyboard Shortcuts", D2D_RECT_F { left: card.left + 18.0, top: card.top + 14.0, right: card.right - 46.0, bottom: card.top + 40.0 });
    draw_pill_button(target, fonts, brush, hits, D2D_RECT_F { left: card.right - 40.0, top: card.top + 12.0, right: card.right - 14.0, bottom: card.top + 36.0 }, "✕", false, accent, surface, rim, text_c, UiAction::CloseOverlay);

    let rows = [
        "Space            Play / Pause",
        "Left / Right     Previous / Next track (Back history)",
        "[ / ]            Previous / Next player skin (11 skins)",
        "T                Cycle Liquid Glass theme (6 themes)",
        "E                10-Band EQ & Live DSP FX",
        "L                Toggle synced lyrics (right-click: nudge)",
        "D                Toggle Clear Desk clock mode",
        "V / P / G / S    Video / Playlists / 3x3 Grid / Settings",
        "/                Universal search",
        "M / F9 / F11     Mute / RAM HUD / Fullscreen",
        "Esc              Close overlay / Exit Clear Desk",
    ];
    for (i, line) in rows.iter().enumerate() {
        let ry = card.top + 54.0 + i as f32 * 26.0;
        brush.SetColor(&D2D1_COLOR_F { r: muted_c[0], g: muted_c[1], b: muted_c[2], a: 0.96 });
        draw_str(target, &fonts.mono, brush, line, D2D_RECT_F { left: card.left + 20.0, top: ry, right: card.right - 20.0, bottom: ry + 22.0 });
    }
    let _ = DWRITE_TEXT_ALIGNMENT_TRAILING;
    let _ = D2D1_DRAW_TEXT_OPTIONS_NONE;
}
