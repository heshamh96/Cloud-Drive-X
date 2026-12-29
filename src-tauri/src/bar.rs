//! The icon and panel in a Linux top bar. New-style icons there only get a plain
//! menu: the bar keeps the click to itself, and Wayland lets no window choose its
//! place. The older X11 icons get the click, and X11 windows may be placed, so
//! this runs as a second process on X11, beside the app's own window.
//!
//! The app writes reports of `cdx activity` to it, one per line. It answers
//! "ready" once the bar shows the icon, then "open", "update" or "quit".
use gtk::glib::translate::{from_glib_full, ToGlibPtr};
use gtk::glib::{self, prelude::*};
use gtk::{ffi, prelude::*};
use serde_json::Value;
use std::io::Write;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicPtr, Ordering};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const WIDTH: i32 = 360;
const HEIGHT: i32 = 460;
const GAP: i32 = 6;
const RADIUS: i32 = 14; // as in panel.css

/// The icon, made once and kept until the process ends.
static ICON: AtomicPtr<ffi::GtkStatusIcon> = AtomicPtr::new(std::ptr::null_mut());

/// Starts the second process, if there is an X11 to run it on.
pub fn spawn() -> Option<Child> {
    std::env::var_os("DISPLAY")?;
    Command::new(std::env::current_exe().ok()?)
        .arg("--panel")
        .env("GDK_BACKEND", "x11")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .ok()
}

fn say(word: &str) {
    let mut out = std::io::stdout();
    let _ = writeln!(out, "{word}").and_then(|_| out.flush());
}

#[tauri::command]
fn panel(app: AppHandle, action: String) {
    crate::tray::hide(&app);
    if action != "hide" {
        say(&action);
    }
}

fn draw(name: &str) {
    let i = crate::tray::picture(name);
    let (w, h) = (i.width() as i32, i.height() as i32);
    let p = gtk::gdk_pixbuf::Pixbuf::from_bytes(&glib::Bytes::from(i.rgba()), gtk::gdk_pixbuf::Colorspace::Rgb, true, 8, w, h, w * 4);
    unsafe { ffi::gtk_status_icon_set_from_pixbuf(ICON.load(Ordering::Relaxed), p.to_glib_none().0) };
}

fn hint(words: &str) {
    unsafe { ffi::gtk_status_icon_set_tooltip_text(ICON.load(Ordering::Relaxed), format!("Cloud-Drive-X: {words}").to_glib_none().0) };
}

/// How much of each line at the edge the round corners take away.
fn inset(y: i32, height: i32) -> i32 {
    let up = (RADIUS - y).max(RADIUS - (height - 1 - y)).max(0) as f64;
    let r = RADIUS as f64;
    (r - (r * r - up * up).sqrt()).round() as i32
}

/// Cuts the corners off the panel's window.
fn round(win: &gtk::ApplicationWindow) {
    let Some(shape) = win.window() else { return };
    let (w, h) = (shape.width(), shape.height());
    let region = gtk::cairo::Region::create();
    for y in 0..h {
        let cut = inset(y, h);
        let _ = region.union_rectangle(&gtk::cairo::RectangleInt::new(cut, y, w - 2 * cut, 1));
    }
    shape.shape_combine_region(Some(&region), 0, 0);
}

/// Where the panel goes: under the icon, or above it if the bar is at the bottom.
fn place(icon: (i32, i32, i32, i32), area: (i32, i32, i32, i32)) -> (i32, i32) {
    let (ix, iy, iw, ih) = icon;
    let (ax, ay, aw, ah) = area;
    let x = (ix + (iw - WIDTH) / 2).min(ax + aw - WIDTH - GAP).max(ax + GAP);
    let below = iy + ih / 2 < ay + ah / 2;
    let y = if below { (iy + ih).max(ay) + GAP } else { iy.min(ay + ah) - HEIGHT - GAP };
    (x, y)
}

fn clicked(app: &AppHandle) {
    let Some(w) = app.get_webview_window("panel") else { return };
    if crate::tray::just_hidden() || w.is_visible().unwrap_or(false) {
        return crate::tray::hide(app);
    }
    let mut r = gtk::gdk::ffi::GdkRectangle { x: 0, y: 0, width: 0, height: 0 };
    let found = unsafe {
        ffi::gtk_status_icon_get_geometry(ICON.load(Ordering::Relaxed), std::ptr::null_mut(), &mut r, std::ptr::null_mut())
    };
    let monitor = gtk::gdk::Display::default().and_then(|d| d.monitor_at_point(r.x, r.y));
    let (Ok(win), Some(m)) = (w.gtk_window(), monitor) else { return };
    let a = m.workarea();
    let area = (a.x(), a.y(), a.width(), a.height());
    let icon = if found != 0 { (r.x, r.y, r.width, r.height) } else { (area.0 + area.2, area.1, 0, 0) };
    let (x, y) = place(icon, area);
    win.move_(x, y);
    let _ = w.show();
    win.move_(x, y); // some window managers place it themselves when it appears
    let _ = w.with_webview(|v| v.inner().grab_focus());
    focus(win, 3);
}

/// Without focus, neither Escape nor a click elsewhere would close the panel.
/// Desktops want the time of the request, and ignore one that comes too early.
/// GTK may still call the window active from the last time, so don't ask it.
fn focus(win: gtk::ApplicationWindow, tries: u32) {
    // The window may only appear after this returns.
    if win.is_visible() {
        let now = win.window().and_then(|x| x.downcast::<gdkx11::X11Window>().ok()).map_or(0, |x| gdkx11::functions::x11_get_server_time(&x));
        win.present_with_time(now);
    }
    if tries > 1 {
        glib::timeout_add_local_once(std::time::Duration::from_millis(120), move || focus(win, tries - 1));
    }
}

/// The whole life of the second process.
/// The app looks for new versions; this process only shows its last answer.
static UPDATE: std::sync::Mutex<Value> = std::sync::Mutex::new(Value::Null);

#[tauri::command]
fn look_for_update() -> Value {
    UPDATE.lock().unwrap().clone()
}

pub fn main() {
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![crate::cdx, panel, look_for_update])
        .setup(|app| {
            WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("panel.html".into()))
                .title("Cloud-Drive-X activity")
                .inner_size(WIDTH as f64, HEIGHT as f64)
                .resizable(false)
                .decorations(false)
                .always_on_top(true)
                .visible_on_all_workspaces(true)
                .skip_taskbar(true)
                .visible(false)
                .build()?;
            // A see-through window that is drawn without the graphics card shows only
            // the parts that changed last, or nothing. Whether the card is used depends
            // on the driver. So the panel is solid, with its corners cut off, and drawn
            // the same way everywhere.
            if let Some(w) = app.get_webview_window("panel") {
                w.with_webview(|v| {
                    use webkit2gtk::{HardwareAccelerationPolicy, SettingsExt, WebViewExt};
                    if let Some(s) = WebViewExt::settings(&v.inner()) {
                        s.set_hardware_acceleration_policy(HardwareAccelerationPolicy::Never);
                    }
                })?;
            }
            if let Some(win) = app.get_webview_window("panel").and_then(|w| w.gtk_window().ok()) {
                win.connect_realize(round);
                win.connect_size_allocate(|w, _| round(w));
                round(&win);
                let app = app.handle().clone();
                win.connect_key_press_event(move |_, key| {
                    if key.keyval() == gtk::gdk::keys::constants::Escape {
                        crate::tray::hide(&app);
                    }
                    glib::Propagation::Proceed
                });
            }
            let icon = unsafe { ffi::gtk_status_icon_new() };
            ICON.store(icon, Ordering::Relaxed);
            draw("idle");
            unsafe { ffi::gtk_status_icon_set_title(icon, "Cloud-Drive-X".to_glib_none().0) };
            let object: glib::Object = unsafe { from_glib_full(icon as *mut glib::gobject_ffi::GObject) };
            for signal in ["activate", "popup-menu"] {
                let app = app.handle().clone();
                object.connect_local(signal, false, move |_| {
                    clicked(&app);
                    None
                });
            }
            let ready = |o: &glib::Object| {
                static SAID: AtomicBool = AtomicBool::new(false);
                if o.property::<bool>("embedded") && !SAID.swap(true, Ordering::Relaxed) {
                    say("ready");
                }
            };
            object.connect_notify_local(Some("embedded"), move |o, _| ready(o));
            ready(&object);
            // The bar can miss an icon that comes back right after a crash. The app
            // starts this process again when it ends.
            let icon = object.clone();
            glib::timeout_add_local_once(std::time::Duration::from_secs(10), move || {
                if !icon.property::<bool>("embedded") {
                    std::process::exit(1);
                }
            });
            // The same when the bar went away, such as when the desktop restarted it.
            let (icon, mut gone) = (object.clone(), 0);
            glib::timeout_add_seconds_local(5, move || {
                gone = if icon.property::<bool>("embedded") { 0 } else { gone + 1 };
                if gone > 3 {
                    std::process::exit(1);
                }
                glib::ControlFlow::Continue
            });
            std::mem::forget(object);

            let app = app.handle().clone();
            std::thread::spawn(move || {
                let mut shown = "idle";
                for line in std::io::stdin().lines().map_while(Result::ok) {
                    let Ok(report) = serde_json::from_str::<Value>(&line) else { continue };
                    if let Some(update) = report.get("update") {
                        *UPDATE.lock().unwrap() = update.clone();
                        let _ = app.emit_to("panel", "update", update);
                        continue;
                    }
                    let (lines, icon, _) = crate::tray::describe(&report);
                    let changed = icon != shown;
                    shown = icon;
                    let _ = app.run_on_main_thread(move || {
                        if changed {
                            draw(icon);
                        }
                        hint(&lines[0].1);
                    });
                    let _ = app.emit_to("panel", "activity", &report);
                }
                app.exit(0); // the app is gone
            });
            Ok(())
        })
        .on_window_event(|w, e| match e {
            WindowEvent::Focused(false) => crate::tray::hide(w.app_handle()),
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                crate::tray::hide(w.app_handle());
            }
            _ => {}
        })
        .run(context)
        .expect("could not start the panel");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_corners() {
        assert_eq!((inset(0, HEIGHT), inset(HEIGHT - 1, HEIGHT)), (14, 14));
        assert_eq!((inset(RADIUS, HEIGHT), inset(HEIGHT / 2, HEIGHT)), (0, 0));
    }

    #[test]
    fn stays_on_screen() {
        let area = (66, 32, 1734, 1098);
        assert_eq!(place((900, 8, 16, 16), area), (728, 38)); // centred under the icon
        assert_eq!(place((1772, 8, 16, 16), area), (1434, 38)); // kept off the right edge
        assert_eq!(place((1000, 1055, 24, 24), (0, 0, 1920, 1050)), (832, 584)); // bar at the bottom
    }
}
