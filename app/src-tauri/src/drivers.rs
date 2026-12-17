// Installs PawnIO, the signed driver LibreHardwareMonitor uses to reach fan chips and CPU sensors.
//
// PawnIO isn't LUMAIR's to redistribute, so it isn't bundled: when the person asks for it, this downloads one exact
// official release from the PawnIO project on GitHub and runs it only if its SHA-256 matches the hash pinned below.
// Any other file is deleted and never run. Nothing about the user or the PC is sent.

use crate::update::{http, sha256, wide};
use std::io::{Read, Write};
use std::os::windows::fs::OpenOptionsExt;

const PAWNIO_URL: &str = "https://github.com/namazso/PawnIO.Setup/releases/download/2.2.0/PawnIO_setup.exe";
const PAWNIO_SIZE: usize = 3_410_960;
const PAWNIO_SHA256: [u8; 32] = [
    0x1F, 0x51, 0x9A, 0x22, 0xE4, 0x71, 0x87, 0xF7, 0x0A, 0x13, 0x79, 0xA4, 0x8C, 0xA6, 0x04, 0x98, 0x1C, 0x4F, 0xCF, 0x69,
    0x4F, 0x4E, 0x65, 0xB7, 0x34, 0xAA, 0xA7, 0x4A, 0x9F, 0xBA, 0x30, 0x32,
];

/// "installed", or "reboot" when Windows needs a restart first.
#[tauri::command]
pub async fn install_pawnio() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(install).await.map_err(|e| e.to_string())?
}

fn install() -> Result<String, String> {
    const FAILED: &str = "The PawnIO download failed its security check and was not installed.";
    let data = http::get(PAWNIO_URL, 8 * 1024 * 1024).map_err(|e| e.replace("GitHub", "the PawnIO download"))?;
    if data.len() != PAWNIO_SIZE || sha256(&data) != Some(PAWNIO_SHA256) {
        return Err(FAILED.into());
    }

    let dir = std::env::temp_dir().join("LUMAIR-Drivers");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("PawnIO_setup.exe");
    {
        let mut out = std::fs::File::create(&path).map_err(|e| e.to_string())?;
        out.write_all(&data).map_err(|e| e.to_string())?;
        out.sync_all().map_err(|e| e.to_string())?;
    }
    // Held open read-only (no one else may write or delete it) until it has run; the bytes on disk must be the checked ones.
    const FILE_SHARE_READ: u32 = 1;
    let mut file = std::fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(&path).map_err(|e| e.to_string())?;
    let mut on_disk = Vec::with_capacity(data.len());
    file.read_to_end(&mut on_disk).map_err(|e| e.to_string())?;
    if on_disk != data {
        drop(file);
        let _ = std::fs::remove_file(&path);
        return Err(FAILED.into());
    }

    let result = run_elevated(&path.to_string_lossy(), "-install -silent");
    drop(file);
    let _ = std::fs::remove_file(&path);
    let _ = std::fs::remove_dir(&dir);
    match result? {
        0 => Ok("installed".into()),
        3010 => Ok("reboot".into()),
        code => Err(format!("PawnIO's setup stopped with error {code}. Try again, or install it from pawnio.eu.")),
    }
}

/// Runs a program with an admin prompt, waits for it and returns its exit code.
fn run_elevated(exe: &str, args: &str) -> Result<u32, String> {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject, INFINITE};
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let (verb, file, params) = (wide("runas"), wide(exe), wide(args));
    unsafe {
        let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.lpParameters = params.as_ptr();
        info.nShow = SW_SHOWNORMAL;
        if ShellExecuteExW(&mut info) == 0 {
            // 1223 = the admin prompt was declined.
            let e = GetLastError();
            return Err(if e == 1223 { "Cancelled. PawnIO needs admin rights to install.".into() } else { format!("Couldn't start PawnIO's setup (error {e}).") });
        }
        if info.hProcess.is_null() {
            return Err("Couldn't follow PawnIO's setup.".into());
        }
        WaitForSingleObject(info.hProcess, INFINITE);
        let mut code: u32 = 1;
        GetExitCodeProcess(info.hProcess, &mut code);
        CloseHandle(info.hProcess);
        Ok(code)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn hash_helper_matches_a_known_vector() {
        // SHA-256("abc")
        let d = super::sha256(b"abc").unwrap();
        assert_eq!(d[0], 0xBA);
        assert_eq!(d[31], 0xAD);
    }
}
