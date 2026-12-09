use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};
use crate::folders;
use crate::launch::LaunchEvent;
use crate::menu;
use crate::state::{AppState, ConnectionFootprint};
use crate::store::history::HistoryEntry;
use crate::store::keybindings::Keybindings;
use crate::store::recents::RecentConnection;
use crate::store::settings::{LogLevel, Settings, Theme};
use crate::store::ui_state::UiState;
use crate::window;

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings.get()
}

/// What a settings change has to apply outside the store.
#[derive(Debug, PartialEq)]
struct SettingsEffects {
    theme: Option<Theme>,
    log_level: Option<log::LevelFilter>,
}

/// Without `previous` (at startup) everything applies. A `--log-level` from the CLI wins over
/// the stored level for the app's lifetime.
fn settings_effects(
    previous: Option<&Settings>,
    saved: &Settings,
    log_override: Option<LogLevel>,
) -> SettingsEffects {
    let startup = previous.is_none();
    let log_level = match log_override {
        Some(cli_level) => startup.then_some(cli_level),
        None => previous
            .is_none_or(|p| p.log_level != saved.log_level)
            .then_some(saved.log_level),
    };
    SettingsEffects {
        theme: previous
            .is_none_or(|p| p.theme != saved.theme)
            .then_some(saved.theme),
        log_level: log_level.map(Into::into),
    }
}

pub fn apply_settings(app: &AppHandle, previous: Option<&Settings>, saved: &Settings) {
    let effects = settings_effects(previous, saved, app.state::<AppState>().log_override);
    if let Some(theme) = effects.theme {
        window::apply_window_theme(app, theme);
    }
    if let Some(level) = effects.log_level {
        log::set_max_level(level);
    }
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: Settings,
) -> AppResult<Settings> {
    let (previous, saved) = state.settings.update(settings).await?;
    apply_settings(&app, Some(&previous), &saved);
    window::announce_settings(&app);
    log::info!("Settings updated");
    Ok(saved)
}

#[tauri::command]
pub fn get_keybindings(state: State<'_, AppState>) -> Keybindings {
    state.keybindings.get()
}

#[tauri::command]
pub async fn set_keybindings(
    app: AppHandle,
    state: State<'_, AppState>,
    bindings: Keybindings,
) -> AppResult<Keybindings> {
    let saved = state.keybindings.update(bindings).await?;
    menu::rebuild(&app);
    window::announce_settings(&app);
    Ok(saved)
}

/// Opens the Settings window at a page or section id, else where it was.
#[tauri::command]
pub fn open_settings(app: AppHandle, page: Option<String>) {
    window::settings::open(&app, page.as_deref());
}

#[tauri::command]
pub fn hide_settings(app: AppHandle) {
    window::settings::hide(&app);
}

#[tauri::command]
pub fn get_ui_state(state: State<'_, AppState>, identity: String) -> UiState {
    state.ui_state.get(&identity)
}

#[tauri::command]
pub async fn set_ui_state(
    state: State<'_, AppState>,
    identity: String,
    ui: UiState,
) -> AppResult<UiState> {
    state.ui_state.set(&identity, ui).await
}

#[tauri::command]
pub async fn open_log_folder(app: AppHandle) -> AppResult<()> {
    folders::reveal_logs(&app)
}

/// A native save panel; the chosen path, or `None` when cancelled. Only a path chosen here can
/// be written to (`ChosenSavePaths`).
#[tauri::command]
pub async fn choose_save_path(
    app: AppHandle,
    state: State<'_, AppState>,
    file_name: String,
    extension: String,
) -> AppResult<Option<String>> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_file_name(&file_name)
        .add_filter(&extension, &[extension.as_str()])
        .save_file(move |path| {
            let _ = tx.send(path);
        });
    let chosen = rx
        .await
        .map_err(|_| AppError::Io("The save panel closed without an answer".into()))?;
    let Some(path) = chosen else { return Ok(None) };
    let path = path
        .into_path()
        .map_err(|e| AppError::Io(format!("The chosen path is not a file path: {e}")))?;
    let path = path.to_string_lossy().into_owned();
    state.save_paths.allow(&path);
    Ok(Some(path))
}

/// Only web links may be opened from data; anything else (file:, custom schemes) is refused.
/// http(s) only, and without credentials, which the browser would send on.
fn is_web_url(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https") && u.username().is_empty() && u.password().is_none()
    })
}

#[tauri::command]
pub async fn open_url(app: AppHandle, url: String) -> AppResult<()> {
    if !is_web_url(&url) {
        return Err(AppError::InvalidInput(format!("Not a web link: {url}")));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| AppError::Io(e.to_string()))
}

#[tauri::command]
pub fn take_launch_events(state: State<'_, AppState>) -> Vec<LaunchEvent> {
    state.launches.take_events()
}

#[tauri::command]
pub fn list_recents(state: State<'_, AppState>) -> Vec<RecentConnection> {
    state.recents.list()
}

#[tauri::command]
pub async fn remove_recent(state: State<'_, AppState>, identity: String) -> AppResult<()> {
    state.remove_connection(&identity).await
}

#[tauri::command]
pub fn connection_footprint(state: State<'_, AppState>, identity: String) -> ConnectionFootprint {
    state.connection_footprint(&identity)
}

/// The backup's file name once, if the saved connections could not be read at startup.
#[tauri::command]
pub fn take_lost_recents(state: State<'_, AppState>) -> Option<String> {
    state.recents.take_lost_index()
}

#[tauri::command]
pub async fn rename_connection_slug(
    state: State<'_, AppState>,
    identity: String,
    slug: String,
) -> AppResult<()> {
    state.rename_connection(&identity, &slug).await
}

#[tauri::command]
pub fn list_history(state: State<'_, AppState>, account: String) -> Vec<HistoryEntry> {
    state.history.list(&account)
}

#[tauri::command]
pub async fn clear_history(state: State<'_, AppState>, account: String) -> AppResult<()> {
    state.history.clear(&account).await
}

#[tauri::command]
pub fn log_frontend_error(message: String) {
    log::error!(target: "frontend", "{}", sanitize_log_text(&message));
}

const MAX_LOGGED_BYTES: usize = 4096;

/// Bounds text from the page or another process and escapes line breaks, so it cannot flood the
/// log or forge log lines.
pub fn sanitize_log_text(text: &str) -> String {
    text[..text.floor_char_boundary(MAX_LOGGED_BYTES)]
        .replace('\n', "\\n")
        .replace('\r', "\\r")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_links_can_be_opened() {
        assert!(is_web_url("https://shop.example.com/checkout"));
        assert!(is_web_url("http://localhost:8080"));
        assert!(!is_web_url("file:///etc/passwd"));
        assert!(!is_web_url("javascript:alert(1)"));
        assert!(!is_web_url("not a url"));
    }

    #[test]
    fn web_url_rules_cover_scheme_case_and_credentials() {
        for (url, allowed) in [
            ("mailto:a@b.c", false),
            ("HTTPS://example.com", true),
            ("https://user:pw@example.com", false),
            ("https://user@example.com", false),
        ] {
            assert_eq!(is_web_url(url), allowed, "{url}");
        }
    }

    #[test]
    fn logged_text_is_cut_on_a_char_boundary() {
        let text = format!("{}é", "a".repeat(MAX_LOGGED_BYTES - 1));
        let cut = sanitize_log_text(&text);
        assert_eq!(cut, "a".repeat(MAX_LOGGED_BYTES - 1));
        assert!(sanitize_log_text(&"x".repeat(10_000)).len() <= MAX_LOGGED_BYTES);
    }

    #[test]
    fn logged_text_escapes_line_breaks() {
        assert_eq!(sanitize_log_text("a\nb\rc"), "a\\nb\\rc");
    }

    fn with_theme(theme: Theme) -> Settings {
        Settings {
            theme,
            ..Settings::default()
        }
    }

    #[test]
    fn changed_theme_is_applied() {
        let previous = with_theme(Theme::Light);
        let saved = with_theme(Theme::Dark);
        let effects = settings_effects(Some(&previous), &saved, None);
        assert_eq!(
            effects,
            SettingsEffects {
                theme: Some(Theme::Dark),
                log_level: None,
            }
        );
    }

    #[test]
    fn unchanged_settings_apply_nothing() {
        let settings = Settings::default();
        let effects = settings_effects(Some(&settings), &settings, None);
        assert_eq!(
            effects,
            SettingsEffects {
                theme: None,
                log_level: None,
            }
        );
    }

    #[test]
    fn changed_log_level_is_applied() {
        let previous = Settings::default();
        let saved = Settings {
            log_level: LogLevel::Debug,
            ..Settings::default()
        };
        let effects = settings_effects(Some(&previous), &saved, None);
        assert_eq!(effects.log_level, Some(log::LevelFilter::Debug));
    }

    #[test]
    fn cli_log_override_beats_a_changed_log_level() {
        let previous = Settings::default();
        let saved = Settings {
            log_level: LogLevel::Trace,
            ..Settings::default()
        };
        let effects = settings_effects(Some(&previous), &saved, Some(LogLevel::Error));
        assert_eq!(effects.log_level, None);
    }

    #[test]
    fn cli_log_override_is_applied_at_startup() {
        let saved = Settings {
            log_level: LogLevel::Trace,
            ..Settings::default()
        };
        let effects = settings_effects(None, &saved, Some(LogLevel::Error));
        assert_eq!(effects.log_level, Some(log::LevelFilter::Error));
    }

    #[test]
    fn startup_without_override_applies_everything() {
        let saved = Settings {
            theme: Theme::Dark,
            log_level: LogLevel::Warn,
            ..Settings::default()
        };
        assert_eq!(
            settings_effects(None, &saved, None),
            SettingsEffects {
                theme: Some(Theme::Dark),
                log_level: Some(log::LevelFilter::Warn),
            }
        );
    }
}
