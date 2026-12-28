#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::Value;
use std::path::PathBuf;
use std::process::Command;
use tauri::Manager;

/// Everything the window can do is one of these cdx commands.
const ALLOWED: &[&str] = &[
    "login", "logout", "status", "ls", "free", "keep", "unkeep", "link", "mirror", "limit",
    "autostart", "open", "up", "down", "sync", "copy", "menu",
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

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![cdx])
        .run(tauri::generate_context!())
        .expect("could not start Cloud-Drive-X");
}
