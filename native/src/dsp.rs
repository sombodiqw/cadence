//! Real-time Zero-Allocation Audio DSP Chain:
//! - Preamp (-12..+12 dB)
//! - 10-band biquad graphic EQ (32 Hz..16 kHz, bypassable)
//! - Stereo Schroeder Reverb (4 combs + 2 allpass, fixed pre-allocated buffers)
//! - Stereo Echo (280 ms delay, 0.36 feedback)
//! - 8D Audio smooth sinusoidal stereo panning
//! - 512-sample realfft spectrum & beat detector (`AudioMetrics`)

use crate::model::{AudioMetrics, EQ_FREQUENCIES};
use biquad::{Biquad, Coefficients, DirectForm2Transposed, ToHertz, Type};
use realfft::{RealFftPlanner, RealToComplex};
use std::sync::Arc;

pub const FFT_SIZE: usize = 512;

fn db_to_linear(db: f32) -> f32 {
    10.0f32.powf(db / 20.0)
}

struct CombFilter {
    buf: Vec<f32>,
    idx: usize,
    feedback: f32,
    damp1: f32,
    damp2: f32,
    store: f32,
}

impl CombFilter {
    fn new(size: usize, feedback: f32, damp: f32) -> Self {
        Self {
            buf: vec![0.0; size.max(16)],
            idx: 0,
            feedback,
            damp1: damp,
            damp2: 1.0 - damp,
            store: 0.0,
        }
    }

    #[inline]
    fn process(&mut self, input: f32) -> f32 {
        let out = self.buf[self.idx];
        self.store = out * self.damp2 + self.store * self.damp1;
        self.buf[self.idx] = input + self.store * self.feedback;
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        out
    }

    fn clear(&mut self) {
        self.buf.fill(0.0);
        self.store = 0.0;
    }
}

struct AllpassFilter {
    buf: Vec<f32>,
    idx: usize,
    feedback: f32,
}

impl AllpassFilter {
    fn new(size: usize) -> Self {
        Self {
            buf: vec![0.0; size.max(8)],
            idx: 0,
            feedback: 0.5,
        }
    }

    #[inline]
    fn process(&mut self, input: f32) -> f32 {
        let bufout = self.buf[self.idx];
        let out = -input + bufout;
        self.buf[self.idx] = input + bufout * self.feedback;
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        out
    }

    fn clear(&mut self) {
        self.buf.fill(0.0);
    }
}

#[derive(Debug, Clone, Copy)]
pub struct DspParams {
    pub volume: f32,
    pub muted: bool,
    pub eq_bands: [f32; 10],
    pub eq_bypass: bool,
    pub eq_preamp_db: f32,
    pub speed: f32,
    pub reverb_mix: f32,
    pub echo_mix: f32,
    pub stereo_8d: bool,
}

impl Default for DspParams {
    fn default() -> Self {
        Self {
            volume: 0.78,
            muted: false,
            eq_bands: [0.0; 10],
            eq_bypass: false,
            eq_preamp_db: 0.0,
            speed: 1.0,
            reverb_mix: 0.0,
            echo_mix: 0.0,
            stereo_8d: false,
        }
    }
}

pub struct StereoDsp {
    sample_rate: f32,
    eq_l: [DirectForm2Transposed<f32>; 10],
    eq_r: [DirectForm2Transposed<f32>; 10],
    last_eq: [f32; 10],

    combs_l: [CombFilter; 4],
    combs_r: [CombFilter; 4],
    allpass_l: [AllpassFilter; 2],
    allpass_r: [AllpassFilter; 2],

    echo_l: Vec<f32>,
    echo_r: Vec<f32>,
    echo_idx: usize,

    pan_phase: f32,
}

impl StereoDsp {
    pub fn new(sample_rate: u32) -> Self {
        let sr = (sample_rate.max(8000)) as f32;
        let eq_l = core::array::from_fn(|i| Self::make_band(i, sr, 0.0));
        let eq_r = core::array::from_fn(|i| Self::make_band(i, sr, 0.0));

        let scale = sr / 44100.0;
        let c_sizes = [1116, 1188, 1277, 1356];
        let ap_sizes = [556, 441];

        let combs_l = core::array::from_fn(|i| {
            CombFilter::new((c_sizes[i] as f32 * scale) as usize, 0.82, 0.25)
        });
        let combs_r = core::array::from_fn(|i| {
            CombFilter::new(((c_sizes[i] + 23) as f32 * scale) as usize, 0.82, 0.25)
        });
        let allpass_l = core::array::from_fn(|i| {
            AllpassFilter::new((ap_sizes[i] as f32 * scale) as usize)
        });
        let allpass_r = core::array::from_fn(|i| {
            AllpassFilter::new(((ap_sizes[i] + 23) as f32 * scale) as usize)
        });

        let echo_samples = ((sr * 0.28) as usize).max(64);
        Self {
            sample_rate: sr,
            eq_l,
            eq_r,
            last_eq: [0.0; 10],
            combs_l,
            combs_r,
            allpass_l,
            allpass_r,
            echo_l: vec![0.0; echo_samples],
            echo_r: vec![0.0; echo_samples],
            echo_idx: 0,
            pan_phase: 0.0,
        }
    }

    fn make_band(idx: usize, sr: f32, gain_db: f32) -> DirectForm2Transposed<f32> {
        let freq = EQ_FREQUENCIES[idx].min(sr * 0.45);
        let ftype = if idx == 0 {
            Type::LowShelf(gain_db)
        } else if idx == 9 {
            Type::HighShelf(gain_db)
        } else {
            Type::PeakingEQ(gain_db)
        };
        let coeffs = Coefficients::<f32>::from_params(ftype, sr.hz(), freq.hz(), 1.1)
            .unwrap_or_else(|_| {
                Coefficients::<f32>::from_params(Type::PeakingEQ(0.0), sr.hz(), 1000.0.hz(), 1.0)
                    .unwrap()
            });
        DirectForm2Transposed::<f32>::new(coeffs)
    }

    pub fn update_eq(&mut self, bands: &[f32; 10]) {
        for i in 0..10 {
            let g = bands[i].clamp(-12.0, 12.0);
            if (g - self.last_eq[i]).abs() > 0.05 {
                let freq = EQ_FREQUENCIES[i].min(self.sample_rate * 0.45);
                let ftype = if i == 0 {
                    Type::LowShelf(g)
                } else if i == 9 {
                    Type::HighShelf(g)
                } else {
                    Type::PeakingEQ(g)
                };
                if let Ok(coeffs) =
                    Coefficients::<f32>::from_params(ftype, self.sample_rate.hz(), freq.hz(), 1.1)
                {
                    self.eq_l[i].update_coefficients(coeffs);
                    self.eq_r[i].update_coefficients(coeffs);
                    self.last_eq[i] = g;
                }
            }
        }
    }

    pub fn reset_tails(&mut self) {
        for c in &mut self.combs_l {
            c.clear();
        }
        for c in &mut self.combs_r {
            c.clear();
        }
        for a in &mut self.allpass_l {
            a.clear();
        }
        for a in &mut self.allpass_r {
            a.clear();
        }
        self.echo_l.fill(0.0);
        self.echo_r.fill(0.0);
    }

    /// Process one stereo frame in-place. Strictly zero allocations.
    #[inline]
    pub fn process_frame(&mut self, mut l: f32, mut r: f32, params: &DspParams) -> (f32, f32) {
        if !params.eq_bypass {
            let preamp = db_to_linear(params.eq_preamp_db.clamp(-12.0, 12.0));
            l *= preamp;
            r *= preamp;
            for i in 0..10 {
                l = self.eq_l[i].run(l);
                r = self.eq_r[i].run(r);
            }
        }

        let reverb_mix = params.reverb_mix.clamp(0.0, 1.0);
        let echo_mix = params.echo_mix.clamp(0.0, 1.0);

        let mut wet_l = 0.0f32;
        let mut wet_r = 0.0f32;
        if reverb_mix > 0.001 {
            let mono_in = (l + r) * 0.018;
            let mut rl = 0.0f32;
            let mut rr = 0.0f32;
            for i in 0..4 {
                rl += self.combs_l[i].process(mono_in);
                rr += self.combs_r[i].process(mono_in);
            }
            for i in 0..2 {
                rl = self.allpass_l[i].process(rl);
                rr = self.allpass_r[i].process(rr);
            }
            wet_l += rl * reverb_mix * 4.5;
            wet_r += rr * reverb_mix * 4.5;
        }

        if echo_mix > 0.001 {
            let dl = self.echo_l[self.echo_idx];
            let dr = self.echo_r[self.echo_idx];
            self.echo_l[self.echo_idx] = (l + dl * 0.36).clamp(-2.0, 2.0);
            self.echo_r[self.echo_idx] = (r + dr * 0.36).clamp(-2.0, 2.0);
            self.echo_idx += 1;
            if self.echo_idx >= self.echo_l.len() {
                self.echo_idx = 0;
            }
            wet_l += dl * echo_mix;
            wet_r += dr * echo_mix;
        }

        let dry = 1.0 - reverb_mix * 0.25;
        let mut out_l = l * dry + wet_l;
        let mut out_r = r * dry + wet_r;

        if params.stereo_8d {
            self.pan_phase += 1.4 / self.sample_rate;
            if self.pan_phase >= core::f32::consts::TAU {
                self.pan_phase -= core::f32::consts::TAU;
            }
            let pan = self.pan_phase.sin() * 0.85; // -0.85..+0.85
            let angle = (pan + 1.0) * core::f32::consts::FRAC_PI_4;
            out_l *= angle.cos() * 1.414;
            out_r *= angle.sin() * 1.414;
        }

        let master = if params.muted {
            0.0
        } else {
            params.volume.clamp(0.0, 1.0)
        };
        (
            (out_l * master).clamp(-1.0, 1.0),
            (out_r * master).clamp(-1.0, 1.0),
        )
    }
}

/// Pre-allocated 512-sample real FFT analyzer for beat-reactive visuals & EQ meters.
pub struct BeatAnalyzer {
    fft: Arc<dyn RealToComplex<f32>>,
    window: [f32; FFT_SIZE],
    input: Vec<f32>,
    spectrum: Vec<realfft::num_complex::Complex<f32>>,
    scratch: Vec<realfft::num_complex::Complex<f32>>,
    pub bins: [f32; 64],
    smooth_bass: f32,
    smooth_mid: f32,
    smooth_treble: f32,
}

impl BeatAnalyzer {
    pub fn new() -> Self {
        let mut planner = RealFftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let input = fft.make_input_vec();
        let spectrum = fft.make_output_vec();
        let scratch = fft.make_scratch_vec();
        let mut window = [0.0f32; FFT_SIZE];
        for (i, w) in window.iter_mut().enumerate() {
            *w = 0.5 * (1.0 - (core::f32::consts::TAU * i as f32 / (FFT_SIZE - 1) as f32).cos());
        }
        Self {
            fft,
            window,
            input,
            spectrum,
            scratch,
            bins: [0.0; 64],
            smooth_bass: 0.0,
            smooth_mid: 0.0,
            smooth_treble: 0.0,
        }
    }

    pub fn analyze(&mut self, mono_samples: &[f32; FFT_SIZE], is_playing: bool) -> AudioMetrics {
        if !is_playing {
            self.smooth_bass *= 0.84;
            self.smooth_mid *= 0.84;
            self.smooth_treble *= 0.84;
            for b in &mut self.bins {
                *b *= 0.82;
            }
            return AudioMetrics {
                bass: self.smooth_bass,
                mid: self.smooth_mid,
                treble: self.smooth_treble,
                energy: (self.smooth_bass + self.smooth_mid + self.smooth_treble) / 3.0,
                peak: false,
            };
        }

        for i in 0..FFT_SIZE {
            self.input[i] = mono_samples[i] * self.window[i];
        }
        let _ = self
            .fft
            .process_with_scratch(&mut self.input, &mut self.spectrum, &mut self.scratch);

        let inv_n = 2.0 / FFT_SIZE as f32;
        let mag = |c: realfft::num_complex::Complex<f32>| -> f32 {
            let m = (c.re * c.re + c.im * c.im).sqrt() * inv_n;
            // Convert magnitude to perceptually scaled 0..1 bar height
            let db = 20.0 * (m + 1e-6).log10();
            ((db + 64.0) / 56.0).clamp(0.0, 1.0)
        };

        let band_level = |start: usize, end: usize| -> f32 {
            let hi = end.min(self.spectrum.len());
            if start >= hi {
                return 0.0;
            }
            let mut sum = 0.0f32;
            let mut peak = 0.0f32;
            for c in &self.spectrum[start..hi] {
                let v = mag(*c);
                sum += v;
                if v > peak {
                    peak = v;
                }
            }
            let mean = sum / (hi - start) as f32;
            peak * 0.55 + mean * 0.45
        };

        for b in 0..64 {
            let lo = 1 + b * 3;
            let hi = (lo + 3).min(self.spectrum.len());
            let v = band_level(lo, hi);
            self.bins[b] = self.bins[b] * 0.42 + v * 0.58;
        }

        let raw_bass = band_level(1, 14);
        let raw_mid = band_level(14, 64);
        let raw_treble = band_level(64, 160);
        let prev_bass = self.smooth_bass;

        let follow = |prev: f32, next: f32| -> f32 {
            if next > prev {
                prev * 0.22 + next * 0.78
            } else {
                prev * 0.78 + next * 0.22
            }
        };

        self.smooth_bass = follow(self.smooth_bass, raw_bass);
        self.smooth_mid = follow(self.smooth_mid, raw_mid);
        self.smooth_treble = follow(self.smooth_treble, raw_treble);

        AudioMetrics {
            bass: self.smooth_bass,
            mid: self.smooth_mid,
            treble: self.smooth_treble,
            energy: self.smooth_bass * 0.55 + self.smooth_mid * 0.30 + self.smooth_treble * 0.15,
            peak: raw_bass > 0.36 && (raw_bass - prev_bass) > 0.06,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dsp_chain_processes_eq_reverb_echo_and_8d_without_nan() {
        let mut dsp = StereoDsp::new(48000);
        let mut params = DspParams::default();
        params.eq_bands = [6.0, 4.0, 2.0, 0.0, 0.0, 1.0, 2.0, 3.0, 2.0, 1.0];
        params.reverb_mix = 0.5;
        params.echo_mix = 0.35;
        params.stereo_8d = true;
        dsp.update_eq(&params.eq_bands);

        let mut energy = 0.0f32;
        for i in 0..4800 {
            let s = (i as f32 * 440.0 * core::f32::consts::TAU / 48000.0).sin() * 0.4;
            let (l, r) = dsp.process_frame(s, s, &params);
            assert!(l.is_finite() && r.is_finite());
            assert!(l.abs() <= 1.0 && r.abs() <= 1.0);
            energy += l * l + r * r;
        }
        assert!(energy > 1.0);
    }

    #[test]
    fn beat_analyzer_detects_bass_sine_energy() {
        let mut analyzer = BeatAnalyzer::new();
        let mut buf = [0.0f32; FFT_SIZE];
        for (i, sample) in buf.iter_mut().enumerate() {
            // 100 Hz bass sine at 48 kHz -> bin ~1-2
            *sample = (i as f32 * 100.0 * core::f32::consts::TAU / 48000.0).sin() * 0.8;
        }
        let m = analyzer.analyze(&buf, true);
        assert!(m.bass > 0.25);
        assert!(m.energy > 0.1);
        let decayed = analyzer.analyze(&buf, false);
        assert!(decayed.bass < m.bass);
    }
}
