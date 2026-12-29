#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::Value;
use std::io::{BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};

#[cfg(target_os = "linux")]
mod bar;
mod tray;

/// Whether this desktop shows our icon.
static ICON: AtomicBool = AtomicBool::new(false);

/// Everything the window can do is one of these cdx commands.
const ALLOWED: &[&str] = &[
    "login", "logout", "status", "ls", "free", "delete", "keep", "unkeep", "link", "limit", "parallel", "speed",
    "autostart", "open", "up", "down", "sync", "copy", "migrate", "cancel", "download", "pause", "resume", "menu", "activity", "update", "history", "trash",
];

fn engine() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(exe.with_file_name("cdx"))
}

fn run(args: Vec<String>) -> Result<Value, String> {
    if !args.first().is_some_and(|a| ALLOWED.contains(&a.as_str())) {
        return Err("unknown action".into());
    }
    if args[0] == "login" {
        return login(&args);
    }
    let _copy = (args[0] == "copy").then(Copying::new);
    let out = command(&args)?.output().map_err(no_engine)?;
    answer(out.status.success(), &out.stdout, &String::from_utf8_lossy(&out.stderr))
}

/// How many copies this app runs. They would end with it.
static COPIES: AtomicUsize = AtomicUsize::new(0);
struct Copying;
impl Copying {
    fn new() -> Self {
        COPIES.fetch_add(1, Ordering::Relaxed);
        Copying
    }
}
impl Drop for Copying {
    fn drop(&mut self) {
        COPIES.fetch_sub(1, Ordering::Relaxed);
    }
}

fn command(args: &[String]) -> Result<Command, String> {
    let mut c = Command::new(engine()?);
    c.arg("--json").args(args);
    Ok(c)
}

fn no_engine(e: std::io::Error) -> String {
    format!("Could not start the cdx engine: {e}")
}

fn answer(ok: bool, out: &[u8], err: &str) -> Result<Value, String> {
    let text = String::from_utf8_lossy(out);
    let value: Value = serde_json::from_str(text.trim())
        .map_err(|_| err.lines().last().unwrap_or("cdx gave no answer").to_string())?;
    if ok {
        return Ok(value);
    }
    Err(value["error"].as_str().unwrap_or("Something went wrong").to_string())
}

/// The sign-in that waits for the browser, and the address it opened.
static LOGIN: Mutex<Option<(Child, String)>> = Mutex::new(None);

fn login(args: &[String]) -> Result<Value, String> {
    login_cancel(); // only one can wait for the browser's answer
    let mut child = command(args)?
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(no_engine)?;
    let (mut stdout, stderr, id) = (child.stdout.take().unwrap(), child.stderr.take().unwrap(), child.id());
    *LOGIN.lock().unwrap() = Some((child, String::new()));
    let messages = std::thread::spawn(move || {
        let mut all = String::new();
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if line.starts_with("http") {
                if let Some((c, url)) = LOGIN.lock().unwrap().as_mut() {
                    if c.id() == id {
                        *url = line.clone();
                    }
                }
            }
            all.push_str(&line);
            all.push('\n');
        }
        all
    });
    let mut out = Vec::new();
    let _ = stdout.read_to_end(&mut out);
    let err = messages.join().unwrap_or_default();
    let mine = {
        let mut l = LOGIN.lock().unwrap();
        if l.as_ref().is_some_and(|(c, _)| c.id() == id) { l.take() } else { None }
    };
    let Some((mut child, _)) = mine else { return Err("cancelled".into()) };
    let ok = child.wait().map_err(|e| e.to_string())?.success();
    answer(ok, &out, &err)
}

#[tauri::command]
fn login_cancel() {
    if let Some((mut c, _)) = LOGIN.lock().unwrap().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

/// Opens the sign-in page once more, for a browser tab that was closed.
#[tauri::command]
fn login_again() -> Result<(), String> {
    let url = LOGIN.lock().unwrap().as_ref().map(|l| l.1.clone()).unwrap_or_default();
    if url.is_empty() {
        return Err("The sign-in page is not ready yet".into());
    }
    browse(&url)
}

#[tauri::command]
fn privacy() -> Result<(), String> {
    browse("https://cdx.meta-thinking.net/privacy.html")
}

/// What to do when a company only lets an admin approve apps.
#[tauri::command]
fn work_help() -> Result<(), String> {
    browse("https://cdx.meta-thinking.net/work")
}

fn browse(url: &str) -> Result<(), String> {
    let open = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
    let mut c = Command::new(open).arg(url).spawn().map_err(|e| e.to_string())?;
    std::thread::spawn(move || c.wait());
    Ok(())
}

#[tauri::command]
async fn cdx(app: AppHandle, args: Vec<String>) -> Result<Value, String> {
    let signing_in = args.first().is_some_and(|a| a == "login");
    let r = tauri::async_runtime::spawn_blocking(move || run(args))
        .await
        .map_err(|e| e.to_string())?;
    if signing_in && !matches!(&r, Err(e) if e == "cancelled") {
        show(&app); // back from the browser
    }
    r
}

/// Brings the window back, also after it was closed to the menu bar.
fn show(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// When the program file was written.
fn built() -> Option<std::time::SystemTime> {
    std::fs::metadata(std::env::current_exe().ok()?).ok()?.modified().ok()
}
static STARTED: std::sync::OnceLock<Option<std::time::SystemTime>> = std::sync::OnceLock::new();

/// Whether a newer version was installed while this one runs.
#[tauri::command]
fn newer() -> bool {
    if std::env::var_os("FLATPAK_ID").is_some() {
        return std::path::Path::new("/app/.updated").exists(); // Flatpak leaves this in the replaced version
    }
    matches!((built(), STARTED.get()), (Some(now), Some(Some(then))) if now > *then)
}

/// Opened again while it runs. If a newer version was installed meanwhile, that
/// one takes over; otherwise the window comes back.
fn opened(app: &AppHandle) {
    if newer() && COPIES.load(Ordering::Relaxed) == 0 {
        return restart(app.clone());
    }
    show(app);
}

/// Ends app windows of another version, which would keep this one from opening.
/// Drives are left alone: cdx moves them once their uploads are done.
#[cfg(target_os = "linux")]
fn replace_older() {
    const END: &str = r#"flatpak ps --columns=instance,child-pid,application,commit | while read -r i p a c; do
        [ "$a" = "$0" ] || continue
        case "$1" in "$c"*) continue ;; esac
        case "$(tr '\0' ' ' < "/proc/$p/cmdline")" in *cdx*) ;; *cloud-drive-x*) flatpak kill "$i"; sleep 0.5 ;; esac
    done"#;
    let Ok(id) = std::env::var("FLATPAK_ID") else { return };
    let info = std::fs::read_to_string("/.flatpak-info").unwrap_or_default();
    let Some(mine) = info.lines().find_map(|l| l.strip_prefix("app-commit=")) else { return };
    let _ = Command::new("flatpak-spawn")
        .args(["--host", "sh", "-c", END, &id, mine])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .status();
}

#[tauri::command]
fn restart(app: AppHandle) {
    // Nothing of this version may be left when the next one opens.
    tray::stop();
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_secs(6));
        std::process::exit(0);
    });
    // This sandbox only ever sees the version it was started with.
    if let Ok(id) = std::env::var("FLATPAK_ID") {
        let next = Command::new("flatpak-spawn")
            .args(["--host", "sh", "-c", "sleep 2; exec flatpak run \"$0\"", &id])
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .spawn();
        if next.is_ok() {
            std::thread::sleep(std::time::Duration::from_millis(500)); // until the host has it
            app.exit(0);
        }
        return;
    }
    app.request_restart();
}

/// The last answer about new versions, null before the first.
static UPDATE: Mutex<Value> = Mutex::new(Value::Null);

/// Asks for a new version now. Installing is left to the user.
#[tauri::command]
async fn look_for_update(app: AppHandle, now: bool) -> Result<Value, String> {
    if !now {
        return Ok(UPDATE.lock().unwrap().clone());
    }
    tauri::async_runtime::spawn_blocking(move || check_update(&app)).await.map_err(|e| e.to_string())?
}

fn check_update(app: &AppHandle) -> Result<Value, String> {
    let v = run(["update", "--check", "--notify"].map(String::from).to_vec())?;
    *UPDATE.lock().unwrap() = v.clone();
    let _ = app.emit("update", &v);
    #[cfg(target_os = "linux")]
    tray::tell_update(&v);
    Ok(v)
}

/// What is new in the version that is ready.
#[tauri::command]
fn news() -> Result<(), String> {
    let url = UPDATE.lock().unwrap()["news"].as_str().unwrap_or_default().to_string();
    if !url.starts_with("https://github.com/heshamh96/") {
        return Err("No news yet".into());
    }
    browse(&url)
}

/// The trash on the website of a cloud. The address comes from cdx.
#[tauri::command]
fn open_trash(url: String) -> Result<(), String> {
    let host = url.strip_prefix("https://").and_then(|u| u.split('/').next()).unwrap_or_default();
    if !["drive.google.com", "onedrive.live.com", "www.office.com"].contains(&host) && !(host.ends_with(".sharepoint.com") && !host.contains('@')) {
        return Err("This address is not known".into());
    }
    browse(&url)
}

/// The buttons of the panel under the icon that are not a cdx command.
#[tauri::command]
fn panel(app: AppHandle, action: String) {
    tray::hide(&app);
    match action.as_str() {
        "open" => show(&app),
        "update" => {
            show(&app);
            let _ = app.emit_to("main", "ask-update", ());
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

/// The file that opens the app at login, with only its icon showing.
fn login_file() -> Result<(PathBuf, String), String> {
    let home = PathBuf::from(std::env::var_os("HOME").ok_or("no home folder")?);
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe = exe.to_string_lossy();
    if cfg!(target_os = "macos") {
        let exe = exe.replace('&', "&amp;").replace('<', "&lt;");
        return Ok((home.join("Library/LaunchAgents/net.meta-thinking.cloud-drive-x.plist"), format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>net.meta-thinking.cloud-drive-x</string>
  <key>ProgramArguments</key><array><string>{exe}</string><string>--hidden</string></array>
  <key>RunAtLoad</key><true/>
  <key>AssociatedBundleIdentifiers</key><string>net.meta-thinking.cloud-drive-x</string>
</dict></plist>
"#)));
    }
    let start = match std::env::var("FLATPAK_ID") {
        Ok(id) => format!("flatpak run {id}"),
        Err(_) => format!("\"{exe}\""),
    };
    Ok((home.join(".config/autostart/net.meta_thinking.CloudDriveX.desktop"),
        format!("[Desktop Entry]\nType=Application\nName=Cloud-Drive-X\nExec={start} --hidden\nIcon=net.meta_thinking.CloudDriveX\n")))
}

/// Reads or changes whether the app opens at login: "on", "off", or "blocked"
/// when it was turned off in macOS' own settings.
#[tauri::command]
fn at_login(on: Option<bool>) -> Result<&'static str, String> {
    let (path, body) = login_file()?;
    match on {
        Some(true) => {
            std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
            std::fs::write(&path, body).map_err(|e| e.to_string())?;
        }
        Some(false) if path.exists() => std::fs::remove_file(&path).map_err(|e| e.to_string())?,
        _ => {}
    }
    if !path.exists() {
        return Ok("off");
    }
    if cfg!(target_os = "macos") {
        let out = Command::new(engine()?.with_file_name("cdx-files")).arg("login-status").arg(&path).output();
        if out.is_ok_and(|o| o.stdout.starts_with(b"blocked")) {
            return Ok("blocked");
        }
    }
    Ok("on")
}

/// Opens the page of System Settings that lists what starts at login.
#[tauri::command]
fn login_settings() -> Result<(), String> {
    let mut c = Command::new(engine()?.with_file_name("cdx-files")).args(["login-settings", "."]).spawn().map_err(|e| e.to_string())?;
    std::thread::spawn(move || c.wait());
    Ok(())
}

fn main() {
    let has = |flag: &str| std::env::args().any(|a| a == flag);
    #[cfg(target_os = "linux")]
    if has("--panel") {
        return bar::main();
    }
    let _ = STARTED.set(built());
    let hidden = has("--hidden");
    #[cfg(target_os = "linux")]
    replace_older();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| opened(app)))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![cdx, login_again, login_cancel, privacy, at_login, panel, newer, restart, login_settings, work_help, look_for_update, news, open_trash])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            if hidden {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }
            if !hidden {
                show(app.handle());
            }
            tray::start(app.handle(), move |app, icon| {
                ICON.store(icon, Ordering::Relaxed);
                if hidden && !icon {
                    show(app);
                }
            });
            // After an update, running drives move to the new version, and those that
            // upload at the moment follow once they are done.
            std::thread::spawn(|| loop {
                let _ = run(vec!["up".into(), "--running".into()]);
                std::thread::sleep(std::time::Duration::from_secs(60));
            });
            let app = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(15)); // the network may still be coming up
                loop {
                    let wait = if check_update(&app).is_ok() { 6 * 3600 } else { 900 };
                    std::thread::sleep(std::time::Duration::from_secs(wait));
                }
            });
            Ok(())
        })
        .on_window_event(|w, e| {
            if w.label() == "panel" {
                if let WindowEvent::Focused(false) = e {
                    tray::hide(w.app_handle());
                }
                return;
            }
            // Closing the window leaves the icon, which has Quit.
            if let (WindowEvent::CloseRequested { api, .. }, true) = (e, ICON.load(Ordering::Relaxed)) {
                api.prevent_close();
                let _ = w.hide();
                #[cfg(target_os = "macos")]
                let _ = w.app_handle().set_activation_policy(tauri::ActivationPolicy::Accessory);
            }
        })
        .build(tauri::generate_context!())
        .expect("could not start Cloud-Drive-X");
    app.run(|_app, e| match e {
        RunEvent::Exit => {
            login_cancel();
            tray::stop();
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => opened(_app),
        _ => {}
    });
}
