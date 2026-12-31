//! Global media hotkeys (`RegisterHotKey`) + WinRT SystemMediaTransportControls (SMTC).

use windows::core::{factory, HSTRING};
use windows::Foundation::TypedEventHandler;
use windows::Media::{
    MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
    SystemMediaTransportControlsButton, SystemMediaTransportControlsButtonPressedEventArgs,
};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, VK_MEDIA_NEXT_TRACK,
    VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK, VK_MEDIA_STOP,
};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_APP};

pub const WM_SMTC_CMD: u32 = WM_APP + 11;

pub const SMTC_CMD_PLAY: usize = 1;
pub const SMTC_CMD_PAUSE: usize = 2;
pub const SMTC_CMD_NEXT: usize = 3;
pub const SMTC_CMD_PREV: usize = 4;
pub const SMTC_CMD_STOP: usize = 5;

pub const HK_PLAY_PAUSE: i32 = 2001;
pub const HK_NEXT: i32 = 2002;
pub const HK_PREV: i32 = 2003;
pub const HK_STOP: i32 = 2004;

pub struct GlobalHotkeys {
    hwnd: HWND,
    registered: [bool; 4],
}

impl GlobalHotkeys {
    pub fn register(hwnd: HWND) -> Self {
        let mut registered = [false; 4];
        let specs = [
            (HK_PLAY_PAUSE, VK_MEDIA_PLAY_PAUSE.0 as u32),
            (HK_NEXT, VK_MEDIA_NEXT_TRACK.0 as u32),
            (HK_PREV, VK_MEDIA_PREV_TRACK.0 as u32),
            (HK_STOP, VK_MEDIA_STOP.0 as u32),
        ];
        for (i, (id, vk)) in specs.iter().enumerate() {
            registered[i] = unsafe { RegisterHotKey(hwnd, *id, HOT_KEY_MODIFIERS(0), *vk).is_ok() };
        }
        Self { hwnd, registered }
    }
}

impl Drop for GlobalHotkeys {
    fn drop(&mut self) {
        let ids = [HK_PLAY_PAUSE, HK_NEXT, HK_PREV, HK_STOP];
        for (i, id) in ids.iter().enumerate() {
            if self.registered[i] {
                unsafe {
                    let _ = UnregisterHotKey(self.hwnd, *id);
                }
            }
        }
    }
}

pub struct SmtcController {
    controls: Option<SystemMediaTransportControls>,
}

impl SmtcController {
    pub fn attach(hwnd: HWND) -> Self {
        let controls = Self::try_init(hwnd);
        Self { controls }
    }

    fn try_init(hwnd: HWND) -> Option<SystemMediaTransportControls> {
        let interop = factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>().ok()?;
        let controls: SystemMediaTransportControls = unsafe { interop.GetForWindow(hwnd).ok()? };
        let _ = controls.SetIsEnabled(true);
        let _ = controls.SetIsPlayEnabled(true);
        let _ = controls.SetIsPauseEnabled(true);
        let _ = controls.SetIsNextEnabled(true);
        let _ = controls.SetIsPreviousEnabled(true);
        let _ = controls.SetIsStopEnabled(true);
        let _ = controls.SetPlaybackStatus(MediaPlaybackStatus::Closed);

        let raw_hwnd = hwnd.0 as isize;
        let handler = TypedEventHandler::<
            SystemMediaTransportControls,
            SystemMediaTransportControlsButtonPressedEventArgs,
        >::new(move |_, args| {
            if let Some(args) = args {
                if let Ok(btn) = args.Button() {
                    let cmd = match btn {
                        SystemMediaTransportControlsButton::Play => Some(SMTC_CMD_PLAY),
                        SystemMediaTransportControlsButton::Pause => Some(SMTC_CMD_PAUSE),
                        SystemMediaTransportControlsButton::Next => Some(SMTC_CMD_NEXT),
                        SystemMediaTransportControlsButton::Previous => Some(SMTC_CMD_PREV),
                        SystemMediaTransportControlsButton::Stop => Some(SMTC_CMD_STOP),
                        _ => None,
                    };
                    if let Some(cmd) = cmd {
                        unsafe {
                            let _ = PostMessageW(
                                HWND(raw_hwnd as *mut _),
                                WM_SMTC_CMD,
                                WPARAM(cmd),
                                LPARAM(0),
                            );
                        }
                    }
                }
            }
            Ok(())
        });
        let _ = controls.ButtonPressed(&handler);
        Some(controls)
    }

    pub fn update_metadata(&self, title: &str, artist: &str, album: &str, is_playing: bool) {
        let Some(ref controls) = self.controls else {
            return;
        };
        let status = if title.is_empty() {
            MediaPlaybackStatus::Closed
        } else if is_playing {
            MediaPlaybackStatus::Playing
        } else {
            MediaPlaybackStatus::Paused
        };
        let _ = controls.SetPlaybackStatus(status);
        if let Ok(updater) = controls.DisplayUpdater() {
            let _ = updater.SetType(MediaPlaybackType::Music);
            if let Ok(props) = updater.MusicProperties() {
                let _ = props.SetTitle(&HSTRING::from(title));
                let _ = props.SetArtist(&HSTRING::from(artist));
                let _ = props.SetAlbumTitle(&HSTRING::from(album));
            }
            let _ = updater.Update();
        }
    }
}
