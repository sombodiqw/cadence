//! DPAPI-encrypted local OAuth token storage (`CryptProtectData` / `CryptUnprotectData`).
//! Zero plaintext secrets on disk; encrypted to the current Windows user profile.

use crate::storage::app_data_dir;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use windows::Win32::Foundation::LocalFree;
use windows::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct OAuthVault {
    pub tokens: BTreeMap<String, OAuthAccount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthAccount {
    pub provider: String,
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
}

pub fn protect_bytes(plain: &[u8]) -> Option<Vec<u8>> {
    if plain.is_empty() {
        return Some(Vec::new());
    }
    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: plain.len() as u32,
        pbData: plain.as_ptr() as *mut u8,
    };
    let mut out_blob = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptProtectData(
            &in_blob,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
        .ok()?;
        let slice = core::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
        let result = slice.to_vec();
        let _ = LocalFree(windows::Win32::Foundation::HLOCAL(out_blob.pbData as *mut _));
        Some(result)
    }
}

pub fn unprotect_bytes(cipher: &[u8]) -> Option<Vec<u8>> {
    if cipher.is_empty() {
        return Some(Vec::new());
    }
    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: cipher.len() as u32,
        pbData: cipher.as_ptr() as *mut u8,
    };
    let mut out_blob = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptUnprotectData(
            &in_blob,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
        .ok()?;
        let slice = core::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
        let result = slice.to_vec();
        let _ = LocalFree(windows::Win32::Foundation::HLOCAL(out_blob.pbData as *mut _));
        Some(result)
    }
}

fn vault_path() -> PathBuf {
    app_data_dir().join("oauth.dpapi")
}

pub fn load_oauth_vault() -> OAuthVault {
    let Ok(cipher) = fs::read(vault_path()) else {
        return OAuthVault::default();
    };
    let Some(plain) = unprotect_bytes(&cipher) else {
        return OAuthVault::default();
    };
    serde_json::from_slice(&plain).unwrap_or_default()
}

pub fn save_oauth_vault(vault: &OAuthVault) -> bool {
    let Ok(plain) = serde_json::to_vec(vault) else {
        return false;
    };
    let Some(cipher) = protect_bytes(&plain) else {
        return false;
    };
    fs::write(vault_path(), cipher).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrip_encrypts_and_decrypts_secrets() {
        let secret = b"cadence-oauth-token-12345";
        let cipher = protect_bytes(secret).expect("DPAPI protect failed");
        assert_ne!(cipher.as_slice(), secret);
        let plain = unprotect_bytes(&cipher).expect("DPAPI unprotect failed");
        assert_eq!(plain.as_slice(), secret);
    }
}
