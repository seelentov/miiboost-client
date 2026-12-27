// Mii Boost desktop: the phone app's screens (Expo web export in ../web) in a Tauri window.
// The tunnel itself runs in mii-helper (../helper), a root daemon / Windows service; the commands
// below relay to it over a local socket (Linux, macOS) or named pipe (Windows).
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};

#[cfg(windows)]
const PIPE: &str = r"\\.\pipe\MiiBoostHelper";
#[cfg(target_os = "linux")]
const SOCK: &str = "/run/miiboost.sock";
#[cfg(target_os = "macos")]
const SOCK: &str = "/var/run/miiboost.sock";

const NO_HELPER: &str = "Служба подключения Mii Boost не запущена. Переустановите приложение или перезагрузите компьютер";

/// One request, one JSON line back; "error" in the answer becomes Err.
fn helper(req: Value) -> Result<Value, String> {
    let line = format!("{}\n", req);
    #[cfg(windows)]
    let stream = std::fs::OpenOptions::new().read(true).write(true).open(PIPE);
    #[cfg(unix)]
    let stream = std::os::unix::net::UnixStream::connect(SOCK);
    let mut stream = stream.map_err(|_| NO_HELPER.to_string())?;
    stream.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
    let mut answer = String::new();
    BufReader::new(stream).read_line(&mut answer).map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&answer).map_err(|_| NO_HELPER.to_string())?;
    match v.get("error").and_then(|e| e.as_str()) {
        Some(e) => Err(e.to_string()),
        None => Ok(v),
    }
}

async fn helper_async(req: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || helper(req)).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
struct Info {
    os: &'static str,
    os_version: String,
    arch: &'static str,
    device_id: String,
    version: String,
}

/// "win-" / "mac-" / "lnx-" + 32 hex of sha256 of the OS machine id: stable across reinstalls
/// (so the login comes back) and the raw machine id never leaves the computer.
fn device_id() -> String {
    let (prefix, id) = (
        if cfg!(windows) { "win" } else if cfg!(target_os = "macos") { "mac" } else { "lnx" },
        machine_uid::get().unwrap_or_default(),
    );
    let digest = Sha256::digest(format!("miiboost:{id}").as_bytes());
    let hex: String = digest.iter().take(16).map(|b| format!("{b:02x}")).collect();
    format!("{prefix}-{hex}")
}

#[tauri::command]
fn device_info(app: tauri::AppHandle) -> Info {
    let os = if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" };
    let i = os_info::get();
    let os_version = match os {
        "linux" => format!("{} {}", i.os_type(), i.version()),
        _ => i.version().to_string(),
    };
    Info { os, os_version, arch: std::env::consts::ARCH, device_id: device_id(), version: app.package_info().version.to_string() }
}

/// macOS: installs (or updates) the helper on the first connect; the system asks for the admin password.
/// Windows and Linux: the installer did it, so this only checks that the service answers.
#[tauri::command]
async fn tunnel_prepare(app: tauri::AppHandle) -> Result<bool, String> {
    let want = app.package_info().version.to_string();
    let have = helper_async(json!({"cmd": "version"})).await.ok().and_then(|v| v["version"].as_str().map(String::from));
    if have.as_deref() == Some(want.as_str()) {
        return Ok(true);
    }
    #[cfg(target_os = "macos")]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let bin = exe.with_file_name("mii-helper");
        let path = bin.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!(
            "do shell script quoted form of \"{path}\" & \" install\" with prompt \"Mii Boost устанавливает службу подключения. Это нужно один раз.\" with administrator privileges"
        );
        let ok = tauri::async_runtime::spawn_blocking(move || {
            std::process::Command::new("osascript").args(["-e", &script]).status().map(|s| s.success()).unwrap_or(false)
        })
        .await
        .unwrap_or(false);
        if !ok {
            return Ok(false); // the user closed the password dialog
        }
        for _ in 0..30 {
            if helper_async(json!({"cmd": "version"})).await.is_ok() {
                return Ok(true);
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
        return Err(NO_HELPER.to_string());
    }
    #[cfg(not(target_os = "macos"))]
    {
        // an older helper still works; the installer of the new version replaces it
        if have.is_some() {
            return Ok(true);
        }
        Err(NO_HELPER.to_string())
    }
}

#[tauri::command]
async fn tunnel_up(config: String, sites_mode: String, sites: Vec<String>, apps_mode: String, apps: Vec<String>) -> Result<(), String> {
    // split tunneling: by site (helper/sites.go) and, on Windows, by program (helper/split_windows.go)
    let req = json!({"cmd": "up", "config": config, "sites_mode": sites_mode, "sites": sites, "apps_mode": apps_mode, "apps": apps});
    helper_async(req).await.map(|_| ())
}

/// Windows: programs to pick for split tunneling, [{pkg: path of the .exe, label, icon}].
#[tauri::command]
async fn list_apps() -> Result<Value, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(|| {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", include_str!("../windows/list-apps.ps1")])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    Ok(json!([]))
}

/// Windows: a program that is not in the list, picked as a file; null when the dialog is closed.
#[tauri::command]
async fn pick_app() -> Option<String> {
    #[cfg(windows)]
    return rfd::AsyncFileDialog::new().add_filter("Программы", &["exe"]).pick_file().await.map(|f| f.path().to_string_lossy().into_owned());
    #[cfg(not(windows))]
    None
}

#[tauri::command]
async fn tunnel_down() -> Result<(), String> {
    helper_async(json!({"cmd": "down"})).await.map(|_| ())
}

#[tauri::command]
async fn tunnel_status() -> Value {
    // no helper = not connected; the error shows up on "Подключить"
    helper_async(json!({"cmd": "status"})).await.unwrap_or_else(|_| json!({"connected": false, "rxBytes": 0, "txBytes": 0, "lastHandshakeMs": 0}))
}

/// Round trip to host:443 = the TCP connect time (the webview opens a fresh connection per fetch,
/// so timing a request there counts connect + TLS too).
#[tauri::command]
async fn ping(host: String) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<u64, String> {
        use std::net::{TcpStream, ToSocketAddrs};
        let addr = (host.as_str(), 443).to_socket_addrs().map_err(|e| e.to_string())?.next().ok_or_else(|| "no address".to_string())?;
        let t0 = std::time::Instant::now();
        TcpStream::connect_timeout(&addr, std::time::Duration::from_secs(5)).map_err(|e| e.to_string())?;
        Ok(t0.elapsed().as_millis() as u64)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Tray: status, connect/disconnect, open, quit. Closing the window only hides it (the tunnel lives in
/// the helper anyway); "Выход" quits the app and leaves the tunnel as it is, like closing did before.
fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let status = MenuItem::with_id(app, "status", "Отключено", false, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "Подключить", true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Открыть Mii Boost", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&status, &toggle, &PredefinedMenuItem::separator(app)?, &open, &quit])?;
    let connected = Arc::new(AtomicBool::new(false));
    let on = connected.clone();
    let tray = TrayIconBuilder::with_id("main")
        // macOS: a black template glyph the menu bar recolors for light/dark; elsewhere the blue mark without the square
        .icon_templated(tauri::image::Image::from_bytes(if cfg!(target_os = "macos") {
            include_bytes!("../icons/tray-template.png").as_slice()
        } else {
            include_bytes!("../icons/tray.png").as_slice()
        })?)
        .tooltip("Mii Boost")
        .menu(&menu)
        // macOS: the menu on click, like other menu bar apps; Windows: left click opens the window, right the menu
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(move |app, e| match e.id().as_ref() {
            "toggle" if on.load(Ordering::Relaxed) => {
                tauri::async_runtime::spawn(helper_async(json!({"cmd": "down"})));
            }
            // the config comes from the API on the JS side: Connect runs the same flow as its button
            "toggle" => {
                let _ = app.emit("onTrayConnect", ());
            }
            "open" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                if !cfg!(target_os = "macos") {
                    show_main(tray.app_handle());
                }
            }
        })
        .build(app)?;
    // own poll, not the webview's: a hidden webview throttles its timers
    let handle = app.handle().clone();
    std::thread::spawn(move || {
        let mut last = None;
        loop {
            let c = helper(json!({"cmd": "status"})).ok().and_then(|v| v["connected"].as_bool()).unwrap_or(false);
            if last != Some(c) {
                last = Some(c);
                connected.store(c, Ordering::Relaxed);
                let _ = status.set_text(if c { "Подключено" } else { "Отключено" });
                let _ = toggle.set_text(if c { "Отключить" } else { "Подключить" });
                let _ = tray.set_tooltip(Some(if c { "Mii Boost — подключено" } else { "Mii Boost — отключено" }));
                let _ = handle.emit("onStateChange", json!({"connected": c}));
            }
            std::thread::sleep(std::time::Duration::from_secs(2));
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // a second launch (desktop shortcut while hidden in the tray) brings the running window back
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![device_info, tunnel_prepare, tunnel_up, tunnel_down, tunnel_status, ping, list_apps, pick_app])
        .setup(|app| Ok(setup_tray(app)?))
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while running Mii Boost")
        .run(|_app, _e| {
            // macOS: a click on the Dock icon brings the hidden window back
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _e {
                show_main(_app);
            }
        });
}
