// LUMAIR Control Center window. This process never touches hardware: it only talks to the local
// engine (Lumair.Engine.exe) over a named pipe that is restricted to the signed-in user.
// Its only network use is the update check in update.rs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

mod drivers;
mod update;

const PIPE: &str = r"\\.\pipe\Lumair.Engine.v1";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const SUPPORT_URL: &str = "https://www.buymeacoffee.com/Lumair";
/// The PawnIO driver's official site (motherboard fan chips and CPU temperatures need it).
const PAWNIO_URL: &str = "https://pawnio.eu/";

struct Conn {
    writer: File,
    reader: BufReader<File>,
}

#[derive(Default)]
struct Bridge(Mutex<Option<Conn>>);

fn connect() -> std::io::Result<Conn> {
    let f = OpenOptions::new().read(true).write(true).open(PIPE)?;
    let r = f.try_clone()?;
    Ok(Conn { writer: f, reader: BufReader::new(r) })
}

fn round_trip(c: &mut Conn, line: &str) -> std::io::Result<String> {
    c.writer.write_all(line.as_bytes())?;
    c.writer.write_all(b"\n")?;
    c.writer.flush()?;
    let mut out = String::new();
    if c.reader.read_line(&mut out)? == 0 {
        return Err(std::io::Error::new(std::io::ErrorKind::BrokenPipe, "engine closed the connection"));
    }
    Ok(out)
}

/// Sends one JSON request line to the engine and returns its JSON reply line.
#[tauri::command]
async fn engine(app: tauri::AppHandle, line: String) -> Result<String, String> {
    if line.len() > 4_000_000 || line.contains('\n') {
        return Err("bad request".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let bridge = app.state::<Bridge>();
        let mut guard = bridge.0.lock().map_err(|_| "busy".to_string())?;
        for attempt in 0..2 {
            if guard.is_none() {
                match connect() {
                    Ok(c) => *guard = Some(c),
                    Err(_) => return Err("offline".to_string()),
                }
            }
            match round_trip(guard.as_mut().unwrap(), &line) {
                Ok(reply) => return Ok(reply),
                Err(e) => {
                    *guard = None; // engine restarted: reconnect once
                    if attempt == 1 {
                        return Err(format!("offline: {e}"));
                    }
                }
            }
        }
        Err("offline".into())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn engine_path() -> Option<PathBuf> {
    let p = std::env::current_exe().ok()?.parent()?.join("Lumair.Engine.exe");
    p.exists().then_some(p)
}

/// Starts the engine: through its scheduled task when installed (no prompt), otherwise with a UAC prompt.
#[tauri::command]
async fn start_engine() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let task = std::process::Command::new("schtasks.exe")
            .args(["/Run", "/TN", "LUMAIR"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        if matches!(task, Ok(ref o) if o.status.success()) {
            return Ok("task".to_string());
        }
        let exe = engine_path().ok_or("The engine (Lumair.Engine.exe) was not found next to LUMAIR.exe.")?;
        run_elevated(&exe)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn run_elevated(exe: &std::path::Path) -> Result<String, String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;
    let verb = wide("runas");
    let file = wide(&exe.to_string_lossy());
    let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), std::ptr::null(), SW_HIDE) };
    if (r as isize) > 32 {
        Ok("elevated".into())
    } else {
        Err("Starting the engine was cancelled or blocked.".into())
    }
}

fn allowed_file(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(ext.as_str(), "json" | "csv" | "txt" | "log" | "lumair") {
        return Err("Only .json, .lumair, .csv, .txt and .log files can be used.".into());
    }
    Ok(p)
}

/// Opens the fixed support page in the default browser. Takes no input, so it can open nothing else.
/// Opens one of the fixed addresses above in the default browser. The window can't pass in a URL of its own.
fn open_fixed(url: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let verb = wide("open");
    let url = wide(url);
    let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), url.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL) };
    if (r as isize) > 32 { Ok(()) } else { Err("Couldn't open the browser.".into()) }
}

#[tauri::command]
fn open_support() -> Result<(), String> { open_fixed(SUPPORT_URL) }

#[tauri::command]
fn open_pawnio() -> Result<(), String> { open_fixed(PAWNIO_URL) }

/// Writes a file the user picked in a Save dialog (export profile, history, log).
#[tauri::command]
async fn save_text(path: String, contents: String) -> Result<(), String> {
    let p = allowed_file(&path)?;
    std::fs::write(p, contents).map_err(|e| e.to_string())
}

/// Reads a file the user picked in an Open dialog (import profile).
#[tauri::command]
async fn load_text(path: String) -> Result<String, String> {
    let p = allowed_file(&path)?;
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() > 2_000_000 {
        return Err("File is too large.".into());
    }
    std::fs::read_to_string(p).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(Bridge::default())
        .manage(update::Updater::default())
        .setup(|app| {
            // Safety net: the page normally shows the window itself after its first render.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(3));
                if let Some(w) = handle.get_webview_window("main") {
                    if !w.is_visible().unwrap_or(true) {
                        let _ = w.show();
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine, start_engine, save_text, load_text, open_support, open_pawnio, update::check_update, update::install_update, drivers::install_pawnio])
        .run(tauri::generate_context!())
        .expect("error while running LUMAIR");
}
