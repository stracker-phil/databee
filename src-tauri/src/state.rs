use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use burrow_core::lock::MutexExt;

use serde::Serialize;
use ts_rs::TS;

use crate::connection::ConnectionSpec;
use crate::db::{Connector, MySqlConnector};
use crate::error::AppResult;
use crate::launch::LaunchQueue;
use crate::rules::effective::RuleSources;
use crate::rules::project::LostProjects;
use crate::rules::{PresetCatalog, ProjectsStore};
use crate::save_paths::ChosenSavePaths;
use crate::saved::migrate::migrate_favorites;
use crate::secrets::SecretStore;
use crate::session::Sessions;
use crate::store::history::HistoryStore;
use crate::store::keybindings::KeybindingsStore;
use crate::store::recent_objects::RecentObjectsStore;
use crate::store::recents::RecentsStore;
use crate::store::settings::{LogLevel, SettingsStore};
use crate::store::snapshots::SnapshotStore;
use crate::store::ui_state::UiStateStore;

/// What a saved connection owns besides its entry, by count.
#[derive(Serialize, Debug, Clone, Copy, Default, PartialEq, Eq, TS)]
#[ts(export, export_to = "src/api/types.gen.ts")]
#[serde(rename_all = "camelCase")]
pub struct ConnectionFootprint {
    pub projects: usize,
    pub snapshots: usize,
    pub recent_objects: usize,
}

/// A file the owner set up that could not be read at launch and was moved aside; the page says so once.
#[derive(Serialize, Debug, Clone, PartialEq, Eq, TS)]
#[ts(export, export_to = "src/api/types.gen.ts")]
#[serde(rename_all = "camelCase")]
pub struct LostFile {
    pub file: String,
    pub backup: String,
    /// What the owner has instead, e.g. "the saved connections start empty".
    pub instead: String,
    /// Only some entries were left out: the file still loads, `backup` is a copy of the original.
    pub partly: bool,
}

impl LostFile {
    pub fn moved(file: &str, backup: String, instead: &str) -> Self {
        Self {
            file: file.into(),
            backup,
            instead: instead.into(),
            partly: false,
        }
    }
}

pub struct AppState {
    pub settings: SettingsStore,
    pub keybindings: KeybindingsStore,
    pub recents: RecentsStore,
    pub history: HistoryStore,
    pub ui_state: UiStateStore,
    pub presets: PresetCatalog,
    pub projects: ProjectsStore,
    pub recent_objects: RecentObjectsStore,
    pub snapshots: SnapshotStore,
    pub launches: LaunchQueue,
    pub save_paths: ChosenSavePaths,
    /// Shared so Keychain calls can run in blocking tasks.
    pub secrets: Arc<dyn SecretStore>,
    pub sessions: Sessions,
    pub connector: Arc<dyn Connector>,
    pub config_dir: PathBuf,
    /// `--log-level` from the CLI; wins over the stored level until the app quits.
    pub log_override: Option<LogLevel>,
    lost_files: Mutex<Vec<LostFile>>,
}

impl AppState {
    pub fn open(config_dir: &Path, secrets: Arc<dyn SecretStore>) -> Self {
        if let Err(e) = migrate_favorites(config_dir) {
            log::warn!(
                "Favorites were not moved to saved queries: {}",
                e.log_summary()
            );
        }
        let presets = PresetCatalog::open(config_dir);
        let (projects, lost_projects) = ProjectsStore::open_reported(config_dir);
        if let Err(e) = projects.migrate_styles(&presets.presets()) {
            log::warn!("Value styles were not given ids: {}", e.log_summary());
        }
        let (settings, lost_settings) = SettingsStore::open_reported(config_dir);
        let (keybindings, lost_keybindings) = KeybindingsStore::open(config_dir);
        let (recents, lost_recents) = RecentsStore::open_reported(config_dir);
        let (lost_projects, partly_lost_projects) = match lost_projects {
            Some(LostProjects::All { backup }) => (Some(backup), None),
            Some(LostProjects::Partly { backup }) => (None, Some(backup)),
            None => (None, None),
        };
        let history = HistoryStore::open(config_dir);
        let ui_state = UiStateStore::open(config_dir);
        let recent_objects = RecentObjectsStore::open(config_dir);
        let snapshots = SnapshotStore::open(config_dir);
        let mut lost_files: Vec<LostFile> = [
            (
                "connections.json",
                lost_recents,
                "the saved connections start empty",
            ),
            (
                "projects.json",
                lost_projects,
                "the project rules start empty",
            ),
            (
                "settings.json",
                lost_settings,
                "the settings are back to their defaults",
            ),
            (
                "keybindings.json",
                lost_keybindings,
                "the shortcuts are back to their defaults",
            ),
            (
                "history.json",
                history.lost(),
                "the query history starts empty",
            ),
            (
                "ui_state.json",
                ui_state.lost(),
                "column widths and pane sizes are back to their defaults",
            ),
            (
                "recent_objects.json",
                recent_objects.lost(),
                "the recent rows start empty",
            ),
            (
                "snapshots/v2/index.json",
                snapshots.lost(),
                "the snapshots are no longer listed, their files stay in snapshots/v2",
            ),
        ]
        .into_iter()
        .filter_map(|(file, backup, instead)| Some(LostFile::moved(file, backup?, instead)))
        .collect();
        lost_files.extend(partly_lost_projects.map(|backup| LostFile {
            file: "projects.json".into(),
            backup,
            instead: "the other projects and saved queries are kept".into(),
            partly: true,
        }));
        Self {
            settings,
            keybindings,
            recents,
            history,
            ui_state,
            presets,
            projects,
            recent_objects,
            snapshots,
            launches: LaunchQueue::default(),
            save_paths: ChosenSavePaths::default(),
            secrets,
            sessions: Sessions::default(),
            connector: Arc::new(MySqlConnector),
            config_dir: config_dir.to_path_buf(),
            log_override: None,
            lost_files: Mutex::new(lost_files),
        }
    }

    /// Adds a file that was moved aside to the next `take_lost_files`.
    pub fn report_lost(&self, lost: LostFile) {
        self.lost_files.lock_unpoisoned().push(lost);
    }

    /// The files moved aside at launch, once.
    pub fn take_lost_files(&self) -> Vec<LostFile> {
        std::mem::take(&mut *self.lost_files.lock_unpoisoned())
    }

    /// The presets and projects the rules lens reads.
    pub fn rules(&self) -> RuleSources<'_> {
        RuleSources {
            presets: &self.presets,
            projects: &self.projects,
        }
    }

    /// Saves the connection as most recent (`RecentsStore::touch`); the list's cap keeps every
    /// connection whose slug owns projects, snapshots or recent objects.
    pub async fn touch_connection(&self, spec: &ConnectionSpec) -> AppResult<String> {
        let owners = self
            .recents
            .list()
            .into_iter()
            .map(|r| r.slug)
            .filter(|slug| self.footprint_of(slug) != ConnectionFootprint::default())
            .collect();
        self.recents.touch(spec, owners).await
    }

    /// What goes with the saved connection `identity` when it is removed.
    pub fn connection_footprint(&self, identity: &str) -> ConnectionFootprint {
        self.recents
            .slug_of(identity)
            .map(|slug| self.footprint_of(&slug))
            .unwrap_or_default()
    }

    fn footprint_of(&self, slug: &str) -> ConnectionFootprint {
        ConnectionFootprint {
            projects: self.projects.count_connection(slug),
            snapshots: self.snapshots.count_connection(slug),
            recent_objects: self.recent_objects.count_connection(slug),
        }
    }

    /// Removes the saved connection with its window state, projects, snapshots and recent
    /// objects, so a later connection with the same slug starts clean. Only the saved connection
    /// must go: a store that fails keeps its entries, logged.
    pub async fn remove_connection(&self, identity: &str) -> AppResult<()> {
        let slug = self.recents.slug_of(identity);
        self.recents.remove(identity).await?;
        let Some(slug) = slug else {
            return self.ui_state.forget(identity).await;
        };
        let removals = [
            ("window state", self.ui_state.forget(identity).await),
            ("projects", self.projects.remove_connection(&slug).await),
            (
                "recent objects",
                self.recent_objects.remove_connection(&slug).await,
            ),
            ("snapshots", self.snapshots.remove_connection(&slug).await),
        ];
        for (store, removed) in removals {
            if let Err(e) = removed {
                log::warn!(
                    "The {store} of the removed connection were not deleted: {}",
                    e.log_summary()
                );
            }
        }
        Ok(())
    }

    /// Renames the saved connection's slug; open sessions of it take the new slug right away and
    /// its projects, recent objects and snapshots move along. Only the saved connection must
    /// succeed: a store that fails to move keeps its entries under the old slug, logged.
    pub async fn rename_connection(&self, identity: &str, slug: &str) -> AppResult<()> {
        let old = self.recents.rename_slug(identity, slug).await?;
        self.sessions.rename_slug(identity, slug);
        let moves = [
            (
                "projects",
                self.projects.rename_connection(&old, slug).await,
            ),
            (
                "recent objects",
                self.recent_objects.rename_connection(&old, slug).await,
            ),
            (
                "snapshots",
                self.snapshots.rename_connection(&old, slug).await,
            ),
        ];
        for (store, moved) in moves {
            if let Err(e) = moved {
                log::warn!(
                    "The {store} were not moved to the renamed connection: {}",
                    e.log_summary()
                );
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorKind;
    use crate::secrets::MemorySecrets;
    use crate::store::settings::Settings;

    #[test]
    fn opening_an_empty_dir_starts_with_default_settings_and_no_sessions() {
        let dir = tempfile::tempdir().unwrap();

        let state = AppState::open(dir.path(), Arc::new(MemorySecrets::default()));

        assert_eq!(state.settings.get(), Settings::default());
        assert_eq!(state.config_dir, dir.path());
        assert!(state.log_override.is_none());
        assert_eq!(
            state.sessions.get("any").err().unwrap().kind(),
            ErrorKind::SessionNotFound
        );
    }

    #[test]
    fn a_corrupt_settings_file_is_quarantined_and_settings_are_defaults() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("settings.json"), "{ not json").unwrap();

        let state = AppState::open(dir.path(), Arc::new(MemorySecrets::default()));

        assert_eq!(state.settings.get(), Settings::default());
        assert!(!dir.path().join("settings.json").exists());
        let backups: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| {
                let name = p.file_name().unwrap().to_string_lossy();
                name.starts_with("settings.json.") && name.ends_with(".corrupt")
            })
            .collect();
        assert_eq!(backups.len(), 1);
        assert_eq!(std::fs::read_to_string(&backups[0]).unwrap(), "{ not json");
    }

    #[test]
    fn files_moved_aside_at_launch_are_reported_once() {
        let dir = tempfile::tempdir().unwrap();
        let broken = [
            "connections.json",
            "projects.json",
            "settings.json",
            "keybindings.json",
            "history.json",
            "ui_state.json",
            "recent_objects.json",
            "snapshots/v2/index.json",
        ];
        std::fs::create_dir_all(dir.path().join("snapshots/v2")).unwrap();
        for file in broken {
            std::fs::write(dir.path().join(file), "{ not json").unwrap();
        }

        let state = AppState::open(dir.path(), Arc::new(MemorySecrets::default()));
        let lost = state.take_lost_files();

        let files: Vec<_> = lost.iter().map(|l| l.file.as_str()).collect();
        assert_eq!(files, broken);
        for file in &lost {
            let path = dir.path().join(&file.file);
            let name = path.file_name().unwrap().to_string_lossy();
            assert!(file.backup.starts_with(&*name), "{file:?}");
            assert_eq!(
                std::fs::read_to_string(path.with_file_name(&file.backup)).unwrap(),
                "{ not json",
                "{file:?}"
            );
            assert!(!file.instead.is_empty(), "{file:?}");
            assert!(!file.partly, "{file:?}");
        }
        assert!(state.take_lost_files().is_empty());
    }

    #[test]
    fn a_single_broken_project_is_reported_once_as_a_partial_loss() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("projects.json"),
            r#"{"projects": {
                "demo/shop": {"connection": "demo", "database": "shop"},
                "demo/blog": {"connection": "demo", "database": "blog", "references": 5}
            }}"#,
        )
        .unwrap();

        let state = AppState::open(dir.path(), Arc::new(MemorySecrets::default()));
        let lost = state.take_lost_files();

        assert_eq!(lost.len(), 1, "{lost:?}");
        assert_eq!(lost[0].file, "projects.json");
        assert!(lost[0].partly);
        assert!(dir.path().join(&lost[0].backup).exists(), "{lost:?}");
        assert!(state.take_lost_files().is_empty());
    }

    #[test]
    fn a_clean_config_dir_reports_no_lost_files() {
        let dir = tempfile::tempdir().unwrap();

        let state = AppState::open(dir.path(), Arc::new(MemorySecrets::default()));

        assert!(state.take_lost_files().is_empty());
    }

    fn spec(database: &str) -> crate::connection::ConnectionSpec {
        crate::connection::ConnectionSpec {
            name: None,
            host: "127.0.0.1".into(),
            port: 3306,
            socket: None,
            user: "root".into(),
            database: Some(database.into()),
        }
    }

    async fn saved_with_recent_object(state: &AppState, database: &str) -> String {
        let slug = state.touch_connection(&spec(database)).await.unwrap();
        state
            .recent_objects
            .remember(
                &slug,
                database,
                format!("databee://{slug}/{database}/t/1"),
                0,
            )
            .await
            .unwrap();
        slug
    }

    fn open_state(dir: &Path) -> AppState {
        AppState::open(dir, Arc::new(MemorySecrets::default()))
    }

    #[tokio::test]
    async fn renaming_a_connection_moves_its_slug_sessions_and_recent_objects() {
        let dir = tempfile::tempdir().unwrap();
        let state = open_state(dir.path());
        let old = saved_with_recent_object(&state, "wp").await;
        let session = state.sessions.insert(crate::session::Session::new(
            "a".into(),
            spec("wp"),
            old.clone(),
            Box::new(crate::db::FakeDatabase::new()),
        ));

        state
            .rename_connection(&spec("wp").identity(), "mine")
            .await
            .unwrap();

        assert_eq!(state.recents.list()[0].slug, "mine");
        assert_eq!(session.slug(), "mine");
        assert_eq!(state.recent_objects.get("mine", "wp").len(), 1);
        assert!(state.recent_objects.get(&old, "wp").is_empty());
    }

    #[tokio::test]
    async fn a_refused_rename_leaves_every_store_under_the_old_slug() {
        let dir = tempfile::tempdir().unwrap();
        let state = open_state(dir.path());
        let old = saved_with_recent_object(&state, "wp").await;
        let taken = saved_with_recent_object(&state, "shop").await;

        let err = state
            .rename_connection(&spec("wp").identity(), &taken)
            .await
            .unwrap_err();

        assert_eq!(err.kind(), ErrorKind::InvalidInput);
        assert_eq!(state.recent_objects.get(&old, "wp").len(), 1);
        assert!(state.recent_objects.get(&taken, "wp").is_empty());
    }

    #[tokio::test]
    async fn a_store_that_cannot_be_written_does_not_stop_the_rename() {
        let dir = tempfile::tempdir().unwrap();
        let state = open_state(dir.path());
        saved_with_recent_object(&state, "wp").await;
        std::fs::create_dir(dir.path().join("projects.json")).unwrap();

        state
            .rename_connection(&spec("wp").identity(), "mine")
            .await
            .unwrap();

        assert_eq!(state.recents.list()[0].slug, "mine");
        assert_eq!(state.recent_objects.get("mine", "wp").len(), 1);
    }

    #[tokio::test]
    async fn the_footprint_counts_what_a_saved_connection_owns() {
        let dir = tempfile::tempdir().unwrap();
        let state = open_state(dir.path());
        let slug = saved_with_recent_object(&state, "wp").await;
        state
            .projects
            .set_accent(&slug, "wp", Some("teal".into()))
            .await
            .unwrap();

        let footprint = state.connection_footprint(&spec("wp").identity());

        assert_eq!(
            footprint,
            ConnectionFootprint {
                projects: 1,
                snapshots: 0,
                recent_objects: 1,
            }
        );
        assert_eq!(
            state.connection_footprint("nobody@nowhere"),
            ConnectionFootprint::default()
        );
    }

    #[tokio::test]
    async fn removing_a_connection_deletes_what_it_owns_so_a_new_one_starts_clean() {
        let dir = tempfile::tempdir().unwrap();
        let state = open_state(dir.path());
        let slug = saved_with_recent_object(&state, "wp").await;
        saved_with_recent_object(&state, "shop").await;
        state
            .projects
            .set_accent(&slug, "wp", Some("teal".into()))
            .await
            .unwrap();

        state
            .remove_connection(&spec("wp").identity())
            .await
            .unwrap();

        assert_eq!(state.recents.list().len(), 1);
        assert_eq!(state.projects.count_connection(&slug), 0);
        let again = state.touch_connection(&spec("wp")).await.unwrap();
        assert_eq!(again, slug);
        assert_eq!(
            state.connection_footprint(&spec("wp").identity()),
            ConnectionFootprint::default()
        );
        assert_eq!(
            state
                .connection_footprint(&spec("shop").identity())
                .recent_objects,
            1
        );
    }

    #[tokio::test]
    async fn new_connections_never_push_out_one_that_owns_data() {
        let dir = tempfile::tempdir().unwrap();
        let state = open_state(dir.path());
        state.touch_connection(&spec("plain")).await.unwrap();
        saved_with_recent_object(&state, "owner").await;

        for i in 0..25 {
            state
                .touch_connection(&spec(&format!("db{i}")))
                .await
                .unwrap();
        }

        let databases: Vec<_> = state
            .recents
            .list()
            .into_iter()
            .map(|r| r.spec.database.unwrap())
            .collect();
        assert_eq!(databases.len(), 20);
        assert!(databases.contains(&"owner".to_string()));
        assert!(!databases.contains(&"plain".to_string()));
    }
}
