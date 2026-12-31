//! Core data models matching `src/types.ts` 1:1.

use serde::{Deserialize, Serialize};

pub const EQ_FREQUENCIES: [f32; 10] = [
    32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PlayerSkin {
    Albums,
    Arc,
    Pearl,
    Dial,
    Studio,
    Spotlight,
    Vision,
    Tile,
    Showcase,
    Pocket,
    LyricStage,
}

impl PlayerSkin {
    pub const ALL: [PlayerSkin; 11] = [
        Self::Albums,
        Self::Arc,
        Self::Pearl,
        Self::Dial,
        Self::Studio,
        Self::Spotlight,
        Self::Vision,
        Self::Tile,
        Self::Showcase,
        Self::Pocket,
        Self::LyricStage,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Albums => "Albums",
            Self::Arc => "Arc",
            Self::Pearl => "Pearl",
            Self::Dial => "Dial",
            Self::Studio => "Studio",
            Self::Spotlight => "Spotlight",
            Self::Vision => "Vision",
            Self::Tile => "Tile",
            Self::Showcase => "Showcase",
            Self::Pocket => "Pocket",
            Self::LyricStage => "Lyrics",
        }
    }

    pub fn subtitle(self) -> &'static str {
        match self {
            Self::Albums => "3D Cover Flow · Core glass player",
            Self::Arc => "Curved horizon · Fanned deck",
            Self::Pearl => "Flat gallery · Clean silhouette",
            Self::Dial => "Rotary disc · Orbital selector",
            Self::Studio => "Control room · Docked tracklist",
            Self::Spotlight => "Bento showcase · Editorial hero",
            Self::Vision => "Spatial triptych · Artist hub",
            Self::Tile => "Corner glass · Inline lyrics",
            Self::Showcase => "Corner banner · Accent frame",
            Self::Pocket => "Ultra-compact floating mini pill",
            Self::LyricStage => "Album cover & live synced lyrics",
        }
    }

    pub fn step(self, delta: isize) -> Self {
        let idx = Self::ALL.iter().position(|&s| s == self).unwrap_or(0) as isize;
        let len = Self::ALL.len() as isize;
        let next = (idx + delta).rem_euclid(len) as usize;
        Self::ALL[next]
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ThemeId {
    LiquidGlass,
    ObsidianGlass,
    FrostedIce,
    NeonMidnight,
    VelvetDusk,
    MinimalMatte,
}

impl ThemeId {
    pub const ALL: [ThemeId; 6] = [
        Self::LiquidGlass,
        Self::ObsidianGlass,
        Self::FrostedIce,
        Self::NeonMidnight,
        Self::VelvetDusk,
        Self::MinimalMatte,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::LiquidGlass => "Liquid Glass",
            Self::ObsidianGlass => "Obsidian Glass",
            Self::FrostedIce => "Frosted Ice",
            Self::NeonMidnight => "Neon Midnight",
            Self::VelvetDusk => "Velvet Dusk",
            Self::MinimalMatte => "Minimal Matte",
        }
    }

    pub fn next(self) -> Self {
        let idx = Self::ALL.iter().position(|&t| t == self).unwrap_or(0);
        Self::ALL[(idx + 1) % Self::ALL.len()]
    }

    /// Returns `(backdrop_rgba, surface_rgba, rim_rgba, text_rgba, muted_rgba)`.
    pub fn palette(self) -> ([f32; 4], [f32; 4], [f32; 4], [f32; 4], [f32; 4]) {
        match self {
            Self::LiquidGlass => (
                [0.031, 0.035, 0.051, 0.56],
                [0.075, 0.095, 0.145, 0.62],
                [1.0, 1.0, 1.0, 0.16],
                [0.957, 0.965, 0.984, 1.0],
                [0.604, 0.651, 0.745, 1.0],
            ),
            Self::ObsidianGlass => (
                [0.020, 0.024, 0.035, 0.76],
                [0.045, 0.052, 0.072, 0.78],
                [0.580, 0.639, 0.722, 0.20],
                [0.960, 0.968, 0.988, 1.0],
                [0.545, 0.596, 0.686, 1.0],
            ),
            Self::FrostedIce => (
                [0.140, 0.180, 0.240, 0.52],
                [0.210, 0.265, 0.345, 0.60],
                [0.920, 0.955, 1.000, 0.28],
                [0.980, 0.990, 1.000, 1.0],
                [0.780, 0.840, 0.910, 1.0],
            ),
            Self::NeonMidnight => (
                [0.035, 0.055, 0.125, 0.64],
                [0.060, 0.090, 0.190, 0.68],
                [0.133, 0.827, 0.933, 0.32],
                [0.945, 0.980, 1.000, 1.0],
                [0.560, 0.720, 0.860, 1.0],
            ),
            Self::VelvetDusk => (
                [0.095, 0.052, 0.045, 0.64],
                [0.145, 0.085, 0.075, 0.68],
                [0.961, 0.620, 0.043, 0.26],
                [0.990, 0.960, 0.935, 1.0],
                [0.780, 0.650, 0.580, 1.0],
            ),
            Self::MinimalMatte => (
                [0.067, 0.075, 0.094, 0.88],
                [0.102, 0.114, 0.145, 0.92],
                [0.392, 0.455, 0.545, 0.24],
                [0.945, 0.955, 0.975, 1.0],
                [0.580, 0.630, 0.710, 1.0],
            ),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ClockFontStyle {
    Glass,
    Condensed,
    Serif,
    Mono,
    Rounded,
    Outline,
}

impl ClockFontStyle {
    pub const ALL: [ClockFontStyle; 6] = [
        Self::Glass,
        Self::Condensed,
        Self::Serif,
        Self::Mono,
        Self::Rounded,
        Self::Outline,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::Glass => "Liquid Glass",
            Self::Condensed => "Editorial Tall",
            Self::Serif => "Cinema Serif",
            Self::Mono => "Studio Mono",
            Self::Rounded => "Modern Bold",
            Self::Outline => "Neon Outline",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ClockPosition {
    Auto,
    Center,
    Right,
    Left,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EdgeLightStyle {
    Ambient,
    Pulse,
    Snakes,
    Lava,
    Hearts,
    Snow,
    Fire,
    Fireworks,
    Aurora,
    BeatFlash,
    Sparkles,
    Rain,
    Confetti,
    Ocean,
    Prism,
    Laser,
    Bubbles,
    Lightning,
    Petals,
    Matrix,
    Orbit,
    Breathing,
}

impl EdgeLightStyle {
    pub const ALL: [EdgeLightStyle; 22] = [
        Self::Ambient,
        Self::Pulse,
        Self::Snakes,
        Self::Lava,
        Self::Hearts,
        Self::Snow,
        Self::Fire,
        Self::Fireworks,
        Self::Aurora,
        Self::BeatFlash,
        Self::Sparkles,
        Self::Rain,
        Self::Confetti,
        Self::Ocean,
        Self::Prism,
        Self::Laser,
        Self::Bubbles,
        Self::Lightning,
        Self::Petals,
        Self::Matrix,
        Self::Orbit,
        Self::Breathing,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::Ambient => "Ambient",
            Self::Pulse => "Bass Pulse",
            Self::Snakes => "Snakes",
            Self::Lava => "Lava",
            Self::Hearts => "Hearts",
            Self::Snow => "Snow",
            Self::Fire => "Fire",
            Self::Fireworks => "Fireworks",
            Self::Aurora => "Aurora",
            Self::BeatFlash => "Beat Flash",
            Self::Sparkles => "Sparkles",
            Self::Rain => "Neon Rain",
            Self::Confetti => "Confetti",
            Self::Ocean => "Ocean Wave",
            Self::Prism => "Prism",
            Self::Laser => "Lasers",
            Self::Bubbles => "Bubbles",
            Self::Lightning => "Lightning",
            Self::Petals => "Petals",
            Self::Matrix => "Matrix",
            Self::Orbit => "Orbit",
            Self::Breathing => "Breathing",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EdgePlacement {
    All,
    Top,
    Bottom,
    Corners,
    Sides,
}

impl EdgePlacement {
    pub const ALL: [EdgePlacement; 5] = [
        Self::All,
        Self::Top,
        Self::Bottom,
        Self::Corners,
        Self::Sides,
    ];
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FallbackSceneId {
    LightBeams,
    StageSpotlights,
    LiquidAurora,
    PrismWaves,
    CosmicNebula,
    VinylHalo,
}

impl FallbackSceneId {
    pub const ALL: [FallbackSceneId; 6] = [
        Self::LightBeams,
        Self::StageSpotlights,
        Self::LiquidAurora,
        Self::PrismWaves,
        Self::CosmicNebula,
        Self::VinylHalo,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::LightBeams => "Light Beams",
            Self::StageSpotlights => "Stage Spotlights",
            Self::LiquidAurora => "Liquid Aurora",
            Self::PrismWaves => "Prism Waves",
            Self::CosmicNebula => "Cosmic Nebula",
            Self::VinylHalo => "Vinyl Halo",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LyricStyle {
    Fisheye,
    Spread,
    Karaoke,
    Typewriter,
    Neon,
    Echo,
    Glitch,
    Cinema,
    Wave,
    Spotlight,
    BlurReveal,
    Flip3d,
    PulseBeat,
    Subtitles,
}

impl LyricStyle {
    pub const ALL: [LyricStyle; 14] = [
        Self::Fisheye,
        Self::Spread,
        Self::Karaoke,
        Self::Typewriter,
        Self::Neon,
        Self::Echo,
        Self::Glitch,
        Self::Cinema,
        Self::Wave,
        Self::Spotlight,
        Self::BlurReveal,
        Self::Flip3d,
        Self::PulseBeat,
        Self::Subtitles,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::Fisheye => "Fisheye",
            Self::Spread => "Spread",
            Self::Karaoke => "Karaoke",
            Self::Typewriter => "Typewriter",
            Self::Neon => "Neon",
            Self::Echo => "Echo",
            Self::Glitch => "Glitch",
            Self::Cinema => "Cinema",
            Self::Wave => "Wave",
            Self::Spotlight => "Spotlight",
            Self::BlurReveal => "Blur Reveal",
            Self::Flip3d => "3D Flip",
            Self::PulseBeat => "Pulse Beat",
            Self::Subtitles => "Subtitles",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FxPreset {
    Flat,
    BassBoost,
    Vocal,
    Club,
    Acoustic,
    LateNight,
    Electronic,
    Nightcore,
    SlowedReverb,
    #[serde(rename = "8d")]
    Audio8D,
    Echo,
}

impl FxPreset {
    pub const ALL: [FxPreset; 11] = [
        Self::Flat,
        Self::BassBoost,
        Self::Vocal,
        Self::Club,
        Self::Acoustic,
        Self::LateNight,
        Self::Electronic,
        Self::Nightcore,
        Self::SlowedReverb,
        Self::Audio8D,
        Self::Echo,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::Flat => "Flat",
            Self::BassBoost => "Bass Boost",
            Self::Vocal => "Vocal",
            Self::Club => "Club",
            Self::Acoustic => "Acoustic",
            Self::LateNight => "Late Night",
            Self::Electronic => "Electronic",
            Self::Nightcore => "Nightcore",
            Self::SlowedReverb => "Slowed + Reverb",
            Self::Audio8D => "8D Audio",
            Self::Echo => "Echo",
        }
    }

    pub fn config(self) -> FxPresetConfig {
        match self {
            Self::Flat => FxPresetConfig { rate: 1.0, reverb: 0.0, delay: 0.0, stereo_8d: false, eq: [0.0; 10] },
            Self::BassBoost => FxPresetConfig { rate: 1.0, reverb: 0.0, delay: 0.0, stereo_8d: false, eq: [7.0, 6.0, 4.0, 2.0, 0.0, 0.0, 1.0, 1.0, 1.0, 0.0] },
            Self::Vocal => FxPresetConfig { rate: 1.0, reverb: 0.0, delay: 0.0, stereo_8d: false, eq: [-2.0, -1.0, 0.0, 2.0, 4.0, 5.0, 4.0, 2.0, 0.0, -1.0] },
            Self::Club => FxPresetConfig { rate: 1.0, reverb: 0.08, delay: 0.0, stereo_8d: false, eq: [6.0, 5.0, 3.0, 1.0, -1.0, 0.0, 2.0, 3.0, 4.0, 3.0] },
            Self::Acoustic => FxPresetConfig { rate: 1.0, reverb: 0.05, delay: 0.0, stereo_8d: false, eq: [2.0, 2.0, 1.0, 1.0, 2.0, 2.0, 3.0, 3.0, 2.0, 1.0] },
            Self::LateNight => FxPresetConfig { rate: 1.0, reverb: 0.04, delay: 0.0, stereo_8d: false, eq: [3.0, 2.0, 1.0, 0.0, -1.0, -1.0, -2.0, -2.0, -3.0, -4.0] },
            Self::Electronic => FxPresetConfig { rate: 1.0, reverb: 0.0, delay: 0.0, stereo_8d: false, eq: [5.0, 4.0, 2.0, 0.0, -2.0, 0.0, 2.0, 4.0, 5.0, 4.0] },
            Self::Nightcore => FxPresetConfig { rate: 1.24, reverb: 0.08, delay: 0.0, stereo_8d: false, eq: [2.0, 1.0, 0.0, 0.0, 1.0, 2.0, 3.0, 4.0, 4.0, 3.0] },
            Self::SlowedReverb => FxPresetConfig { rate: 0.82, reverb: 0.55, delay: 0.14, stereo_8d: false, eq: [3.0, 2.0, 1.0, 0.0, -1.0, -1.0, 0.0, 1.0, 1.0, 0.0] },
            Self::Audio8D => FxPresetConfig { rate: 1.0, reverb: 0.34, delay: 0.08, stereo_8d: true, eq: [1.0, 1.0, 0.0, 0.0, 1.0, 1.0, 2.0, 2.0, 1.0, 1.0] },
            Self::Echo => FxPresetConfig { rate: 1.0, reverb: 0.25, delay: 0.38, stereo_8d: false, eq: [0.0, 0.0, 0.0, 1.0, 1.0, 2.0, 2.0, 1.0, 0.0, 0.0] },
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct FxPresetConfig {
    pub rate: f32,
    pub reverb: f32,
    pub delay: f32,
    pub stereo_8d: bool,
    pub eq: [f32; 10],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RepeatMode {
    Off,
    All,
    One,
}

impl RepeatMode {
    pub fn next(self) -> Self {
        match self {
            Self::Off => Self::All,
            Self::All => Self::One,
            Self::One => Self::Off,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::All => "all",
            Self::One => "one",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AppLanguage {
    En,
    Es,
    Fr,
    De,
    Pt,
    Ja,
    Ko,
    Zh,
    Tr,
}

impl AppLanguage {
    pub const ALL: [AppLanguage; 9] = [
        Self::En,
        Self::Es,
        Self::Fr,
        Self::De,
        Self::Pt,
        Self::Ja,
        Self::Ko,
        Self::Zh,
        Self::Tr,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::En => "English",
            Self::Es => "Español",
            Self::Fr => "Français",
            Self::De => "Deutsch",
            Self::Pt => "Português (BR)",
            Self::Ja => "日本語",
            Self::Ko => "한국어",
            Self::Zh => "简体中文",
            Self::Tr => "Türkçe",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StandbyStyle {
    Clock,
    Minimal,
    AmbientOrb,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricLine {
    pub time_sec: f64,
    pub text: String,
    #[serde(default)]
    pub adlib: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub year: u32,
    pub duration_sec: f64,
    pub cover_url: String,
    pub accent_hex: String,
    pub secondary_hex: String,
    pub source: String,
    #[serde(default)]
    pub audio_url: Option<String>,
    #[serde(default)]
    pub local_path: Option<String>,
    #[serde(default)]
    pub youtube_video_id: Option<String>,
    #[serde(default)]
    pub external_url: Option<String>,
    #[serde(default)]
    pub lyrics: Vec<LyricLine>,
    #[serde(default)]
    pub liked: bool,
}

impl Track {
    pub fn idle() -> Self {
        Self {
            id: "__idle__".to_string(),
            title: "Nothing playing".to_string(),
            artist: "Search music, drop audio files, or connect an account".to_string(),
            album: "Cadence".to_string(),
            year: 2026,
            duration_sec: 0.0,
            cover_url: String::new(),
            accent_hex: "#38bdf8".to_string(),
            secondary_hex: "#f59e0b".to_string(),
            source: "all".to_string(),
            audio_url: None,
            local_path: None,
            youtube_video_id: None,
            external_url: None,
            lyrics: Vec::new(),
            liked: false,
        }
    }

    pub fn is_idle(&self) -> bool {
        self.id.is_empty() || self.id == "__idle__"
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ListeningHistoryEntry {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    #[serde(default)]
    pub duration_sec: Option<f64>,
    #[serde(default)]
    pub youtube_video_id: Option<String>,
    #[serde(default)]
    pub cover_url: String,
    pub played_at_ms: u64,
    pub play_count: u32,
    #[serde(default)]
    pub liked: bool,
    #[serde(default)]
    pub completed_ratio: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserPlaylist {
    pub id: String,
    pub name: String,
    pub source: String,
    pub created_at_ms: u64,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopSticker {
    pub id: String,
    pub label: String,
    pub image_path: String,
    pub x_pct: f32,
    pub y_pct: f32,
    pub size: f32,
    pub rotation: f32,
    pub cutout_circle: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoWallpaperItem {
    pub id: String,
    pub title: String,
    pub artist: String,
    #[serde(default)]
    pub video_url: Option<String>,
    #[serde(default)]
    pub local_path: Option<String>,
    #[serde(default)]
    pub youtube_video_id: Option<String>,
    #[serde(default)]
    pub poster_url: Option<String>,
    pub source: String,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct AudioMetrics {
    pub bass: f32,
    pub mid: f32,
    pub treble: f32,
    pub energy: f32,
    pub peak: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct PlayerSettings {
    pub skin: PlayerSkin,
    pub theme: ThemeId,
    pub language: AppLanguage,
    pub ui_zoom: f32,

    pub accent_color_choice: String,
    pub edge_color_choice: String,
    pub edge_secondary_choice: String,
    pub clock_color_choice: String,
    pub lyrics_color_choice: String,

    pub edge_light_enabled: bool,
    pub edge_sync_to_video: bool,
    pub edge_style: EdgeLightStyle,
    pub edge_placement: EdgePlacement,
    pub edge_thickness: f32,
    pub edge_intensity: f32,
    pub edge_speed: f32,
    pub edge_reactivity: f32,
    pub edge_softness: f32,
    pub edge_particles: u32,
    pub particles_enabled: bool,

    pub video_enabled: bool,
    pub video_auto_match: bool,
    pub video_pause_on_audio_pause: bool,
    pub video_dim: f32,
    pub fallback_scene: FallbackSceneId,
    pub always_use_fallback_scene: bool,

    pub clock_enabled: bool,
    pub clock_24h: bool,
    pub clock_show_date: bool,
    pub clock_show_seconds: bool,
    pub clock_font: ClockFontStyle,
    pub clock_size: f32,
    pub clock_opacity: f32,
    pub clock_glass_pill: bool,
    pub clock_position: ClockPosition,

    pub standby_enabled: bool,
    pub standby_timeout_min: u32,
    pub standby_style: StandbyStyle,

    pub dock_badge_enabled: bool,
    pub stickers_enabled: bool,
    pub lyrics_enabled: bool,
    pub lyrics_style: LyricStyle,
    pub lyrics_show_album: bool,
    pub lyrics_offset_ms: i32,
    pub clear_desk: bool,
    pub optimized_mode: bool,
    pub start_at_15s: bool,
    pub show_ram_hud: bool,

    pub volume: f32,
    pub muted: bool,
    pub repeat_mode: RepeatMode,
    pub shuffle: bool,
    pub smart_shuffle: bool,
    pub eq_bands: [f32; 10],
    pub eq_bypass: bool,
    pub eq_preamp: f32,
    pub fx_preset: FxPreset,
    pub fx_speed: f32,
    pub fx_reverb: f32,
    pub fx_echo: f32,
    pub fx_8d: bool,

    pub minimize_to_tray_on_close: bool,
    pub always_on_top: bool,
    pub global_media_keys: bool,
}

impl Default for PlayerSettings {
    fn default() -> Self {
        Self {
            skin: PlayerSkin::Albums,
            theme: ThemeId::LiquidGlass,
            language: AppLanguage::En,
            ui_zoom: 1.0,

            accent_color_choice: "album-primary".to_string(),
            edge_color_choice: "album-primary".to_string(),
            edge_secondary_choice: "album-secondary".to_string(),
            clock_color_choice: "album-primary".to_string(),
            lyrics_color_choice: "album-primary".to_string(),

            edge_light_enabled: true,
            edge_sync_to_video: true,
            edge_style: EdgeLightStyle::Ambient,
            edge_placement: EdgePlacement::All,
            edge_thickness: 26.0,
            edge_intensity: 1.05,
            edge_speed: 1.35,
            edge_reactivity: 1.4,
            edge_softness: 32.0,
            edge_particles: 44,
            particles_enabled: true,

            video_enabled: false, // Lazy video wallpapers — enabled on-demand to preserve <10 MB RAM
            video_auto_match: true,
            video_pause_on_audio_pause: true,
            video_dim: 0.42,
            fallback_scene: FallbackSceneId::LightBeams,
            always_use_fallback_scene: false,

            clock_enabled: true,
            clock_24h: false,
            clock_show_date: true,
            clock_show_seconds: false,
            clock_font: ClockFontStyle::Glass,
            clock_size: 96.0,
            clock_opacity: 0.92,
            clock_glass_pill: false,
            clock_position: ClockPosition::Auto,

            standby_enabled: true,
            standby_timeout_min: 5,
            standby_style: StandbyStyle::Clock,

            dock_badge_enabled: true,
            stickers_enabled: true,
            lyrics_enabled: false,
            lyrics_style: LyricStyle::Fisheye,
            lyrics_show_album: true,
            lyrics_offset_ms: 0,
            clear_desk: false,
            optimized_mode: false,
            start_at_15s: false,
            show_ram_hud: true,

            volume: 0.78,
            muted: false,
            repeat_mode: RepeatMode::All,
            shuffle: false,
            smart_shuffle: true,
            eq_bands: [0.0; 10],
            eq_bypass: false,
            eq_preamp: 0.0,
            fx_preset: FxPreset::Flat,
            fx_speed: 1.0,
            fx_reverb: 0.0,
            fx_echo: 0.0,
            fx_8d: false,

            minimize_to_tray_on_close: false,
            always_on_top: false,
            global_media_keys: true,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct PersistedState {
    pub settings: PlayerSettings,
    pub queue: Vec<Track>,
    pub active_id: String,
    pub history: Vec<ListeningHistoryEntry>,
    pub playlists: Vec<UserPlaylist>,
    pub stickers: Vec<DesktopSticker>,
    pub saved_videos: Vec<VideoWallpaperItem>,
}

/// Parse `#RRGGBB` into normalized `[r, g, b]` in `0.0..=1.0`.
pub fn parse_hex_rgb(hex: &str) -> [f32; 3] {
    let s = hex.trim().trim_start_matches('#');
    if s.len() >= 6 {
        let r = u8::from_str_radix(&s[0..2], 16).unwrap_or(56);
        let g = u8::from_str_radix(&s[2..4], 16).unwrap_or(189);
        let b = u8::from_str_radix(&s[4..6], 16).unwrap_or(248);
        return [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0];
    }
    [0.220, 0.741, 0.973] // #38bdf8
}

pub fn resolve_color_rgb(choice: &str, track: &Track) -> [f32; 3] {
    match choice {
        "album-primary" => parse_hex_rgb(&track.accent_hex),
        "album-secondary" => parse_hex_rgb(&track.secondary_hex),
        "glass-white" => [0.957, 0.969, 1.0],
        other if other.starts_with('#') => parse_hex_rgb(other),
        _ => parse_hex_rgb(&track.accent_hex),
    }
}

pub fn deterministic_palette(seed: &str) -> (String, String) {
    let mut hash: u32 = 2166136261;
    for b in seed.as_bytes() {
        hash ^= *b as u32;
        hash = hash.wrapping_mul(16777619);
    }
    let palette: [(&str, &str); 8] = [
        ("#38bdf8", "#f59e0b"),
        ("#34d399", "#38bdf8"),
        ("#a78bfa", "#38bdf8"),
        ("#fb7185", "#f59e0b"),
        ("#22d3ee", "#818cf8"),
        ("#fbbf24", "#f97316"),
        ("#60a5fa", "#2dd4bf"),
        ("#f472b6", "#38bdf8"),
    ];
    let (a, b) = palette[(hash as usize) % palette.len()];
    (a.to_string(), b.to_string())
}
