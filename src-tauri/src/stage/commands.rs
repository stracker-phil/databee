//! The page's side of the Stage hook (src/stage/hooks.ts) and the Settings page's controls.

use tauri::{AppHandle, Manager, State};

use super::page::{ActReply, AnchorsReply, InfoReply};
use super::settings::StageSettings;
use super::{Stage, StageStatus};
use crate::error::{AppError, AppResult};

/// Registered in `build.rs` too, which grants them to the main window.
#[cfg(test)]
const COMMANDS: &[&str] = &[
    "stage_anchors",
    "stage_done",
    "stage_info",
    "stage_status",
    "stage_settings",
    "stage_update_settings",
    "stage_new_token",
];

#[tauri::command]
pub fn stage_anchors(stage: State<'_, Stage>, reply: AnchorsReply) {
    stage.hub.receive_anchors(reply);
}

#[tauri::command]
pub fn stage_done(stage: State<'_, Stage>, reply: ActReply) {
    stage.hub.receive_act(reply);
}

#[tauri::command]
pub fn stage_info(stage: State<'_, Stage>, reply: InfoReply) {
    stage.hub.receive_info(reply);
}

#[tauri::command]
pub fn stage_status(stage: State<'_, Stage>) -> StageStatus {
    stage.status()
}

#[tauri::command]
pub fn stage_settings(stage: State<'_, Stage>) -> StageSettings {
    stage.settings()
}

#[tauri::command]
pub async fn stage_update_settings(
    app: AppHandle,
    settings: StageSettings,
) -> AppResult<StageSettings> {
    off_main(app, move |stage| stage.update_settings(settings)).await
}

/// Stage needs the hook registered again with the new token.
#[tauri::command]
pub async fn stage_new_token(app: AppHandle) -> AppResult<StageSettings> {
    off_main(app, Stage::rotate_token).await
}

/// Saving syncs the file and a restart may wait for the port, so neither runs on the main thread.
async fn off_main(
    app: AppHandle,
    f: impl FnOnce(&Stage) -> AppResult<StageSettings> + Send + 'static,
) -> AppResult<StageSettings> {
    tauri::async_runtime::spawn_blocking(move || f(&app.state::<Stage>()))
        .await
        .map_err(|e| AppError::Io(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::build_rs_commands;

    #[test]
    fn every_command_is_granted_in_build_rs() {
        let granted = build_rs_commands("stage_");
        for name in COMMANDS {
            assert!(granted.contains(name), "{name} missing from build.rs");
        }
    }

    #[test]
    fn every_stage_command_in_build_rs_is_registered() {
        for name in build_rs_commands("stage_") {
            assert!(COMMANDS.contains(&name), "{name} missing from COMMANDS");
        }
    }
}
