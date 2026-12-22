//! The Settings window on Burrow's `SettingsWindow`: built on first use and hidden on close, so it reopens on
//! the page it showed (docs/adr/0052).

use std::sync::LazyLock;

use burrow_tauri::settings_window::SettingsWindow;
use tauri::{AppHandle, Emitter};

pub const LABEL: &str = "settings";
/// Sent to an open Settings window with the page or section to show.
pub const OPEN_SETTINGS_EVENT: &str = "open_settings";
/// Sent to the main page whenever Settings shows or hides (`true` while shown), for the Stage hook.
pub const SETTINGS_SHOWN_EVENT: &str = "settings_shown";

fn announce_shown(app: &AppHandle, shown: bool) {
    if let Err(e) = app.emit_to(super::MAIN, SETTINGS_SHOWN_EVENT, shown) {
        log::warn!(
            "Couldn't tell the page that Settings is {}: {e}",
            if shown { "shown" } else { "hidden" }
        );
    }
}

static WINDOW: LazyLock<SettingsWindow> = LazyLock::new(|| {
    SettingsWindow::new(
        LABEL,
        "Settings",
        "src/windows/settings/index.html",
        OPEN_SETTINGS_EVENT,
    )
});

/// Shows Settings at `page` (a page or section id) when given, else where it was, and brings it forward.
pub fn open(app: &AppHandle, page: Option<&str>) {
    let Some(window) = WINDOW.open(app, page) else {
        return;
    };
    burrow_tauri::window::bring_to_front(&window, super::DEV_PREFIX);
    announce_shown(app, true);
    crate::usage::record_window(app, LABEL, crate::usage::WindowAction::Open);
}

pub fn hide(app: &AppHandle) {
    WINDOW.hide(app);
    announce_shown(app, false);
    crate::usage::record_window(app, LABEL, crate::usage::WindowAction::Close);
    super::bring_to_front(app);
}

pub fn is_focused(app: &AppHandle) -> bool {
    burrow_tauri::window::focused_label(app).as_deref() == Some(LABEL)
}
