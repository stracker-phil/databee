//! The usage log (catalog `usage-log`, ADR 0058) on Burrow's `usage`: one JSON line per thing the owner did,
//! in `<log dir>/usage/usage-YYYY-MM.jsonl`. Lines carry ids and kinds only, never SQL, values or names.

pub use burrow_core::usage::{LaunchHow, UsageEvent, Via, WindowAction};
use burrow_core::usage::{UsageLog, UsageSource};
pub use burrow_tauri::usage::{close, record};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::ipc::IpcMessage;

const SOURCE: UsageSource = UsageSource {
    app: "databee",
    build: env!("CARGO_PKG_VERSION"),
};

/// Starts the log, recording while `enabled` (Settings → Status → Record usage).
pub fn manage(app: &AppHandle, enabled: bool) {
    burrow_tauri::usage::manage(app, SOURCE, enabled);
    burrow_tauri::usage::name_commands_by(app, command_name);
}

/// The id a command is recorded under: its catalog id, or the name DataBee gives a link (`link.open`) or
/// another IPC message (`cli.<kind>`); any other id is not recorded.
pub fn command_name(id: &str) -> Option<String> {
    if id == "link.open" || id.starts_with("cli.") {
        return Some(id.to_string());
    }
    crate::bus::find(id).map(|command| command.id.to_string())
}

/// How this process started: by the CLI with a request, hidden (at login), or from the Dock or Finder.
pub fn launch_how(initial: &IpcMessage, hidden: bool) -> LaunchHow {
    if !matches!(initial, IpcMessage::Activate) {
        LaunchHow::Cli
    } else if hidden {
        LaunchHow::Login
    } else {
        LaunchHow::Dock
    }
}

/// A command the owner ran from outside the page (menu bar, CLI, MCP, link).
pub fn record_command(app: &AppHandle, id: &str, via: Via) {
    let id = id.to_string();
    record(app, UsageEvent::Command { id, via });
}

pub fn record_window(app: &AppHandle, name: &str, action: WindowAction) {
    let name = name.to_string();
    record(app, UsageEvent::Window { name, action });
}

/// Starts or stops recording at once.
pub fn set_enabled(app: &AppHandle, on: bool) {
    if let Some(log) = app.try_state::<UsageLog>() {
        log.set_enabled(on);
    }
}

/// What the page saw the owner do: commands by key, palette or button, views, overlays and error kinds.
#[tauri::command]
pub fn usage_record(log: State<'_, UsageLog>, event: UsageEvent) {
    log.record_from_page(event);
}

/// Shows the usage folder in Finder, created first so there is something to show before the first line.
pub fn show_folder(app: &AppHandle) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let log = app
        .try_state::<UsageLog>()
        .ok_or_else(|| AppError::Io("The usage log has no folder".into()))?;
    let dir = log.dir();
    burrow_core::fs::create_private_dir(dir).map_err(|e| AppError::Io(e.to_string()))?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| AppError::Io(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_is_dock_login_or_cli_by_message_and_hidden_flag() {
        let error = || IpcMessage::Error {
            message: "x".into(),
        };
        assert_eq!(launch_how(&IpcMessage::Activate, false), LaunchHow::Dock);
        assert_eq!(launch_how(&IpcMessage::Activate, true), LaunchHow::Login);
        assert_eq!(launch_how(&error(), false), LaunchHow::Cli);
        assert_eq!(launch_how(&error(), true), LaunchHow::Cli);
    }

    #[test]
    fn a_catalog_command_is_recorded_under_its_id() {
        assert_eq!(
            command_name("help.showUsageLog"),
            Some("help.showUsageLog".to_string())
        );
    }

    #[test]
    fn link_and_cli_ids_are_recorded_under_their_own_id() {
        for id in ["link.open", "cli.Status"] {
            assert_eq!(command_name(id), Some(id.to_string()), "{id}");
        }
    }

    #[test]
    fn an_unknown_command_or_one_with_an_argument_is_not_recorded() {
        for id in ["nope.unknown", "help.showUsageLog:/demo/site"] {
            assert_eq!(command_name(id), None, "{id}");
        }
    }
}
