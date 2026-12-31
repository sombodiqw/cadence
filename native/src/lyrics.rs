//! Synced LRC parser (with adlibs), plain-lyrics timing fallback, noise cleaner, and active-line sync.
//! 1:1 port of `src/utils/lrc.ts` and `src/utils/lyricsAuto.ts` query normalization.

use crate::model::LyricLine;

#[derive(Debug, Clone)]
pub struct LyricsCandidate {
    pub id: String,
    pub label: String,
    pub lines: Vec<LyricLine>,
}

/// Parse `[mm:ss.xx] Line text (adlib)` LRC lyrics into sorted `LyricLine` entries.
pub fn parse_lrc(raw: &str) -> Vec<LyricLine> {
    let mut lines = Vec::new();
    for row in raw.lines() {
        let trimmed = row.trim();
        let Some(rest) = trimmed.strip_prefix('[') else {
            continue;
        };
        let Some((ts, body_raw)) = rest.split_once(']') else {
            continue;
        };
        let Some(time_sec) = parse_timestamp(ts) else {
            continue;
        };
        let body = body_raw.trim();
        if body.is_empty() {
            continue;
        }
        if let Some((main, adlib)) = extract_trailing_adlib(body) {
            lines.push(LyricLine {
                time_sec,
                text: main,
                adlib: Some(adlib),
            });
        } else {
            lines.push(LyricLine {
                time_sec,
                text: body.to_string(),
                adlib: None,
            });
        }
    }
    lines.sort_by(|a, b| {
        a.time_sec
            .partial_cmp(&b.time_sec)
            .unwrap_or(core::cmp::Ordering::Equal)
    });
    lines
}

fn parse_timestamp(ts: &str) -> Option<f64> {
    let (min_s, sec_part) = ts.split_once(':')?;
    let min: f64 = min_s.trim().parse().ok()?;
    let (sec_s, frac) = if let Some((s, f)) = sec_part.split_once('.') {
        let f_trim = f.trim();
        let denom = 10f64.powi(f_trim.len().clamp(1, 3) as i32);
        let f_val: f64 = f_trim.get(..f_trim.len().min(3))?.parse().ok()?;
        (s, f_val / denom)
    } else {
        (sec_part, 0.0)
    };
    let sec: f64 = sec_s.trim().parse().ok()?;
    Some(min * 60.0 + sec + frac)
}

fn extract_trailing_adlib(body: &str) -> Option<(String, String)> {
    if !body.ends_with(')') {
        return None;
    }
    let open = body.rfind('(')?;
    let main = body[..open].trim();
    let inside = body[open + 1..body.len() - 1].trim();
    if main.len() > 4 && !inside.is_empty() && inside.len() <= 32 && !inside.contains('(') {
        Some((main.to_string(), format!("({inside})")))
    } else {
        None
    }
}

pub fn plain_lyrics_to_lines(plain: &str, duration_sec: f64) -> Vec<LyricLine> {
    let text_lines: Vec<&str> = plain
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    if text_lines.is_empty() {
        return Vec::new();
    }
    let total = if duration_sec.is_finite() && duration_sec > 0.0 {
        duration_sec.max(10.0)
    } else {
        (text_lines.len() as f64 * 4.0).max(30.0)
    };
    if text_lines.len() == 1 {
        return vec![LyricLine {
            time_sec: (total * 0.05).min(4.0),
            text: text_lines[0].to_string(),
            adlib: None,
        }];
    }
    let start = (total * 0.05).min(6.0);
    let end = (total * 0.94).max(start + 1.0);
    let step = (end - start) / (text_lines.len() - 1) as f64;
    text_lines
        .into_iter()
        .enumerate()
        .map(|(i, text)| LyricLine {
            time_sec: start + step * i as f64,
            text: text.to_string(),
            adlib: None,
        })
        .collect()
}

pub fn active_lyric_index(lines: &[LyricLine], current_time_sec: f64, offset_ms: i32) -> Option<usize> {
    if lines.is_empty() {
        return None;
    }
    let eff = current_time_sec + (offset_ms as f64) / 1000.0;
    let mut active = None;
    for (i, line) in lines.iter().enumerate() {
        if line.time_sec <= eff {
            active = Some(i);
        } else {
            break;
        }
    }
    active
}

pub fn clean_track_query(artist: &str, title: &str) -> (String, String) {
    let strip_topic = |s: &str| -> String {
        let lower = s.to_lowercase();
        for suf in [" - topic", " – topic", " — topic"] {
            if lower.ends_with(suf) {
                return s[..s.len() - suf.len()].trim().to_string();
            }
        }
        s.trim().to_string()
    };

    let strip_noise_brackets = |s: &str| -> String {
        let mut out = String::with_capacity(s.len());
        let mut depth = 0usize;
        let mut bracket_buf = String::new();
        for ch in s.chars() {
            if ch == '(' || ch == '[' {
                if depth == 0 {
                    bracket_buf.clear();
                }
                depth += 1;
                bracket_buf.push(ch);
            } else if (ch == ')' || ch == ']') && depth > 0 {
                bracket_buf.push(ch);
                depth -= 1;
                if depth == 0 {
                    let low = bracket_buf.to_lowercase();
                    let is_noise = low.contains("official")
                        || low.contains("video")
                        || low.contains("audio")
                        || low.contains("lyric")
                        || low.contains("feat")
                        || low.contains("ft.")
                        || low.contains("hd")
                        || low.contains("4k")
                        || low.contains("visualizer");
                    if !is_noise {
                        out.push_str(&bracket_buf);
                    }
                }
            } else if depth > 0 {
                bracket_buf.push(ch);
            } else {
                out.push(ch);
            }
        }
        out.split_whitespace().collect::<Vec<_>>().join(" ")
    };

    let clean_artist = strip_noise_brackets(&strip_topic(artist));
    let mut clean_title = strip_noise_brackets(title.split('|').next().unwrap_or(title));
    if !clean_artist.is_empty() {
        let low_t = clean_title.to_lowercase();
        let low_a = clean_artist.to_lowercase();
        if let Some(rest) = low_t.strip_prefix(&low_a) {
            let trimmed_rest = rest.trim_start();
            if trimmed_rest.starts_with('-') || trimmed_rest.starts_with(':') {
                let offset = clean_title.len() - trimmed_rest.len() + 1;
                if let Some(stripped) = clean_title.get(offset..) {
                    let s = stripped.trim();
                    if !s.is_empty() {
                        clean_title = s.to_string();
                    }
                }
            }
        }
    }
    (
        if clean_artist.is_empty() { artist.trim().to_string() } else { clean_artist },
        if clean_title.is_empty() { title.trim().to_string() } else { clean_title },
    )
}

pub fn format_time(sec: f64, out: &mut String) {
    use core::fmt::Write;
    out.clear();
    let safe = if sec.is_finite() && sec > 0.0 {
        sec as u64
    } else {
        0
    };
    let m = safe / 60;
    let s = safe % 60;
    let _ = write!(out, "{:02}:{:02}", m, s);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lrc_with_adlib_and_nudges_active_index() {
        let raw = "[00:05.50] Midnight glass (yeah)\n[00:12.00] Second line\n";
        let lines = parse_lrc(raw);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "Midnight glass");
        assert_eq!(lines[0].adlib.as_deref(), Some("(yeah)"));
        assert_eq!(active_lyric_index(&lines, 5.2, 0), None);
        assert_eq!(active_lyric_index(&lines, 5.2, 400), Some(0));
        assert_eq!(active_lyric_index(&lines, 12.1, 0), Some(1));
    }

    #[test]
    fn cleans_youtube_noise_from_track_query() {
        let (a, t) = clean_track_query("Daft Punk - Topic", "Daft Punk - Instant Crush (Official Video) [4K]");
        assert_eq!(a, "Daft Punk");
        assert_eq!(t, "Instant Crush");
    }
}
