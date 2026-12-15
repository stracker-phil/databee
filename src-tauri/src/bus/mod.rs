//! Runs commands by id for every caller: native menu items, the page, the CLI and MCP. Rust commands run
//! here, also while the window is hidden; page commands go to the page (docs/adr/0036).

pub mod catalog;

pub use catalog::{MenuSlot, Runs, find};

use tauri::{AppHandle, Emitter, Manager};

use crate::commands::apply_settings;
use crate::error::{AppError, AppResult};
use crate::folders;
use crate::ipc::HandlerResult;
use crate::remote::{Bridge, RemoteRequest};
use crate::state::AppState;
use crate::usage::Via;
use crate::window;

/// Sent to the page with the id of a page command whose native menu item was clicked.
pub const PAGE_COMMAND_EVENT: &str = "page_command";

#[derive(Debug, Clone, Copy)]
enum RustAction {
    /// Settings on its last page, or on the named one.
    OpenSettings(Option<&'static str>),
    OpenLogFolder,
    ShowDataFolder,
    ShowUsageLog,
    HideWindow,
    /// One text size step up or down; `None` resets.
    Zoom(Option<i8>),
}

fn rust_action(id: &str) -> Option<RustAction> {
    match id {
        "settings.open" => Some(RustAction::OpenSettings(None)),
        "settings.appearance" => Some(RustAction::OpenSettings(Some("appearance"))),
        "settings.shortcuts" => Some(RustAction::OpenSettings(Some("shortcuts"))),
        "settings.queries" => Some(RustAction::OpenSettings(Some("queries"))),
        "settings.display" => Some(RustAction::OpenSettings(Some("display"))),
        "settings.connections" => Some(RustAction::OpenSettings(Some("connections"))),
        "settings.status" => Some(RustAction::OpenSettings(Some("status"))),
        "settings.about" => Some(RustAction::OpenSettings(Some("about"))),
        "help.openLogFolder" => Some(RustAction::OpenLogFolder),
        "help.showDataFolder" => Some(RustAction::ShowDataFolder),
        "help.showUsageLog" => Some(RustAction::ShowUsageLog),
        "window.hide" => Some(RustAction::HideWindow),
        "view.zoomIn" => Some(RustAction::Zoom(Some(1))),
        "view.zoomOut" => Some(RustAction::Zoom(Some(-1))),
        "view.zoomReset" => Some(RustAction::Zoom(None)),
        _ => None,
    }
}

async fn zoom(app: &AppHandle, step: Option<i8>) -> AppResult<()> {
    let state = app.state::<AppState>();
    let (previous, saved) = state
        .settings
        .modify(move |current| current.zoomed(step))
        .await?;
    apply_settings(app, Some(&previous), &saved);
    window::announce_settings(app);
    Ok(())
}

async fn run_in_rust(app: &AppHandle, id: &str) -> AppResult<()> {
    match rust_action(id) {
        Some(RustAction::OpenSettings(page)) => window::settings::open(app, page),
        Some(RustAction::OpenLogFolder) => folders::reveal_logs(app)?,
        Some(RustAction::ShowDataFolder) => folders::reveal_data(app)?,
        Some(RustAction::ShowUsageLog) => crate::usage::show_folder(app)?,
        Some(RustAction::HideWindow) => window::hide_main(app),
        Some(RustAction::Zoom(step)) => zoom(app, step).await?,
        None => {
            return Err(AppError::InvalidInput(format!(
                "{id} is not a command that runs in Rust"
            )));
        }
    }
    Ok(())
}

/// A native menu item was clicked; items that aren't commands (About, Quit) are handled by macOS.
pub fn run_from_menu(app: &AppHandle, id: &str) {
    let Some(command) = find(id) else {
        return;
    };
    let id = command.id;
    crate::usage::record_command(app, id, Via::Menu);
    // The Close item (⌘W) acts on the window in front; Settings has no tabs.
    if id == "tabs.close" && window::settings::is_focused(app) {
        window::settings::hide(app);
        return;
    }
    match command.runs {
        Runs::Rust => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = run_in_rust(&app, id).await {
                    log::warn!("Menu command {id} failed: {}", e.log_summary());
                    log::debug!("Menu command {id} error: {e}");
                }
            });
        }
        Runs::Page => {
            if let Err(e) = app.emit_to(window::MAIN, PAGE_COMMAND_EVENT, id) {
                log::warn!("Couldn't forward menu command {id}: {e}");
            }
        }
    }
}

/// Runs a command for another process (`databee command`, MCP). Page commands wait for the page's answer.
pub async fn run(app: &AppHandle, id: &str) -> HandlerResult {
    let command = find(id).ok_or_else(|| format!("No command {id}"))?;
    crate::usage::record_command(app, id, Via::Cli);
    match command.runs {
        Runs::Rust => run_in_rust(app, id)
            .await
            .map(|()| serde_json::Value::Null)
            .map_err(|e| e.to_string()),
        Runs::Page => {
            let request = RemoteRequest::PageCommand { id: id.to_string() };
            app.state::<Bridge>().ask(app, request).await
        }
    }
}

/// The page runs Rust commands (from a key or the palette) through this.
#[tauri::command]
pub async fn run_command(app: AppHandle, id: String) -> AppResult<()> {
    run_in_rust(&app, &id).await
}

#[cfg(test)]
mod tests {
    use super::catalog::CATALOG;
    use super::*;

    #[test]
    fn every_rust_command_has_an_action_and_no_page_command_does() {
        for command in CATALOG {
            let has_action = rust_action(command.id).is_some();
            assert_eq!(has_action, command.runs == Runs::Rust, "{}", command.id);
        }
    }
}
