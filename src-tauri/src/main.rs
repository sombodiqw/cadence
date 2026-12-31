#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WindowBounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopSettings {
    #[serde(default)]
    launch_at_startup: bool,
    #[serde(default)]
    start_minimized: bool,
    #[serde(default = "default_true")]
    minimize_to_tray_on_close: bool,
    #[serde(default)]
    always_on_top: bool,
    #[serde(default = "default_true")]
    prevent_sleep_while_playing: bool,
    #[serde(default = "default_true")]
    global_media_keys: bool,
    #[serde(default)]
    window_bounds: Option<WindowBounds>,
    #[serde(default)]
    is_maximized: bool,
    #[serde(default)]
    is_fullscreen: bool,
}

fn default_true() -> bool {
    true
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            launch_at_startup: false,
            start_minimized: false,
            minimize_to_tray_on_close: true,
            always_on_top: false,
            prevent_sleep_while_playing: true,
            global_media_keys: true,
            window_bounds: None,
            is_maximized: false,
            is_fullscreen: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PublicDesktopSettings {
    launch_at_startup: bool,
    start_minimized: bool,
    minimize_to_tray_on_close: bool,
    always_on_top: bool,
    prevent_sleep_while_playing: bool,
    global_media_keys: bool,
}

impl From<&DesktopSettings> for PublicDesktopSettings {
    fn from(s: &DesktopSettings) -> Self {
        Self {
            launch_at_startup: s.launch_at_startup,
            start_minimized: s.start_minimized,
            minimize_to_tray_on_close: s.minimize_to_tray_on_close,
            always_on_top: s.always_on_top,
            prevent_sleep_while_playing: s.prevent_sleep_while_playing,
            global_media_keys: s.global_media_keys,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopSettingsPatch {
    launch_at_startup: Option<bool>,
    start_minimized: Option<bool>,
    minimize_to_tray_on_close: Option<bool>,
    always_on_top: Option<bool>,
    prevent_sleep_while_playing: Option<bool>,
    global_media_keys: Option<bool>,
}

struct AppState {
    settings: Mutex<DesktopSettings>,
    state_dir: PathBuf,
    playback_active: AtomicBool,
    global_media_keys_enabled: AtomicBool,
    is_quitting: AtomicBool,
    server_child: Mutex<Option<Child>>,
}

impl AppState {
    fn settings_path(&self) -> PathBuf {
        self.state_dir.join("desktop-settings.json")
    }

    fn save_settings(&self, settings: &DesktopSettings) {
        let _ = fs::create_dir_all(&self.state_dir);
        if let Ok(json) = serde_json::to_string_pretty(settings) {
            let _ = fs::write(self.settings_path(), json);
        }
    }

    fn kill_server(&self) {
        if let Ok(mut guard) = self.server_child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

fn resolve_state_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        if !appdata.trim().is_empty() {
            return PathBuf::from(appdata).join("cadence-player");
        }
    }
    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".cadence-state")
}

fn load_settings(state_dir: &Path) -> DesktopSettings {
    let path = state_dir.join("desktop-settings.json");
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<DesktopSettings>(&raw).ok())
        .unwrap_or_default()
}

fn emit_to_renderer(app: &AppHandle, channel: &str, payload: &impl Serialize) {
    if let Some(win) = app.get_webview_window("main") {
        if let (Ok(ch), Ok(val)) = (serde_json::to_string(channel), serde_json::to_string(payload)) {
            let script = format!("window.__cadenceEmit && window.__cadenceEmit({ch}, {val});");
            let _ = win.eval(&script);
        }
    }
}

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn sync_power_save_blocker(active: bool) {
    use windows_sys::Win32::System::Power::{
        SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
    };
    unsafe {
        if active {
            SetThreadExecutionState(ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED);
        } else {
            SetThreadExecutionState(ES_CONTINUOUS);
        }
    }
}

#[cfg(not(windows))]
fn sync_power_save_blocker(_active: bool) {}

#[cfg(windows)]
fn apply_login_item(open_at_login: bool, start_minimized: bool) {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };
    let subkey = to_wide_null("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    let value_name = to_wide_null("Cadence");
    let mut hkey: HKEY = std::ptr::null_mut();
    unsafe {
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_SET_VALUE, &mut hkey) != 0 {
            return;
        }
        if open_at_login {
            if let Ok(exe) = std::env::current_exe() {
                let cmd = if start_minimized {
                    format!("\"{}\" --minimized", exe.display())
                } else {
                    format!("\"{}\"", exe.display())
                };
                let wide = to_wide_null(&cmd);
                let byte_len = (wide.len() * 2) as u32;
                let _ = RegSetValueExW(
                    hkey,
                    value_name.as_ptr(),
                    0,
                    REG_SZ,
                    wide.as_ptr() as *const u8,
                    byte_len,
                );
            }
        } else {
            let _ = RegDeleteValueW(hkey, value_name.as_ptr());
        }
        let _ = RegCloseKey(hkey);
    }
}

#[cfg(not(windows))]
fn apply_login_item(_open_at_login: bool, _start_minimized: bool) {}

#[cfg(windows)]
fn open_external_https(url: &str) -> bool {
    if !(url.starts_with("https://") || url.starts_with("http://127.0.0.1")) {
        return false;
    }
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let op = to_wide_null("open");
    let target = to_wide_null(url);
    let rc = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    (rc as isize) > 32
}

#[cfg(not(windows))]
fn open_external_https(_url: &str) -> bool {
    false
}

#[cfg(windows)]
fn start_media_hotkey_thread(app: AppHandle) {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE,
        VK_MEDIA_PREV_TRACK, VK_MEDIA_STOP,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        PeekMessageW, MSG, PM_REMOVE, WM_HOTKEY,
    };

    thread::spawn(move || {
        let mut registered = false;
        let keys: [(i32, u32, &str); 4] = [
            (1, VK_MEDIA_PLAY_PAUSE as u32, "play-pause"),
            (2, VK_MEDIA_NEXT_TRACK as u32, "next"),
            (3, VK_MEDIA_PREV_TRACK as u32, "prev"),
            (4, VK_MEDIA_STOP as u32, "stop"),
        ];

        loop {
            let state = app.state::<AppState>();
            if state.is_quitting.load(Ordering::Relaxed) {
                break;
            }
            let want = state.global_media_keys_enabled.load(Ordering::Relaxed);
            if want && !registered {
                unsafe {
                    for (id, vk, _) in &keys {
                        let _ = RegisterHotKey(std::ptr::null_mut(), *id, 0, *vk);
                    }
                }
                registered = true;
            } else if !want && registered {
                unsafe {
                    for (id, _, _) in &keys {
                        let _ = UnregisterHotKey(std::ptr::null_mut(), *id);
                    }
                }
                registered = false;
            }

            let mut msg: MSG = unsafe { std::mem::zeroed() };
            while unsafe { PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) } != 0 {
                if msg.message == WM_HOTKEY {
                    let id = msg.wParam as i32;
                    if let Some((_, _, action)) = keys.iter().find(|(k, _, _)| *k == id) {
                        emit_to_renderer(&app, "desktop:media-key", action);
                    }
                }
            }
            thread::sleep(Duration::from_millis(45));
        }

        if registered {
            unsafe {
                for (id, _, _) in &keys {
                    let _ = UnregisterHotKey(std::ptr::null_mut(), *id);
                }
            }
        }
    });
}

#[cfg(not(windows))]
fn start_media_hotkey_thread(_app: AppHandle) {}

fn strip_unc_prefix(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        p
    }
}

fn resolve_server_paths(app: &AppHandle) -> (PathBuf, PathBuf, PathBuf) {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| strip_unc_prefix(d.to_path_buf())))
        .unwrap_or_else(|| PathBuf::from("."));
    let res_dir = app
        .path()
        .resource_dir()
        .map(strip_unc_prefix)
        .unwrap_or_else(|_| exe_dir.clone());
    let cwd = std::env::current_dir()
        .map(strip_unc_prefix)
        .unwrap_or_else(|_| PathBuf::from("."));

    // 1. Node executable: bundled node-runtime/node.exe first, else PATH "node"
    let node_candidates = [
        res_dir.join("node-runtime").join("node.exe"),
        exe_dir.join("node-runtime").join("node.exe"),
        exe_dir.join("resources").join("node-runtime").join("node.exe"),
        cwd.join("src-tauri").join("node-runtime").join("node.exe"),
    ];
    let node_bin = node_candidates
        .into_iter()
        .find(|p| p.exists())
        .unwrap_or_else(|| PathBuf::from("node"));

    // 2. server/standalone.mjs & dist/
    let base_candidates = [
        res_dir.clone(),
        exe_dir.join("resources"),
        exe_dir,
        cwd.clone(),
        cwd.parent().map(|p| p.to_path_buf()).unwrap_or(cwd),
    ];

    let mut server_entry = PathBuf::from("server/standalone.mjs");
    let mut dist_dir = PathBuf::from("dist");
    for base in base_candidates {
        let s = base.join("server").join("standalone.mjs");
        let d = base.join("dist");
        if s.exists() && d.exists() {
            server_entry = s;
            dist_dir = d;
            break;
        }
    }

    (node_bin, server_entry, dist_dir)
}

fn spawn_local_server(app: &AppHandle, state_dir: &Path) -> Result<(Child, u16), String> {
    let (node_bin, server_entry, dist_dir) = resolve_server_paths(app);
    let mut cmd = Command::new(&node_bin);
    cmd.arg("--max-old-space-size=64")
        .arg(&server_entry)
        .env("PORT", "4173")
        .env("HOST", "0.0.0.0")
        .env("CADENCE_DIST_DIR", &dist_dir)
        .env("CADENCE_STATE_DIR", state_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start Cadence local server ({}): {e}", node_bin.display()))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture local server stdout".to_string())?;
    let stderr = child.stderr.take();

    let err_buf = std::sync::Arc::new(Mutex::new(String::new()));
    if let Some(se) = stderr {
        let err_clone = err_buf.clone();
        thread::spawn(move || {
            let reader = BufReader::new(se);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(mut buf) = err_clone.lock() {
                    if buf.len() < 1500 {
                        buf.push_str(&line);
                        buf.push('\n');
                    }
                }
            }
        });
    }

    let (tx, rx) = std::sync::mpsc::channel::<u16>();
    thread::spawn(move || {
        let reader = BufReader::new(stdout);
        let mut sent = false;
        for line in reader.lines().map_while(Result::ok) {
            if !sent {
                if let Some(rest) = line.strip_prefix("CADENCE_READY_PORT=") {
                    if let Ok(port) = rest.trim().parse::<u16>() {
                        let _ = tx.send(port);
                        sent = true;
                    }
                }
            }
        }
    });

    let deadline = Instant::now() + Duration::from_secs(8);
    let port = rx
        .recv_timeout(deadline.saturating_duration_since(Instant::now()))
        .map_err(|e| {
            let stderr_txt = err_buf.lock().map(|s| s.clone()).unwrap_or_default();
            format!(
                "Local server failed ({e:?}) | node={} | entry={} | dist={} | stderr={}",
                node_bin.display(),
                server_entry.display(),
                dist_dir.display(),
                stderr_txt.trim()
            )
        })?;

    Ok((child, port))
}

fn show_and_focus(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        emit_to_renderer(app, "desktop:window-visibility", &true);
        refresh_tray_menu(app);
    }
}

fn toggle_show_hide(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false) && !win.is_minimized().unwrap_or(false);
        if visible {
            let _ = win.hide();
            emit_to_renderer(app, "desktop:window-visibility", &false);
            refresh_tray_menu(app);
        } else {
            show_and_focus(app);
        }
    }
}

fn capture_window_bounds(app: &AppHandle, win: &WebviewWindow) {
    let state = app.state::<AppState>();
    let Ok(mut s) = state.settings.lock() else {
        return;
    };
    let is_min = win.is_minimized().unwrap_or(false);
    let is_max = win.is_maximized().unwrap_or(false);
    let is_fs = win.is_fullscreen().unwrap_or(false);
    if !is_min && !is_max && !is_fs {
        if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
            if size.width >= 420 && size.height >= 620 {
                s.window_bounds = Some(WindowBounds {
                    x: pos.x,
                    y: pos.y,
                    width: size.width,
                    height: size.height,
                });
            }
        }
    }
    s.is_maximized = is_max;
    s.is_fullscreen = is_fs;
    state.save_settings(&s);
}

fn set_window_fullscreen(app: &AppHandle, flag: bool) -> bool {
    let Some(win) = app.get_webview_window("main") else {
        return false;
    };
    if flag && !win.is_visible().unwrap_or(false) {
        show_and_focus(app);
    }
    let _ = win.set_fullscreen(flag);
    let actual = win.is_fullscreen().unwrap_or(flag);
    let state = app.state::<AppState>();
    if let Ok(mut s) = state.settings.lock() {
        s.is_fullscreen = actual;
        state.save_settings(&s);
    }
    emit_to_renderer(app, "desktop:fullscreen-changed", &actual);
    refresh_tray_menu(app);
    actual
}

fn apply_settings_patch(app: &AppHandle, patch: DesktopSettingsPatch) -> PublicDesktopSettings {
    let state = app.state::<AppState>();
    let (pub_settings, startup_changed, startup_vals, always_on_top, prevent_sleep, global_keys) = {
        let mut s = state.settings.lock().unwrap();
        let prev_startup = (s.launch_at_startup, s.start_minimized);
        if let Some(v) = patch.launch_at_startup {
            s.launch_at_startup = v;
        }
        if let Some(v) = patch.start_minimized {
            s.start_minimized = v;
        }
        if let Some(v) = patch.minimize_to_tray_on_close {
            s.minimize_to_tray_on_close = v;
        }
        if let Some(v) = patch.always_on_top {
            s.always_on_top = v;
        }
        if let Some(v) = patch.prevent_sleep_while_playing {
            s.prevent_sleep_while_playing = v;
        }
        if let Some(v) = patch.global_media_keys {
            s.global_media_keys = v;
        }
        state.save_settings(&s);
        let next_startup = (s.launch_at_startup, s.start_minimized);
        (
            PublicDesktopSettings::from(&*s),
            next_startup != prev_startup,
            next_startup,
            s.always_on_top,
            s.prevent_sleep_while_playing,
            s.global_media_keys,
        )
    };

    if startup_changed {
        apply_login_item(startup_vals.0, startup_vals.1);
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_always_on_top(always_on_top);
    }
    state
        .global_media_keys_enabled
        .store(global_keys, Ordering::Relaxed);
    let playing = state.playback_active.load(Ordering::Relaxed);
    sync_power_save_blocker(playing && prevent_sleep);
    refresh_tray_menu(app);
    emit_to_renderer(app, "desktop:settings-changed", &pub_settings);
    pub_settings
}

fn build_tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    let (launch_at_startup, start_minimized) = {
        let state = app.state::<AppState>();
        let s = state.settings.lock().unwrap();
        (s.launch_at_startup, s.start_minimized)
    };

    let show_hide = MenuItem::with_id(
        app,
        "tray_toggle",
        if visible { "Hide Cadence" } else { "Show Cadence" },
        true,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let play_pause = MenuItem::with_id(app, "tray_play_pause", "Play / Pause", true, None::<&str>)?;
    let prev = MenuItem::with_id(app, "tray_prev", "Previous Track", true, None::<&str>)?;
    let next = MenuItem::with_id(app, "tray_next", "Next Track", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let fullscreen = MenuItem::with_id(app, "tray_fullscreen", "Toggle Fullscreen", true, None::<&str>)?;
    let startup_item = CheckMenuItem::with_id(
        app,
        "tray_startup",
        "Launch at Startup",
        true,
        launch_at_startup,
        None::<&str>,
    )?;
    let min_item = CheckMenuItem::with_id(
        app,
        "tray_start_min",
        "Start Minimized",
        true,
        start_minimized,
        None::<&str>,
    )?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "tray_quit", "Quit Cadence", true, None::<&str>)?;

    Menu::with_items(
        app,
        &[
            &show_hide,
            &sep1,
            &play_pause,
            &prev,
            &next,
            &sep2,
            &fullscreen,
            &startup_item,
            &min_item,
            &sep3,
            &quit,
        ],
    )
}

fn refresh_tray_menu(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id("cadence-tray") {
        if let Ok(menu) = build_tray_menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

#[tauri::command]
fn desktop_get_settings(state: tauri::State<'_, AppState>) -> PublicDesktopSettings {
    let s = state.settings.lock().unwrap();
    PublicDesktopSettings::from(&*s)
}

#[tauri::command]
fn desktop_update_settings(app: AppHandle, patch: DesktopSettingsPatch) -> PublicDesktopSettings {
    apply_settings_patch(&app, patch)
}

#[tauri::command]
fn desktop_is_fullscreen(app: AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false)
}

#[tauri::command]
fn desktop_toggle_fullscreen(app: AppHandle) -> bool {
    let cur = desktop_is_fullscreen(app.clone());
    set_window_fullscreen(&app, !cur)
}

#[tauri::command]
fn desktop_set_fullscreen(app: AppHandle, flag: bool) -> bool {
    set_window_fullscreen(&app, flag)
}

#[tauri::command]
fn desktop_set_playback_active(state: tauri::State<'_, AppState>, playing: bool) -> serde_json::Value {
    state.playback_active.store(playing, Ordering::Relaxed);
    let prevent = state.settings.lock().unwrap().prevent_sleep_while_playing;
    let active = playing && prevent;
    sync_power_save_blocker(active);
    serde_json::json!({ "active": active })
}

#[tauri::command]
fn desktop_minimize_to_tray(app: AppHandle) -> bool {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
        emit_to_renderer(&app, "desktop:window-visibility", &false);
        refresh_tray_menu(&app);
    }
    true
}

#[tauri::command]
fn desktop_set_zoom_factor(app: AppHandle, factor: f64) -> f64 {
    let clamped = (if factor.is_finite() { factor } else { 1.0 }).clamp(0.75, 1.5);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_zoom(clamped);
    }
    clamped
}

#[tauri::command]
fn desktop_open_external(url: String) -> bool {
    open_external_https(url.trim())
}

#[tauri::command]
fn auth_sign_in(provider: String) -> serde_json::Value {
    if provider == "youtube" {
        serde_json::json!({
            "ok": false,
            "provider": "youtube",
            "error": "Use System Browser Google Sign-In to connect YouTube playlists."
        })
    } else if provider == "spotify" {
        open_external_https("https://open.spotify.com/");
        serde_json::json!({
            "ok": false,
            "provider": "spotify",
            "error": "Opened Spotify in your browser — use Quick Connect or Spotify OAuth to sync private playlists."
        })
    } else {
        serde_json::json!({ "ok": false, "error": format!("Unsupported provider: {provider}") })
    }
}

#[tauri::command]
fn auth_sign_out(provider: String) -> serde_json::Value {
    serde_json::json!({ "ok": true, "provider": provider })
}

const BRIDGE_INIT_SCRIPT: &str = r#"(() => {
  if (window.cadenceDesktop) return;
  const listeners = new Map();
  window.__cadenceEmit = (channel, payload) => {
    const set = listeners.get(channel);
    if (!set) return;
    set.forEach((cb) => { try { cb(payload); } catch {} });
  };
  const subscribe = (channel, cb) => {
    if (typeof cb !== 'function') return () => {};
    let set = listeners.get(channel);
    if (!set) { set = new Set(); listeners.set(channel, set); }
    set.add(cb);
    return () => { set.delete(cb); };
  };
  const DEFAULT_SETTINGS = {
    launchAtStartup: false,
    startMinimized: false,
    minimizeToTrayOnClose: true,
    alwaysOnTop: false,
    preventSleepWhilePlaying: true,
    globalMediaKeys: true,
  };
  const invoke = (cmd, args) => {
    if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function') {
      return window.__TAURI_INTERNALS__.invoke(cmd, args || {});
    }
    return Promise.resolve(undefined);
  };
  const noopAsync = () => Promise.resolve();

  window.cadenceDesktop = {
    isElectron: true,
    isTauri: true,
    hasYtAudioEngine: false,
    getSettings: () => invoke('desktop_get_settings').then((r) => (r && typeof r === 'object' ? r : DEFAULT_SETTINGS)).catch(() => DEFAULT_SETTINGS),
    updateSettings: (patch) => invoke('desktop_update_settings', { patch }).then((r) => (r && typeof r === 'object' ? r : { ...DEFAULT_SETTINGS, ...(patch || {}) })).catch(() => ({ ...DEFAULT_SETTINGS, ...(patch || {}) })),
    isFullscreen: () => invoke('desktop_is_fullscreen').then((v) => Boolean(v)).catch(() => false),
    toggleFullscreen: () => invoke('desktop_toggle_fullscreen').then((v) => Boolean(v)).catch(() => false),
    setFullscreen: (flag) => invoke('desktop_set_fullscreen', { flag: Boolean(flag) }).then((v) => Boolean(v)).catch(() => Boolean(flag)),
    setPlaybackActive: (playing) => invoke('desktop_set_playback_active', { playing: Boolean(playing) }).catch(() => ({ active: false })),
    minimizeToTray: () => invoke('desktop_minimize_to_tray').catch(() => false),
    setZoomFactor: (factor) => {
      const clamped = Math.max(0.75, Math.min(1.5, Number(factor) || 1));
      void invoke('desktop_set_zoom_factor', { factor: clamped }).catch(() => {});
      return clamped;
    },
    openExternalUrl: (url) => invoke('desktop_open_external', { url: String(url || '') }).then((v) => Boolean(v)).catch(() => false),
    signInAccount: (provider) => invoke('auth_sign_in', { provider: String(provider || '') }).catch((e) => ({ ok: false, error: String(e) })),
    signOutAccount: (provider) => invoke('auth_sign_out', { provider: String(provider || '') }).catch((e) => ({ ok: false, error: String(e) })),
    ytAudioLoad: () => Promise.resolve({ ok: false }),
    ytAudioPlay: noopAsync,
    ytAudioPause: noopAsync,
    ytAudioSeek: noopAsync,
    ytAudioStop: noopAsync,
    ytAudioSetVolume: noopAsync,
    ytAudioSetDsp: noopAsync,
    onFullscreenChange: (cb) => subscribe('desktop:fullscreen-changed', cb),
    onWindowVisibility: (cb) => subscribe('desktop:window-visibility', cb),
    onMediaKey: (cb) => subscribe('desktop:media-key', cb),
    onSettingsChange: (cb) => subscribe('desktop:settings-changed', cb),
    onYtAudioState: () => () => {},
    onYtAudioEnded: () => () => {},
    onYtAudioError: () => () => {},
  };

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F11' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      void invoke('desktop_toggle_fullscreen');
    }
  });
})();"#;

fn log_boot_error(state_dir: &Path, msg: &str) {
    let _ = fs::create_dir_all(state_dir);
    let _ = fs::write(state_dir.join("tauri-boot.log"), msg);
}

fn main() {
    let state_dir = resolve_state_dir();
    let panic_dir = state_dir.clone();
    std::panic::set_hook(Box::new(move |info| {
        log_boot_error(&panic_dir, &format!("PANIC: {info}\n"));
    }));

    // Lean WebView2 flags (keep full codecs & WebView2 loopback intact)
    std::env::set_var(
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "--autoplay-policy=no-user-gesture-required --force-gpu-mem-available-mb=64 --disk-cache-size=16777216 --media-cache-size=16777216 --disable-background-networking --disable-sync --no-pings",
    );

    let initial_settings = load_settings(&state_dir);
    let initial_global_keys = initial_settings.global_media_keys;

    let app_state = AppState {
        settings: Mutex::new(initial_settings.clone()),
        state_dir: state_dir.clone(),
        playback_active: AtomicBool::new(false),
        global_media_keys_enabled: AtomicBool::new(initial_global_keys),
        is_quitting: AtomicBool::new(false),
        server_child: Mutex::new(None),
    };

    let launched_minimized = std::env::args().any(|a| a == "--minimized");

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if !argv.iter().any(|a| a == "--minimized") {
                show_and_focus(app);
            }
        }))
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            desktop_get_settings,
            desktop_update_settings,
            desktop_is_fullscreen,
            desktop_toggle_fullscreen,
            desktop_set_fullscreen,
            desktop_set_playback_active,
            desktop_minimize_to_tray,
            desktop_set_zoom_factor,
            desktop_open_external,
            auth_sign_in,
            auth_sign_out,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let (child, port) = spawn_local_server(&handle, &state_dir)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            {
                let st = app.state::<AppState>();
                *st.server_child.lock().unwrap() = Some(child);
            }

            let url: tauri::Url = format!("http://127.0.0.1:{port}")
                .parse()
                .expect("valid local URL");

            let saved = initial_settings.window_bounds.clone();
            let width = saved.as_ref().map(|b| b.width.max(420) as f64).unwrap_or(1360.0);
            let height = saved.as_ref().map(|b| b.height.max(620) as f64).unwrap_or(860.0);
            let should_start_min = launched_minimized || initial_settings.start_minimized;

            let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Cadence · Ambient Music Player")
                .inner_size(width, height)
                .min_inner_size(420.0, 620.0)
                .background_color(tauri::window::Color(8, 9, 13, 255))
                .visible(!should_start_min)
                .always_on_top(initial_settings.always_on_top)
                .initialization_script(BRIDGE_INIT_SCRIPT);

            if let Some(b) = saved {
                builder = builder.position(b.x as f64, b.y as f64);
            } else {
                builder = builder.center();
            }

            let win = builder.build()?;
            if !should_start_min {
                if initial_settings.is_fullscreen {
                    let _ = win.set_fullscreen(true);
                } else if initial_settings.is_maximized {
                    let _ = win.maximize();
                }
            }

            // If started minimized, notify renderer once loaded so canvases/video stay paused in tray
            if should_start_min {
                let vis_handle = handle.clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_millis(1200));
                    emit_to_renderer(&vis_handle, "desktop:window-visibility", &false);
                });
            }

            // Window events: bounds save, minimize-to-tray on close, visibility notifications
            let win_handle = handle.clone();
            let win_clone = win.clone();
            win.on_window_event(move |event| match event {
                WindowEvent::CloseRequested { api, .. } => {
                    capture_window_bounds(&win_handle, &win_clone);
                    let st = win_handle.state::<AppState>();
                    let quitting = st.is_quitting.load(Ordering::Relaxed);
                    let min_to_tray = st.settings.lock().unwrap().minimize_to_tray_on_close;
                    if !quitting && min_to_tray {
                        api.prevent_close();
                        let _ = win_clone.hide();
                        emit_to_renderer(&win_handle, "desktop:window-visibility", &false);
                        refresh_tray_menu(&win_handle);
                    }
                }
                WindowEvent::Resized(PhysicalSize { width: 0, height: 0 }) => {
                    emit_to_renderer(&win_handle, "desktop:window-visibility", &false);
                }
                WindowEvent::Resized(_) => {
                    if !win_clone.is_minimized().unwrap_or(false) && win_clone.is_visible().unwrap_or(false) {
                        emit_to_renderer(&win_handle, "desktop:window-visibility", &true);
                        capture_window_bounds(&win_handle, &win_clone);
                    }
                }
                WindowEvent::Moved(PhysicalPosition { .. }) => {
                    capture_window_bounds(&win_handle, &win_clone);
                }
                _ => {}
            });

            // System Tray icon & menu
            let icon = Image::from_bytes(include_bytes!("../../build/icon.png"))?;
            let tray_menu = build_tray_menu(&handle)?;
            TrayIconBuilder::with_id("cadence-tray")
                .icon(icon)
                .tooltip("Cadence · Ambient Music Player")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_and_focus(tray.app_handle());
                    }
                })
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "tray_toggle" => toggle_show_hide(app),
                    "tray_play_pause" => emit_to_renderer(app, "desktop:media-key", &"play-pause"),
                    "tray_prev" => emit_to_renderer(app, "desktop:media-key", &"prev"),
                    "tray_next" => emit_to_renderer(app, "desktop:media-key", &"next"),
                    "tray_fullscreen" => {
                        let cur = desktop_is_fullscreen(app.clone());
                        set_window_fullscreen(app, !cur);
                    }
                    "tray_startup" => {
                        let cur = app.state::<AppState>().settings.lock().unwrap().launch_at_startup;
                        apply_settings_patch(
                            app,
                            DesktopSettingsPatch {
                                launch_at_startup: Some(!cur),
                                start_minimized: None,
                                minimize_to_tray_on_close: None,
                                always_on_top: None,
                                prevent_sleep_while_playing: None,
                                global_media_keys: None,
                            },
                        );
                    }
                    "tray_start_min" => {
                        let cur = app.state::<AppState>().settings.lock().unwrap().start_minimized;
                        apply_settings_patch(
                            app,
                            DesktopSettingsPatch {
                                launch_at_startup: None,
                                start_minimized: Some(!cur),
                                minimize_to_tray_on_close: None,
                                always_on_top: None,
                                prevent_sleep_while_playing: None,
                                global_media_keys: None,
                            },
                        );
                    }
                    "tray_quit" => {
                        let st = app.state::<AppState>();
                        st.is_quitting.store(true, Ordering::Relaxed);
                        sync_power_save_blocker(false);
                        st.kill_server();
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            start_media_hotkey_thread(handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Cadence Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit | RunEvent::ExitRequested { .. } = event {
            let st = app_handle.state::<AppState>();
            if matches!(event, RunEvent::Exit) {
                st.is_quitting.store(true, Ordering::Relaxed);
                sync_power_save_blocker(false);
                st.kill_server();
            }
        }
    });
}
