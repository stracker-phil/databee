use std::path::Path;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::slug;
use crate::connection::ConnectionSpec;
use crate::error::{AppError, AppResult};
use burrow_core::json_store::JsonStore;

const MAX_RECENTS: usize = 20;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
#[ts(export, export_to = "src/api/types.gen.ts")]
#[serde(rename_all = "camelCase")]
pub struct RecentConnection {
    pub identity: String,
    /// Derived from `spec` when listed; older files lack it.
    #[serde(default)]
    pub account: String,
    pub spec: ConnectionSpec,
    pub last_used: DateTime<Utc>,
    /// The connection part of an address, unique within the store (filled on open for older files).
    #[serde(default)]
    pub slug: String,
}

/// Gives every entry without a slug its default one, unique among all entries.
fn fill_slugs(mut recents: Vec<RecentConnection>) -> Vec<RecentConnection> {
    for i in 0..recents.len() {
        if !recents[i].slug.is_empty() {
            continue;
        }
        let taken: Vec<&str> = recents.iter().map(|r| r.slug.as_str()).collect();
        let slug = slug::unique(&slug::default_slug(&recents[i].spec), &taken);
        recents[i].slug = slug;
    }
    recents
}

/// Drops the oldest entries beyond `MAX_RECENTS`, but never one with a slug the user chose or
/// one in `owners` (slugs that own projects, snapshots or recent objects): the slug lives only
/// here, so dropping it would orphan them. With every entry protected the list grows past the cap.
fn cap(items: &mut Vec<RecentConnection>, owners: &[String]) {
    let mut i = items.len();
    while items.len() > MAX_RECENTS && i > 1 {
        i -= 1;
        let entry = &items[i];
        if slug::is_default(&entry.slug, &entry.spec) && !owners.contains(&entry.slug) {
            items.remove(i);
        }
    }
}

fn taken_slugs<'a>(items: &'a [RecentConnection], except_identity: &str) -> Vec<&'a str> {
    items
        .iter()
        .filter(|r| r.identity != except_identity)
        .map(|r| r.slug.as_str())
        .collect()
}

/// The same named connection on another port or socket: DDEV and Docker pick a new port on every
/// restart, and the slug, which keys the connection's projects, must survive that.
fn moved(saved: &ConnectionSpec, spec: &ConnectionSpec) -> bool {
    spec.name.is_some()
        && saved.name == spec.name
        && saved.user == spec.user
        && saved.host == spec.host
        && saved.database == spec.database
}

/// The slug a known connection has, else that of its most recent moved entry, else its default,
/// unique among the others.
fn resolve_slug(items: &[RecentConnection], spec: &ConnectionSpec, identity: &str) -> String {
    let known = items.iter().find(|r| r.identity == identity);
    match known.or_else(|| items.iter().find(|r| moved(&r.spec, spec))) {
        Some(entry) => entry.slug.clone(),
        None => slug::unique(&slug::default_slug(spec), &taken_slugs(items, identity)),
    }
}

pub struct RecentsStore {
    store: JsonStore<Vec<RecentConnection>>,
}

impl RecentsStore {
    pub fn open(dir: &Path) -> Self {
        Self::open_reported(dir).0
    }

    /// `open`, with the backup's file name if `connections.json` could not be read and was moved aside.
    pub fn open_reported(dir: &Path) -> (Self, Option<String>) {
        // The filled slugs are saved with the next change; until then they are derived the same way.
        let store = JsonStore::open_with(dir.join("connections.json"), fill_slugs);
        let lost = super::moved_aside(store.loaded());
        (Self { store }, lost)
    }

    pub fn open_read_only(dir: &Path) -> Self {
        Self {
            store: JsonStore::open_read_only(dir.join("connections.json"), fill_slugs),
        }
    }

    /// Most recently used first.
    pub fn list(&self) -> Vec<RecentConnection> {
        let mut recents = self.store.read(Vec::clone);
        for recent in &mut recents {
            recent.account = recent.spec.account();
        }
        recents
    }

    /// Moves the connection to the top, replacing its entries on other ports or sockets; returns its
    /// slug, which a known or moved connection keeps. `owners` are the slugs `cap` keeps.
    pub async fn touch(&self, spec: &ConnectionSpec, owners: Vec<String>) -> AppResult<String> {
        let spec = spec.clone();
        self.store
            .update_async(move |items| {
                let identity = spec.identity();
                let slug = resolve_slug(items, &spec, &identity);
                items.retain(|r| r.identity != identity && !moved(&r.spec, &spec));
                items.insert(
                    0,
                    RecentConnection {
                        identity,
                        account: spec.account(),
                        spec,
                        last_used: Utc::now(),
                        slug: slug.clone(),
                    },
                );
                cap(items, &owners);
                slug
            })
            .await
            .map_err(AppError::from)
    }

    /// Validates `slug` and stores it for the connection `identity`; returns the old slug.
    pub async fn rename_slug(&self, identity: &str, slug: &str) -> AppResult<String> {
        slug::validate(slug)?;
        let identity = identity.to_string();
        let slug = slug.to_string();
        self.store
            .update_async(move |items| {
                if taken_slugs(items, &identity).contains(&slug.as_str()) {
                    return Err(AppError::InvalidInput(format!(
                        "Another connection is already named `{slug}`"
                    )));
                }
                let entry = items
                    .iter_mut()
                    .find(|r| r.identity == identity)
                    .ok_or_else(|| {
                        AppError::InvalidInput(format!("No saved connection {identity}"))
                    })?;
                Ok(std::mem::replace(&mut entry.slug, slug))
            })
            .await?
    }

    pub fn slug_of(&self, identity: &str) -> Option<String> {
        self.store.read(|items| {
            items
                .iter()
                .find(|r| r.identity == identity)
                .map(|r| r.slug.clone())
        })
    }

    pub async fn remove(&self, identity: &str) -> AppResult<()> {
        let identity = identity.to_string();
        self.store
            .update_async(move |items| items.retain(|r| r.identity != identity))
            .await
            .map_err(AppError::from)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorKind;

    fn spec(db: &str) -> ConnectionSpec {
        ConnectionSpec {
            name: None,
            host: "127.0.0.1".into(),
            port: 3306,
            socket: None,
            user: "root".into(),
            database: Some(db.into()),
        }
    }

    fn dbs(store: &RecentsStore) -> Vec<String> {
        store
            .list()
            .into_iter()
            .map(|r| r.spec.database.unwrap())
            .collect()
    }

    #[test]
    fn read_only_store_leaves_a_broken_file_in_place() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("connections.json");
        std::fs::write(&path, "{ not json").unwrap();

        let store = RecentsStore::open_read_only(dir.path());

        assert!(store.list().is_empty());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[tokio::test]
    async fn most_recent_comes_first_without_duplicates() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&spec("a"), Vec::new()).await.unwrap();
        store.touch(&spec("b"), Vec::new()).await.unwrap();
        store.touch(&spec("a"), Vec::new()).await.unwrap();
        assert_eq!(dbs(&store), ["a", "b"]);
    }

    #[tokio::test]
    async fn keeps_at_most_twenty_entries() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        for i in 0..25 {
            store
                .touch(&spec(&format!("db{i}")), Vec::new())
                .await
                .unwrap();
        }
        assert_eq!(store.list().len(), 20);
        assert_eq!(dbs(&store)[0], "db24");
    }

    async fn fill_past_the_cap(store: &RecentsStore, owners: &[&str]) {
        let owners: Vec<String> = owners.iter().map(ToString::to_string).collect();
        for i in 1..=25 {
            store
                .touch(&spec(&format!("db{i}")), owners.clone())
                .await
                .unwrap();
        }
    }

    #[tokio::test]
    async fn the_cap_keeps_a_connection_with_a_chosen_slug() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&spec("oldest"), Vec::new()).await.unwrap();
        store
            .rename_slug(&spec("oldest").identity(), "mine")
            .await
            .unwrap();

        fill_past_the_cap(&store, &[]).await;

        assert_eq!(store.list().len(), 20);
        assert_eq!(store.list().last().unwrap().slug, "mine");
        assert!(!dbs(&store).contains(&"db1".to_string()));
    }

    #[tokio::test]
    async fn the_cap_keeps_a_connection_whose_slug_owns_data() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        let owner = store.touch(&spec("oldest"), Vec::new()).await.unwrap();

        fill_past_the_cap(&store, &[&owner]).await;

        assert_eq!(store.list().len(), 20);
        assert_eq!(dbs(&store).last().unwrap(), "oldest");
        assert_eq!(dbs(&store)[0], "db25");
    }

    #[tokio::test]
    async fn the_list_grows_past_the_cap_when_every_entry_is_protected() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        let mut owners = Vec::new();
        for i in 1..=22 {
            let slug = slug::default_slug(&spec(&format!("db{i}")));
            owners.push(slug);
            store
                .touch(&spec(&format!("db{i}")), owners.clone())
                .await
                .unwrap();
        }

        assert_eq!(store.list().len(), 22);
    }

    #[test]
    fn a_broken_index_is_reported_with_its_backup() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("connections.json"), "[ not json").unwrap();

        let (store, backup) = RecentsStore::open_reported(dir.path());

        let backup = backup.unwrap();
        assert!(backup.starts_with("connections.json."), "{backup}");
        assert!(dir.path().join(&backup).exists());
        assert!(store.list().is_empty());
    }

    #[test]
    fn a_readable_index_is_not_reported() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("connections.json"), "[]").unwrap();

        assert_eq!(RecentsStore::open_reported(dir.path()).1, None);
    }

    #[tokio::test]
    async fn list_fills_the_account_from_the_spec() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&spec("a"), Vec::new()).await.unwrap();

        assert_eq!(store.list()[0].account, "root@127.0.0.1:3306");
    }

    #[test]
    fn list_fills_the_account_for_entries_written_without_one() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("connections.json"),
            r#"[{
                "identity": "root@127.0.0.1:3306/a",
                "spec": {"host": "127.0.0.1", "port": 3306, "user": "root", "database": "a"},
                "lastUsed": "2024-01-01T00:00:00Z"
            }]"#,
        )
        .unwrap();

        let recents = RecentsStore::open(dir.path()).list();

        assert_eq!(recents.len(), 1);
        assert_eq!(recents[0].account, "root@127.0.0.1:3306");
    }

    fn named(name: &str, db: &str) -> ConnectionSpec {
        ConnectionSpec {
            name: Some(name.into()),
            ..spec(db)
        }
    }

    fn slugs(store: &RecentsStore) -> Vec<String> {
        store.list().into_iter().map(|r| r.slug).collect()
    }

    #[tokio::test]
    async fn touch_returns_the_default_slug_of_a_new_connection() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());

        let slug = store.touch(&spec("wp"), Vec::new()).await.unwrap();

        assert_eq!(slug, "127-0-0-1-3306-wp");
        assert_eq!(slugs(&store), [slug]);
    }

    #[tokio::test]
    async fn connections_on_different_ports_get_distinct_slugs() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        let other_port = ConnectionSpec {
            port: 3307,
            ..spec("db")
        };

        let first = store.touch(&spec("db"), Vec::new()).await.unwrap();
        let second = store.touch(&other_port, Vec::new()).await.unwrap();

        assert_eq!(first, "127-0-0-1-3306-db");
        assert_eq!(second, "127-0-0-1-3307-db");
    }

    #[tokio::test]
    async fn connections_with_the_same_name_get_numbered_slugs() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());

        let first = store.touch(&named("Shop", "a"), Vec::new()).await.unwrap();
        let second = store.touch(&named("Shop", "b"), Vec::new()).await.unwrap();
        let third = store.touch(&named("Shop", "c"), Vec::new()).await.unwrap();

        assert_eq!([first, second, third], ["shop", "shop-2", "shop-3"]);
    }

    #[tokio::test]
    async fn touching_a_known_connection_keeps_its_renamed_slug() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&spec("a"), Vec::new()).await.unwrap();
        store
            .rename_slug(&spec("a").identity(), "mine")
            .await
            .unwrap();

        let slug = store.touch(&spec("a"), Vec::new()).await.unwrap();

        assert_eq!(slug, "mine");
        assert_eq!(slugs(&store), ["mine"]);
    }

    #[test]
    fn list_fills_unique_slugs_for_entries_written_without_one() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("connections.json"),
            r#"[
                {
                    "identity": "root@127.0.0.1:3306/a",
                    "spec": {"name": "Shop", "host": "127.0.0.1", "port": 3306, "user": "root", "database": "a"},
                    "lastUsed": "2024-01-02T00:00:00Z"
                },
                {
                    "identity": "root@127.0.0.1:3306/b",
                    "spec": {"name": "Shop", "host": "127.0.0.1", "port": 3306, "user": "root", "database": "b"},
                    "lastUsed": "2024-01-01T00:00:00Z"
                },
                {
                    "identity": "root@127.0.0.1:3307/c",
                    "spec": {"host": "127.0.0.1", "port": 3307, "user": "root", "database": "c"},
                    "lastUsed": "2024-01-01T00:00:00Z",
                    "slug": "kept"
                }
            ]"#,
        )
        .unwrap();

        let store = RecentsStore::open(dir.path());

        assert_eq!(slugs(&store), ["shop", "shop-2", "kept"]);
    }

    #[tokio::test]
    async fn renaming_a_slug_stores_it_and_survives_a_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&spec("a"), Vec::new()).await.unwrap();

        store
            .rename_slug(&spec("a").identity(), "my-shop")
            .await
            .unwrap();

        assert_eq!(slugs(&store), ["my-shop"]);
        assert_eq!(slugs(&RecentsStore::open(dir.path())), ["my-shop"]);
    }

    #[tokio::test]
    async fn renaming_a_slug_returns_the_old_one() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        let first = store.touch(&spec("a"), Vec::new()).await.unwrap();

        let old = store
            .rename_slug(&spec("a").identity(), "mine")
            .await
            .unwrap();
        let older = store
            .rename_slug(&spec("a").identity(), "yours")
            .await
            .unwrap();

        assert_eq!(old, first);
        assert_eq!(older, "mine");
    }

    #[tokio::test]
    async fn renaming_a_slug_to_its_own_current_value_is_accepted() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        let slug = store.touch(&spec("a"), Vec::new()).await.unwrap();

        store
            .rename_slug(&spec("a").identity(), &slug)
            .await
            .unwrap();

        assert_eq!(slugs(&store), [slug]);
    }

    #[tokio::test]
    async fn renaming_to_an_invalid_or_taken_slug_or_for_an_unknown_identity_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&named("Shop", "a"), Vec::new()).await.unwrap();
        store.touch(&named("Blog", "b"), Vec::new()).await.unwrap();
        let before = slugs(&store);
        let identity = named("Shop", "a").identity();

        for (identity, slug) in [
            (identity.as_str(), "Not A Slug"),
            (identity.as_str(), ""),
            (identity.as_str(), "blog"),
            ("root@nowhere:1/x", "free"),
        ] {
            let err = store.rename_slug(identity, slug).await.unwrap_err();
            assert_eq!(
                err.kind(),
                ErrorKind::InvalidInput,
                "{identity} -> {slug:?}"
            );
        }
        assert_eq!(slugs(&store), before);
    }

    fn on_port(spec: ConnectionSpec, port: u16) -> ConnectionSpec {
        ConnectionSpec { port, ..spec }
    }

    #[tokio::test]
    async fn a_named_connection_on_a_new_port_replaces_the_old_entry_and_keeps_its_slug() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        let first = store.touch(&named("Shop", "wp"), Vec::new()).await.unwrap();

        let second = store
            .touch(&on_port(named("Shop", "wp"), 3307), Vec::new())
            .await
            .unwrap();

        assert_eq!([first, second], ["shop", "shop"]);
        let recents = store.list();
        assert_eq!(recents.len(), 1);
        assert_eq!(recents[0].spec.port, 3307);
        assert_eq!(recents[0].slug, "shop");
        assert_eq!(recents[0].identity, "root@127.0.0.1:3307/wp");
    }

    #[tokio::test]
    async fn a_named_connection_moved_to_a_socket_keeps_its_slug() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&named("Shop", "wp"), Vec::new()).await.unwrap();
        let socket = ConnectionSpec {
            socket: Some("/run/mysqld/mysqld.sock".into()),
            ..named("Shop", "wp")
        };

        let slug = store.touch(&socket, Vec::new()).await.unwrap();

        assert_eq!(slug, "shop");
        let recents = store.list();
        assert_eq!(recents.len(), 1);
        assert_eq!(
            recents[0].spec.socket.as_deref(),
            Some("/run/mysqld/mysqld.sock")
        );
    }

    #[tokio::test]
    async fn a_renamed_slug_survives_the_connection_moving_to_a_new_port() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&named("Shop", "wp"), Vec::new()).await.unwrap();
        store
            .rename_slug(&named("Shop", "wp").identity(), "my-shop")
            .await
            .unwrap();

        let slug = store
            .touch(&on_port(named("Shop", "wp"), 3307), Vec::new())
            .await
            .unwrap();

        assert_eq!(slug, "my-shop");
        assert_eq!(slugs(&store), ["my-shop"]);
    }

    #[tokio::test]
    async fn several_entries_of_a_moved_connection_collapse_into_the_most_recent_ones_slug() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("connections.json"),
            r#"[
                {
                    "identity": "root@127.0.0.1:3308/wp",
                    "spec": {"name": "Shop", "host": "127.0.0.1", "port": 3308, "user": "root", "database": "wp"},
                    "lastUsed": "2024-01-03T00:00:00Z",
                    "slug": "shop"
                },
                {
                    "identity": "root@127.0.0.1:3307/wp",
                    "spec": {"name": "Shop", "host": "127.0.0.1", "port": 3307, "user": "root", "database": "wp"},
                    "lastUsed": "2024-01-02T00:00:00Z",
                    "slug": "shop-2"
                },
                {
                    "identity": "root@127.0.0.1:3306/wp",
                    "spec": {"name": "Shop", "host": "127.0.0.1", "port": 3306, "user": "root", "database": "wp"},
                    "lastUsed": "2024-01-01T00:00:00Z",
                    "slug": "shop-3"
                },
                {
                    "identity": "root@127.0.0.1:3306/blog",
                    "spec": {"name": "Blog", "host": "127.0.0.1", "port": 3306, "user": "root", "database": "blog"},
                    "lastUsed": "2024-01-01T00:00:00Z",
                    "slug": "blog"
                }
            ]"#,
        )
        .unwrap();
        let store = RecentsStore::open(dir.path());

        let slug = store
            .touch(&on_port(named("Shop", "wp"), 3309), Vec::new())
            .await
            .unwrap();

        assert_eq!(slug, "shop");
        let recents = store.list();
        let listed: Vec<(u16, &str)> = recents
            .iter()
            .map(|r| (r.spec.port, r.slug.as_str()))
            .collect();
        assert_eq!(listed, [(3309, "shop"), (3306, "blog")]);
    }

    #[tokio::test]
    async fn the_most_recent_moved_entry_decides_the_slug_even_when_it_is_not_the_oldest_number() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("connections.json"),
            r#"[
                {
                    "identity": "root@127.0.0.1:3307/wp",
                    "spec": {"name": "Shop", "host": "127.0.0.1", "port": 3307, "user": "root", "database": "wp"},
                    "lastUsed": "2024-01-02T00:00:00Z",
                    "slug": "shop-2"
                },
                {
                    "identity": "root@127.0.0.1:3306/wp",
                    "spec": {"name": "Shop", "host": "127.0.0.1", "port": 3306, "user": "root", "database": "wp"},
                    "lastUsed": "2024-01-01T00:00:00Z",
                    "slug": "shop"
                }
            ]"#,
        )
        .unwrap();
        let store = RecentsStore::open(dir.path());

        let slug = store
            .touch(&on_port(named("Shop", "wp"), 3308), Vec::new())
            .await
            .unwrap();

        assert_eq!(slug, "shop-2");
        assert_eq!(slugs(&store), ["shop-2"]);
    }

    #[tokio::test]
    async fn connections_that_differ_beyond_the_port_are_not_merged() {
        let cases: [(&str, ConnectionSpec, &str); 5] = [
            ("another database", named("Shop", "other"), "shop-2"),
            (
                "another user",
                ConnectionSpec {
                    user: "admin".into(),
                    ..named("Shop", "wp")
                },
                "shop-2",
            ),
            (
                "another host",
                ConnectionSpec {
                    host: "db.example.com".into(),
                    ..named("Shop", "wp")
                },
                "shop-2",
            ),
            ("another name", named("Blog", "wp"), "blog"),
            (
                "no name",
                ConnectionSpec {
                    name: None,
                    ..named("Shop", "wp")
                },
                "127-0-0-1-3307-wp",
            ),
        ];

        for (what, other, expected) in cases {
            let dir = tempfile::tempdir().unwrap();
            let store = RecentsStore::open(dir.path());
            store.touch(&named("Shop", "wp"), Vec::new()).await.unwrap();

            let slug = store
                .touch(&on_port(other, 3307), Vec::new())
                .await
                .unwrap();

            assert_eq!(slug, expected, "{what}");
            assert_eq!(slugs(&store), [expected, "shop"], "{what}");
        }
    }

    #[tokio::test]
    async fn unnamed_connections_on_different_ports_stay_separate_entries() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&spec("wp"), Vec::new()).await.unwrap();
        store
            .touch(&on_port(spec("wp"), 3307), Vec::new())
            .await
            .unwrap();

        assert_eq!(slugs(&store), ["127-0-0-1-3307-wp", "127-0-0-1-3306-wp"]);
    }

    #[tokio::test]
    async fn touching_the_same_named_connection_again_keeps_its_slug_and_a_single_entry() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&named("Shop", "wp"), Vec::new()).await.unwrap();
        store
            .touch(&named("Shop", "other"), Vec::new())
            .await
            .unwrap();

        let again = store
            .touch(&named("Shop", "other"), Vec::new())
            .await
            .unwrap();
        let first_again = store.touch(&named("Shop", "wp"), Vec::new()).await.unwrap();

        assert_eq!([again, first_again], ["shop-2", "shop"]);
        assert_eq!(slugs(&store), ["shop", "shop-2"]);
    }

    #[tokio::test]
    async fn removal_persists() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecentsStore::open(dir.path());
        store.touch(&spec("a"), Vec::new()).await.unwrap();
        store.touch(&spec("b"), Vec::new()).await.unwrap();
        store.remove(&spec("a").identity()).await.unwrap();
        assert_eq!(dbs(&RecentsStore::open(dir.path())), ["b"]);
    }
}
