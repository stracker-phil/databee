use std::path::Path;
use std::time::Duration;

use burrow_core::lenient::lenient;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::db::CellLimit;
use crate::error::{AppError, AppResult};
use burrow_core::json_store::JsonStore;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default, TS)]
#[ts(export, export_to = "src/api/types.gen.ts")]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(
    Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default, clap::ValueEnum, TS,
)]
#[ts(export, export_to = "src/api/types.gen.ts")]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Error,
    Warn,
    #[default]
    Info,
    Debug,
    Trace,
}

impl From<LogLevel> for log::LevelFilter {
    fn from(level: LogLevel) -> Self {
        match level {
            LogLevel::Error => log::LevelFilter::Error,
            LogLevel::Warn => log::LevelFilter::Warn,
            LogLevel::Info => log::LevelFilter::Info,
            LogLevel::Debug => log::LevelFilter::Debug,
            LogLevel::Trace => log::LevelFilter::Trace,
        }
    }
}

/// Accent hues; every color scheme defines each one. Values are uncolored by default, so no hue
/// is reserved for status.
pub const ACCENTS: &[&str] = &[
    "orange", "gold", "red", "magenta", "purple", "indigo", "blue", "teal", "graphite",
];

pub fn is_accent(name: &str) -> bool {
    ACCENTS.contains(&name)
}

/// Built-in color schemes (`src/styles/schemes/<id>.css`).
pub const SCHEMES: &[&str] = &[
    "ayu-mirage",
    "monokai",
    "nord",
    "solarized-dark",
    "ayu-light",
    "catppuccin-latte",
    "github-light",
    "solarized-light",
];

const DEFAULT_LIGHT_SCHEME: &str = "ayu-light";
const DEFAULT_DARK_SCHEME: &str = "ayu-mirage";

/// Row padding steps (1 tightest, 4 loosest); the frontend maps each to px.
const ROW_PADDING_MIN: u8 = 1;
const ROW_PADDING_MAX: u8 = 4;
const DEFAULT_ROW_PADDING: u8 = 2;

/// Object columns shown side by side at most; the frontend shows fewer when they don't fit.
const MAX_PANES_MIN: u8 = 1;
const MAX_PANES_MAX: u8 = 3;
const DEFAULT_MAX_PANES: u8 = 2;

/// Reads `rowPadding`, or the retired `density` key it replaced (`compact` is the tightest step).
/// Anything unreadable falls back to the default step instead of failing the file.
fn row_padding<'de, D>(deserializer: D) -> Result<u8, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = serde_json::Value::deserialize(deserializer)?;
    Ok(match &raw {
        serde_json::Value::String(density) if density == "compact" => 1,
        serde_json::Value::Number(n) => n
            .as_u64()
            .and_then(|n| u8::try_from(n).ok())
            .unwrap_or(DEFAULT_ROW_PADDING),
        _ => DEFAULT_ROW_PADDING,
    })
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
#[ts(export, export_to = "src/api/types.gen.ts")]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// Which of the two schemes applies: light, dark, or the OS appearance.
    #[serde(deserialize_with = "lenient")]
    pub theme: Theme,
    #[serde(deserialize_with = "lenient")]
    pub light_scheme: String,
    #[serde(deserialize_with = "lenient")]
    pub dark_scheme: String,
    pub accent: String,
    /// Chrome: sidebar, tabs, labels, buttons (also scales rem).
    pub ui_font_size: u8,
    /// Data: grid cells, document values, trees, SQL editor. Reads the old `editorFontSize` key.
    #[serde(alias = "editorFontSize")]
    pub data_font_size: u8,
    #[serde(alias = "density", deserialize_with = "row_padding")]
    pub row_padding: u8,
    /// An installed font family; `None` uses the bundled Geist.
    #[serde(deserialize_with = "lenient")]
    pub font_ui: Option<String>,
    /// An installed font family; `None` uses the bundled JetBrains Mono.
    #[serde(deserialize_with = "lenient")]
    pub font_mono: Option<String>,
    /// How many columns of an object tab show side by side at most (1 to 3).
    pub max_panes: u8,
    pub row_limit: u32,
    pub query_timeout_secs: u32,
    /// How often a live object column reads its row again.
    pub live_interval_secs: u32,
    /// A table tab checks the rows it shows against the database every few seconds.
    pub table_live_check: bool,
    pub confirm_destructive: bool,
    pub null_label: String,
    /// Longer text cells cross IPC as a preview; `fetch_cell` returns the full value.
    pub max_cell_chars: u32,
    pub connect_timeout_secs: u32,
    pub default_port: u16,
    pub show_system_schemas: bool,
    #[serde(deserialize_with = "lenient")]
    pub log_level: LogLevel,
    /// The usage log records what the owner does (ids and kinds only).
    pub record_usage: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: Theme::System,
            light_scheme: DEFAULT_LIGHT_SCHEME.into(),
            dark_scheme: DEFAULT_DARK_SCHEME.into(),
            accent: "orange".into(),
            ui_font_size: 13,
            data_font_size: 12,
            row_padding: DEFAULT_ROW_PADDING,
            font_ui: None,
            font_mono: None,
            max_panes: DEFAULT_MAX_PANES,
            row_limit: 1000,
            query_timeout_secs: 30,
            live_interval_secs: 2,
            table_live_check: true,
            confirm_destructive: true,
            null_label: "NULL".into(),
            max_cell_chars: 500,
            connect_timeout_secs: 10,
            default_port: 3306,
            show_system_schemas: false,
            log_level: LogLevel::Info,
            record_usage: true,
        }
    }
}

impl Settings {
    pub fn query_timeout(&self) -> Duration {
        Duration::from_secs(self.query_timeout_secs.into())
    }

    pub fn cell_limit(&self) -> CellLimit {
        CellLimit(self.max_cell_chars as usize)
    }

    pub fn connect_timeout(&self) -> Duration {
        Duration::from_secs(self.connect_timeout_secs.into())
    }

    /// Clamps every value into a usable range, so a hand-edited file can't break the app.
    pub fn sanitized(mut self) -> Self {
        let d = Settings::default();
        // Retired accents (`pink`, the old `green`) and typos all land on the default.
        if !is_accent(&self.accent) {
            self.accent = d.accent;
        }
        if !SCHEMES.contains(&self.light_scheme.as_str()) {
            self.light_scheme = d.light_scheme;
        }
        if !SCHEMES.contains(&self.dark_scheme.as_str()) {
            self.dark_scheme = d.dark_scheme;
        }
        self.row_padding = self.row_padding.clamp(ROW_PADDING_MIN, ROW_PADDING_MAX);
        self.max_panes = self.max_panes.clamp(MAX_PANES_MIN, MAX_PANES_MAX);
        self.font_ui = family_name(self.font_ui);
        self.font_mono = family_name(self.font_mono);
        self.ui_font_size = self.ui_font_size.clamp(10, 24);
        self.data_font_size = self.data_font_size.clamp(9, 28);
        self.row_limit = self.row_limit.clamp(10, 100_000);
        self.query_timeout_secs = self.query_timeout_secs.clamp(1, 3600);
        self.live_interval_secs = self.live_interval_secs.clamp(1, 60);
        self.max_cell_chars = self.max_cell_chars.clamp(20, 100_000);
        self.connect_timeout_secs = self.connect_timeout_secs.clamp(1, 120);
        if self.default_port == 0 {
            self.default_port = d.default_port;
        }
        self
    }

    fn patched(&self, patch: SettingsPatch) -> AppResult<Self> {
        let mut settings = serde_json::to_value(self).expect("settings are plain values");
        for (field, value) in patch {
            settings[field] = value;
        }
        serde_json::from_value(settings)
            .map_err(|e| AppError::InvalidInput(format!("Invalid setting: {e}")))
    }

    /// Both text sizes one step larger or smaller, or back to the defaults with `None`; clamped like any edit.
    pub fn zoomed(self, step: Option<i8>) -> Self {
        let d = Settings::default();
        let (ui_font_size, data_font_size) = match step {
            None => (d.ui_font_size, d.data_font_size),
            Some(step) => (
                self.ui_font_size.saturating_add_signed(step),
                self.data_font_size.saturating_add_signed(step),
            ),
        };
        Settings {
            ui_font_size,
            data_font_size,
            ..self
        }
        .sanitized()
    }

    /// Reads the settings without the store's quarantine, so a short-lived second process
    /// never moves the running app's file aside.
    pub fn peek(dir: &Path) -> Settings {
        std::fs::read_to_string(dir.join(FILE_NAME))
            .ok()
            .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok())
            .unwrap_or_default()
            .sanitized()
    }
}

/// A blank family name means "use the bundled font".
fn family_name(name: Option<String>) -> Option<String> {
    let trimmed = name?.trim().to_string();
    (!trimmed.is_empty()).then_some(trimmed)
}

const FILE_NAME: &str = "settings.json";

/// The changed fields of a `Settings`, by their JSON names.
pub type SettingsPatch = serde_json::Map<String, Value>;

pub struct SettingsStore {
    store: JsonStore<Settings>,
}

impl SettingsStore {
    #[cfg(test)]
    pub fn open(dir: &Path) -> Self {
        Self::open_reported(dir).0
    }

    /// `open`, with the backup's file name if `settings.json` could not be read and was moved aside.
    pub fn open_reported(dir: &Path) -> (Self, Option<String>) {
        let store = JsonStore::open_with(dir.join(FILE_NAME), Settings::sanitized);
        let lost = super::moved_aside(store.loaded());
        (Self { store }, lost)
    }

    pub fn get(&self) -> Settings {
        self.store.read(Settings::clone)
    }

    /// Changes the fields in `patch` only, so a value another window or a zoom saved meanwhile stays.
    /// Returns `(previous, saved)`.
    pub async fn patch(&self, patch: SettingsPatch) -> AppResult<(Settings, Settings)> {
        self.store
            .update_async(move |current| {
                let next = current.patched(patch)?.sanitized();
                let previous = std::mem::replace(current, next);
                Ok((previous, current.clone()))
            })
            .await?
    }

    /// Replaces the settings with `f(current)` under the store's lock, so two changes at once both
    /// land. Returns `(previous, saved)`.
    pub async fn modify(
        &self,
        f: impl FnOnce(Settings) -> Settings + Send + 'static,
    ) -> AppResult<(Settings, Settings)> {
        self.store
            .update_async(move |current| {
                let next = f(current.clone()).sanitized();
                let previous = std::mem::replace(current, next);
                (previous, current.clone())
            })
            .await
            .map_err(AppError::from)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresh_install_uses_defaults() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(SettingsStore::open(dir.path()).get(), Settings::default());
    }

    fn fields(value: serde_json::Value) -> SettingsPatch {
        serde_json::from_value(value).unwrap()
    }

    #[tokio::test]
    async fn patches_persist_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::open(dir.path());
        store
            .patch(fields(serde_json::json!({
                "theme": "dark",
                "rowLimit": 250,
                "nullLabel": "∅",
            })))
            .await
            .unwrap();
        assert_eq!(
            SettingsStore::open(dir.path()).get(),
            Settings {
                theme: Theme::Dark,
                row_limit: 250,
                null_label: "∅".into(),
                ..Settings::default()
            }
        );
    }

    #[tokio::test]
    async fn a_patch_keeps_a_field_changed_in_between() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::open(dir.path());
        store.modify(|s| s.zoomed(Some(1))).await.unwrap();

        let (_, saved) = store
            .patch(fields(serde_json::json!({"rowLimit": 250})))
            .await
            .unwrap();

        let expected = Settings {
            row_limit: 250,
            ..Settings::default().zoomed(Some(1))
        };
        assert_eq!(saved, expected);
        assert_eq!(SettingsStore::open(dir.path()).get(), expected);
    }

    async fn store_with_changes(dir: &Path) -> (SettingsStore, Settings) {
        let store = SettingsStore::open(dir);
        let (_, saved) = store
            .patch(fields(serde_json::json!({
                "theme": "dark",
                "rowLimit": 250,
                "rowPadding": 4,
            })))
            .await
            .unwrap();
        (store, saved)
    }

    #[tokio::test]
    async fn a_patch_with_a_value_of_the_wrong_type_is_refused_and_changes_nothing() {
        for patch in [
            serde_json::json!({"rowLimit": "many"}),
            serde_json::json!({"accent": 5}),
            serde_json::json!({"confirmDestructive": "no", "nullLabel": "-"}),
            serde_json::json!({"nullLabel": null}),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let (store, before) = store_with_changes(dir.path()).await;
            let file = std::fs::read(dir.path().join("settings.json")).unwrap();

            let err = store.patch(fields(patch.clone())).await.unwrap_err();

            assert_eq!(err.kind(), crate::error::ErrorKind::InvalidInput, "{patch}");
            assert_eq!(store.get(), before, "{patch}");
            assert_eq!(
                std::fs::read(dir.path().join("settings.json")).unwrap(),
                file,
                "{patch}"
            );
        }
    }

    #[tokio::test]
    async fn a_patch_with_an_unreadable_lenient_value_falls_back_for_that_field_only() {
        let dir = tempfile::tempdir().unwrap();
        let (store, before) = store_with_changes(dir.path()).await;

        let (_, saved) = store
            .patch(fields(
                serde_json::json!({"theme": 5, "rowPadding": "wide"}),
            ))
            .await
            .unwrap();

        let expected = Settings {
            theme: Theme::System,
            row_padding: 2,
            ..before
        };
        assert_eq!(saved, expected);
        assert_eq!(SettingsStore::open(dir.path()).get(), expected);
    }

    #[test]
    fn partial_file_fills_missing_fields_with_defaults() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("settings.json"), r#"{"rowLimit": 42}"#).unwrap();
        let settings = SettingsStore::open(dir.path()).get();
        assert_eq!(settings.row_limit, 42);
        assert_eq!(settings.null_label, "NULL");
    }

    #[test]
    fn peek_reads_valid_values_and_sanitizes_them() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("settings.json"),
            r#"{"defaultPort": 3307, "rowLimit": 0}"#,
        )
        .unwrap();
        let settings = Settings::peek(dir.path());
        assert_eq!(settings.default_port, 3307);
        assert_eq!(settings.row_limit, 10);
    }

    #[test]
    fn live_interval_defaults_to_two_seconds_and_is_clamped_to_one_to_sixty() {
        assert_eq!(Settings::default().live_interval_secs, 2);
        for (stored, expected) in [
            (r#"{}"#, 2),
            (r#"{"liveIntervalSecs": 0}"#, 1),
            (r#"{"liveIntervalSecs": 1}"#, 1),
            (r#"{"liveIntervalSecs": 5}"#, 5),
            (r#"{"liveIntervalSecs": 60}"#, 60),
            (r#"{"liveIntervalSecs": 600}"#, 60),
        ] {
            let dir = tempfile::tempdir().unwrap();
            std::fs::write(dir.path().join("settings.json"), stored).unwrap();

            assert_eq!(
                Settings::peek(dir.path()).live_interval_secs,
                expected,
                "{stored}"
            );
        }
    }

    #[test]
    fn record_usage_is_on_unless_the_file_turns_it_off() {
        assert!(Settings::default().record_usage);
        for (stored, expected) in [
            (r#"{}"#, true),
            (r#"{"rowLimit": 42}"#, true),
            (r#"{"recordUsage": true}"#, true),
            (r#"{"recordUsage": false}"#, false),
        ] {
            let dir = tempfile::tempdir().unwrap();
            std::fs::write(dir.path().join("settings.json"), stored).unwrap();

            assert_eq!(
                SettingsStore::open(dir.path()).get().record_usage,
                expected,
                "{stored}"
            );
        }
    }

    #[test]
    fn table_live_check_is_on_unless_the_file_turns_it_off() {
        assert!(Settings::default().table_live_check);
        for (stored, expected) in [
            (r#"{}"#, true),
            (r#"{"rowLimit": 42}"#, true),
            (r#"{"tableLiveCheck": true}"#, true),
            (r#"{"tableLiveCheck": false}"#, false),
        ] {
            let dir = tempfile::tempdir().unwrap();
            std::fs::write(dir.path().join("settings.json"), stored).unwrap();

            assert_eq!(
                SettingsStore::open(dir.path()).get().table_live_check,
                expected,
                "{stored}"
            );
        }
    }

    #[test]
    fn peek_on_corrupt_file_returns_defaults_and_leaves_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        std::fs::write(&file, "{ not json").unwrap();

        assert_eq!(Settings::peek(dir.path()), Settings::default());

        assert_eq!(std::fs::read_to_string(&file).unwrap(), "{ not json");
        let names: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(names, vec![std::ffi::OsString::from("settings.json")]);
    }

    #[test]
    fn old_editor_font_size_and_retired_accents_migrate() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("settings.json"),
            r#"{"editorFontSize": 15, "accent": "green"}"#,
        )
        .unwrap();
        let settings = SettingsStore::open(dir.path()).get();
        assert_eq!(settings.data_font_size, 15);
        assert_eq!(settings.ui_font_size, 13);
        assert_eq!(settings.accent, "orange");
    }

    #[tokio::test]
    async fn out_of_range_values_are_clamped_on_patch() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::open(dir.path());
        let saved = store
            .patch(fields(serde_json::json!({
                "rowLimit": 0,
                "dataFontSize": 99,
                "uiFontSize": 2,
                "accent": "neon",
            })))
            .await
            .unwrap()
            .1;
        assert_eq!(saved.row_limit, 10);
        assert_eq!(saved.data_font_size, 28);
        assert_eq!(saved.ui_font_size, 10);
        assert_eq!(saved.accent, "orange");
    }

    #[test]
    fn zoom_steps_change_both_text_sizes_within_their_limits() {
        let at = |ui_font_size, data_font_size| Settings {
            ui_font_size,
            data_font_size,
            ..Settings::default()
        };
        for (start, step, expected) in [
            (at(13, 12), Some(1), (14, 13)),
            (at(13, 12), Some(-1), (12, 11)),
            (at(24, 28), Some(1), (24, 28)),
            (at(10, 9), Some(-1), (10, 9)),
            (at(20, 20), None, (13, 12)),
            (at(10, 9), None, (13, 12)),
        ] {
            let zoomed = start.clone().zoomed(step);
            assert_eq!(
                (zoomed.ui_font_size, zoomed.data_font_size),
                expected,
                "{start:?} {step:?}"
            );
        }
    }

    #[test]
    fn zooming_keeps_the_other_settings() {
        let settings = Settings {
            row_limit: 250,
            ..Settings::default()
        };
        assert_eq!(settings.clone().zoomed(Some(1)).row_limit, 250);
    }

    fn open_with_json(json: &str) -> (tempfile::TempDir, SettingsStore) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("settings.json"), json).unwrap();
        let store = SettingsStore::open(dir.path());
        (dir, store)
    }

    #[test]
    fn zero_default_port_loads_as_3306() {
        let (_dir, store) = open_with_json(r#"{"defaultPort": 0}"#);
        assert_eq!(store.get().default_port, 3306);
    }

    #[test]
    fn timeouts_are_clamped_on_load() {
        for (json, query, connect) in [
            (r#"{"queryTimeoutSecs": 0, "connectTimeoutSecs": 0}"#, 1, 1),
            (
                r#"{"queryTimeoutSecs": 99999, "connectTimeoutSecs": 999}"#,
                3600,
                120,
            ),
        ] {
            let (_dir, store) = open_with_json(json);
            let settings = store.get();
            assert_eq!(settings.query_timeout_secs, query, "{json}");
            assert_eq!(settings.connect_timeout_secs, connect, "{json}");
        }
    }

    #[test]
    fn timeouts_are_the_clamped_seconds_as_durations() {
        for (settings, query, connect) in [
            (Settings::default(), 30, 10),
            (
                Settings {
                    query_timeout_secs: 0,
                    connect_timeout_secs: 0,
                    ..Settings::default()
                },
                1,
                1,
            ),
            (
                Settings {
                    query_timeout_secs: 99_999,
                    connect_timeout_secs: 999,
                    ..Settings::default()
                },
                3600,
                120,
            ),
        ] {
            let settings = settings.sanitized();
            assert_eq!(settings.query_timeout(), Duration::from_secs(query));
            assert_eq!(settings.connect_timeout(), Duration::from_secs(connect));
        }
    }

    #[test]
    fn unknown_enum_values_fall_back_without_quarantining_the_file() {
        let json = r#"{"theme": "neon", "rowLimit": 42, "density": "compact", "logLevel": "loud"}"#;
        let (dir, store) = open_with_json(json);

        let settings = store.get();
        assert_eq!(settings.theme, Theme::System);
        assert_eq!(settings.row_limit, 42);
        assert_eq!(settings.row_padding, 1);
        assert_eq!(settings.log_level, LogLevel::Info);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("settings.json")).unwrap(),
            json
        );
        let names: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(names, vec![std::ffi::OsString::from("settings.json")]);
    }

    #[test]
    fn retired_inspector_dock_key_loads_without_quarantine_and_keeps_other_fields() {
        for dock in [r#""bottom""#, r#""right""#, "5"] {
            let json = format!(r#"{{"inspectorDock": {dock}, "rowLimit": 42, "theme": "dark"}}"#);
            let (dir, store) = open_with_json(&json);

            let settings = store.get();
            assert_eq!(settings.row_limit, 42, "{json}");
            assert_eq!(settings.theme, Theme::Dark, "{json}");
            let names: Vec<_> = std::fs::read_dir(dir.path())
                .unwrap()
                .map(|e| e.unwrap().file_name())
                .collect();
            assert_eq!(
                names,
                vec![std::ffi::OsString::from("settings.json")],
                "{json}"
            );
        }
    }

    #[test]
    fn defaults_use_orange_accent_middle_padding_and_bundled_fonts() {
        let settings = Settings::default();
        assert_eq!(settings.accent, "orange");
        assert_eq!(settings.row_padding, 2);
        assert_eq!(settings.font_ui, None);
        assert_eq!(settings.font_mono, None);
        assert_eq!(settings.light_scheme, "ayu-light");
        assert_eq!(settings.dark_scheme, "ayu-mirage");
    }

    #[test]
    fn only_the_listed_accent_names_are_accents() {
        for (name, expected) in [
            ("orange", true),
            ("gold", true),
            ("blue", true),
            ("purple", true),
            ("graphite", true),
            ("pink", false),
            ("green", false),
            ("Gold", false),
            (" gold", false),
            ("", false),
        ] {
            assert_eq!(is_accent(name), expected, "{name:?}");
        }
    }

    #[test]
    fn retired_and_unknown_accents_become_orange_and_known_ones_stay() {
        for (accent, expected) in [
            ("pink", "orange"),
            ("neon", "orange"),
            ("green", "orange"),
            ("gold", "gold"),
            ("graphite", "graphite"),
        ] {
            let json = format!(r#"{{"accent": "{accent}"}}"#);
            let (_dir, store) = open_with_json(&json);
            assert_eq!(store.get().accent, expected, "{accent}");
        }
    }

    #[test]
    fn row_padding_is_clamped_and_unreadable_values_use_the_default() {
        for (json, expected) in [
            (r#"{"rowPadding": 0}"#, 1),
            (r#"{"rowPadding": 1}"#, 1),
            (r#"{"rowPadding": 4}"#, 4),
            (r#"{"rowPadding": 9}"#, 4),
            (r#"{"rowPadding": 300}"#, 2),
            (r#"{"rowPadding": -1}"#, 2),
            (r#"{"rowPadding": "wide"}"#, 2),
            (r#"{}"#, 2),
        ] {
            let (_dir, store) = open_with_json(json);
            assert_eq!(store.get().row_padding, expected, "{json}");
        }
    }

    #[test]
    fn max_panes_defaults_to_two_when_the_stored_file_lacks_it() {
        let (_dir, store) = open_with_json(r#"{"rowLimit": 42}"#);
        assert_eq!(store.get().max_panes, 2);
        assert_eq!(Settings::default().max_panes, 2);
    }

    #[test]
    fn max_panes_is_clamped_to_one_through_three() {
        for (json, expected) in [
            (r#"{"maxPanes": 0}"#, 1),
            (r#"{"maxPanes": 1}"#, 1),
            (r#"{"maxPanes": 3}"#, 3),
            (r#"{"maxPanes": 9}"#, 3),
        ] {
            let (_dir, store) = open_with_json(json);
            assert_eq!(store.get().max_panes, expected, "{json}");
        }
        for (max_panes, expected) in [(0, 1), (2, 2), (9, 3)] {
            let settings = Settings {
                max_panes,
                ..Settings::default()
            };
            assert_eq!(settings.sanitized().max_panes, expected, "{max_panes}");
        }
    }

    #[test]
    fn max_panes_serializes_as_camel_case() {
        let value = serde_json::to_value(Settings {
            max_panes: 3,
            ..Settings::default()
        })
        .unwrap();
        assert_eq!(value["maxPanes"], serde_json::json!(3));
        assert!(value.get("max_panes").is_none());
    }

    #[test]
    fn old_density_key_migrates_to_row_padding() {
        for (json, expected) in [
            (r#"{"density": "compact"}"#, 1),
            (r#"{"density": "comfortable"}"#, 2),
        ] {
            let (_dir, store) = open_with_json(json);
            assert_eq!(store.get().row_padding, expected, "{json}");
        }
    }

    #[test]
    fn missing_schemes_use_the_defaults() {
        let (_dir, store) = open_with_json(r#"{"rowLimit": 42}"#);
        let settings = store.get();
        assert_eq!(settings.light_scheme, "ayu-light");
        assert_eq!(settings.dark_scheme, "ayu-mirage");
    }

    #[test]
    fn known_schemes_are_kept() {
        let (_dir, store) =
            open_with_json(r#"{"lightScheme": "ayu-mirage", "darkScheme": "ayu-light"}"#);
        let settings = store.get();
        assert_eq!(settings.light_scheme, "ayu-mirage");
        assert_eq!(settings.dark_scheme, "ayu-light");
    }

    #[test]
    fn newly_added_schemes_load_and_survive_sanitizing() {
        let (_dir, store) =
            open_with_json(r#"{"lightScheme": "solarized-light", "darkScheme": "nord"}"#);
        let settings = store.get();
        assert_eq!(settings.light_scheme, "solarized-light");
        assert_eq!(settings.dark_scheme, "nord");

        let sanitized = settings.clone().sanitized();
        assert_eq!(sanitized.light_scheme, "solarized-light");
        assert_eq!(sanitized.dark_scheme, "nord");
    }

    #[test]
    fn unknown_scheme_next_to_a_known_one_falls_back_alone() {
        let (_dir, store) =
            open_with_json(r#"{"lightScheme": "solarized-light", "darkScheme": "nord-dark"}"#);
        let settings = store.get();
        assert_eq!(settings.light_scheme, "solarized-light");
        assert_eq!(settings.dark_scheme, "ayu-mirage");
    }

    #[test]
    fn unknown_or_non_string_schemes_reset_without_quarantining_the_file() {
        let json = r#"{"lightScheme": "solarized", "darkScheme": 7, "rowLimit": 42}"#;
        let (dir, store) = open_with_json(json);

        let settings = store.get();
        assert_eq!(settings.light_scheme, "ayu-light");
        assert_eq!(settings.dark_scheme, "ayu-mirage");
        assert_eq!(settings.row_limit, 42);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("settings.json")).unwrap(),
            json
        );
        let names: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(names, vec![std::ffi::OsString::from("settings.json")]);
    }

    #[test]
    fn font_families_are_trimmed_and_blank_means_bundled() {
        for (json, ui, mono) in [
            (r#"{"fontUi": ""}"#, None, None),
            (r#"{"fontUi": "   ", "fontMono": "\t"}"#, None, None),
            (r#"{"fontUi": null}"#, None, None),
            (r#"{"fontUi": 5}"#, None, None),
            (
                r#"{"fontUi": "  Inter ", "fontMono": " Fira Code "}"#,
                Some("Inter"),
                Some("Fira Code"),
            ),
        ] {
            let (_dir, store) = open_with_json(json);
            let settings = store.get();
            assert_eq!(settings.font_ui.as_deref(), ui, "{json}");
            assert_eq!(settings.font_mono.as_deref(), mono, "{json}");
        }
    }

    #[test]
    fn peek_applies_the_new_appearance_rules() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("settings.json"),
            r#"{"accent": "pink", "density": "compact", "darkScheme": "solarized", "fontMono": " "}"#,
        )
        .unwrap();
        let settings = Settings::peek(dir.path());
        assert_eq!(settings.accent, "orange");
        assert_eq!(settings.row_padding, 1);
        assert_eq!(settings.dark_scheme, "ayu-mirage");
        assert_eq!(settings.font_mono, None);
    }

    #[tokio::test]
    async fn patch_returns_previous_and_sanitized_saved_settings() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::open(dir.path());
        let before = store.get();

        let (previous, saved) = store
            .patch(fields(serde_json::json!({"theme": "dark", "rowLimit": 0})))
            .await
            .unwrap();

        assert_eq!(previous, before);
        assert_eq!(
            saved,
            Settings {
                theme: Theme::Dark,
                row_limit: 10,
                ..Settings::default()
            }
        );
        assert_eq!(store.get(), saved);
    }

    #[tokio::test]
    async fn two_modifications_at_once_both_land() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::open(dir.path());

        let (first, second) = tokio::join!(
            store.modify(|s| s.zoomed(Some(1))),
            store.modify(|s| s.zoomed(Some(1)))
        );
        first.unwrap();
        second.unwrap();

        let twice = Settings::default().zoomed(Some(1)).zoomed(Some(1));
        assert_ne!(twice, Settings::default().zoomed(Some(1)));
        assert_eq!(store.get(), twice);
    }

    #[tokio::test]
    async fn modify_keeps_the_other_settings_and_persists_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::open(dir.path());
        let before = Settings {
            row_limit: 250,
            ..Settings::default()
        };
        store
            .patch(fields(serde_json::json!({"rowLimit": 250})))
            .await
            .unwrap();

        let (previous, saved) = store.modify(|s| s.zoomed(Some(1))).await.unwrap();

        assert_eq!(previous, before);
        assert_eq!(saved, before.zoomed(Some(1)));
        assert_eq!(saved.row_limit, 250);
        assert_eq!(SettingsStore::open(dir.path()).get(), saved);
    }
}
