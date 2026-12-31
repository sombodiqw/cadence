//! Bounded WIC cover-art & sticker bitmap cache (<= 512x512, max 8 bitmaps) +
//! dominant primary/secondary album color extraction + CPU photo cutout pass.

use std::collections::VecDeque;
use windows::core::PCWSTR;
use windows::Win32::Graphics::Direct2D::Common::{
    D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_PIXEL_FORMAT, D2D_SIZE_U,
};
use windows::Win32::Graphics::Direct2D::{
    ID2D1Bitmap, ID2D1DCRenderTarget, D2D1_BITMAP_PROPERTIES,
};
use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM;
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_WICPixelFormat32bppPBGRA, IWICImagingFactory,
    WICBitmapInterpolationModeFant, WICDecodeMetadataCacheOnDemand,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::UI::Shell::SHCreateMemStream;

pub const MAX_COVER_DIM: u32 = 512;
pub const MAX_CACHED_BITMAPS: usize = 8;

pub struct DecodedImage {
    pub width: u32,
    pub height: u32,
    /// Premultiplied BGRA pixels (`width * height * 4`).
    pub bgra: Vec<u8>,
    pub primary_hex: String,
    pub secondary_hex: String,
}

struct CacheEntry {
    key: String,
    bitmap: ID2D1Bitmap,
    width: u32,
    height: u32,
    primary_hex: String,
    secondary_hex: String,
}

pub struct CoverCache {
    wic: Option<IWICImagingFactory>,
    entries: VecDeque<CacheEntry>,
}

impl CoverCache {
    pub fn new() -> Self {
        Self {
            wic: None,
            entries: VecDeque::with_capacity(MAX_CACHED_BITMAPS),
        }
    }

    fn ensure_wic(&mut self) -> Option<&IWICImagingFactory> {
        if self.wic.is_none() {
            self.wic = unsafe {
                CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).ok()
            };
        }
        self.wic.as_ref()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
    }

    pub fn get(&mut self, key: &str) -> Option<&ID2D1Bitmap> {
        if let Some(pos) = self.entries.iter().position(|e| e.key == key) {
            if pos + 1 != self.entries.len() {
                if let Some(item) = self.entries.remove(pos) {
                    self.entries.push_back(item);
                }
            }
            return self.entries.back().map(|e| &e.bitmap);
        }
        None
    }

    pub fn get_palette(&self, key: &str) -> Option<(&str, &str)> {
        self.entries
            .iter()
            .find(|e| e.key == key)
            .map(|e| (e.primary_hex.as_str(), e.secondary_hex.as_str()))
    }

    pub fn insert_decoded(
        &mut self,
        target: &ID2D1DCRenderTarget,
        key: String,
        decoded: &DecodedImage,
    ) -> Option<(String, String)> {
        if let Some(pos) = self.entries.iter().position(|e| e.key == key) {
            self.entries.remove(pos);
        }
        while self.entries.len() >= MAX_CACHED_BITMAPS {
            self.entries.pop_front();
        }
        let props = D2D1_BITMAP_PROPERTIES {
            pixelFormat: D2D1_PIXEL_FORMAT {
                format: DXGI_FORMAT_B8G8R8A8_UNORM,
                alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
            },
            dpiX: 96.0,
            dpiY: 96.0,
        };
        let size = D2D_SIZE_U {
            width: decoded.width,
            height: decoded.height,
        };
        let stride = decoded.width * 4;
        let bitmap = unsafe {
            target
                .CreateBitmap(size, Some(decoded.bgra.as_ptr() as *const _), stride, &props)
                .ok()?
        };
        let pair = (decoded.primary_hex.clone(), decoded.secondary_hex.clone());
        self.entries.push_back(CacheEntry {
            key,
            bitmap,
            width: decoded.width,
            height: decoded.height,
            primary_hex: pair.0.clone(),
            secondary_hex: pair.1.clone(),
        });
        Some(pair)
    }

    pub fn decode_file(&mut self, path: &str, max_dim: u32, cutout: bool) -> Option<DecodedImage> {
        let wic = self.ensure_wic()?.clone();
        let wide: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
        unsafe {
            let decoder = wic
                .CreateDecoderFromFilename(
                    PCWSTR(wide.as_ptr()),
                    None,
                    windows::Win32::Foundation::GENERIC_READ,
                    WICDecodeMetadataCacheOnDemand,
                )
                .ok()?;
            self.decode_from_decoder(&wic, &decoder, max_dim, cutout)
        }
    }

    pub fn decode_bytes(&mut self, bytes: &[u8], max_dim: u32, cutout: bool) -> Option<DecodedImage> {
        if bytes.is_empty() {
            return None;
        }
        let wic = self.ensure_wic()?.clone();
        unsafe {
            let stream = SHCreateMemStream(Some(bytes))?;
            let decoder = wic
                .CreateDecoderFromStream(&stream, core::ptr::null(), WICDecodeMetadataCacheOnDemand)
                .ok()?;
            self.decode_from_decoder(&wic, &decoder, max_dim, cutout)
        }
    }

    unsafe fn decode_from_decoder(
        &self,
        wic: &IWICImagingFactory,
        decoder: &windows::Win32::Graphics::Imaging::IWICBitmapDecoder,
        max_dim: u32,
        cutout: bool,
    ) -> Option<DecodedImage> {
        let frame = decoder.GetFrame(0).ok()?;
        let (mut w, mut h) = (0u32, 0u32);
        frame.GetSize(&mut w, &mut h).ok()?;
        if w == 0 || h == 0 {
            return None;
        }
        let cap = max_dim.min(MAX_COVER_DIM).max(32);
        let scale = if w > cap || h > cap {
            (cap as f32 / w.max(h) as f32).min(1.0)
        } else {
            1.0
        };
        let tw = ((w as f32 * scale).round() as u32).max(1);
        let th = ((h as f32 * scale).round() as u32).max(1);

        let converter = wic.CreateFormatConverter().ok()?;
        if tw != w || th != h {
            let scaler = wic.CreateBitmapScaler().ok()?;
            scaler
                .Initialize(&frame, tw, th, WICBitmapInterpolationModeFant)
                .ok()?;
            converter
                .Initialize(
                    &scaler,
                    &GUID_WICPixelFormat32bppPBGRA,
                    windows::Win32::Graphics::Imaging::WICBitmapDitherTypeNone,
                    None,
                    0.0,
                    windows::Win32::Graphics::Imaging::WICBitmapPaletteTypeCustom,
                )
                .ok()?;
        } else {
            converter
                .Initialize(
                    &frame,
                    &GUID_WICPixelFormat32bppPBGRA,
                    windows::Win32::Graphics::Imaging::WICBitmapDitherTypeNone,
                    None,
                    0.0,
                    windows::Win32::Graphics::Imaging::WICBitmapPaletteTypeCustom,
                )
                .ok()?;
        }

        let stride = tw * 4;
        let mut bgra = vec![0u8; (stride * th) as usize];
        converter.CopyPixels(core::ptr::null(), stride, &mut bgra).ok()?;

        if cutout {
            apply_photo_cutout(&mut bgra, tw, th);
        }
        let (primary_hex, secondary_hex) = extract_dominant_palette(&bgra, tw, th);
        Some(DecodedImage {
            width: tw,
            height: th,
            bgra,
            primary_hex,
            secondary_hex,
        })
    }

    pub fn cached_count(&self) -> usize {
        self.entries.len()
    }
}

/// Extract vibrant primary + secondary hex colors from BGRA pixels (1:1 spirit of `colorExtract.ts`).
pub fn extract_dominant_palette(bgra: &[u8], w: u32, h: u32) -> (String, String) {
    if bgra.len() < 4 || w == 0 || h == 0 {
        return ("#38bdf8".into(), "#f59e0b".into());
    }
    // 12 hue buckets (30 deg each) weighted by saturation & mid-luminance
    let mut bucket_w = [0.0f32; 12];
    let mut bucket_r = [0.0f32; 12];
    let mut bucket_g = [0.0f32; 12];
    let mut bucket_b = [0.0f32; 12];

    let step = ((w * h) / 1024).max(1) as usize;
    let total_px = (w * h) as usize;
    let mut i = 0usize;
    while i < total_px {
        let off = i * 4;
        if off + 3 >= bgra.len() {
            break;
        }
        let a = bgra[off + 3];
        if a > 64 {
            let b = bgra[off] as f32 / 255.0;
            let g = bgra[off + 1] as f32 / 255.0;
            let r = bgra[off + 2] as f32 / 255.0;
            let max = r.max(g).max(b);
            let min = r.min(g).min(b);
            let delta = max - min;
            let lum = (max + min) * 0.5;
            if delta > 0.08 && lum > 0.12 && lum < 0.88 {
                let hue = if (max - r).abs() < 1e-5 {
                    ((g - b) / delta).rem_euclid(6.0) * 60.0
                } else if (max - g).abs() < 1e-5 {
                    ((b - r) / delta + 2.0) * 60.0
                } else {
                    ((r - g) / delta + 4.0) * 60.0
                };
                let bucket = ((hue / 30.0) as usize).min(11);
                let weight = delta * (1.0 - (lum - 0.5).abs() * 1.4).max(0.1);
                bucket_w[bucket] += weight;
                bucket_r[bucket] += r * weight;
                bucket_g[bucket] += g * weight;
                bucket_b[bucket] += b * weight;
            }
        }
        i += step;
    }

    let mut primary_idx = 0usize;
    for k in 1..12 {
        if bucket_w[k] > bucket_w[primary_idx] {
            primary_idx = k;
        }
    }
    if bucket_w[primary_idx] <= 0.01 {
        return ("#38bdf8".into(), "#f59e0b".into());
    }

    // Secondary: strongest bucket at least 2 hue steps away
    let mut secondary_idx = (primary_idx + 5) % 12;
    let mut best_sec = -1.0f32;
    for k in 0..12 {
        let dist = primary_idx.abs_diff(k).min(12 - primary_idx.abs_diff(k));
        if dist >= 2 && bucket_w[k] > best_sec {
            best_sec = bucket_w[k];
            secondary_idx = k;
        }
    }

    let to_hex = |idx: usize, fallback: &str| -> String {
        let w = bucket_w[idx];
        if w <= 0.01 {
            return fallback.to_string();
        }
        let r = ((bucket_r[idx] / w).clamp(0.15, 0.98) * 255.0) as u8;
        let g = ((bucket_g[idx] / w).clamp(0.15, 0.98) * 255.0) as u8;
        let b = ((bucket_b[idx] / w).clamp(0.15, 0.98) * 255.0) as u8;
        format!("#{:02x}{:02x}{:02x}", r, g, b)
    };

    (
        to_hex(primary_idx, "#38bdf8"),
        to_hex(secondary_idx, "#f59e0b"),
    )
}

/// CPU photo auto-cutout pass for Desktop Stickers:
/// Samples corner background color, floods/feathers matching perimeter pixels, and softly rounds corners.
pub fn apply_photo_cutout(bgra: &mut [u8], w: u32, h: u32) {
    if w < 4 || h < 4 || bgra.len() < (w * h * 4) as usize {
        return;
    }
    let sample = |x: u32, y: u32| -> [i32; 3] {
        let off = ((y * w + x) * 4) as usize;
        [bgra[off] as i32, bgra[off + 1] as i32, bgra[off + 2] as i32]
    };
    let corners = [
        sample(1, 1),
        sample(w - 2, 1),
        sample(1, h - 2),
        sample(w - 2, h - 2),
    ];
    let bg = [
        (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) / 4,
        (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) / 4,
        (corners[0][2] + corners[1][2] + corners[2][2] + corners[3][2]) / 4,
    ];

    let cx = w as f32 * 0.5;
    let cy = h as f32 * 0.5;
    let max_r = cx.min(cy);

    for y in 0..h {
        for x in 0..w {
            let off = ((y * w + x) * 4) as usize;
            let dx = x as f32 - cx;
            let dy = y as f32 - cy;
            let dist = (dx * dx + dy * dy).sqrt();

            let db = (bgra[off] as i32 - bg[0]).abs();
            let dg = (bgra[off + 1] as i32 - bg[1]).abs();
            let dr = (bgra[off + 2] as i32 - bg[2]).abs();
            let color_dist = (db + dg + dr) as f32 / 3.0;

            let radial_alpha = if dist > max_r * 0.96 {
                ((max_r - dist) / (max_r * 0.04)).clamp(0.0, 1.0)
            } else {
                1.0
            };

            let bg_alpha = if dist > max_r * 0.55 && color_dist < 36.0 {
                ((color_dist - 16.0) / 20.0).clamp(0.0, 1.0)
            } else {
                1.0
            };

            let factor = radial_alpha * bg_alpha;
            if factor < 0.999 {
                bgra[off] = (bgra[off] as f32 * factor) as u8;
                bgra[off + 1] = (bgra[off + 1] as f32 * factor) as u8;
                bgra[off + 2] = (bgra[off + 2] as f32 * factor) as u8;
                bgra[off + 3] = (bgra[off + 3] as f32 * factor) as u8;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_dominant_colors_from_synthetic_bgra() {
        let mut bgra = vec![0u8; 32 * 32 * 4];
        for i in 0..(32 * 32) {
            let off = i * 4;
            if i % 3 == 0 {
                // Warm amber (B=11, G=158, R=245)
                bgra[off] = 11;
                bgra[off + 1] = 158;
                bgra[off + 2] = 245;
                bgra[off + 3] = 255;
            } else {
                // Cyan (B=248, G=189, R=56)
                bgra[off] = 248;
                bgra[off + 1] = 189;
                bgra[off + 2] = 56;
                bgra[off + 3] = 255;
            }
        }
        let (p, s) = extract_dominant_palette(&bgra, 32, 32);
        assert!(p.starts_with('#') && p.len() == 7);
        assert!(s.starts_with('#') && s.len() == 7);
        assert_ne!(p, s);
    }

    #[test]
    fn cutout_clears_uniform_border_corners() {
        let mut bgra = vec![255u8; 16 * 16 * 4];
        apply_photo_cutout(&mut bgra, 16, 16);
        // Corner pixel should be transparent
        assert_eq!(bgra[3], 0);
        // Center pixel stays opaque
        let center = ((8 * 16 + 8) * 4) as usize;
        assert!(bgra[center + 3] > 200);
    }
}
