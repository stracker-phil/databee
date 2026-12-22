//! Shows the app's own folders in Finder, on the blocking pool: Burrow waits for Finder's answer.

use std::io;

use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::state::AppState;

pub async fn reveal_logs(app: &AppHandle) -> AppResult<()> {
    let app = app.clone();
    on_blocking_pool(move || burrow_tauri::folders::reveal_log_folder(&app).map(|_| ())).await
}

pub async fn reveal_data(app: &AppHandle) -> AppResult<()> {
    let dir = app.state::<AppState>().config_dir.clone();
    on_blocking_pool(move || burrow_tauri::folders::reveal(&dir)).await
}

pub async fn reveal_usage(app: &AppHandle) -> AppResult<()> {
    let app = app.clone();
    on_blocking_pool(move || burrow_tauri::folders::reveal(&burrow_tauri::usage::folder(&app)?))
        .await
}

async fn on_blocking_pool(show: impl FnOnce() -> io::Result<()> + Send + 'static) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(show)
        .await
        .map_err(|e| AppError::Io(e.to_string()))??;
    Ok(())
}
