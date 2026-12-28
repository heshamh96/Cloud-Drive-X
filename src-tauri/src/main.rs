#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::Value;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};

mod tray;

/// Whether this desktop shows our icon.
static ICON: AtomicBool = AtomicBool::new(false);

/// Everything the window can do is one of these cdx commands.
const ALLOWED: &[&str] = &[
    "login", "logout", "status", "ls", "free", "keep", "unkeep", "link", "mirror", "limit",
    "autostart", "open", "up", "down", "sync", "copy", "menu", "activity",
];

fn engine() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(exe.with_file_name("cdx"))
}

fn run(args: Vec<String>) -> Result<Value, String> {
    if !args.first().is_some_and(|a| ALLOWED.contains(&a.as_str())) {
        return Err("unknown action".into());
    }
    let out = Command::new(engine()?)
        .arg("--json")
        .args(&args)
        .output()
        .map_err(|e| format!("Could not start the cdx engine: {e}"))?;
    let text = String::from_utf8_lossy(&out.stdout);
    let value: Value = serde_json::from_str(text.trim()).map_err(|_| {
        let err = String::from_utf8_lossy(&out.stderr);
        err.lines().last().unwrap_or("cdx gave no answer").to_string()
    })?;
    if out.status.success() {
        return Ok(value);
    }
    Err(value["error"].as_str().unwrap_or("Something went wrong").to_string())
}

#[tauri::command]
async fn cdx(args: Vec<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || run(args))
        .await
        .map_err(|e| e.to_string())?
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
    let hidden = std::env::args().any(|a| a == "--hidden");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![cdx, at_login, panel])
        .setup(move |app| {
            let icon = tray::start(app.handle());
            ICON.store(icon, Ordering::Relaxed);
            if hidden && icon {
                #[cfg(target_os = "macos")]
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            } else {
                show(app.handle());
            }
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
        RunEvent::Exit => tray::stop(),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show(_app),
        _ => {}
    });
}
