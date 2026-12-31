//! System tray icon (`Shell_NotifyIconW`) + context menu.

use windows::core::PCWSTR;
use windows::Win32::Foundation::{HWND, POINT};
use windows::Win32::UI::Shell::{
    Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_TIP, NIM_ADD, NIM_DELETE, NOTIFYICONDATAW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, DestroyMenu, GetCursorPos, LoadIconW, SetForegroundWindow,
    TrackPopupMenu, IDI_APPLICATION, MF_SEPARATOR, MF_STRING, TPM_BOTTOMALIGN, TPM_LEFTALIGN,
    TPM_RIGHTBUTTON, WM_APP,
};

pub const WM_TRAY_ICON: u32 = WM_APP + 10;

pub const ID_TRAY_SHOW: usize = 1001;
pub const ID_TRAY_PLAY_PAUSE: usize = 1002;
pub const ID_TRAY_NEXT: usize = 1003;
pub const ID_TRAY_PREV: usize = 1004;
pub const ID_TRAY_RAM_HUD: usize = 1005;
pub const ID_TRAY_QUIT: usize = 1006;

const TRAY_UID: u32 = 0xCA0E;

pub struct TrayIcon {
    hwnd: HWND,
    added: bool,
}

impl TrayIcon {
    pub fn new(hwnd: HWND) -> Self {
        let mut nid = NOTIFYICONDATAW::default();
        nid.cbSize = core::mem::size_of::<NOTIFYICONDATAW>() as u32;
        nid.hWnd = hwnd;
        nid.uID = TRAY_UID;
        nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        nid.uCallbackMessage = WM_TRAY_ICON;
        nid.hIcon = unsafe { LoadIconW(None, IDI_APPLICATION).unwrap_or_default() };
        let tip = "Cadence Native-Lite";
        for (dst, src) in nid.szTip.iter_mut().zip(tip.encode_utf16()) {
            *dst = src;
        }
        let added = unsafe { Shell_NotifyIconW(NIM_ADD, &nid).as_bool() };
        Self { hwnd, added }
    }

    pub fn show_context_menu(&self, is_playing: bool, show_ram_hud: bool) {
        unsafe {
            let Ok(menu) = CreatePopupMenu() else {
                return;
            };
            let play_label = if is_playing {
                wide("Pause\0")
            } else {
                wide("Play\0")
            };
            let hud_label = if show_ram_hud {
                wide("Hide RAM HUD (F9)\0")
            } else {
                wide("Show RAM HUD (F9)\0")
            };

            let _ = AppendMenuW(menu, MF_STRING, ID_TRAY_SHOW, PCWSTR(wide("Show / Hide Cadence\0").as_ptr()));
            let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
            let _ = AppendMenuW(menu, MF_STRING, ID_TRAY_PLAY_PAUSE, PCWSTR(play_label.as_ptr()));
            let _ = AppendMenuW(menu, MF_STRING, ID_TRAY_PREV, PCWSTR(wide("Previous Track\0").as_ptr()));
            let _ = AppendMenuW(menu, MF_STRING, ID_TRAY_NEXT, PCWSTR(wide("Next Track\0").as_ptr()));
            let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
            let _ = AppendMenuW(menu, MF_STRING, ID_TRAY_RAM_HUD, PCWSTR(hud_label.as_ptr()));
            let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
            let _ = AppendMenuW(menu, MF_STRING, ID_TRAY_QUIT, PCWSTR(wide("Quit Cadence\0").as_ptr()));

            let mut pt = POINT::default();
            let _ = GetCursorPos(&mut pt);
            let _ = SetForegroundWindow(self.hwnd);
            let _ = TrackPopupMenu(
                menu,
                TPM_LEFTALIGN | TPM_BOTTOMALIGN | TPM_RIGHTBUTTON,
                pt.x,
                pt.y,
                0,
                self.hwnd,
                None,
            );
            let _ = DestroyMenu(menu);
        }
    }
}

impl Drop for TrayIcon {
    fn drop(&mut self) {
        if self.added {
            let mut nid = NOTIFYICONDATAW::default();
            nid.cbSize = core::mem::size_of::<NOTIFYICONDATAW>() as u32;
            nid.hWnd = self.hwnd;
            nid.uID = TRAY_UID;
            unsafe {
                let _ = Shell_NotifyIconW(NIM_DELETE, &nid);
            }
        }
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().collect()
}
