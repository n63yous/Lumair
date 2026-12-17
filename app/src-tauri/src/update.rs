// In-app updates. The only network use in LUMAIR, and only in this window process (the engine never goes online).
//
// 1. Ask GitHub's public Releases API for the latest release of n63yous/Lumair (HTTPS, Windows' own WinHTTP stack,
//    system proxy settings, nothing about the user or the PC is sent).
// 2. If it is newer, the user can install it: download LUMAIR-Setup-<v>.exe and its .sig, only from this repository's
//    release downloads, check the ECDSA P-256 signature against the public key below, and only then run the setup in
//    update mode. A file that fails the check is deleted and never run.

use serde::Serialize;
use std::io::{Read, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::sync::Mutex;

const API_HOST: &str = "api.github.com";
const API_PATH: &str = "/repos/n63yous/Lumair/releases/latest";
const DOWNLOAD_PREFIX: &str = "https://github.com/n63yous/Lumair/releases/download/";
const USER_AGENT: &str = "LUMAIR-Updater";
const MAX_SETUP_BYTES: usize = 150 * 1024 * 1024;

/// Public half of the release signing key (BCRYPT_ECCPUBLIC_BLOB: "ECS1", key size 32, X, Y).
/// The private half stays offline with the maintainer (tools/signing.ps1); it is never in the repository.
const UPDATE_PUBLIC_KEY: [u8; 72] = [
    0x45, 0x43, 0x53, 0x31, 0x20, 0x00, 0x00, 0x00, 0xAF, 0x69, 0x36, 0x89, 0x32, 0x9C, 0x5F, 0x41, 0x74, 0x9B, 0x51, 0xC1,
    0x30, 0x65, 0xCD, 0x74, 0xE5, 0x61, 0xA8, 0x9F, 0x5E, 0xF3, 0x81, 0x3A, 0x60, 0x58, 0xF3, 0xEF, 0xB4, 0x79, 0x12, 0xD6,
    0xB6, 0x23, 0xE3, 0x1E, 0xFA, 0xDB, 0xBC, 0xFE, 0x38, 0x00, 0xF0, 0x16, 0x23, 0xAD, 0xB2, 0x58, 0x7C, 0xB5, 0xEE, 0xC8,
    0x78, 0xA4, 0x25, 0x53, 0x43, 0x2F, 0xC5, 0x93, 0x43, 0x55, 0x3B, 0xB5,
];

#[derive(Clone)]
struct Found {
    version: String,
    setup_url: String,
    sig_url: String,
    size: usize,
}

#[derive(Default)]
pub struct Updater(Mutex<Option<Found>>);

#[derive(Serialize)]
pub struct UpdateInfo {
    version: String,
    notes: String,
    page: String,
}

pub(crate) fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn parse_version(v: &str) -> Option<(u32, u32, u32)> {
    let v = v.trim().trim_start_matches(['v', 'V']);
    let mut it = v.split(['.', '-', '+']).map(|p| p.parse::<u32>());
    Some((it.next()?.ok()?, it.next()?.ok()?, it.next().unwrap_or(Ok(0)).ok()?))
}

// ------------------------------------------------------------------ HTTPS (WinHTTP)

pub(crate) mod http {
    use super::wide;
    use std::ffi::c_void;
    use windows_sys::Win32::Networking::WinHttp::*;

    struct H(*mut c_void);
    impl Drop for H {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { WinHttpCloseHandle(self.0) };
            }
        }
    }

    /// GET over HTTPS only. Follows redirects (GitHub serves release files from its CDN), never to plain HTTP.
    pub fn get(url: &str, limit: usize) -> Result<Vec<u8>, String> {
        let rest = url.strip_prefix("https://").ok_or("Only HTTPS is allowed.")?;
        let (host, path) = rest.split_once('/').map(|(h, p)| (h, format!("/{p}"))).unwrap_or((rest, "/".into()));
        unsafe {
            let session = H(WinHttpOpen(wide(super::USER_AGENT).as_ptr(), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, std::ptr::null(), std::ptr::null(), 0));
            if session.0.is_null() {
                return Err("Couldn't start the network request.".into());
            }
            WinHttpSetTimeouts(session.0, 10_000, 10_000, 15_000, 30_000);
            let connect = H(WinHttpConnect(session.0, wide(host).as_ptr(), INTERNET_DEFAULT_HTTPS_PORT as u16, 0));
            if connect.0.is_null() {
                return Err("Couldn't reach GitHub.".into());
            }
            let req = H(WinHttpOpenRequest(connect.0, wide("GET").as_ptr(), wide(&path).as_ptr(), std::ptr::null(), std::ptr::null(), std::ptr::null(), WINHTTP_FLAG_SECURE));
            if req.0.is_null() {
                return Err("Couldn't reach GitHub.".into());
            }
            let headers = wide("Accept: application/vnd.github+json, application/octet-stream\r\n");
            if WinHttpSendRequest(req.0, headers.as_ptr(), u32::MAX, std::ptr::null(), 0, 0, 0) == 0 || WinHttpReceiveResponse(req.0, std::ptr::null_mut()) == 0 {
                return Err("No connection to GitHub. Check your internet connection.".into());
            }
            let mut status: u32 = 0;
            let mut len = std::mem::size_of::<u32>() as u32;
            WinHttpQueryHeaders(req.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, std::ptr::null(), &mut status as *mut u32 as *mut c_void, &mut len, std::ptr::null_mut());
            if status != 200 {
                return Err(if status == 404 { "No release found.".into() } else if status == 403 { "GitHub is busy. Try again later.".into() } else { format!("GitHub answered {status}.") });
            }
            let mut out = Vec::new();
            loop {
                let mut avail: u32 = 0;
                if WinHttpQueryDataAvailable(req.0, &mut avail) == 0 {
                    return Err("The download was interrupted.".into());
                }
                if avail == 0 {
                    break;
                }
                let start = out.len();
                if start + avail as usize > limit {
                    return Err("The download is larger than expected.".into());
                }
                out.resize(start + avail as usize, 0);
                let mut read: u32 = 0;
                if WinHttpReadData(req.0, out[start..].as_mut_ptr() as *mut c_void, avail, &mut read) == 0 {
                    return Err("The download was interrupted.".into());
                }
                out.truncate(start + read as usize);
            }
            Ok(out)
        }
    }
}

// ------------------------------------------------------------------ signature check (Windows CNG)

fn verify(data: &[u8], sig_b64: &str) -> bool {
    use windows_sys::Win32::Security::Cryptography::*;
    let Some(sig) = base64_decode(sig_b64.trim()) else { return false };
    if sig.len() != 64 {
        return false;
    }
    let Some(digest) = sha256(data) else { return false };
    unsafe {
        let mut ec: BCRYPT_ALG_HANDLE = std::ptr::null_mut();
        if BCryptOpenAlgorithmProvider(&mut ec, BCRYPT_ECDSA_P256_ALGORITHM, std::ptr::null(), 0) != 0 {
            return false;
        }
        let mut key: BCRYPT_KEY_HANDLE = std::ptr::null_mut();
        let mut ok = BCryptImportKeyPair(ec, std::ptr::null_mut(), BCRYPT_ECCPUBLIC_BLOB, &mut key, UPDATE_PUBLIC_KEY.as_ptr(), UPDATE_PUBLIC_KEY.len() as u32, 0) == 0;
        if ok {
            ok = BCryptVerifySignature(key, std::ptr::null(), digest.as_ptr(), 32, sig.as_ptr(), 64, 0) == 0;
            BCryptDestroyKey(key);
        }
        BCryptCloseAlgorithmProvider(ec, 0);
        ok
    }
}

/// SHA-256 with Windows' own CNG.
pub(crate) fn sha256(data: &[u8]) -> Option<[u8; 32]> {
    use windows_sys::Win32::Security::Cryptography::*;
    unsafe {
        let mut sha: BCRYPT_ALG_HANDLE = std::ptr::null_mut();
        if BCryptOpenAlgorithmProvider(&mut sha, BCRYPT_SHA256_ALGORITHM, std::ptr::null(), 0) != 0 {
            return None;
        }
        let mut digest = [0u8; 32];
        let ok = BCryptHash(sha, std::ptr::null(), 0, data.as_ptr(), data.len() as u32, digest.as_mut_ptr(), 32) == 0;
        BCryptCloseAlgorithmProvider(sha, 0);
        ok.then_some(digest)
    }
}

fn base64_decode(s: &str) -> Option<Vec<u8>> {
    let val = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => (c - b'A') as u32,
            b'a'..=b'z' => (c - b'a' + 26) as u32,
            b'0'..=b'9' => (c - b'0' + 52) as u32,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        })
    };
    let bytes: Vec<u8> = s.bytes().filter(|&c| c != b'=').collect();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        let mut acc = 0u32;
        for (i, &c) in chunk.iter().enumerate() {
            acc |= val(c)? << (18 - 6 * i);
        }
        let n = chunk.len();
        out.push((acc >> 16) as u8);
        if n > 2 { out.push((acc >> 8) as u8); }
        if n > 3 { out.push(acc as u8); }
    }
    Some(out)
}

// ------------------------------------------------------------------ commands

/// Checks for a newer release. Returns None when LUMAIR is up to date.
#[tauri::command]
pub async fn check_update(app: tauri::AppHandle, state: tauri::State<'_, Updater>) -> Result<Option<UpdateInfo>, String> {
    let current = app.package_info().version.to_string();
    // The setup of an earlier update is no longer needed once LUMAIR runs again.
    let _ = std::fs::remove_dir_all(std::env::temp_dir().join("LUMAIR-Update"));
    let body = tauri::async_runtime::spawn_blocking(move || http::get(&format!("https://{API_HOST}{API_PATH}"), 2 * 1024 * 1024))
        .await
        .map_err(|e| e.to_string())??;
    let v: serde_json::Value = serde_json::from_slice(&body).map_err(|_| "GitHub sent an unexpected answer.".to_string())?;
    let tag = v["tag_name"].as_str().unwrap_or_default().to_string();
    let (Some(latest), Some(mine)) = (parse_version(&tag), parse_version(&current)) else { return Ok(None) };
    if latest <= mine || v["draft"].as_bool() == Some(true) || v["prerelease"].as_bool() == Some(true) {
        *state.0.lock().unwrap() = None;
        return Ok(None);
    }
    let version = format!("{}.{}.{}", latest.0, latest.1, latest.2);
    let want = format!("LUMAIR-Setup-{version}.exe");
    let assets = v["assets"].as_array().cloned().unwrap_or_default();
    let find = |name: &str| assets.iter().find(|a| a["name"].as_str() == Some(name)).cloned();
    let (Some(setup), Some(sig)) = (find(&want), find(&format!("{want}.sig"))) else {
        return Err(format!("Version {version} is out, but its installer isn't ready yet. Try again later."));
    };
    let url = |a: &serde_json::Value| a["browser_download_url"].as_str().unwrap_or_default().to_string();
    let (setup_url, sig_url) = (url(&setup), url(&sig));
    if !setup_url.starts_with(DOWNLOAD_PREFIX) || !sig_url.starts_with(DOWNLOAD_PREFIX) {
        return Err("The release points somewhere unexpected, so it was ignored.".into());
    }
    let size = setup["size"].as_u64().unwrap_or(0) as usize;
    *state.0.lock().unwrap() = Some(Found { version: version.clone(), setup_url, sig_url, size });
    let notes: String = v["body"].as_str().unwrap_or_default().chars().take(4000).collect();
    let page = v["html_url"].as_str().filter(|u| u.starts_with("https://github.com/n63yous/Lumair/")).unwrap_or("").to_string();
    Ok(Some(UpdateInfo { version, notes, page }))
}

/// Downloads, verifies and starts the update found by check_update. The window closes once the setup has started.
#[tauri::command]
pub async fn install_update(app: tauri::AppHandle, state: tauri::State<'_, Updater>) -> Result<(), String> {
    let found = state.0.lock().unwrap().clone().ok_or("Check for updates first.")?;
    let f = found.clone();
    let (setup, sig) = tauri::async_runtime::spawn_blocking(move || -> Result<(Vec<u8>, Vec<u8>), String> {
        let sig = http::get(&f.sig_url, 4096)?;
        let setup = http::get(&f.setup_url, MAX_SETUP_BYTES)?;
        Ok((setup, sig))
    })
    .await
    .map_err(|e| e.to_string())??;
    if found.size != 0 && setup.len() != found.size {
        return Err("The download is incomplete. Try again.".into());
    }
    if !verify(&setup, &String::from_utf8_lossy(&sig)) {
        return Err("The update failed its security check and was not installed. Please download LUMAIR from GitHub instead.".into());
    }

    // Write it where only this user can.
    let dir = std::env::temp_dir().join("LUMAIR-Update");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("LUMAIR-Setup-{}.exe", found.version));
    {
        let mut out = std::fs::File::create(&path).map_err(|e| e.to_string())?;
        out.write_all(&setup).map_err(|e| e.to_string())?;
        out.sync_all().map_err(|e| e.to_string())?;
    }
    // Then hold it open read-only, denying writes and deletes to everyone else, until the setup has started.
    // (Windows won't start an exe while any handle with write access is open, so the write handle must be closed first.)
    // The bytes on disk are compared with the verified download, so what runs is exactly what passed the check.
    const FILE_SHARE_READ: u32 = 1;
    let mut file = std::fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ)
        .open(&path).map_err(|e| e.to_string())?;
    let mut on_disk = Vec::with_capacity(setup.len());
    file.read_to_end(&mut on_disk).map_err(|e| e.to_string())?;
    if on_disk != setup {
        drop(file);
        let _ = std::fs::remove_file(&path);
        return Err("The update failed its security check and was not installed. Please download LUMAIR from GitHub instead.".into());
    }

    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    // /UPDATE makes the setup skip its questions and reopen LUMAIR when it's done. It asks for admin rights itself.
    let r = unsafe {
        ShellExecuteW(std::ptr::null_mut(), wide("open").as_ptr(), wide(&path.to_string_lossy()).as_ptr(),
            wide("/SILENT /SUPPRESSMSGBOXES /NORESTART /UPDATE").as_ptr(), std::ptr::null(), SW_SHOWNORMAL)
    };
    drop(file);
    if (r as isize) <= 32 {
        let _ = std::fs::remove_file(&path);
        // 5 = access denied: the admin prompt was declined.
        return Err(if r as isize == 5 { "The update was cancelled.".into() } else { format!("Couldn't start the update (error {}). Try again.", r as isize) });
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1200));
        handle.exit(0);
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Signed with the release key by tools/signing.ps1 (a signature is public; the key is not).
    const MSG: &[u8] = b"LUMAIR update signature self-test";
    const SIG: &str = "OWwopn6GTetOVc1NWE4hZaLC868cCcpZu1pxuGP00ICkeHpFIo19nv7qLIPcvudd8dw+1f7ewVngPCZLSbJTlQ==";

    #[test]
    fn accepts_a_genuine_signature() {
        assert!(verify(MSG, SIG));
    }

    #[test]
    fn rejects_tampered_data_or_signature() {
        assert!(!verify(b"LUMAIR update signature self-tesT", SIG));
        let mut bad = SIG.as_bytes().to_vec();
        bad[10] = if bad[10] == b'A' { b'B' } else { b'A' };
        assert!(!verify(MSG, &String::from_utf8(bad).unwrap()));
        assert!(!verify(MSG, ""));
        assert!(!verify(MSG, "not base64 at all!"));
    }

    #[test]
    fn versions_compare() {
        assert!(parse_version("v1.2.0") > parse_version("1.1.9"));
        assert_eq!(parse_version("v1.1.0"), Some((1, 1, 0)));
        assert!(parse_version("latest").is_none());
    }
}
