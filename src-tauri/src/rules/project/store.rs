//! `projects.json`: the projects of every connection and the global saved queries.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use super::file::{LostProjects, ProjectsFile, dropped_copy, keep_readable};
use super::{Project, SavedQuery, WatchedValue, project_key};
use crate::error::{AppError, AppResult};
use crate::rules::types::Preset;
use crate::store::settings::is_accent;
use burrow_core::json_store::JsonStore;

fn unknown_watch(id: &str) -> AppError {
    AppError::InvalidInput(format!("No watched value `{id}` in this project"))
}

pub struct ProjectQueries {
    pub connection: String,
    pub database: String,
    pub queries: Vec<SavedQuery>,
}

pub struct ProjectsStore {
    store: JsonStore<ProjectsFile>,
}

impl ProjectsStore {
    pub fn open(dir: &Path) -> Self {
        Self::open_reported(dir).0
    }

    /// `open`, with what `projects.json` lost on the way.
    pub fn open_reported(dir: &Path) -> (Self, Option<LostProjects>) {
        let path = dir.join("projects.json");
        let original = std::fs::read(&path).unwrap_or_default();
        let mut dropped = false;
        let store = JsonStore::open_keeping_dropped(path, |raw| {
            let (file, some_dropped) = keep_readable(raw);
            dropped = some_dropped;
            (file, some_dropped)
        });
        let lost = match crate::store::moved_aside(store.loaded()) {
            Some(backup) => Some(LostProjects::All { backup }),
            None if dropped => {
                dropped_copy(dir, &original).map(|backup| LostProjects::Partly { backup })
            }
            None => None,
        };
        (Self { store }, lost)
    }

    pub fn open_read_only(dir: &Path) -> Self {
        Self {
            store: JsonStore::open_read_only(dir.join("projects.json"), |file| file),
        }
    }

    /// The stored project, else an empty one: a database without a project uses presets only.
    pub fn get(&self, connection: &str, database: &str) -> Project {
        let key = project_key(connection, database);
        self.store
            .read(|file| file.projects.get(&key).cloned())
            .unwrap_or_else(|| Project::new(connection, database))
    }

    /// `read` of the stored project, `None` when there is none; nothing is cloned.
    pub fn with_project<R>(
        &self,
        connection: &str,
        database: &str,
        read: impl FnOnce(Option<&Project>) -> R,
    ) -> R {
        let key = project_key(connection, database);
        self.store.read(|file| read(file.projects.get(&key)))
    }

    /// Applies `change` to the project (an empty one if none is stored) and saves it. When
    /// `change` fails, the stored projects stay as they were (the file is rewritten unchanged).
    pub async fn update(
        &self,
        connection: &str,
        database: &str,
        change: impl FnOnce(&mut Project) -> AppResult<()> + Send + 'static,
    ) -> AppResult<Project> {
        let connection = connection.to_string();
        let database = database.to_string();
        // Inside the store's update, so the change sees the latest project.
        self.store
            .update_async(move |file| {
                let key = project_key(&connection, &database);
                let mut project = file
                    .projects
                    .get(&key)
                    .cloned()
                    .unwrap_or_else(|| Project::new(&connection, &database));
                change(&mut project)?;
                file.projects.insert(key, project.clone());
                Ok(project)
            })
            .await?
    }

    /// The accent of every project that has one, by project key (`slug/database`).
    pub fn accents(&self) -> BTreeMap<String, String> {
        self.store.read(|file| {
            file.projects
                .iter()
                .filter_map(|(key, project)| Some((key.clone(), project.accent.clone()?)))
                .collect()
        })
    }

    /// Stores the database's accent; `None` goes back to the app's. An unknown accent is refused.
    pub async fn set_accent(
        &self,
        connection: &str,
        database: &str,
        accent: Option<String>,
    ) -> AppResult<Option<String>> {
        if let Some(name) = accent.as_deref().filter(|name| !is_accent(name)) {
            return Err(AppError::InvalidField {
                field: "accent".into(),
                message: format!("`{name}` is not an accent"),
            });
        }
        let project = self
            .update(connection, database, move |project| {
                project.accent = accent;
                Ok(())
            })
            .await?;
        Ok(project.accent)
    }

    /// Adds `watched` unless the project already watches the same value; returns the stored watch.
    pub async fn watch(
        &self,
        connection: &str,
        database: &str,
        watched: WatchedValue,
    ) -> AppResult<WatchedValue> {
        let probe = watched.clone();
        let project = self
            .update(connection, database, move |project| {
                if !project.watched.iter().any(|w| w.same_value(&watched)) {
                    project.watched.push(watched);
                }
                Ok(())
            })
            .await?;
        Ok(project
            .watched
            .into_iter()
            .find(|w| w.same_value(&probe))
            .unwrap_or(probe))
    }

    pub async fn unwatch(&self, connection: &str, database: &str, id: &str) -> AppResult<()> {
        let id = id.to_string();
        self.update(connection, database, move |project| {
            let before = project.watched.len();
            project.watched.retain(|w| w.id != id);
            if project.watched.len() == before {
                return Err(unknown_watch(&id));
            }
            Ok(())
        })
        .await?;
        Ok(())
    }

    /// A blank label goes back to the default one.
    pub async fn label_watched(
        &self,
        connection: &str,
        database: &str,
        id: &str,
        label: Option<String>,
    ) -> AppResult<WatchedValue> {
        let id = id.to_string();
        let label = label
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty());
        let wanted = id.clone();
        let project = self
            .update(connection, database, move |project| {
                let watched = project
                    .watched
                    .iter_mut()
                    .find(|w| w.id == id)
                    .ok_or_else(|| unknown_watch(&id))?;
                watched.label = label;
                Ok(())
            })
            .await?;
        project
            .watched
            .into_iter()
            .find(|w| w.id == wanted)
            .ok_or_else(|| unknown_watch(&wanted))
    }

    pub fn global(&self) -> Vec<SavedQuery> {
        self.store.read(|file| file.global.clone())
    }

    /// Applies `change` to the global saved queries and saves them; a failed change saves nothing new.
    pub async fn update_global<R: Send + 'static>(
        &self,
        change: impl FnOnce(&mut Vec<SavedQuery>) -> AppResult<R> + Send + 'static,
    ) -> AppResult<R> {
        self.store
            .update_async(move |file| {
                let mut global = file.global.clone();
                let result = change(&mut global)?;
                file.global = global;
                Ok(result)
            })
            .await?
    }

    /// Appends saved queries with new ids to projects and to the global list in one save; blocks on the disk.
    pub fn import_saved(
        &self,
        projects: Vec<ProjectQueries>,
        global: Vec<SavedQuery>,
    ) -> AppResult<()> {
        self.store
            .update(move |file| {
                for entry in projects {
                    let key = project_key(&entry.connection, &entry.database);
                    let project = file
                        .projects
                        .entry(key)
                        .or_insert_with(|| Project::new(&entry.connection, &entry.database));
                    add_missing(&mut project.saved, entry.queries);
                }
                add_missing(&mut file.global, global);
            })
            .map_err(AppError::from)
    }

    /// Runs `Project::migrate_styles` on every stored project; saves only when one changed.
    pub fn migrate_styles(&self, presets: &[Arc<Preset>]) -> AppResult<()> {
        let pending = self.store.read(|file| {
            file.projects
                .values()
                .any(|p| p.styles.iter().any(|s| s.id.is_empty()))
        });
        if !pending {
            return Ok(());
        }
        self.store
            .update(|file| {
                for project in file.projects.values_mut() {
                    project.migrate_styles(presets);
                }
            })
            .map_err(AppError::from)
    }

    /// Projects of the connection `slug`, one per database.
    pub fn count_connection(&self, slug: &str) -> usize {
        self.store.read(|file| {
            file.projects
                .values()
                .filter(|p| p.connection == slug)
                .count()
        })
    }

    /// Deletes the projects of the connection `slug`, for a removed connection.
    pub async fn remove_connection(&self, slug: &str) -> AppResult<()> {
        let slug = slug.to_string();
        self.store
            .update_async(move |file| file.projects.retain(|_, p| p.connection != slug))
            .await
            .map_err(AppError::from)
    }

    /// Moves every project of the connection `old` to `new` after a slug rename. A project
    /// already stored under `new` belongs to no saved connection (slugs are unique) and gives way.
    pub async fn rename_connection(&self, old: &str, new: &str) -> AppResult<()> {
        if old == new {
            return Ok(());
        }
        let old_prefix = format!("{old}/");
        let new = new.to_string();
        self.store
            .update_async(move |file| {
                let keys: Vec<String> = file
                    .projects
                    .keys()
                    .filter(|key| key.starts_with(&old_prefix))
                    .cloned()
                    .collect();
                let moved: Vec<Project> = keys
                    .iter()
                    .filter_map(|key| file.projects.remove(key))
                    .collect();
                for mut project in moved {
                    project.connection = new.clone();
                    if file.projects.insert(project.key(), project).is_some() {
                        log::warn!("Replaced an orphaned project");
                    }
                }
            })
            .await
            .map_err(AppError::from)
    }
}

fn add_missing(saved: &mut Vec<SavedQuery>, queries: Vec<SavedQuery>) {
    for query in queries {
        if !saved.iter().any(|s| s.id == query.id) {
            saved.push(query);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_only_store_leaves_a_broken_file_in_place() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("projects.json");
        std::fs::write(&path, "{ not json").unwrap();

        let store = ProjectsStore::open_read_only(dir.path());

        assert!(store.global().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    const ONE_BROKEN_PROJECT: &str = r#"{
        "projects": {
            "demo/shop": {"connection": "demo", "database": "shop", "accent": "teal"},
            "demo/blog": {"connection": "demo", "database": "blog", "references": 5}
        },
        "global": [{"id": "q1", "title": "Posts", "sql": "SELECT 1"}]
    }"#;

    fn query(id: &str, title: &str, sql: &str) -> SavedQuery {
        SavedQuery {
            id: id.into(),
            title: title.into(),
            sql: sql.into(),
            pin: None,
        }
    }

    fn assert_the_rest_loaded(store: &ProjectsStore) {
        assert_eq!(store.get("demo", "shop").accent.as_deref(), Some("teal"));
        assert_eq!(store.get("demo", "blog"), Project::new("demo", "blog"));
        assert_eq!(store.count_connection("demo"), 1);
        assert_eq!(store.global(), [query("q1", "Posts", "SELECT 1")]);
    }

    #[test]
    fn a_project_that_does_not_fit_costs_only_itself_and_the_original_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("projects.json"), ONE_BROKEN_PROJECT).unwrap();

        let (store, lost) = ProjectsStore::open_reported(dir.path());

        assert_the_rest_loaded(&store);
        let Some(LostProjects::Partly { backup }) = lost else {
            panic!("expected a partial loss");
        };
        assert_eq!(
            std::fs::read(dir.path().join(&backup)).unwrap(),
            ONE_BROKEN_PROJECT.as_bytes()
        );

        let (again, lost) = ProjectsStore::open_reported(dir.path());

        assert!(lost.is_none());
        assert_the_rest_loaded(&again);
    }

    fn favorites(ids: &[&str]) -> Vec<SavedQuery> {
        ids.iter()
            .map(|id| query(id, "Posts", "SELECT 1"))
            .collect()
    }

    fn import(store: &ProjectsStore, ids: &[&str]) {
        let project = ProjectQueries {
            connection: "demo".into(),
            database: "shop".into(),
            queries: favorites(ids),
        };
        store.import_saved(vec![project], favorites(ids)).unwrap();
    }

    #[test]
    fn importing_again_adds_only_queries_with_new_ids() {
        let dir = tempfile::tempdir().unwrap();
        let store = ProjectsStore::open(dir.path());
        import(&store, &["f1", "f2"]);

        for (ids, expected) in [
            (&["f1", "f2"][..], &["f1", "f2"][..]),
            (&["f1", "f2", "f3"], &["f1", "f2", "f3"]),
        ] {
            import(&store, ids);

            let reopened = ProjectsStore::open(dir.path());
            assert_eq!(
                reopened.get("demo", "shop").saved,
                favorites(expected),
                "{ids:?}"
            );
            assert_eq!(reopened.global(), favorites(expected), "{ids:?}");
        }
    }

    #[test]
    fn a_global_query_that_does_not_fit_costs_only_itself() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("projects.json"),
            r#"{
                "projects": {"demo/shop": {"connection": "demo", "database": "shop"}},
                "global": [
                    {"id": "q1", "title": "Posts", "sql": "SELECT 1"},
                    {"id": "q2"},
                    {"id": "q3", "title": "Users", "sql": "SELECT 3"}
                ]
            }"#,
        )
        .unwrap();

        let (store, lost) = ProjectsStore::open_reported(dir.path());

        assert_eq!(
            store.global(),
            [
                query("q1", "Posts", "SELECT 1"),
                query("q3", "Users", "SELECT 3"),
            ]
        );
        assert_eq!(store.count_connection("demo"), 1);
        assert!(matches!(lost, Some(LostProjects::Partly { .. })));
    }

    #[test]
    fn a_file_that_is_no_json_is_reported_as_lost_entirely() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("projects.json"), "{ not json").unwrap();

        let (store, lost) = ProjectsStore::open_reported(dir.path());

        assert!(store.global().is_empty());
        let Some(LostProjects::All { backup }) = lost else {
            panic!("expected a total loss");
        };
        assert_eq!(
            std::fs::read_to_string(dir.path().join(&backup)).unwrap(),
            "{ not json"
        );
    }

    #[test]
    fn read_only_store_loads_what_fits_and_leaves_the_folder_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("projects.json");
        std::fs::write(&path, ONE_BROKEN_PROJECT).unwrap();

        let store = ProjectsStore::open_read_only(dir.path());

        assert_the_rest_loaded(&store);
        assert_eq!(std::fs::read(&path).unwrap(), ONE_BROKEN_PROJECT.as_bytes());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
