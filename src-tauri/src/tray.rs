//! The icon in the menu bar or top bar: what is on its way, and what just arrived.
use serde_json::Value;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{MenuBuilder, MenuItem, MenuItemBuilder};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Wry};

const FILES: usize = 8;
const RECENT: usize = 5;

/// One entry: its id, or "" for a line between groups, and its text.
type Line = (String, String);

pub struct Tray {
    icon: TrayIcon,
    state: Mutex<(Vec<Line>, Vec<MenuItem<Wry>>, &'static str)>,
}

/// The process that reports activity, ended with the app.
static WATCHER: Mutex<Option<Child>> = Mutex::new(None);

pub fn stop() {
    if let Some(mut c) = WATCHER.lock().unwrap().take() {
        let _ = c.kill();
    }
}

fn picture(name: &str) -> Image<'static> {
    let i = match name {
        "busy" => tauri::include_image!("icons/tray/busy.png"),
        "problem" => tauri::include_image!("icons/tray/problem.png"),
        _ => tauri::include_image!("icons/tray/idle.png"),
    };
    // macOS picks the colour itself and GNOME's bar is dark. Elsewhere the bar
    // may be light, so use one that shows on both.
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    if cfg!(target_os = "macos") || desktop.contains("GNOME") || desktop.contains("Unity") {
        return i;
    }
    let rgba = i.rgba().chunks(4).flat_map(|p| [0x1f, 0xa3, 0x7f, p[3]]).collect();
    Image::new_owned(rgba, i.width(), i.height())
}

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}

fn short(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    if name.chars().count() <= 38 {
        return name.to_string();
    }
    let start: String = name.chars().take(22).collect();
    let mut end: Vec<char> = name.chars().rev().take(14).collect();
    end.reverse();
    format!("{start}…{}", end.into_iter().collect::<String>())
}

/// The menu for a report of `cdx activity`: entries, icon and number beside it.
fn describe(report: &Value) -> (Vec<Line>, &'static str, usize) {
    let accounts: &[Value] = report.as_array().map_or(&[], |a| a);
    let list = |key: &str| -> Vec<&Value> {
        accounts.iter().filter_map(|a| a[key].as_array()).flatten().collect()
    };
    let moving = list("transfers");
    let count = |d: &str| moving.iter().filter(|t| text(t, "direction") == d).count();
    let (up, down) = (count("up"), count("down"));
    let waiting: u64 = accounts.iter().filter_map(|a| a["waiting"].as_u64()).sum();
    let problem = accounts.iter().map(|a| text(a, "error")).find(|e| !e.is_empty());
    let running = accounts.iter().any(|a| a["running"] == true);

    let summary = match (up, down) {
        (0, 0) if accounts.is_empty() => "No account yet".to_string(),
        (0, 0) if !running => "Drives are stopped".to_string(),
        (0, 0) if problem.is_some() => "Something needs attention".to_string(),
        (0, 0) => "Up to date".to_string(),
        (u, 0) => format!("Uploading {u}"),
        (0, d) => format!("Downloading {d}"),
        (u, d) => format!("Uploading {u}, downloading {d}"),
    };
    let mut lines: Vec<Line> = vec![("open".into(), summary)];
    let line = || (String::new(), String::new());
    if let Some(e) = problem {
        lines.push(("open".into(), e.lines().next().unwrap_or("").chars().take(70).collect()));
    }
    if !moving.is_empty() {
        lines.push(line());
        for t in moving.iter().take(FILES) {
            let arrow = if text(t, "direction") == "up" { "↑" } else { "↓" };
            let (done, size) = (t["done"].as_f64().unwrap_or(0.0), t["size"].as_f64().unwrap_or(0.0));
            let part = if size > 0.0 { format!("   {:.0}%", (100.0 * done / size).min(100.0)) } else { String::new() };
            lines.push(("open".into(), format!("{arrow}  {}{part}", short(text(t, "path")))));
        }
        let more = (moving.len().saturating_sub(FILES)) as u64 + waiting;
        if more > 0 {
            lines.push(("open".into(), format!("and {more} more")));
        }
    }
    let mut recent = list("recent");
    recent.sort_by(|a, b| text(b, "ended").cmp(text(a, "ended")));
    if !recent.is_empty() {
        lines.push(line());
        for t in recent.iter().take(RECENT) {
            let what = match (text(t, "error").is_empty(), text(t, "direction")) {
                (true, "up") => "✓  Uploaded",
                (true, _) => "✓  Downloaded",
                (false, "up") => "!  Could not upload",
                (false, _) => "!  Could not download",
            };
            lines.push(("open".into(), format!("{what} {}", short(text(t, "path")))));
        }
    }
    lines.push(line());
    for a in accounts.iter().filter(|a| a["running"] == true) {
        lines.push((format!("drive:{}", text(a, "name")), format!("Open {} folder", text(a, "name"))));
    }
    lines.push(("open".into(), "Open Cloud-Drive-X".into()));
    lines.push(("quit".into(), "Quit".into()));
    let icon = if up + down > 0 {
        "busy"
    } else if problem.is_some() {
        "problem"
    } else {
        "idle"
    };
    (lines, icon, up + down)
}

impl Tray {
    fn new(app: &AppHandle) -> tauri::Result<Self> {
        let mut b = TrayIconBuilder::with_id("activity").icon(picture("idle")).icon_as_template(true).tooltip("Cloud-Drive-X");
        if let Some(dir) = std::env::var_os("XDG_RUNTIME_DIR") {
            // The top bar reads the picture from here, also from a Flatpak.
            let mut dir = std::path::PathBuf::from(dir);
            if let Some(id) = std::env::var_os("FLATPAK_ID") {
                dir = dir.join("app").join(id);
            }
            b = b.temp_dir_path(dir.join("cloud-drive-x-icon"));
        }
        let icon = b
            .on_menu_event(|app, e| match e.id().as_ref() {
                "quit" => app.exit(0),
                "open" => crate::show(app),
                id => {
                    if let Some(name) = id.strip_prefix("drive:") {
                        let args = vec!["open".to_string(), name.to_string()];
                        std::thread::spawn(move || crate::run(args));
                    }
                }
            })
            .build(app)?;
        Ok(Tray { icon, state: Mutex::new((vec![], vec![], "idle")) })
    }

    fn show(&self, app: &AppHandle, report: &Value) -> tauri::Result<()> {
        let (lines, icon, count) = describe(report);
        let mut state = self.state.lock().unwrap();
        let same = state.0.len() == lines.len() && state.0.iter().zip(&lines).all(|(a, b)| a.0 == b.0);
        if same {
            // Change the words only, so that an open menu stays open.
            let words = lines.iter().zip(&state.0).filter(|(l, _)| !l.0.is_empty());
            for ((new, old), item) in words.zip(&state.1) {
                if new.1 != old.1 {
                    item.set_text(&new.1)?;
                }
            }
        } else {
            let mut menu = MenuBuilder::new(app);
            state.1.clear();
            for (id, words) in &lines {
                if id.is_empty() {
                    menu = menu.separator();
                    continue;
                }
                let item = MenuItemBuilder::with_id(id, words).build(app)?;
                menu = menu.item(&item);
                state.1.push(item);
            }
            self.icon.set_menu(Some(menu.build()?))?;
        }
        state.0 = lines;
        if state.2 != icon {
            state.2 = icon;
            self.icon.set_icon_with_as_template(Some(picture(icon)), true)?;
        }
        self.icon.set_title(Some(if count > 0 { count.to_string() } else { String::new() }))
    }
}

/// Adds the icon and keeps it up to date. False if this desktop can't show one.
pub fn start(app: &AppHandle) -> bool {
    // On Linux the library behind it is looked up now, and panics if missing.
    let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| Tray::new(app)));
    let Ok(Ok(tray)) = made else { return false };
    let tray: &'static Tray = Box::leak(Box::new(tray));
    let _ = tray.show(app, &Value::Null);
    let app = app.clone();
    std::thread::spawn(move || loop {
        let child = crate::engine().ok().and_then(|cdx| {
            Command::new(cdx).args(["--json", "activity", "--watch"]).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()
        });
        if let Some(mut child) = child {
            let out = child.stdout.take();
            *WATCHER.lock().unwrap() = Some(child);
            for line in out.into_iter().flat_map(|o| BufReader::new(o).lines()).map_while(Result::ok) {
                if let Ok(report) = serde_json::from_str::<Value>(&line) {
                    let handle = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        let _ = tray.show(&handle, &report);
                    });
                }
            }
            if let Some(mut c) = WATCHER.lock().unwrap().take() {
                let _ = c.wait();
            }
        }
        std::thread::sleep(Duration::from_secs(5)); // such as after an update of cdx
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn menu_says_what_is_moving() {
        let (lines, icon, count) = describe(&json!([
            {"name": "work", "running": true, "waiting": 2, "error": "",
             "transfers": [{"path": "a/report.pdf", "direction": "up", "size": 200, "done": 90}, {"path": "b.mov", "direction": "down", "size": -1, "done": 5}],
             "recent": [{"path": "old.txt", "direction": "up", "ended": "2026-01-01T10:00:00Z"}, {"path": "new.txt", "direction": "down", "ended": "2026-01-01T11:00:00Z", "error": "full"}]},
            {"name": "home", "running": false, "waiting": 0, "error": "", "transfers": [], "recent": []}
        ]));
        let words: Vec<&str> = lines.iter().map(|l| l.1.as_str()).collect();
        assert_eq!((icon, count), ("busy", 2));
        assert_eq!(words, ["Uploading 1, downloading 1", "", "↑  report.pdf   45%", "↓  b.mov", "and 2 more", "",
            "!  Could not download new.txt", "✓  Uploaded old.txt", "", "Open work folder", "Open Cloud-Drive-X", "Quit"]);
    }

    #[test]
    fn quiet_states() {
        let one = |running, error: &str| json!([{"name": "a", "running": running, "error": error, "transfers": [], "recent": []}]);
        let first = |v: &Value| { let (l, i, _) = describe(v); (l[0].1.clone(), i) };
        assert_eq!(first(&json!([])), ("No account yet".into(), "idle"));
        assert_eq!(first(&one(true, "")), ("Up to date".into(), "idle"));
        assert_eq!(first(&one(false, "")), ("Drives are stopped".into(), "idle"));
        assert_eq!(first(&one(true, "disk full")), ("Something needs attention".into(), "problem"));
        assert_eq!(short(&"é".repeat(60)).chars().count(), 37);
    }
}
