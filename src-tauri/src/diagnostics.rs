//! What Settings → Status shows: the build, where DataBee keeps its files, the log level in effect and the open
//! connections with their health.

use std::path::Path;

use burrow_core::paths::tilde;
use burrow_core::status::{StatusGroup, StatusRow, StatusTone};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::health::Health;
use crate::session::Session;
use crate::state::AppState;
use crate::store::settings::LogLevel;

/// What `app_status` sends; the page's twin is `AppStatus` in `src/api/types.ts`, since ts-rs can't export
/// Burrow's `StatusGroup`.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppStatus {
    /// Settings → Status: the build and the open connections.
    pub groups: Vec<StatusGroup>,
    pub version: String,
    /// With the home folder as `~`.
    pub data_folder: String,
    pub log_folder: String,
    pub log_level: LogLevel,
    /// The level comes from `--log-level` for this run, not from Settings.
    pub log_level_from_cli: bool,
}

fn build_group() -> StatusGroup {
    let kind = if cfg!(debug_assertions) {
        StatusRow::new("Kind", "Debug", StatusTone::Info)
            .describing("The separate debug app, on demo data.")
    } else {
        StatusRow::new("Kind", "Release", StatusTone::Info)
    };
    StatusGroup::new(
        "Build",
        vec![
            StatusRow::new("Version", env!("CARGO_PKG_VERSION"), StatusTone::Info),
            kind,
        ],
    )
}

fn connection_row(session: &Session) -> StatusRow {
    let info = session.info();
    let label = match &info.database {
        Some(database) => format!("{} · {database}", info.slug),
        None => info.slug.clone(),
    };
    let (value, tone) = match session.health.get() {
        Health::Ok => ("Connected".to_string(), StatusTone::Ok),
        Health::Down { error, .. } => (format!("Down: {error}"), StatusTone::Error),
        Health::Reconnecting { .. } => ("Reconnecting…".to_string(), StatusTone::Warning),
    };
    StatusRow::new(label, value, tone)
        .describing(format!("{} · {}", info.account, info.server_version))
}

fn connections_group(state: &AppState) -> StatusGroup {
    let mut sessions = state.sessions.all();
    sessions.sort_by_key(|session| {
        let info = session.info();
        (info.slug, info.database)
    });
    StatusGroup::new(
        "Open connections",
        sessions
            .iter()
            .map(|session| connection_row(session))
            .collect(),
    )
}

fn status(state: &AppState, log_folder: &Path, home: Option<&Path>) -> AppStatus {
    AppStatus {
        groups: vec![build_group(), connections_group(state)],
        version: env!("CARGO_PKG_VERSION").into(),
        data_folder: tilde(&state.config_dir, home),
        log_folder: tilde(log_folder, home),
        log_level: state.log_override.unwrap_or(state.settings.get().log_level),
        log_level_from_cli: state.log_override.is_some(),
    }
}

#[tauri::command]
pub fn app_status(app: AppHandle, state: State<'_, AppState>) -> AppResult<AppStatus> {
    let log_folder = app
        .path()
        .app_log_dir()
        .map_err(|e| AppError::Io(e.to_string()))?;
    Ok(status(&state, &log_folder, std::env::home_dir().as_deref()))
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::Arc;

    use super::*;
    use crate::secrets::MemorySecrets;
    use crate::store::settings::Settings;

    fn open_state(dir: &Path) -> AppState {
        AppState::open(dir, Arc::new(MemorySecrets::default()))
    }

    #[test]
    fn status_reports_build_folders_and_default_log_level() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().parent().unwrap();
        let name = dir
            .path()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let logs: PathBuf = dir.path().join("logs");

        let report = status(&open_state(dir.path()), &logs, Some(home));

        assert_eq!(
            report,
            AppStatus {
                groups: vec![
                    StatusGroup::new(
                        "Build",
                        vec![
                            StatusRow::new("Version", env!("CARGO_PKG_VERSION"), StatusTone::Info),
                            StatusRow::new("Kind", "Debug", StatusTone::Info)
                                .describing("The separate debug app, on demo data."),
                        ]
                    ),
                    StatusGroup::new("Open connections", vec![]),
                ],
                version: env!("CARGO_PKG_VERSION").into(),
                data_folder: format!("~/{name}"),
                log_folder: format!("~/{name}/logs"),
                log_level: LogLevel::Info,
                log_level_from_cli: false,
            }
        );
    }

    #[tokio::test]
    async fn status_reports_the_level_from_settings() {
        let dir = tempfile::tempdir().unwrap();
        let state = open_state(dir.path());
        let settings = Settings {
            log_level: LogLevel::Debug,
            ..Settings::default()
        };
        state.settings.update(settings).await.unwrap();

        let report = status(&state, dir.path(), None);

        assert_eq!(report.log_level, LogLevel::Debug);
        assert!(!report.log_level_from_cli);
    }

    #[tokio::test]
    async fn cli_log_level_wins_over_settings() {
        let dir = tempfile::tempdir().unwrap();
        let mut state = open_state(dir.path());
        state
            .settings
            .update(Settings {
                log_level: LogLevel::Debug,
                ..Settings::default()
            })
            .await
            .unwrap();
        state.log_override = Some(LogLevel::Trace);

        let report = status(&state, dir.path(), None);

        assert_eq!(report.log_level, LogLevel::Trace);
        assert!(report.log_level_from_cli);
    }

    #[test]
    fn status_lists_an_open_connection_with_its_health() {
        let dir = tempfile::tempdir().unwrap();
        let state = open_state(dir.path());
        state.sessions.insert(crate::session::testing::session("a"));

        let report = status(&state, dir.path(), None);

        let rows = &report.groups[1].rows;
        assert_eq!(rows.len(), 1);
        assert!(rows[0].label.starts_with("local"), "{}", rows[0].label);
        assert_eq!(rows[0].value, "Connected");
        assert_eq!(rows[0].tone, StatusTone::Ok);
        let description = rows[0].description.as_deref().unwrap_or_default();
        assert!(
            description.starts_with("root@127.0.0.1:3306 · "),
            "{description}"
        );
    }
}
