//! Read-only data access for processes other than the app (`databee mcp`, `databee query`): own
//! connections from the saved connections and the Keychain, the app's effective rules.
//! Settings, saved connections and projects are read on every call.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use tokio::sync::Mutex;

use crate::address::{Address, Target};
use crate::db::classify::is_read_only;
use crate::db::dialect::Dialect;
use crate::db::{BrowsePage, BrowseRequest, CellLimit, Connector, ExecuteResponse, MySqlConnector};
use crate::document::{self, Document};
use crate::error::{AppError, AppResult};
use crate::lens::ResolvedReference;
use crate::rules::effective::RuleSources;
use crate::rules::lens::for_database;
use crate::rules::{PresetCatalog, ProjectsStore};
use crate::schema;
use crate::search::{self, PaletteHit};
use crate::secrets::SecretStore;
use crate::session::{self, Session};
use crate::store::recents::{RecentConnection, RecentsStore};
use crate::store::settings::Settings;

pub const DEFAULT_ROWS: u32 = 200;
pub const MAX_ROWS: u32 = 1000;

#[derive(Serialize)]
pub struct SavedConnection {
    pub slug: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub database: Option<String>,
}

pub struct QueryRequest<'a> {
    pub connection: &'a str,
    /// Runs in this database instead of the connection's default one.
    pub database: Option<&'a str>,
    pub sql: &'a str,
    pub limit: Option<u32>,
    /// Long text in full instead of cut at the settings' cell limit.
    pub full_values: bool,
}

pub struct Reader {
    config_dir: PathBuf,
    secrets: Arc<dyn SecretStore>,
    connector: Arc<dyn Connector>,
    presets: PresetCatalog,
    sessions: Mutex<HashMap<String, Arc<Session>>>,
}

impl Reader {
    pub fn new(config_dir: PathBuf, secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            presets: PresetCatalog::open(&config_dir),
            config_dir,
            secrets,
            connector: Arc::new(MySqlConnector),
            sessions: Mutex::default(),
        }
    }

    fn settings(&self) -> Settings {
        Settings::peek(&self.config_dir)
    }

    fn saved(&self) -> Vec<RecentConnection> {
        RecentsStore::open_read_only(&self.config_dir).list()
    }

    fn saved_connection(&self, slug: &str) -> AppResult<RecentConnection> {
        self.saved()
            .into_iter()
            .find(|r| r.slug == slug)
            .ok_or_else(|| {
                AppError::InvalidInput(format!(
                    "No saved connection is named `{slug}`; `connections` lists them"
                ))
            })
    }

    pub fn connections(&self) -> Vec<SavedConnection> {
        self.saved()
            .into_iter()
            .map(|r| SavedConnection {
                name: r.spec.display_name(),
                slug: r.slug,
                host: r.spec.socket.clone().unwrap_or(r.spec.host),
                port: r.spec.port,
                database: r.spec.database,
            })
            .collect()
    }

    /// Connected on first use, and again when the saved connection changed.
    async fn session(&self, slug: &str) -> AppResult<Arc<Session>> {
        let saved = self.saved_connection(slug)?;
        if let Some(session) = self.sessions.lock().await.get(slug)
            && session.spec == saved.spec
        {
            return Ok(session.clone());
        }
        let session = Arc::new(
            session::open_detached(
                saved.spec,
                saved.slug,
                self.secrets.clone(),
                self.connector.as_ref(),
                &self.settings(),
            )
            .await?,
        );
        self.sessions
            .lock()
            .await
            .insert(slug.to_string(), session.clone());
        Ok(session)
    }

    async fn with_rules<T, F>(&self, slug: &str, run: F) -> AppResult<T>
    where
        F: AsyncFnOnce(&Session, RuleSources<'_>, &Settings) -> AppResult<T>,
    {
        let session = self.session(slug).await?;
        // The session outlives many calls and never sees its own DDL (it only reads), so every call
        // reads the schema as it is now: migrations and plugin activations happen in between.
        schema::refresh(&session);
        let projects = ProjectsStore::open_read_only(&self.config_dir);
        let sources = RuleSources {
            presets: &self.presets,
            projects: &projects,
        };
        run(&session, sources, &self.settings()).await
    }

    pub async fn document(&self, text: &str) -> AppResult<Document> {
        let address = Address::parse(text)?;
        self.with_rules(&address.connection, async |session, sources, settings| {
            document::open(session, text, None, sources, settings.query_timeout()).await
        })
        .await
    }

    pub async fn rows(&self, text: &str, limit: Option<u32>) -> AppResult<BrowsePage> {
        let address = Address::parse(text)?;
        let limit = row_cap(limit);
        self.with_rules(&address.connection, async |session, sources, settings| {
            let request = browse_request(session, &address, limit).await?;
            session
                .browse(
                    &request,
                    settings.cell_limit(),
                    settings.query_timeout(),
                    Some(sources),
                )
                .await
        })
        .await
    }

    pub async fn query(&self, request: QueryRequest<'_>) -> AppResult<ExecuteResponse> {
        let QueryRequest {
            connection,
            database,
            sql,
            limit,
            full_values,
        } = request;
        // Refused before any connection: no dialect accepts more than the default one does.
        is_read_only(sql, Dialect::MYSQL).map_err(AppError::InvalidInput)?;
        let limit = row_cap(limit) as usize;
        self.with_rules(connection, async |session, sources, settings| {
            is_read_only(sql, session.db.dialect()).map_err(AppError::InvalidInput)?;
            if let Some(database) = database {
                session.db.use_database(database).await?;
            }
            let cells = if full_values {
                CellLimit::NONE
            } else {
                settings.cell_limit()
            };
            session
                .execute(sql, limit, cells, settings.query_timeout(), Some(sources))
                .await
        })
        .await
    }

    /// The palette's search: `#<id>`, `@<name>`, `=<value>` or free text; only SELECTs, each
    /// with the search's timeout and section caps.
    pub async fn find(
        &self,
        connection: &str,
        database: &str,
        query: &str,
    ) -> AppResult<Vec<PaletteHit>> {
        self.with_rules(connection, async |session, sources, settings| {
            search::search(session, database, query, sources, settings.query_timeout()).await
        })
        .await
    }

    pub async fn references(
        &self,
        connection: &str,
        database: &str,
    ) -> AppResult<Vec<ResolvedReference>> {
        self.with_rules(connection, async |session, sources, _| {
            let schema = schema::database(session, database).await?;
            let lens = for_database(session, database, Some(sources)).await?;
            Ok(schema
                .tables
                .iter()
                .flat_map(|t| lens.references_from(&t.name))
                .collect())
        })
        .await
    }
}

pub fn row_cap(limit: Option<u32>) -> u32 {
    limit.unwrap_or(DEFAULT_ROWS).clamp(1, MAX_ROWS)
}

async fn browse_request(
    session: &Session,
    address: &Address,
    limit: u32,
) -> AppResult<BrowseRequest> {
    let (table, filter) = match &address.target {
        Target::Table { table, filter } => (table, filter.clone()),
        Target::Row { table, key } => {
            let schema = schema::database(session, &address.database).await?;
            (table, schema.row_filter(table, key)?)
        }
        _ => {
            return Err(AppError::InvalidInput(format!(
                "`rows` takes a table or row address, not {address}"
            )));
        }
    };
    Ok(BrowseRequest {
        database: address.database.clone(),
        table: table.clone(),
        limit,
        r#where: filter,
        ..BrowseRequest::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::MemorySecrets;
    use serde_json::json;
    use tempfile::{TempDir, tempdir};

    fn reader(dir: &TempDir) -> Reader {
        Reader::new(dir.path().to_path_buf(), Arc::new(MemorySecrets::default()))
    }

    fn request<'a>(connection: &'a str, sql: &'a str) -> QueryRequest<'a> {
        QueryRequest {
            connection,
            database: None,
            sql,
            limit: None,
            full_values: false,
        }
    }

    #[test]
    fn row_cap_defaults_to_200_and_stays_between_1_and_1000() {
        for (limit, cap) in [
            (None, 200),
            (Some(0), 1),
            (Some(1), 1),
            (Some(500), 500),
            (Some(1000), 1000),
            (Some(5000), 1000),
        ] {
            assert_eq!(row_cap(limit), cap, "{limit:?}");
        }
    }

    #[tokio::test]
    async fn writing_sql_is_refused_before_any_connection_is_looked_up() {
        let dir = tempdir().unwrap();
        let reader = reader(&dir);

        for (sql, statement) in [
            ("UPDATE t SET a=1", "UPDATE t SET a=1"),
            ("SELECT 1; DELETE FROM t", "DELETE FROM t"),
        ] {
            let err = reader.query(request("nope", sql)).await.err().unwrap();

            assert!(
                matches!(&err, AppError::InvalidInput(m) if m.starts_with(&format!("`{statement}` is not read-only"))),
                "{sql}: {err:?}"
            );
        }
    }

    #[test]
    fn connections_list_the_saved_slug_host_and_database() {
        let dir = tempdir().unwrap();
        std::fs::write(
            dir.path().join("connections.json"),
            r#"[
                {
                    "identity": "root@db.local:3307/shop",
                    "spec": {"name": "Shop", "host": "db.local", "port": 3307, "user": "root", "database": "shop"},
                    "lastUsed": "2024-01-02T00:00:00Z",
                    "slug": "shop"
                },
                {
                    "identity": "root@localhost:3306/local",
                    "spec": {"name": "Local", "host": "localhost", "port": 3306, "socket": "/tmp/mysql.sock", "user": "root"},
                    "lastUsed": "2024-01-01T00:00:00Z",
                    "slug": "local"
                }
            ]"#,
        )
        .unwrap();

        let listed = serde_json::to_value(reader(&dir).connections()).unwrap();

        assert_eq!(
            listed,
            json!([
                {"slug": "shop", "name": "Shop", "host": "db.local", "port": 3307, "database": "shop"},
                {"slug": "local", "name": "Local", "host": "/tmp/mysql.sock", "port": 3306, "database": null},
            ])
        );
    }

    #[test]
    fn no_saved_connections_list_as_empty() {
        let dir = tempdir().unwrap();

        assert!(reader(&dir).connections().is_empty());
    }

    #[tokio::test]
    async fn an_unknown_connection_slug_fails_with_the_hint_to_list_them() {
        let dir = tempdir().unwrap();
        let reader = reader(&dir);
        let expected = AppError::InvalidInput(
            "No saved connection is named `nope`; `connections` lists them".into(),
        );

        let document = reader.document("databee://nope/db/t/1").await.err();
        let rows = reader.rows("databee://nope/db/t", None).await.err();
        let references = reader.references("nope", "db").await.err();
        let query = reader.query(request("nope", "SELECT 1")).await.err();

        for err in [document, rows, references, query] {
            assert_eq!(err, Some(expected.clone()));
        }
    }

    #[tokio::test]
    async fn a_malformed_address_is_invalid_input() {
        let dir = tempdir().unwrap();

        let err = reader(&dir).document("not an address").await.err();

        assert!(matches!(err, Some(AppError::InvalidInput(_))), "{err:?}");
    }
}

#[cfg(test)]
mod server_tests {
    use super::*;
    use crate::connection::Secret;
    use crate::db::Cell;
    use crate::secrets::MemorySecrets;
    use crate::test_support::{servers, spec};
    use crate::value::{KeyPart, Provenance, RowKey};
    use tempfile::{TempDir, tempdir};

    const DB: &str = "wp_test";

    /// A config dir whose only saved connection, `fixture-<port>`, points at a fixture server;
    /// its password lives in a `MemorySecrets`.
    struct Rig {
        _dir: TempDir,
        reader: Reader,
        slug: String,
        server: String,
    }

    fn rig(host: &str, port: u16) -> Rig {
        let dir = tempdir().unwrap();
        let spec = spec(host, port, DB);
        let slug = format!("fixture-{port}");
        let saved = RecentConnection {
            identity: spec.identity(),
            account: spec.account(),
            spec: spec.clone(),
            last_used: chrono::Utc::now(),
            slug: slug.clone(),
        };
        std::fs::write(
            dir.path().join("connections.json"),
            serde_json::to_string(&[saved]).unwrap(),
        )
        .unwrap();
        let secrets = MemorySecrets::default();
        secrets.set(&spec.account(), &Secret::new("root")).unwrap();
        Rig {
            reader: Reader::new(dir.path().to_path_buf(), Arc::new(secrets)),
            _dir: dir,
            slug,
            server: format!("{host}:{port}"),
        }
    }

    fn rigs() -> Vec<Rig> {
        servers().iter().map(|(h, p)| rig(h, *p)).collect()
    }

    #[tokio::test]
    #[ignore]
    async fn a_document_value_carries_its_table_column_and_key() {
        for rig in rigs() {
            let document = rig
                .reader
                .document(&format!("databee://{}/{DB}/wp_users/12", rig.slug))
                .await
                .unwrap_or_else(|e| panic!("{}: {e:?}", rig.server));

            let own = &document.groups[0].rows[0];
            let login = own
                .fields
                .iter()
                .find(|(column, _)| column == "user_login")
                .map(|(_, value)| value)
                .unwrap_or_else(|| panic!("{}: no user_login in {:?}", rig.server, own.fields));
            assert_eq!(
                login.source,
                Some(Provenance {
                    table: "wp_users".into(),
                    column: "user_login".into(),
                    row: RowKey(vec![KeyPart {
                        column: "ID".into(),
                        value: "12".into()
                    }]),
                }),
                "{}",
                rig.server
            );
        }
    }

    #[tokio::test]
    #[ignore]
    async fn rows_of_a_home_or_project_address_are_refused() {
        for rig in rigs() {
            for suffix in ["", "?project"] {
                let address = format!("databee://{}/{DB}/{suffix}", rig.slug);
                let shown = Address::parse(&address).unwrap();

                let err = rig.reader.rows(&address, None).await.err();

                assert_eq!(
                    err,
                    Some(AppError::InvalidInput(format!(
                        "`rows` takes a table or row address, not {shown}"
                    ))),
                    "{}: {address}",
                    rig.server
                );
            }
        }
    }

    fn column_texts(page: &BrowsePage, column: &str) -> Vec<Option<String>> {
        let index = page
            .result
            .columns
            .iter()
            .position(|c| c.name == column)
            .unwrap_or_else(|| panic!("no column {column}"));
        page.result
            .rows
            .iter()
            .map(|row| row[index].as_text().map(str::to_string))
            .collect()
    }

    #[tokio::test]
    #[ignore]
    async fn rows_of_a_table_address_are_the_matching_rows_up_to_the_limit() {
        for rig in rigs() {
            let address = format!(
                "databee://{}/{DB}/wp_term_relationships?object_id=200",
                rig.slug
            );

            let all = rig
                .reader
                .rows(&address, None)
                .await
                .unwrap_or_else(|e| panic!("{}: {e:?}", rig.server));
            let limited = rig
                .reader
                .rows(&address, Some(2))
                .await
                .unwrap_or_else(|e| panic!("{}: {e:?}", rig.server));

            let owners = vec![Some("200".to_string()); 3];
            assert_eq!(column_texts(&all, "object_id"), owners, "{}", rig.server);
            assert_eq!(
                column_texts(&limited, "object_id"),
                owners[..2],
                "{}",
                rig.server
            );
        }
    }

    #[tokio::test]
    #[ignore]
    async fn rows_of_a_row_address_are_exactly_that_row() {
        for rig in rigs() {
            let address = format!("databee://{}/{DB}/wp_users/12", rig.slug);

            let page = rig
                .reader
                .rows(&address, None)
                .await
                .unwrap_or_else(|e| panic!("{}: {e:?}", rig.server));

            assert_eq!(
                column_texts(&page, "user_login"),
                [Some("jane".to_string())],
                "{}",
                rig.server
            );
        }
    }

    #[tokio::test]
    #[ignore]
    async fn rows_of_a_row_address_on_a_composite_key_table_names_no_row() {
        for rig in rigs() {
            let address = format!("databee://{}/{DB}/wp_term_relationships/123", rig.slug);

            let err = rig.reader.rows(&address, None).await.err();

            assert_eq!(
                err,
                Some(AppError::InvalidInput(
                    "`wp_term_relationships` has no single-column primary key".into()
                )),
                "{}",
                rig.server
            );
        }
    }

    #[tokio::test]
    #[ignore]
    async fn references_name_the_tables_they_connect_and_their_source() {
        for rig in rigs() {
            let references = rig
                .reader
                .references(&rig.slug, DB)
                .await
                .unwrap_or_else(|e| panic!("{}: {e:?}", rig.server));

            assert!(
                references
                    .iter()
                    .any(|r| r.from.table == "wp_comments" && r.to.table == "wp_posts"),
                "{}: {} references",
                rig.server,
                references.len()
            );
        }
    }

    #[tokio::test]
    #[ignore]
    async fn find_returns_the_palette_hits_with_their_sections_and_sources() {
        for rig in rigs() {
            let hits = rig
                .reader
                .find(&rig.slug, DB, "#4711")
                .await
                .unwrap_or_else(|e| panic!("{}: {e:?}", rig.server));

            let objects: Vec<&str> = hits
                .iter()
                .filter(|hit| hit.section == "objects with id 4711")
                .map(|hit| hit.source.as_str())
                .collect();
            assert!(
                objects.contains(&"wp_wc_orders") && objects.contains(&"wp_posts"),
                "{}: {objects:?}",
                rig.server
            );
            assert!(
                hits.iter()
                    .any(|hit| hit.section == "rows that reference 4711"
                        && hit.source == "wp_wc_orders.parent_order_id"),
                "{}: {} hits",
                rig.server,
                hits.len()
            );
        }
    }

    #[tokio::test]
    #[ignore]
    async fn find_returns_no_hits_for_input_only_the_page_answers() {
        for rig in rigs() {
            let hits = rig.reader.find(&rig.slug, DB, "t:orders").await;

            assert_eq!(hits, Ok(Vec::new()), "{}", rig.server);
        }
    }

    fn request<'a>(connection: &'a str, sql: &'a str) -> QueryRequest<'a> {
        QueryRequest {
            connection,
            database: None,
            sql,
            limit: None,
            full_values: false,
        }
    }

    async fn first_cell(rig: &Rig, request: QueryRequest<'_>) -> Cell {
        let response = rig
            .reader
            .query(request)
            .await
            .unwrap_or_else(|e| panic!("{}: {e:?}", rig.server));
        response.results[0].rows[0][0].clone()
    }

    #[tokio::test]
    #[ignore]
    async fn a_query_runs_in_the_requested_database_else_in_the_connections_default() {
        for rig in rigs() {
            let default = first_cell(&rig, request(&rig.slug, "SELECT DATABASE()")).await;
            let chosen = first_cell(
                &rig,
                QueryRequest {
                    database: Some("wp_write"),
                    ..request(&rig.slug, "SELECT DATABASE()")
                },
            )
            .await;

            assert_eq!(default, Cell::Text(DB.into()), "{}", rig.server);
            assert_eq!(chosen, Cell::Text("wp_write".into()), "{}", rig.server);
        }
    }

    #[tokio::test]
    #[ignore]
    async fn long_text_is_cut_at_the_cell_limit_unless_full_values_are_requested() {
        let long = 20_000;
        let limit = Settings::default().max_cell_chars as usize;
        assert!(long > limit);
        for rig in rigs() {
            let sql = "SELECT REPEAT('x', 20000)";

            let cut = first_cell(&rig, request(&rig.slug, sql)).await;
            let full = first_cell(
                &rig,
                QueryRequest {
                    full_values: true,
                    ..request(&rig.slug, sql)
                },
            )
            .await;

            assert_eq!(
                cut,
                Cell::LongText {
                    len: long as u64,
                    preview: "x".repeat(limit)
                },
                "{}",
                rig.server
            );
            assert_eq!(full, Cell::Text("x".repeat(long)), "{}", rig.server);
        }
    }

    #[tokio::test]
    #[ignore]
    async fn read_only_sql_runs_and_writing_sql_never_reaches_the_server() {
        for rig in rigs() {
            let ok = rig
                .reader
                .query(QueryRequest {
                    limit: Some(1),
                    ..request(&rig.slug, "SELECT 1")
                })
                .await;
            let refused = rig
                .reader
                .query(request(&rig.slug, "DELETE FROM wp_users"))
                .await
                .err();

            assert!(ok.is_ok(), "{}", rig.server);
            assert!(
                matches!(refused, Some(AppError::InvalidInput(_))),
                "{}: {refused:?}",
                rig.server
            );
        }
    }
}
