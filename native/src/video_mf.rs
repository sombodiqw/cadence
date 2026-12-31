//! Lazy Media Foundation (`IMFMediaEngine`) Live Video Wallpaper Engine.
//! Strictly zero COM/MF overhead when disabled: MF initializes only on activation
//! and calls `Shutdown()` + `MFShutdown()` immediately when toggled off or minimized to tray.

use windows::core::{BSTR, PROPVARIANT};
use windows::Win32::Foundation::HWND;
use windows::Win32::Media::MediaFoundation::{
    CLSID_MFMediaEngineClassFactory, IMFMediaEngine, IMFMediaEngineClassFactory,
    IMFMediaEngineNotify, IMFMediaEngineNotify_Impl, MFCreateAttributes, MFShutdown, MFStartup,
    MF_MEDIA_ENGINE_CALLBACK, MF_MEDIA_ENGINE_PLAYBACK_HWND, MF_VERSION, MFSTARTUP_LITE,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};

#[windows::core::implement(IMFMediaEngineNotify)]
struct DummyNotify;

impl IMFMediaEngineNotify_Impl for DummyNotify_Impl {
    fn EventNotify(&self, _event: u32, _param1: usize, _param2: u32) -> windows::core::Result<()> {
        Ok(())
    }
}

pub struct LazyVideoWallpaper {
    engine: Option<IMFMediaEngine>,
    mf_started: bool,
    active_source: String,
    is_playing: bool,
}

impl LazyVideoWallpaper {
    pub fn new() -> Self {
        Self {
            engine: None,
            mf_started: false,
            active_source: String::new(),
            is_playing: false,
        }
    }

    pub fn is_active(&self) -> bool {
        self.engine.is_some()
    }

    pub fn active_source(&self) -> &str {
        &self.active_source
    }

    /// Lazily initialize `IMFMediaEngine` and begin muted looped playback of `url_or_path`.
    pub fn activate(&mut self, hwnd: HWND, url_or_path: &str) -> bool {
        if url_or_path.trim().is_empty() {
            return false;
        }
        if self.active_source == url_or_path && self.engine.is_some() {
            self.set_playing(true);
            return true;
        }
        self.release();

        unsafe {
            if MFStartup(MF_VERSION, MFSTARTUP_LITE).is_err() {
                return false;
            }
            self.mf_started = true;

            let Ok(factory) = CoCreateInstance::<_, IMFMediaEngineClassFactory>(
                &CLSID_MFMediaEngineClassFactory,
                None,
                CLSCTX_INPROC_SERVER,
            ) else {
                self.release();
                return false;
            };

            let mut attrs = None;
            if MFCreateAttributes(&mut attrs, 3).is_err() {
                self.release();
                return false;
            }
            let Some(attrs) = attrs else {
                self.release();
                return false;
            };

            let notify: IMFMediaEngineNotify = DummyNotify.into();
            let _ = attrs.SetUnknown(&MF_MEDIA_ENGINE_CALLBACK, &notify);
            let _ = attrs.SetUINT64(&MF_MEDIA_ENGINE_PLAYBACK_HWND, hwnd.0 as usize as u64);

            let Ok(engine) = factory.CreateInstance(0, &attrs) else {
                self.release();
                return false;
            };
            let _ = engine.SetMuted(true);
            let _ = engine.SetLoop(true);
            let _ = engine.SetAutoPlay(true);
            let bstr = BSTR::from(url_or_path);
            let _ = engine.SetSource(&bstr);
            let _ = engine.Load();
            let _ = engine.Play();

            let _ = PROPVARIANT::default();
            self.engine = Some(engine);
            self.active_source = url_or_path.to_string();
            self.is_playing = true;
            true
        }
    }

    pub fn set_playing(&mut self, play: bool) {
        if let Some(ref eng) = self.engine {
            unsafe {
                if play {
                    let _ = eng.Play();
                } else {
                    let _ = eng.Pause();
                }
            }
            self.is_playing = play;
        }
    }

    /// Release all Media Foundation COM objects & shut down MF so process RAM returns <10 MB.
    pub fn release(&mut self) {
        if let Some(eng) = self.engine.take() {
            unsafe {
                let _ = eng.Pause();
                let _ = eng.Shutdown();
            }
            drop(eng);
        }
        if self.mf_started {
            unsafe {
                let _ = MFShutdown();
            }
            self.mf_started = false;
        }
        self.active_source.clear();
        self.is_playing = false;
    }
}

impl Drop for LazyVideoWallpaper {
    fn drop(&mut self) {
        self.release();
    }
}
