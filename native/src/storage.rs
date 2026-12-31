//! Flat JSON state persistence under `%APPDATA%\CadenceNative\state.json`.

use crate::model::PersistedState;
use std::fs;
use std::path::PathBuf;

pub fn app_data_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let dir = base.join("CadenceNative");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn state_file_path() -> PathBuf {
    app_data_dir().join("state.json")
}

pub fn load_state() -> PersistedState {
    let path = state_file_path();
    let Ok(bytes) = fs::read(&path) else {
        return PersistedState::default();
    };
    serde_json::from_slice(&bytes).unwrap_or_default()
}

pub fn save_state(state: &PersistedState) -> std::io::Result<()> {
    let path = state_file_path();
    let tmp = path.with_extension("json.tmp");
    let json = serde_json::to_vec_pretty(state)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
    fs::write(&tmp, json)?;
    fs::rename(&tmp, &path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{PlayerSkin, Track};

    #[test]
    fn persisted_state_roundtrip() {
        let mut s = PersistedState::default();
        s.settings.skin = PlayerSkin::Vision;
        s.settings.eq_bands[0] = 6.5;
        s.queue.push(Track::idle());
        let encoded = serde_json::to_string(&s).unwrap();
        let decoded: PersistedState = serde_json::from_str(&encoded).unwrap();
        assert_eq!(decoded.settings.skin, PlayerSkin::Vision);
        assert!((decoded.settings.eq_bands[0] - 6.5).abs() < 1e-5);
        assert_eq!(decoded.queue.len(), 1);
    }
}
