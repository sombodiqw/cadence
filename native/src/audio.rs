//! Streaming Audio Playback Engine (`cpal` WASAPI + `symphonia` + `StereoDsp` + `BeatAnalyzer`).
//! Zero allocations in the audio output callback; bounded SPSC ring buffer (~512 KB max).

use crate::dsp::{BeatAnalyzer, DspParams, StereoDsp, FFT_SIZE};
use crate::model::AudioMetrics;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::fs::File;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::{FormatOptions, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

/// Stereo interleaved ring buffer: 8192 stereo frames = 16384 f32s = 64 KB fixed (~170 ms at 48 kHz).
const RING_FRAMES: usize = 8_192;
const RING_MASK: usize = RING_FRAMES - 1;

struct PcmRing {
    data: Box<[f32]>, // length = RING_FRAMES * 2
    write_pos: AtomicUsize,
    read_pos: AtomicUsize,
}

impl PcmRing {
    fn new() -> Self {
        Self {
            data: vec![0.0f32; RING_FRAMES * 2].into_boxed_slice(),
            write_pos: AtomicUsize::new(0),
            read_pos: AtomicUsize::new(0),
        }
    }

    fn clear(&self) {
        let w = self.write_pos.load(Ordering::Acquire);
        self.read_pos.store(w, Ordering::Release);
    }

    fn available_read(&self) -> usize {
        let w = self.write_pos.load(Ordering::Acquire);
        let r = self.read_pos.load(Ordering::Relaxed);
        w.wrapping_sub(r)
    }

    fn available_write(&self) -> usize {
        RING_FRAMES - 1 - self.available_read()
    }

    fn push_frame(&self, l: f32, r: f32) -> bool {
        if self.available_write() == 0 {
            return false;
        }
        let w = self.write_pos.load(Ordering::Relaxed);
        let slot = (w & RING_MASK) * 2;
        // Safety: single producer (decoder thread) owns write slot before advancing write_pos.
        unsafe {
            let ptr = self.data.as_ptr() as *mut f32;
            *ptr.add(slot) = l;
            *ptr.add(slot + 1) = r;
        }
        self.write_pos.store(w.wrapping_add(1), Ordering::Release);
        true
    }

    #[inline]
    fn peek_frame(&self, offset: usize) -> (f32, f32) {
        let r = self.read_pos.load(Ordering::Relaxed);
        let slot = (r.wrapping_add(offset) & RING_MASK) * 2;
        (self.data[slot], self.data[slot + 1])
    }

    #[inline]
    fn advance_read(&self, count: usize) {
        let r = self.read_pos.load(Ordering::Relaxed);
        self.read_pos.store(r.wrapping_add(count), Ordering::Release);
    }
}

#[derive(Debug, Clone)]
pub enum AudioSource {
    LocalFile(PathBuf),
    MemoryBytes { bytes: Vec<u8>, ext: String },
    DemoSynth,
}

struct SharedAudio {
    ring: PcmRing,
    is_playing: AtomicBool,
    eof_reached: AtomicBool,
    track_ended_flag: AtomicBool,
    /// Current playback position in milliseconds.
    position_ms: AtomicU64,
    /// Total track duration in milliseconds (0 if unknown).
    duration_ms: AtomicU64,
    /// Source sample rate reported by decoder.
    source_sr: AtomicU32,
    /// Requested seek target in milliseconds (`u64::MAX` = none).
    seek_req_ms: AtomicU64,
    /// Monotonic generation counter to cancel previous decoder thread cleanly.
    generation: AtomicU64,
    /// Live DSP parameters (small Copy struct updated from UI).
    dsp_params: Mutex<DspParams>,
    /// Pre-allocated FFT tap buffer filled by audio callback.
    fft_tap: Mutex<[f32; FFT_SIZE]>,
    /// Last error string (if any).
    last_error: Mutex<Option<String>>,
}

pub struct AudioEngine {
    shared: Arc<SharedAudio>,
    _stream: Option<cpal::Stream>,
    output_sr: u32,
    analyzer: BeatAnalyzer,
}

impl AudioEngine {
    pub fn new() -> Self {
        let shared = Arc::new(SharedAudio {
            ring: PcmRing::new(),
            is_playing: AtomicBool::new(false),
            eof_reached: AtomicBool::new(false),
            track_ended_flag: AtomicBool::new(false),
            position_ms: AtomicU64::new(0),
            duration_ms: AtomicU64::new(0),
            source_sr: AtomicU32::new(48_000),
            seek_req_ms: AtomicU64::new(u64::MAX),
            generation: AtomicU64::new(0),
            dsp_params: Mutex::new(DspParams::default()),
            fft_tap: Mutex::new([0.0f32; FFT_SIZE]),
            last_error: Mutex::new(None),
        });

        Self {
            shared,
            _stream: None,
            output_sr: 48_000,
            analyzer: BeatAnalyzer::new(),
        }
    }

    fn ensure_stream(&mut self) {
        if self._stream.is_none() {
            let (stream, sr) = Self::open_output_stream(Arc::clone(&self.shared));
            self._stream = stream;
            self.output_sr = sr;
            unsafe {
                let _ = windows::Win32::System::ProcessStatus::K32EmptyWorkingSet(
                    windows::Win32::System::Threading::GetCurrentProcess(),
                );
            }
        }
    }

    fn open_output_stream(shared: Arc<SharedAudio>) -> (Option<cpal::Stream>, u32) {
        let host = cpal::default_host();
        let Some(device) = host.default_output_device() else {
            return (None, 48_000);
        };
        let Ok(config) = device.default_output_config() else {
            return (None, 48_000);
        };
        let out_sr = config.sample_rate().0;
        let channels = config.channels() as usize;
        let mut dsp = StereoDsp::new(out_sr);
        let mut frac_pos: f64 = 0.0;
        let mut local_fft = [0.0f32; FFT_SIZE];
        let mut fft_write = 0usize;
        let mut pos_accum_frames: f64 = 0.0;

        let shared_cb = Arc::clone(&shared);
        let err_cb = |err| {
            let _ = err;
        };

        let stream_cfg: cpal::StreamConfig = config.into();
        let stream = device
            .build_output_stream(
                &stream_cfg,
                move |data: &mut [f32], _: &cpal::OutputCallbackInfo| {
                    let playing = shared_cb.is_playing.load(Ordering::Relaxed);
                    let params = shared_cb
                        .dsp_params
                        .try_lock()
                        .map(|g| *g)
                        .unwrap_or_default();
                    dsp.update_eq(&params.eq_bands);

                    let src_sr = shared_cb.source_sr.load(Ordering::Relaxed).max(8000) as f64;
                    let step = (src_sr / out_sr as f64) * params.speed.clamp(0.65, 1.45) as f64;

                    let frames = data.len() / channels.max(1);
                    for f in 0..frames {
                        let (mut l, mut r) = (0.0f32, 0.0f32);
                        if playing {
                            let avail = shared_cb.ring.available_read();
                            if avail >= 2 {
                                let (l0, r0) = shared_cb.ring.peek_frame(0);
                                let (l1, r1) = shared_cb.ring.peek_frame(1);
                                let t = frac_pos as f32;
                                l = l0 + (l1 - l0) * t;
                                r = r0 + (r1 - r0) * t;

                                frac_pos += step;
                                let whole = frac_pos as usize;
                                if whole > 0 {
                                    let consume = whole.min(avail.saturating_sub(1));
                                    shared_cb.ring.advance_read(consume);
                                    frac_pos -= whole as f64;
                                    pos_accum_frames += consume as f64;
                                }
                            } else if shared_cb.eof_reached.load(Ordering::Acquire) {
                                shared_cb.is_playing.store(false, Ordering::Release);
                                shared_cb.track_ended_flag.store(true, Ordering::Release);
                            }
                        }

                        let (ol, or) = dsp.process_frame(l, r, &params);
                        let base = f * channels;
                        if channels >= 2 {
                            data[base] = ol;
                            data[base + 1] = or;
                            for c in 2..channels {
                                data[base + c] = 0.0;
                            }
                        } else if channels == 1 {
                            data[base] = (ol + or) * 0.5;
                        }

                        local_fft[fft_write] = (ol + or) * 0.5;
                        fft_write = (fft_write + 1) & (FFT_SIZE - 1);
                    }

                    if pos_accum_frames >= src_sr * 0.02 {
                        let delta_ms = (pos_accum_frames * 1000.0 / src_sr) as u64;
                        if delta_ms > 0 {
                            shared_cb.position_ms.fetch_add(delta_ms, Ordering::Relaxed);
                            pos_accum_frames -= (delta_ms as f64 * src_sr) / 1000.0;
                        }
                    }

                    if let Ok(mut tap) = shared_cb.fft_tap.try_lock() {
                        // Copy ring-ordered latest FFT_SIZE samples
                        let first = FFT_SIZE - fft_write;
                        tap[..first].copy_from_slice(&local_fft[fft_write..]);
                        tap[first..].copy_from_slice(&local_fft[..fft_write]);
                    }
                },
                err_cb,
                None,
            )
            .ok();

        if let Some(ref s) = stream {
            let _ = s.play();
        }
        (stream, out_sr)
    }

    pub fn load_source(&mut self, source: AudioSource, start_sec: f64, auto_play: bool) {
        self.ensure_stream();
        let gen = self.shared.generation.fetch_add(1, Ordering::AcqRel) + 1;
        self.shared.is_playing.store(false, Ordering::Release);
        self.shared.eof_reached.store(false, Ordering::Release);
        self.shared.track_ended_flag.store(false, Ordering::Release);
        self.shared.ring.clear();
        self.shared.position_ms.store((start_sec.max(0.0) * 1000.0) as u64, Ordering::Release);
        self.shared.duration_ms.store(0, Ordering::Release);
        self.shared.seek_req_ms.store(u64::MAX, Ordering::Release);
        if let Ok(mut e) = self.shared.last_error.lock() {
            *e = None;
        }

        let shared = Arc::clone(&self.shared);
        let start_ms = (start_sec.max(0.0) * 1000.0) as u64;
        if auto_play {
            shared.is_playing.store(true, Ordering::Release);
        }

        thread::Builder::new()
            .name("cadence-decode".into())
            .stack_size(192 * 1024)
            .spawn(move || {
                match source {
                    AudioSource::LocalFile(path) => {
                        decode_file_loop(&shared, gen, path, start_ms);
                    }
                    AudioSource::MemoryBytes { bytes, ext } => {
                        decode_bytes_loop(&shared, gen, bytes, &ext, start_ms);
                    }
                    AudioSource::DemoSynth => {
                        demo_synth_loop(&shared, gen, start_ms);
                    }
                }
            })
            .ok();
    }

    pub fn play(&mut self) {
        self.ensure_stream();
        self.shared.is_playing.store(true, Ordering::Release);
    }

    pub fn pause(&self) {
        self.shared.is_playing.store(false, Ordering::Release);
    }

    pub fn stop(&self) {
        self.shared.generation.fetch_add(1, Ordering::AcqRel);
        self.shared.is_playing.store(false, Ordering::Release);
        self.shared.ring.clear();
        self.shared.position_ms.store(0, Ordering::Release);
    }

    pub fn seek(&self, sec: f64) {
        let ms = (sec.max(0.0) * 1000.0) as u64;
        self.shared.seek_req_ms.store(ms, Ordering::Release);
        self.shared.position_ms.store(ms, Ordering::Release);
        self.shared.ring.clear();
    }

    pub fn is_playing(&self) -> bool {
        self.shared.is_playing.load(Ordering::Acquire)
    }

    pub fn position_sec(&self) -> f64 {
        self.shared.position_ms.load(Ordering::Relaxed) as f64 / 1000.0
    }

    pub fn duration_sec(&self) -> f64 {
        self.shared.duration_ms.load(Ordering::Relaxed) as f64 / 1000.0
    }

    pub fn take_ended(&self) -> bool {
        self.shared.track_ended_flag.swap(false, Ordering::AcqRel)
    }

    pub fn set_dsp_params(&self, params: DspParams) {
        if let Ok(mut g) = self.shared.dsp_params.lock() {
            *g = params;
        }
    }

    pub fn sample_metrics(&mut self) -> (AudioMetrics, &[f32; 64]) {
        let playing = self.is_playing();
        let tap = self
            .shared
            .fft_tap
            .lock()
            .map(|g| *g)
            .unwrap_or([0.0f32; FFT_SIZE]);
        let metrics = self.analyzer.analyze(&tap, playing);
        (metrics, &self.analyzer.bins)
    }

    pub fn last_error(&self) -> Option<String> {
        self.shared.last_error.lock().ok().and_then(|g| g.clone())
    }

    pub fn output_sample_rate(&self) -> u32 {
        self.output_sr
    }
}

fn decode_file_loop(shared: &SharedAudio, gen: u64, path: PathBuf, start_ms: u64) {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_string();
    let Ok(file) = File::open(&path) else {
        if let Ok(mut e) = shared.last_error.lock() {
            *e = Some(format!("Cannot open audio file: {}", path.display()));
        }
        shared.eof_reached.store(true, Ordering::Release);
        return;
    };
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    decode_mss_loop(shared, gen, mss, &ext, start_ms);
}

fn decode_bytes_loop(shared: &SharedAudio, gen: u64, bytes: Vec<u8>, ext: &str, start_ms: u64) {
    let cursor = Cursor::new(bytes);
    let mss = MediaSourceStream::new(Box::new(cursor), Default::default());
    decode_mss_loop(shared, gen, mss, ext, start_ms);
}

fn decode_mss_loop(
    shared: &SharedAudio,
    gen: u64,
    mss: MediaSourceStream,
    ext: &str,
    start_ms: u64,
) {
    let mut hint = Hint::new();
    if !ext.is_empty() {
        hint.with_extension(ext);
    }

    let probed = match symphonia::default::get_probe().format(
        &hint,
        mss,
        &FormatOptions::default(),
        &MetadataOptions::default(),
    ) {
        Ok(p) => p,
        Err(err) => {
            if let Ok(mut e) = shared.last_error.lock() {
                *e = Some(format!("Unsupported audio format: {err}"));
            }
            shared.eof_reached.store(true, Ordering::Release);
            return;
        }
    };

    let mut format = probed.format;
    let Some(track) = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
    else {
        shared.eof_reached.store(true, Ordering::Release);
        return;
    };

    let track_id = track.id;
    let sr = track.codec_params.sample_rate.unwrap_or(44_100);
    shared.source_sr.store(sr, Ordering::Release);

    if let (Some(n_frames), Some(rate)) = (track.codec_params.n_frames, track.codec_params.sample_rate) {
        let dur_ms = (n_frames as f64 / rate as f64 * 1000.0) as u64;
        shared.duration_ms.store(dur_ms, Ordering::Release);
    }

    let Ok(mut decoder) =
        symphonia::default::get_codecs().make(&track.codec_params, &DecoderOptions::default())
    else {
        shared.eof_reached.store(true, Ordering::Release);
        return;
    };

    if start_ms > 0 {
        let secs = start_ms / 1000;
        let frac = (start_ms % 1000) as f64 / 1000.0;
        let _ = format.seek(
            SeekMode::Coarse,
            SeekTo::Time {
                time: Time::new(secs, frac),
                track_id: Some(track_id),
            },
        );
    }

    let mut sample_buf: Option<SampleBuffer<f32>> = None;

    while shared.generation.load(Ordering::Acquire) == gen {
        let seek_ms = shared.seek_req_ms.swap(u64::MAX, Ordering::AcqRel);
        if seek_ms != u64::MAX {
            let secs = seek_ms / 1000;
            let frac = (seek_ms % 1000) as f64 / 1000.0;
            let _ = format.seek(
                SeekMode::Coarse,
                SeekTo::Time {
                    time: Time::new(secs, frac),
                    track_id: Some(track_id),
                },
            );
            decoder.reset();
            shared.ring.clear();
        }

        if shared.ring.available_write() < 4096 {
            thread::sleep(std::time::Duration::from_millis(8));
            continue;
        }

        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymphoniaError::IoError(ref e))
                if e.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                shared.eof_reached.store(true, Ordering::Release);
                return;
            }
            Err(_) => {
                shared.eof_reached.store(true, Ordering::Release);
                return;
            }
        };

        if packet.track_id() != track_id {
            continue;
        }

        match decoder.decode(&packet) {
            Ok(decoded) => {
                let spec = *decoded.spec();
                let ch = spec.channels.count().max(1);
                let frames = decoded.frames();
                let buf = sample_buf.get_or_insert_with(|| {
                    SampleBuffer::<f32>::new(decoded.capacity() as u64, spec)
                });
                buf.copy_interleaved_ref(decoded);
                let samples = buf.samples();
                for f in 0..frames {
                    if shared.generation.load(Ordering::Acquire) != gen {
                        return;
                    }
                    let l = samples[f * ch];
                    let r = if ch >= 2 { samples[f * ch + 1] } else { l };
                    while !shared.ring.push_frame(l, r) {
                        if shared.generation.load(Ordering::Acquire) != gen {
                            return;
                        }
                        thread::sleep(std::time::Duration::from_millis(4));
                    }
                }
            }
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(_) => {
                shared.eof_reached.store(true, Ordering::Release);
                return;
            }
        }
    }
}

/// Built-in ambient studio synth (used for instant audio testing & beat-reactive demo with zero external files).
fn demo_synth_loop(shared: &SharedAudio, gen: u64, start_ms: u64) {
    let sr = 44_100u32;
    shared.source_sr.store(sr, Ordering::Release);
    shared.duration_ms.store(180_000, Ordering::Release);
    let mut frame_idx = (start_ms as u64 * sr as u64) / 1000;
    let total_frames = 180u64 * sr as u64;
    let chords: [[f32; 3]; 4] = [
        [220.0, 261.63, 329.63], // Am
        [174.61, 220.0, 261.63], // F
        [130.81, 196.0, 261.63], // C
        [196.0, 246.94, 293.66], // G
    ];

    while shared.generation.load(Ordering::Acquire) == gen && frame_idx < total_frames {
        let seek_ms = shared.seek_req_ms.swap(u64::MAX, Ordering::AcqRel);
        if seek_ms != u64::MAX {
            frame_idx = (seek_ms * sr as u64) / 1000;
            shared.ring.clear();
        }
        if shared.ring.available_write() < 2048 {
            thread::sleep(std::time::Duration::from_millis(8));
            continue;
        }
        for _ in 0..1024 {
            if frame_idx >= total_frames {
                break;
            }
            let t = frame_idx as f32 / sr as f32;
            let beat = (t * 2.0) % 1.0; // 120 BPM
            let bar = ((t * 0.5) as usize) % 4;
            // Punchy kick
            let kick_env = (-beat * 14.0).exp();
            let kick_freq = 48.0 + 95.0 * (-beat * 26.0).exp();
            let kick = (t * kick_freq * core::f32::consts::TAU).sin() * kick_env * 0.42;
            // Warm stereo pad chord
            let c = chords[bar];
            let pad_l = ((t * c[0] * core::f32::consts::TAU).sin()
                + 0.7 * (t * c[1] * core::f32::consts::TAU).sin()
                + 0.5 * (t * (c[2] * 1.003) * core::f32::consts::TAU).sin())
                * 0.10;
            let pad_r = ((t * (c[0] * 0.997) * core::f32::consts::TAU).sin()
                + 0.7 * (t * c[1] * core::f32::consts::TAU).sin()
                + 0.5 * (t * c[2] * core::f32::consts::TAU).sin())
                * 0.10;
            // Arpeggio shimmer
            let arp_note = c[((t * 4.0) as usize) % 3] * 2.0;
            let arp_env = (-((t * 4.0) % 1.0) * 6.0).exp();
            let arp = (t * arp_note * core::f32::consts::TAU).sin() * arp_env * 0.12;

            let l = (kick + pad_l + arp * 0.85).clamp(-0.95, 0.95);
            let r = (kick + pad_r + arp * 1.15).clamp(-0.95, 0.95);
            while !shared.ring.push_frame(l, r) {
                if shared.generation.load(Ordering::Acquire) != gen {
                    return;
                }
                thread::sleep(std::time::Duration::from_millis(4));
            }
            frame_idx += 1;
        }
    }
    shared.eof_reached.store(true, Ordering::Release);
}
