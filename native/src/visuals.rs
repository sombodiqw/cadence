//! Pre-allocated Zero-Allocation Beat-Reactive Visuals Engine:
//! - All 22 Edge Light styles + EdgePlacement + smooth pause decay
//! - All 6 Volumetric Fallback Scenes (Light Beams, Stage Spotlights, Liquid Aurora,
//!   Prism Waves, Cosmic Nebula, Vinyl Halo)
//! - Parallax Bokeh Particles

use crate::model::{AudioMetrics, EdgeLightStyle, EdgePlacement, FallbackSceneId, PlayerSettings};
use windows::Win32::Graphics::Direct2D::Common::{D2D1_COLOR_F, D2D_POINT_2F, D2D_RECT_F};
use windows::Win32::Graphics::Direct2D::{
    ID2D1DCRenderTarget, ID2D1SolidColorBrush, D2D1_ELLIPSE, D2D1_ROUNDED_RECT,
};

const MAX_PARTICLES: usize = 64;

#[derive(Clone, Copy)]
struct Particle {
    x: f32, // normalized 0..1
    y: f32, // normalized 0..1
    vx: f32,
    vy: f32,
    size: f32,
    phase: f32,
    hue_mix: f32,
}

pub struct VisualEngine {
    time: f32,
    activity: f32, // 0..1 smooth decay on pause
    beat_flash: f32,
    particles: [Particle; MAX_PARTICLES],
}

impl VisualEngine {
    pub fn new() -> Self {
        let mut seed: u32 = 0x5A17_C0DE;
        let mut rand01 = || -> f32 {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            (seed as f32) / (u32::MAX as f32)
        };
        let particles = core::array::from_fn(|_| Particle {
            x: rand01(),
            y: rand01(),
            vx: (rand01() - 0.5) * 0.06,
            vy: (rand01() - 0.5) * 0.06,
            size: 2.0 + rand01() * 5.0,
            phase: rand01() * core::f32::consts::TAU,
            hue_mix: rand01(),
        });
        Self {
            time: 0.0,
            activity: 0.0,
            beat_flash: 0.0,
            particles,
        }
    }

    pub fn step(&mut self, dt: f32, is_playing: bool, metrics: AudioMetrics, speed: f32) {
        let target = if is_playing { 1.0 } else { 0.0 };
        // Smooth ease to rest on pause
        let rate = if is_playing { 6.0 } else { 2.4 };
        self.activity += (target - self.activity) * (dt * rate).min(1.0);
        if self.activity < 0.002 && !is_playing {
            self.activity = 0.0;
        }
        let motion = 0.15 + 0.85 * self.activity;
        self.time += dt * speed.clamp(0.3, 3.0) * (motion + metrics.energy * 0.9);
        if metrics.peak && is_playing {
            self.beat_flash = 1.0;
        } else {
            self.beat_flash *= (1.0 - dt * 5.5).max(0.0);
        }

        let boost = 1.0 + metrics.bass * 1.8 * self.activity;
        for p in &mut self.particles {
            p.x = (p.x + p.vx * dt * boost).rem_euclid(1.0);
            p.y = (p.y + p.vy * dt * boost).rem_euclid(1.0);
            p.phase = (p.phase + dt * 1.8 * boost) % core::f32::consts::TAU;
        }
    }

    pub fn is_resting(&self) -> bool {
        self.activity < 0.005 && self.beat_flash < 0.01
    }

    /// Draw active volumetric fallback scene (zero allocations).
    pub unsafe fn draw_backdrop_scene(
        &self,
        target: &ID2D1DCRenderTarget,
        brush: &ID2D1SolidColorBrush,
        w: f32,
        h: f32,
        scene: FallbackSceneId,
        primary: [f32; 3],
        secondary: [f32; 3],
        metrics: AudioMetrics,
        dim: f32,
    ) {
        let e = metrics.energy * self.activity;
        let bass = metrics.bass * self.activity;
        let alpha_scale = (1.0 - dim.clamp(0.1, 0.85)) * (0.45 + 0.55 * self.activity.max(0.25));

        match scene {
            FallbackSceneId::LightBeams => {
                for i in 0..5 {
                    let fi = i as f32;
                    let sweep = (self.time * (0.28 + fi * 0.07) + fi * 1.3).sin();
                    let x0 = w * (0.15 + 0.18 * fi + sweep * 0.08);
                    let x1 = x0 + sweep * w * 0.24;
                    let c = if i % 2 == 0 { primary } else { secondary };
                    brush.SetColor(&rgba(c, (0.08 + bass * 0.12) * alpha_scale));
                    target.DrawLine(
                        D2D_POINT_2F { x: x0, y: -20.0 },
                        D2D_POINT_2F { x: x1, y: h + 20.0 },
                        brush,
                        64.0 + bass * 42.0,
                        None,
                    );
                }
            }
            FallbackSceneId::StageSpotlights => {
                for i in 0..4 {
                    let fi = i as f32;
                    let anchor_x = if i < 2 { w * (0.15 + fi * 0.2) } else { w * (0.65 + (fi - 2.0) * 0.2) };
                    let target_x = w * (0.5 + (self.time * (0.4 + fi * 0.12) + fi).sin() * 0.36);
                    let c = if i % 2 == 0 { primary } else { secondary };
                    brush.SetColor(&rgba(c, (0.10 + e * 0.14) * alpha_scale));
                    target.DrawLine(
                        D2D_POINT_2F { x: anchor_x, y: 0.0 },
                        D2D_POINT_2F { x: target_x, y: h },
                        brush,
                        46.0 + bass * 38.0,
                        None,
                    );
                }
            }
            FallbackSceneId::LiquidAurora => {
                for band in 0..4 {
                    let fb = band as f32;
                    let c = mix_rgb(primary, secondary, fb / 3.0);
                    brush.SetColor(&rgba(c, (0.12 + e * 0.14) * alpha_scale));
                    let mut prev = D2D_POINT_2F { x: 0.0, y: h * (0.25 + fb * 0.14) };
                    for seg in 1..=12 {
                        let t = seg as f32 / 12.0;
                        let y = h * (0.25 + fb * 0.14)
                            + (t * 4.5 + self.time * (0.5 + fb * 0.1) + fb).sin()
                                * (26.0 + bass * 44.0);
                        let cur = D2D_POINT_2F { x: t * w, y };
                        target.DrawLine(prev, cur, brush, 28.0 + e * 18.0, None);
                        prev = cur;
                    }
                }
            }
            FallbackSceneId::PrismWaves => {
                for i in 0..7 {
                    let fi = i as f32;
                    let c = hue_rgb((self.time * 0.08 + fi * 0.14) % 1.0);
                    brush.SetColor(&rgba(c, (0.09 + e * 0.12) * alpha_scale));
                    let y = h * (0.18 + fi * 0.11) + (self.time * 0.9 + fi).sin() * (14.0 + bass * 24.0);
                    target.DrawLine(
                        D2D_POINT_2F { x: 0.0, y },
                        D2D_POINT_2F { x: w, y: y + (self.time + fi).cos() * 22.0 },
                        brush,
                        18.0 + bass * 12.0,
                        None,
                    );
                }
            }
            FallbackSceneId::CosmicNebula => {
                for i in 0..6 {
                    let fi = i as f32;
                    let cx = w * (0.2 + 0.6 * ((fi * 0.37 + self.time * 0.04).sin() * 0.5 + 0.5));
                    let cy = h * (0.2 + 0.6 * ((fi * 0.53 + self.time * 0.03).cos() * 0.5 + 0.5));
                    let rad = 90.0 + fi * 28.0 + bass * 60.0;
                    let c = mix_rgb(primary, secondary, (fi % 3.0) * 0.5);
                    brush.SetColor(&rgba(c, (0.08 + e * 0.10) * alpha_scale));
                    target.FillEllipse(
                        &D2D1_ELLIPSE {
                            point: D2D_POINT_2F { x: cx, y: cy },
                            radiusX: rad * 1.3,
                            radiusY: rad * 0.85,
                        },
                        brush,
                    );
                }
            }
            FallbackSceneId::VinylHalo => {
                let cx = w * 0.5;
                let cy = h * 0.5;
                for ring in 0..6 {
                    let fr = ring as f32;
                    let r = 80.0 + fr * 58.0 + bass * (24.0 + fr * 8.0);
                    let c = if ring % 2 == 0 { primary } else { secondary };
                    brush.SetColor(&rgba(c, (0.14 - fr * 0.018 + e * 0.12).max(0.02) * alpha_scale));
                    target.DrawEllipse(
                        &D2D1_ELLIPSE {
                            point: D2D_POINT_2F { x: cx, y: cy },
                            radiusX: r,
                            radiusY: r,
                        },
                        brush,
                        3.5 + bass * 4.0,
                        None,
                    );
                }
            }
        }
    }

    /// Draw any of the 22 beat-reactive perimeter edge lights + particles (zero allocations).
    pub unsafe fn draw_edge_lights(
        &self,
        target: &ID2D1DCRenderTarget,
        brush: &ID2D1SolidColorBrush,
        w: f32,
        h: f32,
        settings: &PlayerSettings,
        primary: [f32; 3],
        secondary: [f32; 3],
        metrics: AudioMetrics,
    ) {
        if !settings.edge_light_enabled {
            return;
        }
        let react = settings.edge_reactivity.clamp(0.2, 3.0);
        let intensity = settings.edge_intensity.clamp(0.2, 2.5);
        let base_thick = settings.edge_thickness.clamp(6.0, 72.0);
        let bass = (metrics.bass * react * self.activity).min(1.6);
        let energy = (metrics.energy * react * self.activity).min(1.6);
        let rest_glow = 0.18 + 0.82 * self.activity;

        // Multi-layer soft perimeter glow (outer soft halo + inner luminous core)
        let layers = if settings.optimized_mode { 2 } else { 3 };
        for layer in 0..layers {
            let fl = layer as f32;
            let spread = base_thick * (1.0 + fl * 0.65) + bass * 14.0 * (fl + 1.0);
            let layer_alpha =
                ((0.30 / (fl + 1.0)) * intensity * rest_glow * (0.55 + energy * 0.7)).min(0.85);
            let col = match settings.edge_style {
                EdgeLightStyle::Prism => hue_rgb((self.time * 0.18 + fl * 0.22) % 1.0),
                EdgeLightStyle::Fire | EdgeLightStyle::Lava => {
                    mix_rgb([1.0, 0.24, 0.06], [1.0, 0.72, 0.10], (self.time * 0.9 + fl).sin() * 0.5 + 0.5)
                }
                EdgeLightStyle::Ocean => mix_rgb([0.04, 0.52, 0.95], [0.12, 0.86, 0.82], fl * 0.4),
                EdgeLightStyle::Matrix => [0.12, 0.92, 0.36],
                EdgeLightStyle::Hearts | EdgeLightStyle::Petals => {
                    mix_rgb([0.98, 0.36, 0.58], secondary, fl * 0.3)
                }
                EdgeLightStyle::Snow => [0.82, 0.92, 1.0],
                EdgeLightStyle::Aurora => {
                    mix_rgb([0.16, 0.92, 0.68], [0.48, 0.36, 0.98], (self.time * 0.4 + fl).sin() * 0.5 + 0.5)
                }
                EdgeLightStyle::BeatFlash => {
                    let flash = 0.25 + self.beat_flash * 0.75;
                    mix_rgb(primary, [1.0, 1.0, 1.0], flash * 0.45)
                }
                EdgeLightStyle::Breathing => {
                    let breath = (self.time * 0.7).sin() * 0.5 + 0.5;
                    mix_rgb(primary, secondary, breath)
                }
                _ => mix_rgb(primary, secondary, (self.time * 0.35 + fl * 0.4).sin() * 0.5 + 0.5),
            };

            let alpha_mod = match settings.edge_style {
                EdgeLightStyle::Pulse => (0.4 + bass * 0.9).min(1.4),
                EdgeLightStyle::BeatFlash => (0.25 + self.beat_flash * 1.4).min(1.6),
                EdgeLightStyle::Breathing => 0.45 + 0.55 * ((self.time * 0.8).sin() * 0.5 + 0.5),
                EdgeLightStyle::Lightning => {
                    if self.beat_flash > 0.35 { 1.45 } else { 0.3 }
                }
                _ => 1.0,
            };

            brush.SetColor(&rgba(col, (layer_alpha * alpha_mod).min(0.92)));
            draw_placement_edges(target, brush, w, h, settings.edge_placement, spread);
        }

        // Style-specific signature kinetic geometry around the perimeter
        let p_count = (settings.edge_particles as usize).min(MAX_PARTICLES);
        match settings.edge_style {
            EdgeLightStyle::Snakes | EdgeLightStyle::Orbit => {
                let orbs = if settings.edge_style == EdgeLightStyle::Snakes { 8 } else { 6 };
                for i in 0..orbs {
                    let fi = i as f32;
                    let u = (self.time * 0.16 + fi / orbs as f32) % 1.0;
                    let (px, py) = perimeter_point(w, h, u, 8.0);
                    let col = if i % 2 == 0 { primary } else { secondary };
                    brush.SetColor(&rgba(col, (0.75 * rest_glow * intensity).min(0.95)));
                    target.FillEllipse(
                        &D2D1_ELLIPSE {
                            point: D2D_POINT_2F { x: px, y: py },
                            radiusX: 7.0 + bass * 10.0,
                            radiusY: 7.0 + bass * 10.0,
                        },
                        brush,
                    );
                }
            }
            EdgeLightStyle::Laser => {
                for i in 0..4 {
                    let fi = i as f32;
                    let u1 = (self.time * 0.25 + fi * 0.25) % 1.0;
                    let u2 = (u1 + 0.12 + bass * 0.08) % 1.0;
                    let (x1, y1) = perimeter_point(w, h, u1, 4.0);
                    let (x2, y2) = perimeter_point(w, h, u2, 4.0);
                    let col = if i % 2 == 0 { primary } else { [1.0, 1.0, 1.0] };
                    brush.SetColor(&rgba(col, (0.78 * rest_glow).min(0.95)));
                    target.DrawLine(
                        D2D_POINT_2F { x: x1, y: y1 },
                        D2D_POINT_2F { x: x2, y: y2 },
                        brush,
                        3.0 + bass * 3.5,
                        None,
                    );
                }
            }
            EdgeLightStyle::Lightning => {
                if self.beat_flash > 0.2 || self.activity > 0.2 {
                    brush.SetColor(&rgba([0.85, 0.95, 1.0], (0.35 + self.beat_flash * 0.6) * rest_glow));
                    let mut x = 10.0;
                    let mut y = 8.0;
                    for seg in 1..=10 {
                        let nx = (seg as f32 / 10.0) * (w - 20.0) + 10.0;
                        let jitter = ((self.time * 18.0 + seg as f32 * 3.7).sin()) * (6.0 + bass * 18.0);
                        let ny = (10.0 + jitter.abs()).min(36.0);
                        target.DrawLine(D2D_POINT_2F { x, y }, D2D_POINT_2F { x: nx, y: ny }, brush, 2.0, None);
                        x = nx;
                        y = ny;
                    }
                }
            }
            EdgeLightStyle::Rain | EdgeLightStyle::Matrix => {
                let col = if settings.edge_style == EdgeLightStyle::Matrix {
                    [0.18, 0.95, 0.42]
                } else {
                    primary
                };
                brush.SetColor(&rgba(col, (0.55 * rest_glow).min(0.85)));
                for p in &self.particles[..p_count.min(28)] {
                    let px = if p.x < 0.5 { p.x * 90.0 } else { w - (1.0 - p.x) * 90.0 };
                    let py = ((p.y + self.time * 0.35) % 1.0) * h;
                    target.DrawLine(
                        D2D_POINT_2F { x: px, y: py },
                        D2D_POINT_2F { x: px, y: py + 12.0 + bass * 18.0 },
                        brush,
                        1.8,
                        None,
                    );
                }
            }
            EdgeLightStyle::Fireworks | EdgeLightStyle::Sparkles | EdgeLightStyle::Confetti | EdgeLightStyle::Bubbles | EdgeLightStyle::Hearts | EdgeLightStyle::Snow | EdgeLightStyle::Petals => {
                for (idx, p) in self.particles[..p_count.min(36)].iter().enumerate() {
                    let u = (p.x + p.phase * 0.05) % 1.0;
                    let inset = 6.0 + p.y * (base_thick + 22.0);
                    let (px, py) = perimeter_point(w, h, u, inset);
                    let col = match settings.edge_style {
                        EdgeLightStyle::Confetti | EdgeLightStyle::Fireworks => {
                            hue_rgb((p.hue_mix + self.time * 0.05) % 1.0)
                        }
                        EdgeLightStyle::Snow => [0.90, 0.96, 1.0],
                        EdgeLightStyle::Hearts | EdgeLightStyle::Petals => [0.98, 0.42, 0.62],
                        _ => if idx % 2 == 0 { primary } else { secondary },
                    };
                    let pulse = 0.5 + 0.5 * (p.phase + self.time * 2.0).sin();
                    let r = (p.size * (0.6 + bass * 0.8 + pulse * 0.4)).clamp(1.5, 11.0);
                    brush.SetColor(&rgba(col, (0.55 * pulse * rest_glow * intensity).min(0.9)));
                    if settings.edge_style == EdgeLightStyle::Bubbles {
                        target.DrawEllipse(
                            &D2D1_ELLIPSE {
                                point: D2D_POINT_2F { x: px, y: py },
                                radiusX: r,
                                radiusY: r,
                            },
                            brush,
                            1.4,
                            None,
                        );
                    } else {
                        target.FillEllipse(
                            &D2D1_ELLIPSE {
                                point: D2D_POINT_2F { x: px, y: py },
                                radiusX: r,
                                radiusY: r,
                            },
                            brush,
                        );
                    }
                }
            }
            _ => {}
        }

        // Ambient parallax bokeh particles across the stage
        if settings.particles_enabled && !settings.optimized_mode {
            for p in &self.particles[..p_count.min(20)] {
                let col = mix_rgb(primary, secondary, p.hue_mix);
                let tw = 0.4 + 0.6 * p.phase.sin().abs();
                brush.SetColor(&rgba(col, (0.14 * tw * rest_glow * intensity).min(0.35)));
                let rad = p.size * (1.2 + bass * 0.9);
                target.FillEllipse(
                    &D2D1_ELLIPSE {
                        point: D2D_POINT_2F {
                            x: p.x * w,
                            y: p.y * h,
                        },
                        radiusX: rad,
                        radiusY: rad,
                    },
                    brush,
                );
            }
        }
    }
}

unsafe fn draw_placement_edges(
    target: &ID2D1DCRenderTarget,
    brush: &ID2D1SolidColorBrush,
    w: f32,
    h: f32,
    placement: EdgePlacement,
    thickness: f32,
) {
    let t = thickness.max(2.0);
    match placement {
        EdgePlacement::All => {
            let rr = D2D1_ROUNDED_RECT {
                rect: D2D_RECT_F {
                    left: t * 0.35,
                    top: t * 0.35,
                    right: (w - t * 0.35).max(t),
                    bottom: (h - t * 0.35).max(t),
                },
                radiusX: 14.0,
                radiusY: 14.0,
            };
            target.DrawRoundedRectangle(&rr, brush, t * 0.45, None);
        }
        EdgePlacement::Top => {
            target.FillRectangle(&D2D_RECT_F { left: 0.0, top: 0.0, right: w, bottom: t * 0.55 }, brush);
        }
        EdgePlacement::Bottom => {
            target.FillRectangle(&D2D_RECT_F { left: 0.0, top: h - t * 0.55, right: w, bottom: h }, brush);
        }
        EdgePlacement::Sides => {
            target.FillRectangle(&D2D_RECT_F { left: 0.0, top: 0.0, right: t * 0.55, bottom: h }, brush);
            target.FillRectangle(&D2D_RECT_F { left: w - t * 0.55, top: 0.0, right: w, bottom: h }, brush);
        }
        EdgePlacement::Corners => {
            let r = t * 1.6;
            for (cx, cy) in [(0.0, 0.0), (w, 0.0), (0.0, h), (w, h)] {
                target.FillEllipse(
                    &D2D1_ELLIPSE {
                        point: D2D_POINT_2F { x: cx, y: cy },
                        radiusX: r,
                        radiusY: r,
                    },
                    brush,
                );
            }
        }
    }
}

fn perimeter_point(w: f32, h: f32, u: f32, inset: f32) -> (f32, f32) {
    let perim = 2.0 * (w + h);
    let d = u.rem_euclid(1.0) * perim;
    if d < w {
        (d, inset)
    } else if d < w + h {
        (w - inset, d - w)
    } else if d < 2.0 * w + h {
        (w - (d - w - h), h - inset)
    } else {
        (inset, h - (d - 2.0 * w - h))
    }
}

pub fn rgba(rgb: [f32; 3], a: f32) -> D2D1_COLOR_F {
    D2D1_COLOR_F {
        r: rgb[0],
        g: rgb[1],
        b: rgb[2],
        a: a.clamp(0.0, 1.0),
    }
}

pub fn mix_rgb(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    let k = t.clamp(0.0, 1.0);
    [
        a[0] + (b[0] - a[0]) * k,
        a[1] + (b[1] - a[1]) * k,
        a[2] + (b[2] - a[2]) * k,
    ]
}

fn hue_rgb(h: f32) -> [f32; 3] {
    let h6 = h.rem_euclid(1.0) * 6.0;
    let x = 1.0 - (h6 % 2.0 - 1.0).abs();
    match h6 as u32 {
        0 => [1.0, x, 0.15],
        1 => [x, 1.0, 0.15],
        2 => [0.15, 1.0, x],
        3 => [0.15, x, 1.0],
        4 => [x, 0.15, 1.0],
        _ => [1.0, 0.15, x],
    }
}
