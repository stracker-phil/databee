pub mod settings;

use burrow_core::usage::WindowAction;
use burrow_tauri::window::MainWindow;
use tauri::{AppHandle, Emitter, Manager};

use crate::store::settings::Theme;

/// Gives every window the app's theme, so the vibrancy behind the chrome matches the colors
/// drawn on top of it; `System` follows macOS.
pub fn apply_window_theme(app: &AppHandle, theme: Theme) {
    let theme = match theme {
        Theme::System => None,
        Theme::Light => Some(tauri::Theme::Light),
        Theme::Dark => Some(tauri::Theme::Dark),
    };
    for window in app.webview_windows().into_values() {
        if let Err(e) = window.set_theme(theme) {
            log::warn!("Couldn't set the window theme: {e}");
        }
    }
}

pub const MAIN: &str = "main";

/// Sent to every window after the settings or keybindings changed, so each reloads them.
const SETTINGS_CHANGED_EVENT: &str = "settings_changed";

pub fn announce_settings(app: &AppHandle) {
    if let Err(e) = app.emit(SETTINGS_CHANGED_EVENT, ()) {
        log::warn!("Couldn't announce the settings change: {e}");
    }
}

/// Closing a window hides it: the app keeps running until Quit (docs/adr/0037), and Settings reopens on its
/// last page. True when the close was taken over.
pub fn hide_instead_of_close(app: &AppHandle, label: &str) -> bool {
    match label {
        settings::LABEL => settings::hide(app),
        MAIN => hide_main(app),
        _ => return false,
    }
    true
}

/// Prefix of the debug build's environment variables.
pub const DEV_PREFIX: &str = "DATABEE";

/// Burrow's main window; `DATABEE_BACKGROUND=1` keeps a debug build from taking focus (scripts/dev).
pub const MAIN_WINDOW: MainWindow = MainWindow::new(DEV_PREFIX);

pub fn hide_main(app: &AppHandle) {
    MAIN_WINDOW.hide(app);
    crate::usage::record_window(app, MAIN, WindowAction::Close);
}

pub fn main_visible(app: &AppHandle) -> bool {
    MAIN_WINDOW.visible(app)
}

pub fn main_shown(app: &AppHandle) -> bool {
    app.get_webview_window(MAIN).is_some_and(|window| {
        window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false)
    })
}

/// The main window is declared hidden, so `--hidden` never flashes it; a normal launch shows it here.
pub fn show_main(app: &AppHandle) {
    MAIN_WINDOW.show(app);
    crate::usage::record_window(app, MAIN, WindowAction::Open);
}

pub fn bring_to_front(app: &AppHandle) {
    let action = if MAIN_WINDOW.visible(app) {
        WindowAction::Focus
    } else {
        WindowAction::Open
    };
    MAIN_WINDOW.show(app);
    crate::usage::record_window(app, MAIN, action);
}
