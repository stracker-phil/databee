//! Debug-build conveniences for driving the app from scripts/dev: `burrow_tauri::dev` under DataBee's prefix.
//! Only compiled into debug builds (`#[cfg(debug_assertions)]` on the module and its call sites).

use tauri::{AppHandle, Manager};

const PREFIX: &str = "DATABEE";

/// `DATABEE_BACKGROUND=1` keeps the window from taking focus.
pub fn background() -> bool {
    burrow_tauri::dev::background(PREFIX)
}

/// Runs JavaScript sent by `scripts/dev/js.sh` in the main window, or in another one named by a first
/// line `@<label>`.
pub fn eval(app: &AppHandle, js: &str) {
    burrow_tauri::dev::eval(app, crate::window::MAIN, js);
}

/// `DATABEE_WINDOW_FRAME="x,y,width,height"` (logical points) places the main window.
pub fn apply_window_frame(app: &AppHandle) {
    if let (Some(frame), Some(window)) = (
        burrow_tauri::dev::window_frame(PREFIX),
        app.get_webview_window(crate::window::MAIN),
    ) {
        burrow_tauri::dev::place(&window, frame);
    }
}
