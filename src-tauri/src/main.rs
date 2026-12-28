#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::Value;
use std::io::{BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};

#[cfg(target_os = "linux")]
mod bar;
mod tray;

/// Whether this desktop shows our icon.
static ICON: AtomicBool = AtomicBool::new(false);

/// Everything the window can do is one of these cdx commands.
const ALLOWED: &[&str] = &[
    "login", "logout", "status", "ls", "free", "delete", "keep", "unkeep", "link", "limit", "parallel", "speed",
    "autostart", "open", "up", "down", "sync", "copy", "migrate", "cancel", "download", "pause", "resume", "menu", "activity",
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
    let out = command(&args)?.output().map_err(no_engine)?;
    answer(out.status.success(), &out.stdout, &String::from_utf8_lossy(&out.stderr))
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
    matches!((built(), STARTED.get()), (Some(now), Some(Some(then))) if now > *then)
}

#[tauri::command]
fn restart(app: AppHandle) {
    app.request_restart();
}

/// The buttons of the panel under the icon that are not a cdx command.
#[tauri::command]
fn panel(app: AppHandle, action: String) {
    tray::hide(&app);
    match action.as_str() {
        "open" => show(&app),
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

/// Reads or changes whether the app opens at login.
#[tauri::command]
fn at_login(on: Option<bool>) -> Result<bool, String> {
    let (path, body) = login_file()?;
    match on {
        Some(true) => {
            std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
            std::fs::write(&path, body).map_err(|e| e.to_string())?;
        }
        Some(false) if path.exists() => std::fs::remove_file(&path).map_err(|e| e.to_string())?,
        _ => {}
    }
    Ok(path.exists())
}

fn main() {
    let has = |flag: &str| std::env::args().any(|a| a == flag);
    #[cfg(target_os = "linux")]
    if has("--panel") {
        return bar::main();
    }
    let _ = STARTED.set(built());
    let hidden = has("--hidden");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![cdx, login_again, login_cancel, privacy, at_login, panel, newer, restart])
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
            // After an update, running drives move to the new version once idle.
            std::thread::spawn(|| loop {
                let _ = run(vec!["up".into(), "--running".into()]);
                std::thread::sleep(std::time::Duration::from_secs(900));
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
        RunEvent::Reopen { .. } => show(_app),
        _ => {}
    });
}
