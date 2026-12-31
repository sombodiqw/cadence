//! Flow Smart Shuffle + Reverse-Order Back History + Listening History.
//! 1:1 port of `src/utils/smartShuffle.ts`.

use crate::model::{ListeningHistoryEntry, Track};
use std::collections::{HashMap, HashSet};

const MAX_HISTORY_ENTRIES: usize = 120;

fn is_generic_artist(lower: &str) -> bool {
    matches!(
        lower,
        "" | "youtube"
            | "unknown artist"
            | "local file"
            | "cadence"
            | "search music or connect an account"
    )
}

pub fn record_track_play(
    history: &mut Vec<ListeningHistoryEntry>,
    track: &Track,
    completed_ratio: Option<f32>,
    now_ms: u64,
) {
    if track.is_idle() {
        return;
    }
    let clamped = completed_ratio.map(|r| r.clamp(0.0, 1.0));
    let existing = history.iter().position(|e| {
        e.track_id == track.id
            || (track.youtube_video_id.is_some() && e.youtube_video_id == track.youtube_video_id)
    });

    let entry = if let Some(idx) = existing {
        let prev = history.remove(idx);
        let blended = match (prev.completed_ratio, clamped) {
            (Some(p), Some(c)) => Some((p + c) * 0.5),
            (None, Some(c)) => Some(c),
            (p, None) => p,
        };
        ListeningHistoryEntry {
            track_id: track.id.clone(),
            title: if track.title.is_empty() { prev.title } else { track.title.clone() },
            artist: if track.artist.is_empty() { prev.artist } else { track.artist.clone() },
            album: if track.album.is_empty() { prev.album } else { track.album.clone() },
            duration_sec: if track.duration_sec > 0.0 {
                Some(track.duration_sec)
            } else {
                prev.duration_sec
            },
            youtube_video_id: track.youtube_video_id.clone().or(prev.youtube_video_id),
            cover_url: if track.cover_url.is_empty() {
                prev.cover_url
            } else {
                track.cover_url.clone()
            },
            played_at_ms: now_ms,
            play_count: prev.play_count.saturating_add(1),
            liked: track.liked || prev.liked,
            completed_ratio: blended,
        }
    } else {
        ListeningHistoryEntry {
            track_id: track.id.clone(),
            title: track.title.clone(),
            artist: track.artist.clone(),
            album: track.album.clone(),
            duration_sec: if track.duration_sec > 0.0 {
                Some(track.duration_sec)
            } else {
                None
            },
            youtube_video_id: track.youtube_video_id.clone(),
            cover_url: track.cover_url.clone(),
            played_at_ms: now_ms,
            play_count: 1,
            liked: track.liked,
            completed_ratio: clamped,
        }
    };

    history.insert(0, entry);
    if history.len() > MAX_HISTORY_ENTRIES {
        history.truncate(MAX_HISTORY_ENTRIES);
    }
}

pub fn pick_smart_next_index(
    tracks: &[Track],
    active_index: usize,
    played_ids: &HashSet<String>,
    recent_artists: &[String],
    history: &[ListeningHistoryEntry],
    rng_seed: u64,
) -> usize {
    if tracks.len() <= 1 {
        return 0;
    }

    let current = tracks.get(active_index);
    let current_artist = current
        .map(|t| t.artist.trim().to_lowercase())
        .unwrap_or_default();
    let current_album = current
        .map(|t| t.album.trim().to_lowercase())
        .unwrap_or_default();

    let recent_lower: Vec<String> = recent_artists
        .iter()
        .map(|a| a.trim().to_lowercase())
        .filter(|a| !is_generic_artist(a))
        .collect();

    let mut history_by_track: HashMap<&str, &ListeningHistoryEntry> = HashMap::new();
    let mut artist_skip_penalty: HashMap<String, u32> = HashMap::new();
    for h in history {
        history_by_track.insert(h.track_id.as_str(), h);
        let a_key = h.artist.trim().to_lowercase();
        if !is_generic_artist(&a_key) {
            if let Some(r) = h.completed_ratio {
                if r < 0.25 {
                    *artist_skip_penalty.entry(a_key).or_insert(0) += 1;
                }
            }
        }
    }

    let mut candidates: Vec<usize> = (0..tracks.len())
        .filter(|&i| i != active_index && !played_ids.contains(&tracks[i].id))
        .collect();
    if candidates.is_empty() {
        candidates = (0..tracks.len()).filter(|&i| i != active_index).collect();
    }

    let mut state = rng_seed ^ 0x9E37_79B9_7F4A_7C15;
    let mut next_f32 = || -> f32 {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        ((state >> 40) as f32) / ((1u32 << 24) as f32)
    };

    let mut scored: Vec<(usize, f32)> = candidates
        .into_iter()
        .map(|idx| {
            let t = &tracks[idx];
            let artist_key = t.artist.trim().to_lowercase();
            let album_key = t.album.trim().to_lowercase();
            let mut score = 10.0f32;

            if !is_generic_artist(&artist_key) {
                if artist_key == current_artist {
                    score -= 6.5;
                }
                if let Some(rec_pos) = recent_lower.iter().rposition(|a| a == &artist_key) {
                    let dist = recent_lower.len() - rec_pos;
                    if dist == 1 {
                        score -= 4.0;
                    } else if dist == 2 {
                        score -= 2.2;
                    } else if dist == 3 {
                        score -= 1.0;
                    }
                }
                if let Some(&skips) = artist_skip_penalty.get(&artist_key) {
                    score -= (skips as f32 * 0.9).min(2.5);
                }
            }
            if !album_key.is_empty() && album_key == current_album {
                score -= 1.5;
            }
            if t.liked {
                score += 1.6;
            }
            if let Some(h) = history_by_track.get(t.id.as_str()) {
                if h.liked {
                    score += 1.2;
                }
                if let Some(r) = h.completed_ratio {
                    if r >= 0.75 {
                        score += 0.9;
                    } else if r < 0.25 {
                        score -= 2.4;
                    }
                }
            }
            score += next_f32() * 1.4;
            (idx, score)
        })
        .collect();

    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(core::cmp::Ordering::Equal));
    let band = scored.len().min(3);
    let pick = (next_f32() * band as f32) as usize;
    scored[pick.min(band - 1)].0
}

pub fn push_back_history(stack: &mut Vec<String>, leaving_id: &str, max_size: usize) {
    if leaving_id.is_empty() || leaving_id == "__idle__" {
        return;
    }
    if stack.last().map(|s| s.as_str()) == Some(leaving_id) {
        return;
    }
    stack.push(leaving_id.to_string());
    if stack.len() > max_size {
        let excess = stack.len() - max_size;
        stack.drain(0..excess);
    }
}

pub fn pop_back_history(
    stack: &mut Vec<String>,
    tracks: &[Track],
    active_id: &str,
) -> Option<String> {
    if stack.is_empty() || tracks.is_empty() {
        return None;
    }
    while let Some(candidate) = stack.pop() {
        if candidate != active_id && tracks.iter().any(|t| t.id == candidate) {
            return Some(candidate);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk(id: &str, artist: &str, album: &str, liked: bool) -> Track {
        let mut t = Track::idle();
        t.id = id.to_string();
        t.title = id.to_string();
        t.artist = artist.to_string();
        t.album = album.to_string();
        t.liked = liked;
        t
    }

    #[test]
    fn smart_shuffle_separates_artists_and_tracks_back_history() {
        let tracks = vec![
            mk("t1", "Artist A", "Alb 1", false),
            mk("t2", "Artist A", "Alb 1", false),
            mk("t3", "Artist B", "Alb 2", true),
            mk("t4", "Artist C", "Alb 3", false),
        ];
        let mut played = HashSet::new();
        played.insert("t1".to_string());
        let next = pick_smart_next_index(&tracks, 0, &played, &["Artist A".into()], &[], 42);
        assert_ne!(next, 0);
        assert_ne!(tracks[next].artist, "Artist A");

        let mut stack = Vec::new();
        push_back_history(&mut stack, "t1", 100);
        push_back_history(&mut stack, "t3", 100);
        assert_eq!(pop_back_history(&mut stack, &tracks, "t4"), Some("t3".into()));
        assert_eq!(pop_back_history(&mut stack, &tracks, "t3"), Some("t1".into()));
        assert_eq!(pop_back_history(&mut stack, &tracks, "t1"), None);
    }
}
