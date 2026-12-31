//! LAN / Android Remote WebSocket Server (`std::net` + `tungstenite`, zero async runtime).
//! Wire-compatible with `server/nowPlayingWs.mjs` (`/ws/now-playing`, JSON + WebNowPlaying commands).

use crate::model::{PlayerSettings, Track};
use serde_json::{json, Value};
use std::io::ErrorKind;
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tungstenite::handshake::server::{Request, Response};
use tungstenite::{accept_hdr, Message, WebSocket};

#[derive(Debug, Clone)]
pub enum RemoteCommand {
    Play,
    Pause,
    TogglePlay,
    Next,
    Prev,
    Seek(f64),
    SetVolume(f32),
    ToggleMute,
    ToggleShuffle,
    ToggleRepeat,
    ToggleLike,
}

#[derive(Debug, Clone)]
pub struct NowPlayingSnapshot {
    pub is_playing: bool,
    pub track: Track,
    pub position_sec: f64,
    pub volume: f32,
    pub muted: bool,
    pub shuffle: bool,
    pub smart_shuffle: bool,
    pub repeat: String,
    pub active_lyric: String,
}

impl NowPlayingSnapshot {
    pub fn from_state(
        is_playing: bool,
        track: &Track,
        position_sec: f64,
        settings: &PlayerSettings,
        active_lyric: &str,
    ) -> Self {
        Self {
            is_playing,
            track: track.clone(),
            position_sec,
            volume: settings.volume,
            muted: settings.muted,
            shuffle: settings.shuffle,
            smart_shuffle: settings.smart_shuffle,
            repeat: settings.repeat_mode.as_str().to_string(),
            active_lyric: active_lyric.to_string(),
        }
    }

    pub fn to_json_string(&self) -> String {
        let has_track = !self.track.is_idle();
        let state = if !has_track {
            "stopped"
        } else if self.is_playing {
            "playing"
        } else {
            "paused"
        };
        let dur = if has_track && self.track.duration_sec > 0.0 {
            self.track.duration_sec.round() as u64
        } else {
            0
        };
        let pos = if dur > 0 {
            (self.position_sec.max(0.0).round() as u64).min(dur)
        } else {
            self.position_sec.max(0.0).round() as u64
        };
        let progress = if dur > 0 {
            (self.position_sec / self.track.duration_sec).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let vol = if self.muted {
            0
        } else {
            (self.volume.clamp(0.0, 1.0) * 100.0).round() as u32
        };
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        json!({
            "type": "now-playing",
            "app": "cadence",
            "state": state,
            "isPlaying": has_track && self.is_playing,
            "title": if has_track { &self.track.title } else { "" },
            "artist": if has_track { &self.track.artist } else { "" },
            "album": if has_track { &self.track.album } else { "" },
            "coverUrl": if has_track { &self.track.cover_url } else { "" },
            "trackId": if has_track { &self.track.id } else { "" },
            "youtubeVideoId": self.track.youtube_video_id.as_deref().unwrap_or(""),
            "positionSec": pos,
            "durationSec": dur,
            "progress": progress,
            "volume": vol,
            "muted": self.muted,
            "liked": has_track && self.track.liked,
            "shuffle": self.shuffle,
            "smartShuffle": self.smart_shuffle,
            "repeat": self.repeat,
            "accentHex": &self.track.accent_hex,
            "secondaryHex": &self.track.secondary_hex,
            "activeLyric": &self.active_lyric,
            "updatedAt": now_ms,
        })
        .to_string()
    }
}

/// Parse incoming JSON or WebNowPlaying (Rainmeter / WNP) plain-text command.
pub fn parse_ws_command(raw: &str) -> Option<RemoteCommand> {
    let text = raw.trim();
    if text.is_empty() {
        return None;
    }
    if text.starts_with('{') {
        let v: Value = serde_json::from_str(text).ok()?;
        let action = v
            .get("command")
            .or_else(|| v.get("type"))
            .or_else(|| v.get("action"))
            .and_then(Value::as_str)?
            .trim()
            .to_lowercase();
        let payload = v.get("payload").unwrap_or(&v);
        return match action.as_str() {
            "play" => Some(RemoteCommand::Play),
            "pause" => Some(RemoteCommand::Pause),
            "toggle" | "toggleplay" | "playpause" => Some(RemoteCommand::TogglePlay),
            "next" => Some(RemoteCommand::Next),
            "prev" | "previous" => Some(RemoteCommand::Prev),
            "mute" | "togglemute" => Some(RemoteCommand::ToggleMute),
            "shuffle" | "toggleshuffle" => Some(RemoteCommand::ToggleShuffle),
            "repeat" | "togglerepeat" => Some(RemoteCommand::ToggleRepeat),
            "like" | "togglelike" => Some(RemoteCommand::ToggleLike),
            "seek" => {
                let sec = payload
                    .get("sec")
                    .or_else(|| payload.get("positionSec"))
                    .or_else(|| payload.get("position"))
                    .and_then(Value::as_f64)?;
                if sec.is_finite() && sec >= 0.0 {
                    Some(RemoteCommand::Seek(sec))
                } else {
                    None
                }
            }
            "volume" | "setvolume" => {
                let raw_v = payload.get("volume").and_then(Value::as_f64)?;
                let norm = if raw_v > 1.0 {
                    (raw_v / 100.0).clamp(0.0, 1.0)
                } else {
                    raw_v.clamp(0.0, 1.0)
                };
                Some(RemoteCommand::SetVolume(norm as f32))
            }
            _ => None,
        };
    }

    // Plain-text WebNowPlaying command
    let mut parts = text.splitn(2, ' ');
    let cmd = parts.next()?.to_uppercase();
    let arg = parts.next().unwrap_or("").trim();
    match cmd.as_str() {
        "PLAYPAUSE" => Some(RemoteCommand::TogglePlay),
        "PLAY" => Some(RemoteCommand::Play),
        "PAUSE" => Some(RemoteCommand::Pause),
        "NEXT" => Some(RemoteCommand::Next),
        "PREVIOUS" | "PREV" => Some(RemoteCommand::Prev),
        "TOGGLEREPEAT" => Some(RemoteCommand::ToggleRepeat),
        "TOGGLESHUFFLE" => Some(RemoteCommand::ToggleShuffle),
        "TOGGLETHUMBSUP" | "TOGGLELIKE" => Some(RemoteCommand::ToggleLike),
        "SETVOLUME" => {
            let v: f32 = arg.parse().ok()?;
            Some(RemoteCommand::SetVolume((v / 100.0).clamp(0.0, 1.0)))
        }
        "SETPOSITION" => {
            let first = arg.split(':').next()?;
            let sec: f64 = first.parse().ok()?;
            if sec >= 0.0 {
                Some(RemoteCommand::Seek(sec))
            } else {
                None
            }
        }
        _ => None,
    }
}

pub struct LanRemoteServer {
    port: u16,
    stop: Arc<AtomicBool>,
    client_count: Arc<AtomicUsize>,
    latest_json: Arc<Mutex<String>>,
    dirty: Arc<AtomicBool>,
    cmd_rx: Receiver<RemoteCommand>,
}

impl LanRemoteServer {
    pub fn start(preferred_port: u16) -> Option<Self> {
        let listener = TcpListener::bind(("0.0.0.0", preferred_port))
            .or_else(|_| TcpListener::bind(("0.0.0.0", 0)))
            .ok()?;
        let port = listener.local_addr().ok()?.port();
        let _ = listener.set_nonblocking(true);

        let stop = Arc::new(AtomicBool::new(false));
        let client_count = Arc::new(AtomicUsize::new(0));
        let latest_json = Arc::new(Mutex::new(String::from("{}")));
        let dirty = Arc::new(AtomicBool::new(false));
        let (cmd_tx, cmd_rx) = mpsc::channel();

        let stop_bg = Arc::clone(&stop);
        let count_bg = Arc::clone(&client_count);
        let json_bg = Arc::clone(&latest_json);
        let dirty_bg = Arc::clone(&dirty);

        thread::Builder::new()
            .name("cadence-lan-ws".into())
            .stack_size(128 * 1024)
            .spawn(move || {
                run_ws_loop(listener, stop_bg, count_bg, json_bg, dirty_bg, cmd_tx);
            })
            .ok()?;

        Some(Self {
            port,
            stop,
            client_count,
            latest_json,
            dirty,
            cmd_rx,
        })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn client_count(&self) -> usize {
        self.client_count.load(Ordering::Relaxed)
    }

    pub fn broadcast(&self, snapshot: &NowPlayingSnapshot) {
        if self.client_count() == 0 {
            return;
        }
        let json = snapshot.to_json_string();
        if let Ok(mut g) = self.latest_json.lock() {
            if *g != json {
                *g = json;
                self.dirty.store(true, Ordering::Release);
            }
        }
    }

    pub fn poll_command(&self) -> Option<RemoteCommand> {
        self.cmd_rx.try_recv().ok()
    }
}

impl Drop for LanRemoteServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
    }
}

fn run_ws_loop(
    listener: TcpListener,
    stop: Arc<AtomicBool>,
    client_count: Arc<AtomicUsize>,
    latest_json: Arc<Mutex<String>>,
    dirty: Arc<AtomicBool>,
    cmd_tx: Sender<RemoteCommand>,
) {
    let mut clients: Vec<WebSocket<TcpStream>> = Vec::new();

    while !stop.load(Ordering::Acquire) {
        // Accept any pending clients
        loop {
            match listener.accept() {
                Ok((stream, _)) => {
                    let _ = stream.set_nodelay(true);
                    let _ = stream.set_read_timeout(Some(Duration::from_millis(50)));
                    let mut path_ok = true;
                    let callback = |req: &Request, resp: Response| {
                        let p = req.uri().path().to_lowercase();
                        if p != "/ws/now-playing" && p != "/ws" && p != "/" {
                            path_ok = false;
                        }
                        Ok(resp)
                    };
                    if let Ok(mut ws) = accept_hdr(stream, callback) {
                        if path_ok {
                            let _ = ws.get_ref().set_nonblocking(true);
                            if let Ok(g) = latest_json.lock() {
                                if !g.is_empty() && *g != "{}" {
                                    let _ = ws.send(Message::Text(g.clone()));
                                }
                            }
                            clients.push(ws);
                            client_count.store(clients.len(), Ordering::Relaxed);
                        }
                    }
                }
                Err(ref e) if e.kind() == ErrorKind::WouldBlock => break,
                Err(_) => break,
            }
        }

        // Broadcast updated snapshot when dirty
        let broadcast_payload = if dirty.swap(false, Ordering::AcqRel) && !clients.is_empty() {
            latest_json.lock().ok().map(|g| g.clone())
        } else {
            None
        };

        let mut i = 0;
        while i < clients.len() {
            let mut drop_client = false;
            if let Some(ref payload) = broadcast_payload {
                if clients[i].send(Message::Text(payload.clone())).is_err() {
                    drop_client = true;
                }
            }
            if !drop_client {
                loop {
                    match clients[i].read() {
                        Ok(Message::Text(txt)) => {
                            if let Some(cmd) = parse_ws_command(&txt) {
                                let _ = cmd_tx.send(cmd);
                            }
                        }
                        Ok(Message::Ping(p)) => {
                            let _ = clients[i].send(Message::Pong(p));
                        }
                        Ok(Message::Close(_)) => {
                            drop_client = true;
                            break;
                        }
                        Ok(_) => {}
                        Err(tungstenite::Error::Io(ref e))
                            if e.kind() == ErrorKind::WouldBlock =>
                        {
                            break;
                        }
                        Err(_) => {
                            drop_client = true;
                            break;
                        }
                    }
                }
            }
            if drop_client {
                clients.swap_remove(i);
                client_count.store(clients.len(), Ordering::Relaxed);
            } else {
                i += 1;
            }
        }

        thread::sleep(Duration::from_millis(if clients.is_empty() { 120 } else { 25 }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_json_and_wnp_remote_commands() {
        assert!(matches!(parse_ws_command(r#"{"command":"next"}"#), Some(RemoteCommand::Next)));
        assert!(matches!(parse_ws_command(r#"{"type":"seek","sec":42.5}"#), Some(RemoteCommand::Seek(s)) if (s - 42.5).abs() < 1e-4));
        assert!(matches!(parse_ws_command("PLAYPAUSE"), Some(RemoteCommand::TogglePlay)));
        assert!(matches!(parse_ws_command("SETVOLUME 65"), Some(RemoteCommand::SetVolume(v)) if (v - 0.65).abs() < 1e-3));
        assert!(matches!(parse_ws_command("SETPOSITION 30:0.25"), Some(RemoteCommand::Seek(s)) if (s - 30.0).abs() < 1e-4));
    }
}
