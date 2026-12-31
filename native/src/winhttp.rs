//! WinHTTP native TLS/HTTP2 client + Universal Search + Artist Profiles +
//! LRCLIB Synced Lyrics + InnerTube & on-demand `yt-dlp` stream resolution.
//! Zero OpenSSL, zero rustls, zero tokio, zero resident child processes.

use crate::lyrics::{clean_track_query, parse_lrc, plain_lyrics_to_lines, LyricsCandidate};
use crate::model::{deterministic_palette, Track, VideoWallpaperItem};
use serde_json::Value;
use std::os::windows::process::CommandExt;
use std::process::Command;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Networking::WinHttp::{
    WinHttpCloseHandle, WinHttpConnect, WinHttpCrackUrl, WinHttpOpen, WinHttpOpenRequest,
    WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse,
    WinHttpSendRequest, WinHttpSetTimeouts, ICU_DECODE, URL_COMPONENTS, WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
    WINHTTP_ADDREQ_FLAG_ADD, WINHTTP_ADDREQ_FLAG_REPLACE, WINHTTP_FLAG_SECURE,
    WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_HTTP_BYTES: usize = 8 * 1024 * 1024; // 8 MB safety cap

#[derive(Debug, Clone)]
pub struct ArtistProfile {
    pub name: String,
    pub fans: u64,
    pub image_url: String,
    pub top_tracks: Vec<Track>,
    pub releases: Vec<(String, String, u32)>, // (title, type, year)
    pub similar_artists: Vec<String>,
}

fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

pub fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else if b == b' ' {
            out.push_str("%20");
        } else {
            use core::fmt::Write;
            let _ = write!(&mut out, "%{:02X}", b);
        }
    }
    out
}

pub fn http_request(
    method: &str,
    url: &str,
    body: Option<&[u8]>,
    extra_headers: Option<&str>,
    timeout_ms: i32,
) -> Option<(u32, Vec<u8>)> {
    let url_w = to_wide_null(url);
    let mut host_buf = [0u16; 256];
    let mut path_buf = [0u16; 2048];
    let mut comps = URL_COMPONENTS {
        dwStructSize: core::mem::size_of::<URL_COMPONENTS>() as u32,
        lpszHostName: PWSTR(host_buf.as_mut_ptr()),
        dwHostNameLength: host_buf.len() as u32,
        lpszUrlPath: PWSTR(path_buf.as_mut_ptr()),
        dwUrlPathLength: path_buf.len() as u32,
        ..Default::default()
    };

    unsafe {
        if WinHttpCrackUrl(&url_w[..url_w.len() - 1], ICU_DECODE.0, &mut comps).is_err() {
            return None;
        }
        let is_https = url.starts_with("https://");
        let port = if comps.nPort == 0 {
            if is_https { 443 } else { 80 }
        } else {
            comps.nPort
        };
        let host_slice = &host_buf[..comps.dwHostNameLength as usize];
        let mut host_z = Vec::with_capacity(host_slice.len() + 1);
        host_z.extend_from_slice(host_slice);
        host_z.push(0);

        let path_slice = &path_buf[..comps.dwUrlPathLength as usize];
        let mut path_z = Vec::with_capacity(path_slice.len() + 2);
        if path_slice.is_empty() {
            path_z.push(b'/' as u16);
        } else {
            path_z.extend_from_slice(path_slice);
        }
        path_z.push(0);

        let ua = to_wide_null("CadenceNative/0.1 (Windows NT 10.0; Win64; x64)");
        let session = WinHttpOpen(
            PCWSTR(ua.as_ptr()),
            WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
            PCWSTR::null(),
            PCWSTR::null(),
            0,
        );
        if session.is_null() {
            return None;
        }
        let _ = WinHttpSetTimeouts(session, timeout_ms, timeout_ms, timeout_ms, timeout_ms);

        let conn = WinHttpConnect(session, PCWSTR(host_z.as_ptr()), port, 0);
        if conn.is_null() {
            let _ = WinHttpCloseHandle(session);
            return None;
        }

        let verb_w = to_wide_null(method);
        let flags = if is_https { WINHTTP_FLAG_SECURE } else { windows::Win32::Networking::WinHttp::WINHTTP_OPEN_REQUEST_FLAGS(0) };
        let req = WinHttpOpenRequest(
            conn,
            PCWSTR(verb_w.as_ptr()),
            PCWSTR(path_z.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            core::ptr::null(),
            flags,
        );
        if req.is_null() {
            let _ = WinHttpCloseHandle(conn);
            let _ = WinHttpCloseHandle(session);
            return None;
        }

        let hdr_w = extra_headers.map(to_wide_null);
        let hdr_slice = hdr_w.as_deref().map(|h| &h[..h.len() - 1]);
        let (body_ptr, body_len) = match body {
            Some(b) if !b.is_empty() => (Some(b.as_ptr() as *const _), b.len() as u32),
            _ => (None, 0),
        };

        let send_ok = WinHttpSendRequest(
            req,
            hdr_slice,
            body_ptr,
            body_len,
            body_len,
            0,
        )
        .is_ok();
        let recv_ok = send_ok && WinHttpReceiveResponse(req, core::ptr::null_mut()).is_ok();

        let mut status: u32 = 0;
        let mut out = Vec::new();
        if recv_ok {
            let mut status_len = core::mem::size_of::<u32>() as u32;
            let _ = WinHttpQueryHeaders(
                req,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                PCWSTR::null(),
                Some(&mut status as *mut u32 as *mut _),
                &mut status_len,
                core::ptr::null_mut(),
            );
            let mut avail: u32 = 0;
            while WinHttpQueryDataAvailable(req, &mut avail).is_ok() && avail > 0 {
                let to_read = (avail as usize).min(64 * 1024);
                if out.len() + to_read > MAX_HTTP_BYTES {
                    break;
                }
                let start = out.len();
                out.resize(start + to_read, 0);
                let mut read: u32 = 0;
                if WinHttpReadData(req, out[start..].as_mut_ptr() as *mut _, to_read as u32, &mut read)
                    .is_err()
                {
                    out.truncate(start);
                    break;
                }
                out.truncate(start + read as usize);
                if read == 0 {
                    break;
                }
            }
        }

        let _ = WINHTTP_ADDREQ_FLAG_ADD;
        let _ = WINHTTP_ADDREQ_FLAG_REPLACE;
        let _ = WinHttpCloseHandle(req);
        let _ = WinHttpCloseHandle(conn);
        let _ = WinHttpCloseHandle(session);

        if recv_ok {
            Some((status, out))
        } else {
            None
        }
    }
}

pub fn http_get_json(url: &str) -> Option<Value> {
    let (status, bytes) = http_request("GET", url, None, None, 7000)?;
    if !(200..300).contains(&status) {
        return None;
    }
    serde_json::from_slice(&bytes).ok()
}

pub fn http_get_bytes(url: &str) -> Option<Vec<u8>> {
    let (status, bytes) = http_request("GET", url, None, None, 8000)?;
    if !(200..300).contains(&status) {
        return None;
    }
    Some(bytes)
}

/// Universal zero-auth catalog search (Deezer primary + Apple/iTunes fallback).
pub fn search_catalog(query: &str, limit: usize) -> Vec<Track> {
    let q = query.trim();
    if q.is_empty() {
        return Vec::new();
    }
    let mut results = Vec::new();

    // 1. Deezer public search API
    let dz_url = format!(
        "https://api.deezer.com/search?q={}&limit={}",
        url_encode(q),
        limit.clamp(1, 20)
    );
    if let Some(json) = http_get_json(&dz_url) {
        if let Some(arr) = json.get("data").and_then(Value::as_array) {
            for item in arr {
                let id = item.get("id").and_then(Value::as_u64).unwrap_or(0);
                let title = item
                    .get("title")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let artist = item
                    .get("artist")
                    .and_then(|a| a.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or("Unknown Artist")
                    .trim()
                    .to_string();
                if title.is_empty() {
                    continue;
                }
                let album = item
                    .get("album")
                    .and_then(|a| a.get("title"))
                    .and_then(Value::as_str)
                    .unwrap_or("Single")
                    .trim()
                    .to_string();
                let cover = item
                    .get("album")
                    .and_then(|a| a.get("cover_big").or_else(|| a.get("cover_medium")))
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let duration = item.get("duration").and_then(Value::as_f64).unwrap_or(180.0);
                let preview = item
                    .get("preview")
                    .and_then(Value::as_str)
                    .filter(|s| s.starts_with("http"))
                    .map(String::from);
                let link = item.get("link").and_then(Value::as_str).map(String::from);
                let (accent_hex, secondary_hex) = deterministic_palette(&format!("{artist}-{title}"));
                results.push(Track {
                    id: format!("dz-{id}"),
                    title,
                    artist,
                    album,
                    year: 2025,
                    duration_sec: duration,
                    cover_url: cover,
                    accent_hex,
                    secondary_hex,
                    source: "deezer".into(),
                    audio_url: preview,
                    local_path: None,
                    youtube_video_id: None,
                    external_url: link,
                    lyrics: Vec::new(),
                    liked: false,
                });
            }
        }
    }

    // 2. Apple / iTunes fallback if Deezer returned empty
    if results.is_empty() {
        let it_url = format!(
            "https://itunes.apple.com/search?term={}&media=music&entity=song&limit={}",
            url_encode(q),
            limit.clamp(1, 20)
        );
        if let Some(json) = http_get_json(&it_url) {
            if let Some(arr) = json.get("results").and_then(Value::as_array) {
                for item in arr {
                    let id = item.get("trackId").and_then(Value::as_u64).unwrap_or(0);
                    let title = item
                        .get("trackName")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let artist = item
                        .get("artistName")
                        .and_then(Value::as_str)
                        .unwrap_or("Unknown Artist")
                        .trim()
                        .to_string();
                    if title.is_empty() {
                        continue;
                    }
                    let album = item
                        .get("collectionName")
                        .and_then(Value::as_str)
                        .unwrap_or("Single")
                        .to_string();
                    let cover = item
                        .get("artworkUrl100")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .replace("100x100bb", "500x500bb");
                    let duration = item
                        .get("trackTimeMillis")
                        .and_then(Value::as_f64)
                        .map(|ms| ms / 1000.0)
                        .unwrap_or(180.0);
                    let preview = item
                        .get("previewUrl")
                        .and_then(Value::as_str)
                        .filter(|s| s.starts_with("http"))
                        .map(String::from);
                    let (accent_hex, secondary_hex) = deterministic_palette(&format!("{artist}-{title}"));
                    results.push(Track {
                        id: format!("am-{id}"),
                        title,
                        artist,
                        album,
                        year: 2025,
                        duration_sec: duration,
                        cover_url: cover,
                        accent_hex,
                        secondary_hex,
                        source: "apple".into(),
                        audio_url: preview,
                        local_path: None,
                        youtube_video_id: None,
                        external_url: item.get("trackViewUrl").and_then(Value::as_str).map(String::from),
                        lyrics: Vec::new(),
                        liked: false,
                    });
                }
            }
        }
    }

    results
}

/// Search public iTunes Music Videos for live video wallpaper switcher.
pub fn search_music_videos(query: &str, limit: usize) -> Vec<VideoWallpaperItem> {
    let q = query.trim();
    if q.is_empty() {
        return Vec::new();
    }
    let url = format!(
        "https://itunes.apple.com/search?term={}&media=musicVideo&entity=musicVideo&limit={}",
        url_encode(q),
        limit.clamp(1, 12)
    );
    let mut out = Vec::new();
    if let Some(json) = http_get_json(&url) {
        if let Some(arr) = json.get("results").and_then(Value::as_array) {
            for item in arr {
                let preview = item.get("previewUrl").and_then(Value::as_str);
                let Some(video_url) = preview.filter(|u| u.starts_with("http")) else {
                    continue;
                };
                let id = item.get("trackId").and_then(Value::as_u64).unwrap_or(0);
                let title = item
                    .get("trackName")
                    .and_then(Value::as_str)
                    .unwrap_or("Music Video")
                    .to_string();
                let artist = item
                    .get("artistName")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let poster = item
                    .get("artworkUrl100")
                    .and_then(Value::as_str)
                    .map(|s| s.replace("100x100bb", "500x500bb"));
                out.push(VideoWallpaperItem {
                    id: format!("mv-{id}"),
                    title,
                    artist,
                    video_url: Some(video_url.to_string()),
                    local_path: None,
                    youtube_video_id: None,
                    poster_url: poster,
                    source: "music-video".into(),
                });
            }
        }
    }
    out
}

/// Fetch full Artist Profile (Deezer public API: bio stats, top tracks, discography, similar artists).
pub fn fetch_artist_profile(artist_name: &str) -> Option<ArtistProfile> {
    let q = artist_name.trim();
    if q.len() < 2 {
        return None;
    }
    let search_url = format!("https://api.deezer.com/search/artist?q={}&limit=3", url_encode(q));
    let search = http_get_json(&search_url)?;
    let artist = search.get("data")?.as_array()?.first()?;
    let id = artist.get("id")?.as_u64()?;
    let name = artist.get("name").and_then(Value::as_str).unwrap_or(q).to_string();
    let fans = artist.get("nb_fan").and_then(Value::as_u64).unwrap_or(0);
    let image_url = artist
        .get("picture_big")
        .or_else(|| artist.get("picture_medium"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let mut top_tracks = Vec::new();
    if let Some(top_json) = http_get_json(&format!("https://api.deezer.com/artist/{id}/top?limit=8")) {
        if let Some(arr) = top_json.get("data").and_then(Value::as_array) {
            for t in arr {
                let tid = t.get("id").and_then(Value::as_u64).unwrap_or(0);
                let title = t.get("title").and_then(Value::as_str).unwrap_or("").to_string();
                if title.is_empty() {
                    continue;
                }
                let album = t
                    .get("album")
                    .and_then(|a| a.get("title"))
                    .and_then(Value::as_str)
                    .unwrap_or("Single")
                    .to_string();
                let cover = t
                    .get("album")
                    .and_then(|a| a.get("cover_big").or_else(|| a.get("cover_medium")))
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let dur = t.get("duration").and_then(Value::as_f64).unwrap_or(180.0);
                let preview = t.get("preview").and_then(Value::as_str).map(String::from);
                let (accent_hex, secondary_hex) = deterministic_palette(&format!("{name}-{title}"));
                top_tracks.push(Track {
                    id: format!("dz-{tid}"),
                    title,
                    artist: name.clone(),
                    album,
                    year: 2025,
                    duration_sec: dur,
                    cover_url: cover,
                    accent_hex,
                    secondary_hex,
                    source: "deezer".into(),
                    audio_url: preview,
                    local_path: None,
                    youtube_video_id: None,
                    external_url: t.get("link").and_then(Value::as_str).map(String::from),
                    lyrics: Vec::new(),
                    liked: false,
                });
            }
        }
    }

    let mut releases = Vec::new();
    if let Some(alb_json) = http_get_json(&format!("https://api.deezer.com/artist/{id}/albums?limit=10")) {
        if let Some(arr) = alb_json.get("data").and_then(Value::as_array) {
            for r in arr {
                let rtitle = r.get("title").and_then(Value::as_str).unwrap_or("").to_string();
                let rtype = r.get("record_type").and_then(Value::as_str).unwrap_or("album").to_string();
                let year = r
                    .get("release_date")
                    .and_then(Value::as_str)
                    .and_then(|d| d.get(0..4))
                    .and_then(|y| y.parse::<u32>().ok())
                    .unwrap_or(2025);
                if !rtitle.is_empty() {
                    releases.push((rtitle, rtype, year));
                }
            }
        }
    }

    let mut similar_artists = Vec::new();
    if let Some(rel_json) = http_get_json(&format!("https://api.deezer.com/artist/{id}/related?limit=6")) {
        if let Some(arr) = rel_json.get("data").and_then(Value::as_array) {
            for a in arr {
                if let Some(n) = a.get("name").and_then(Value::as_str) {
                    similar_artists.push(n.to_string());
                }
            }
        }
    }

    Some(ArtistProfile {
        name,
        fans,
        image_url,
        top_tracks,
        releases,
        similar_artists,
    })
}

/// Fetch ranked LRCLIB synced (or plain-fallback) lyrics candidates for multi-version switcher.
pub fn fetch_lrclib_candidates(artist: &str, title: &str, duration_sec: f64) -> Vec<LyricsCandidate> {
    let (clean_a, clean_t) = clean_track_query(artist, title);
    if clean_t.is_empty() && clean_a.is_empty() {
        return Vec::new();
    }
    let combined = format!("{clean_a} {clean_t}").trim().to_string();
    let mut queries = vec![combined.clone()];
    if !clean_t.is_empty() && clean_t.to_lowercase() != combined.to_lowercase() {
        queries.push(clean_t.clone());
    }

    let mut synced = Vec::new();
    let mut plain = Vec::new();
    for q in queries {
        let url = format!("https://lrclib.net/api/search?q={}", url_encode(&q));
        let Some(Value::Array(rows)) = http_get_json(&url) else {
            continue;
        };
        for (i, row) in rows.iter().enumerate() {
            let id = row
                .get("id")
                .and_then(Value::as_u64)
                .map(|v| v.to_string())
                .unwrap_or_else(|| format!("lrc-{i}"));
            let r_title = row.get("trackName").and_then(Value::as_str).unwrap_or(title);
            let r_alb = row
                .get("albumName")
                .or_else(|| row.get("artistName"))
                .and_then(Value::as_str)
                .unwrap_or("");
            let label = if r_alb.is_empty() {
                r_title.to_string()
            } else {
                format!("{r_title} · {r_alb}")
            };
            if let Some(s_lrc) = row.get("syncedLyrics").and_then(Value::as_str) {
                let lines = parse_lrc(s_lrc);
                if !lines.is_empty() {
                    synced.push(LyricsCandidate { id, label, lines });
                    continue;
                }
            }
            if let Some(p_lrc) = row.get("plainLyrics").and_then(Value::as_str) {
                let dur = row.get("duration").and_then(Value::as_f64).unwrap_or(duration_sec);
                let lines = plain_lyrics_to_lines(p_lrc, dur);
                if !lines.is_empty() {
                    plain.push(LyricsCandidate {
                        id: format!("{id}-plain"),
                        label: format!("{label} · Plain"),
                        lines,
                    });
                }
            }
        }
        if !synced.is_empty() {
            break;
        }
    }
    if !synced.is_empty() {
        synced
    } else {
        plain
    }
}

/// Resolve a YouTube stream URL via InnerTube iOS endpoint first, then on-demand `yt-dlp` fallback (exits immediately).
pub fn resolve_youtube_stream(video_id: &str, video_mode: bool) -> Option<String> {
    let id = video_id.trim();
    if id.len() < 6 || id.len() > 16 {
        return None;
    }

    // 1. Direct InnerTube player JSON (0 child processes)
    let body = format!(
        r#"{{"videoId":"{}","context":{{"client":{{"clientName":"IOS","clientVersion":"20.10.4","hl":"en","gl":"US"}}}}}}"#,
        id
    );
    let headers = "Content-Type: application/json\r\nUser-Agent: com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)\r\n";
    if let Some((status, resp)) = http_request(
        "POST",
        "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        Some(body.as_bytes()),
        Some(headers),
        6000,
    ) {
        if (200..300).contains(&status) {
            if let Ok(json) = serde_json::from_slice::<Value>(&resp) {
                if let Some(adaptive) = json
                    .get("streamingData")
                    .and_then(|s| s.get("adaptiveFormats"))
                    .and_then(Value::as_array)
                {
                    let want_prefix = if video_mode { "video/mp4" } else { "audio/mp4" };
                    let mut best: Option<(u64, String)> = None;
                    for fmt in adaptive {
                        let mime = fmt.get("mimeType").and_then(Value::as_str).unwrap_or("");
                        let url = fmt.get("url").and_then(Value::as_str).unwrap_or("");
                        if mime.to_lowercase().starts_with(want_prefix) && url.starts_with("http") {
                            let br = fmt.get("bitrate").and_then(Value::as_u64).unwrap_or(0);
                            if best.as_ref().map(|b| br > b.0).unwrap_or(true) {
                                best = Some((br, url.to_string()));
                            }
                        }
                    }
                    if let Some((_, url)) = best {
                        return Some(url);
                    }
                }
            }
        }
    }

    // 2. On-demand `yt-dlp` fallback (spawns, prints URL, exits immediately — 0 MB resident)
    let fmt = if video_mode {
        "bestvideo[ext=mp4][vcodec^=avc1][height<=1080]/best[ext=mp4]"
    } else {
        "bestaudio[ext=m4a]/bestaudio"
    };
    let output = Command::new("yt-dlp")
        .args([
            "-f",
            fmt,
            "-g",
            "--no-playlist",
            &format!("https://www.youtube.com/watch?v={id}"),
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .find(|line| line.starts_with("http://") || line.starts_with("https://"))
        .map(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_encodes_spaces_and_symbols() {
        assert_eq!(url_encode("Daft Punk & Friends"), "Daft%20Punk%20%26%20Friends");
    }
}
