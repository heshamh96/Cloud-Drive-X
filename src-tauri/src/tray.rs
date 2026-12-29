//! The icon in the menu bar or top bar: what is on its way, and what just arrived.
use serde_json::Value;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::image::Image;
use tauri::menu::{IconMenuItem, IconMenuItemBuilder, MenuBuilder};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager, Wry};

const FILES: usize = 8;
const RECENT: usize = 5;

/// One entry: its id, or "" for a line between groups, its text, and whose logo it has.
type Line = (String, String, String);

pub struct Tray {
    icon: TrayIcon,
    state: Mutex<(Vec<Line>, Vec<IconMenuItem<Wry>>, &'static str)>,
}

/// The process that reports activity, ended with the app.
static WATCHER: Mutex<Option<Child>> = Mutex::new(None);

pub fn stop() {
    if let Some(mut c) = WATCHER.lock().unwrap().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
    #[cfg(target_os = "linux")]
    end_panel();
}

pub fn picture(name: &str) -> Image<'static> {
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
    let rgba = i.rgba().chunks(4).flat_map(|p| [0x3b, 0x82, 0xf6, p[3]]).collect();
    Image::new_owned(rgba, i.width(), i.height())
}

fn logo(provider: &str) -> Option<Image<'static>> {
    match provider {
        "google" => Some(tauri::include_image!("icons/tray/google.png")),
        "onedrive" => Some(tauri::include_image!("icons/tray/onedrive.png")),
        _ => None,
    }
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
pub fn describe(report: &Value) -> (Vec<Line>, &'static str, usize) {
    let accounts: &[Value] = report.as_array().map_or(&[], |a| a);
    let list = |key: &str| -> Vec<(&Value, &str)> {
        accounts.iter().flat_map(|a| a[key].as_array().into_iter().flatten().map(|t| (t, text(a, "provider")))).collect()
    };
    let moving = list("transfers");
    let count = |d: &str| moving.iter().filter(|(t, _)| text(t, "direction") == d && t["paused"] != true && t["waiting"] != true).count();
    let (up, down) = (count("up"), count("down"));
    let waiting: u64 = accounts.iter().filter_map(|a| a["waiting"].as_u64()).sum();
    let problem = accounts.iter().map(|a| text(a, "error")).find(|e| !e.is_empty());
    let running = accounts.iter().any(|a| a["running"] == true);
    let paused = running && accounts.iter().filter(|a| a["running"] == true).all(|a| a["paused"] == true);
    let offline = accounts.iter().any(|a| a["running"] == true && a["paused"] != true && a["offline"] == true);

    let summary = match (up, down) {
        (0, 0) if accounts.is_empty() => "No account yet".to_string(),
        (0, 0) if !running => "Drives are stopped".to_string(),
        (0, 0) if paused => "Paused".to_string(),
        (0, 0) if offline => "No internet".to_string(),
        (0, 0) if problem.is_some() => "Something needs attention".to_string(),
        (0, 0) => "Up to date".to_string(),
        (u, 0) => format!("Uploading {u}"),
        (0, d) => format!("Downloading {d}"),
        (u, d) => format!("Uploading {u}, downloading {d}"),
    };
    let mut lines: Vec<Line> = vec![("open".into(), summary, String::new())];
    let line = || (String::new(), String::new(), String::new());
    if let Some(e) = problem {
        lines.push(("open".into(), e.lines().next().unwrap_or("").chars().take(70).collect(), String::new()));
    }
    if !moving.is_empty() {
        lines.push(line());
        for (t, provider) in moving.iter().take(FILES) {
            let what = if t["paused"] == true { "Paused" } else if t["waiting"] == true { "Waiting" } else if text(t, "direction") == "up" { "Uploading" } else { "Downloading" };
            let (done, size) = (t["done"].as_f64().unwrap_or(0.0), t["size"].as_f64().unwrap_or(0.0));
            let part = if size > 0.0 { format!("  {:.0}%", (100.0 * done / size).min(100.0)) } else { String::new() };
            lines.push(("open".into(), format!("{what}  {}{part}", short(text(t, "path"))), provider.to_string()));
        }
        let more = (moving.len().saturating_sub(FILES)) as u64 + waiting;
        if more > 0 {
            lines.push(("open".into(), format!("and {more} more"), String::new()));
        }
    }
    let mut recent = list("recent");
    recent.sort_by(|a, b| text(b.0, "ended").cmp(text(a.0, "ended")));
    if !recent.is_empty() {
        lines.push(line());
        for (t, provider) in recent.iter().take(RECENT) {
            let what = match (text(t, "error").is_empty(), text(t, "direction")) {
                (true, _) if t["partial"] == true => "– Partly downloaded ",
                (true, "up") => "✓ Uploaded ",
                (true, _) => "✓ Downloaded ",
                (false, "up") => "! Could not upload ",
                (false, _) => "! Could not download ",
            };
            lines.push(("open".into(), format!("{what} {}", short(text(t, "path"))), provider.to_string()));
        }
    }
    lines.push(line());
    for a in accounts.iter().filter(|a| a["running"] == true) {
        lines.push((format!("drive:{}", text(a, "name")), format!("Open {} folder", text(a, "name")), text(a, "provider").into()));
    }
    if running {
        lines.push(line());
        if accounts.iter().any(|a| a["paused"] == true) {
            lines.push(("resume".into(), "Resume syncing".into(), String::new()));
        }
        if !paused {
            for (time, words) in [("2h", "for 2 hours"), ("8h", "for 8 hours"), ("24h", "for 24 hours"), ("", "until I resume")] {
                lines.push((format!("pause:{time}"), format!("Pause syncing {words}"), String::new()));
            }
        }
        lines.push(line());
    }
    lines.push(("open".into(), "Open Cloud-Drive-X".into(), String::new()));
    lines.push(("quit".into(), "Quit".into(), String::new()));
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
        #[cfg(target_os = "macos")]
        {
            b = b.show_menu_on_left_click(false).on_tray_icon_event(|t, e| panel::clicked(t.app_handle(), e));
            panel::make(app)?;
        }
        let icon = b
            .on_menu_event(|app, e| match e.id().as_ref() {
                "quit" => app.exit(0),
                "open" => crate::show(app),
                "resume" => {
                    std::thread::spawn(|| crate::run(vec!["resume".into()]));
                }
                id => {
                    if let Some(time) = id.strip_prefix("pause:") {
                        let mut args = vec!["pause".to_string()];
                        if !time.is_empty() {
                            args.extend(["--for".to_string(), time.to_string()]);
                        }
                        std::thread::spawn(move || crate::run(args));
                    }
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
        let same = state.0.len() == lines.len() && state.0.iter().zip(&lines).all(|(a, b)| a.0 == b.0 && a.2 == b.2);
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
            for (id, words, provider) in &lines {
                if id.is_empty() {
                    menu = menu.separator();
                    continue;
                }
                let mut item = IconMenuItemBuilder::with_id(id, words);
                if let Some(i) = logo(provider) {
                    item = item.icon(i);
                }
                let item = item.build(app)?;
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

/// Closes the panel under the icon, on systems that have one.
pub fn hide(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("panel").filter(|w| w.is_visible().unwrap_or(false)) {
        let _ = w.hide();
        *HIDDEN.lock().unwrap() = Some(Instant::now());
    }
}
static HIDDEN: Mutex<Option<Instant>> = Mutex::new(None);

/// A click on the icon while the panel is open takes its focus first, which closes it.
#[cfg(not(windows))]
pub fn just_hidden() -> bool {
    HIDDEN.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(350))
}

/// The panel under the icon. For Linux see bar.rs.
#[cfg(target_os = "macos")]
mod panel {
    use super::*;
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
    use tauri::window::{Effect, EffectState, EffectsBuilder};
    use tauri::{PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

    pub fn make(app: &AppHandle) -> tauri::Result<()> {
        WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("panel.html".into()))
            .title("Cloud-Drive-X activity")
            .inner_size(360.0, 460.0)
            .resizable(false)
            .decorations(false)
            .transparent(true)
            .effects(EffectsBuilder::new().effect(Effect::Popover).state(EffectState::Active).radius(14.0).build())
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .accept_first_mouse(true)
            .visible(false)
            .build()?;
        Ok(())
    }

    pub fn clicked(app: &AppHandle, e: TrayIconEvent) {
        let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = e else { return };
        let Some(w) = app.get_webview_window("panel") else { return };
        if just_hidden() || w.is_visible().unwrap_or(false) {
            return hide(app);
        }
        let (at, icon) = (rect.position.to_physical::<f64>(1.0), rect.size.to_physical::<f64>(1.0));
        let screen = app.monitor_from_point(at.x + 1.0, at.y + 1.0).ok().flatten();
        let scale = screen.as_ref().map_or(1.0, |m| m.scale_factor());
        let (width, gap) = (360.0 * scale, 6.0 * scale);
        let mut x = at.x + (icon.width - width) / 2.0;
        if let Some(m) = screen {
            let (left, right) = (m.position().x as f64, m.position().x as f64 + m.size().width as f64);
            x = x.min(right - width - gap).max(left + gap);
        }
        let _ = w.set_position(PhysicalPosition::new(x, at.y + icon.height + gap));
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Adds the icon and keeps it up to date. Tells done whether this desktop shows it.
pub fn start(app: &AppHandle, done: impl FnOnce(&AppHandle, bool) + Send + 'static) {
    #[cfg(target_os = "linux")]
    {
        let app = app.clone();
        std::thread::spawn(move || {
            let ready = side::start(&app);
            let handle = app.clone();
            watch(&app, move |report| {
                if let Some(to) = REPORTS.lock().unwrap().as_ref() {
                    let _ = to.send(report.clone());
                }
                if let Some(tray) = MENU.get().copied() {
                    let app = handle.clone();
                    let _ = handle.run_on_main_thread(move || drop(tray.show(&app, &report)));
                }
            });
            let until = Instant::now() + Duration::from_secs(25); // a slow computer needs its time
            let mut shown = false;
            while let (false, Ok(now)) = (shown, ready.recv_timeout(until.saturating_duration_since(Instant::now()))) {
                shown = now;
            }
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                let shown = shown || menu(&handle).is_some_and(|t| MENU.set(t).is_ok());
                done(&handle, shown);
            });
            // The bar may take the icon with the panel later, such as after an update.
            for panel in ready {
                let _ = app.run_on_main_thread(move || {
                    if let Some(tray) = MENU.get() {
                        let _ = tray.icon.set_visible(!panel);
                    }
                });
            }
        });
    }
    #[cfg(not(target_os = "linux"))]
    {
        let tray = menu(app);
        if let Some(tray) = tray {
            let handle = app.clone();
            watch(app, move |report| {
                let app = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    let _ = tray.show(&app, &report);
                    let _ = app.emit_to("panel", "activity", &report);
                });
            });
        }
        done(app, tray.is_some());
    }
}

/// Tells the panel's process about a new version.
#[cfg(target_os = "linux")]
pub fn tell_update(update: &Value) {
    if let Some(to) = REPORTS.lock().unwrap().as_ref() {
        let _ = to.send(serde_json::json!({ "update": update }));
    }
}

/// The app's end of the second process in bar.rs.
#[cfg(target_os = "linux")]
mod side {
    use super::*;
    use std::io::Write;
    use std::sync::mpsc;

    /// Tells true whenever the bar shows the icon, and false when it is gone.
    pub fn start(app: &AppHandle) -> mpsc::Receiver<bool> {
        let (told, ready) = mpsc::channel();
        let app = app.clone();
        std::thread::spawn(move || {
            // How long to wait after it ended at once. A bar can miss an icon that
            // comes right after another one went, and take it later. A desktop
            // without place for such icons is left in peace after a while.
            let pauses = [0, 1, 2, 5, 10, 20, 40, 60, 120, 300, 300];
            let mut early = 0;
            while early < pauses.len() {
                std::thread::sleep(Duration::from_secs(pauses[early]));
                let begun = Instant::now();
                let Some(mut child) = crate::bar::spawn() else { break };
                let (mut to, from) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
                *PANEL.lock().unwrap() = Some(child);
                let answers = {
                    let (app, told) = (app.clone(), told.clone());
                    std::thread::spawn(move || {
                        for word in BufReader::new(from).lines().map_while(Result::ok) {
                            match word.as_str() {
                                "ready" => drop(told.send(true)),
                                "quit" => app.exit(0),
                                "open" | "update" => {
                                    let (handle, ask) = (app.clone(), word == "update");
                                    let _ = app.run_on_main_thread(move || {
                                        crate::show(&handle);
                                        if ask {
                                            let _ = handle.emit_to("main", "ask-update", ());
                                        }
                                    });
                                }
                                _ => {}
                            }
                        }
                    })
                };
                // A new listener per process: the old one ends with its pipe.
                let (give, reports) = mpsc::channel::<Value>();
                let known = crate::UPDATE.lock().unwrap().clone();
                if !known.is_null() {
                    let _ = give.send(serde_json::json!({ "update": known }));
                }
                *REPORTS.lock().unwrap() = Some(give);
                std::thread::spawn(move || {
                    for r in reports {
                        if writeln!(to, "{r}").is_err() {
                            break;
                        }
                    }
                });
                let _ = answers.join();
                REPORTS.lock().unwrap().take();
                let Some(mut c) = PANEL.lock().unwrap().take() else { return }; // ended on purpose
                let _ = c.kill();
                let _ = c.wait();
                let _ = told.send(false);
                early = if begun.elapsed() < Duration::from_secs(20) { early + 1 } else { 0 };
            }
        });
        ready
    }
}
#[cfg(target_os = "linux")]
static PANEL: Mutex<Option<Child>> = Mutex::new(None);
#[cfg(target_os = "linux")]
static REPORTS: Mutex<Option<std::sync::mpsc::Sender<Value>>> = Mutex::new(None);
/// The plain icon, for bars that don't show the panel's.
#[cfg(target_os = "linux")]
static MENU: std::sync::OnceLock<&'static Tray> = std::sync::OnceLock::new();
#[cfg(target_os = "linux")]
fn end_panel() {
    if let Some(mut c) = PANEL.lock().unwrap().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

/// The icon with a plain menu, or on macOS with the panel.
fn menu(app: &AppHandle) -> Option<&'static Tray> {
    // On Linux the library behind it is looked up now, and panics if missing.
    let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| Tray::new(app)));
    let Ok(Ok(tray)) = made else { return None };
    let tray: &'static Tray = Box::leak(Box::new(tray));
    let _ = tray.show(app, &Value::Null);
    Some(tray)
}

/// Gives every new report of what the drives do.
fn watch(app: &AppHandle, each: impl Fn(Value) + Send + 'static) {
    let window = app.clone();
    std::thread::spawn(move || loop {
        let child = crate::engine().ok().and_then(|cdx| {
            Command::new(cdx).args(["--json", "activity", "--watch"]).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()
        });
        if let Some(mut child) = child {
            let out = child.stdout.take();
            *WATCHER.lock().unwrap() = Some(child);
            for line in out.into_iter().flat_map(|o| BufReader::new(o).lines()).map_while(Result::ok) {
                if let Ok(report) = serde_json::from_str::<Value>(&line) {
                    let _ = window.emit_to("main", "activity", &report);
                    each(report);
                }
            }
            if let Some(mut c) = WATCHER.lock().unwrap().take() {
                let _ = c.wait();
            }
        }
        std::thread::sleep(Duration::from_secs(5)); // such as after an update of cdx
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn menu_says_what_is_moving() {
        let (lines, icon, count) = describe(&json!([
            {"name": "work", "provider": "onedrive", "running": true, "waiting": 2, "error": "",
             "transfers": [{"path": "a/report.pdf", "direction": "up", "size": 200, "done": 90}, {"path": "b.mov", "direction": "down", "size": -1, "done": 5}],
             "recent": [{"path": "old.txt", "direction": "up", "ended": "2026-01-01T10:00:00Z"}, {"path": "new.txt", "direction": "down", "ended": "2026-01-01T11:00:00Z", "error": "full"}]},
            {"name": "home", "running": false, "waiting": 0, "error": "", "transfers": [], "recent": []}
        ]));
        let words: Vec<&str> = lines.iter().map(|l| l.1.as_str()).collect();
        assert_eq!((icon, count), ("busy", 2));
        assert_eq!((lines[2].2.as_str(), lines[0].2.as_str()), ("onedrive", ""));
        assert_eq!(words, ["Uploading 1, downloading 1", "", "Uploading  report.pdf  45%", "Downloading  b.mov", "and 2 more", "",
            "! Could not download  new.txt", "✓ Uploaded  old.txt", "", "Open work folder", "",
            "Pause syncing for 2 hours", "Pause syncing for 8 hours", "Pause syncing for 24 hours", "Pause syncing until I resume", "", "Open Cloud-Drive-X", "Quit"]);
    }

    #[test]
    fn quiet_states() {
        let one = |running, error: &str| json!([{"name": "a", "running": running, "error": error, "transfers": [], "recent": []}]);
        let first = |v: &Value| { let (l, i, _) = describe(v); (l[0].1.clone(), i) };
        assert_eq!(first(&json!([])), ("No account yet".into(), "idle"));
        assert_eq!(first(&one(true, "")), ("Up to date".into(), "idle"));
        let mut held = one(true, "");
        held[0]["paused"] = json!(true);
        assert_eq!(first(&held), ("Paused".into(), "idle"));
        assert!(describe(&held).0.iter().any(|l| l.0 == "resume") && !describe(&held).0.iter().any(|l| l.0.starts_with("pause:")));
        let mut off = one(true, "");
        off[0]["offline"] = json!(true);
        assert_eq!(first(&off), ("No internet".into(), "idle"));
        assert_eq!(first(&one(false, "")), ("Drives are stopped".into(), "idle"));
        assert_eq!(first(&one(true, "disk full")), ("Something needs attention".into(), "problem"));
        assert_eq!(short(&"é".repeat(60)).chars().count(), 37);
    }
}
