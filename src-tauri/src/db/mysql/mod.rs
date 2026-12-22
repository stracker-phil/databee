mod apply;
mod editor;
mod introspect;
mod keys;
mod kill;
mod meta_rows;
mod options;
mod recovery;
mod script;
mod session_state;
mod timeouts;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use sqlx::AssertSqlSafe;
use sqlx::mysql::{MySqlPool, MySqlPoolOptions};

use self::editor::EditorConnection;
use self::kill::Killer;
use self::options::{connect_options, with_database};
use self::script::{ScriptOutcome, run_script};
use self::session_state::SessionState;
use self::timeouts::{connect_within, pooled_within, query_within};
use super::browse::{browse_sql, columns_filter, page_limit};
use super::{
    BrowsePage, BrowseRequest, CellLimit, Database, DatabaseInfo, Dialect, ExecuteResponse,
    ResultSet, TableInfo, TableKeys, TableStructure, Write,
};
use crate::connection::{ConnectionSpec, Secret};
use crate::error::{AppError, AppResult};

const META_POOL_SIZE: u32 = 3;
/// Rows a metadata or planning read may return.
const MAX_FETCH_ROWS: usize = 50_000;

/// One logical connection: a dedicated "editor" connection that keeps session state
/// (`USE`, variables, transactions) for user queries, plus a small pool for metadata
/// and table browsing so the sidebar stays responsive while a query runs.
pub struct MySqlSession {
    /// Default bound for metadata and `USE`; `execute`, `browse`, `fetch` and `apply` take their own.
    query_timeout: Duration,
    connect_timeout: Duration,
    meta: MySqlPool,
    editor: EditorConnection,
    /// Kills timed-out queries on pool connections.
    killer: Killer,
    /// From a fresh connection's `sql_mode`, the server default the metadata pool shares.
    backslash_escapes: AtomicBool,
    server_version: String,
}

impl MySqlSession {
    pub async fn connect(
        spec: &ConnectionSpec,
        password: Option<&Secret>,
        connect_timeout: Duration,
        query_timeout: Duration,
    ) -> AppResult<Self> {
        let options = connect_options(spec, password);
        // Column recovery prepares each empty SELECT once; without a cache the statement is
        // closed right away instead of piling up on the long-lived editor connection.
        let editor_options = options.clone().statement_cache_capacity(0);
        let pool = async {
            Ok::<_, AppError>(
                MySqlPoolOptions::new()
                    .max_connections(META_POOL_SIZE)
                    .acquire_timeout(connect_timeout)
                    .connect_with(with_database(&options, spec.database.as_deref()))
                    .await?,
            )
        };
        let killer = Killer::new(options.clone(), connect_timeout);
        let editor = EditorConnection::connect(
            editor_options,
            spec.database.clone(),
            connect_timeout,
            killer.clone(),
        );
        let (meta, (editor, server)) =
            connect_within(connect_timeout, async { tokio::try_join!(pool, editor) }).await?;
        Ok(Self {
            query_timeout,
            connect_timeout,
            meta,
            editor,
            killer,
            backslash_escapes: AtomicBool::new(server.dialect.backslash_escapes),
            server_version: server.version,
        })
    }

    /// The script already ran (and may have committed), so a failed probe must not lose it.
    /// Returns the current database.
    fn remember_state(&self, probe: AppResult<SessionState>) -> Option<String> {
        match probe {
            Ok(state) => {
                let database = state.database.clone();
                self.editor.remember(state);
                database
            }
            Err(e) => {
                log::warn!(
                    "Could not read the session state after a query: {}",
                    e.log_summary()
                );
                self.current_database()
            }
        }
    }
}

#[async_trait]
impl Database for MySqlSession {
    fn dialect(&self) -> Dialect {
        Dialect {
            backslash_escapes: self.backslash_escapes.load(Ordering::SeqCst),
        }
    }

    fn server_version(&self) -> &str {
        &self.server_version
    }

    fn current_database(&self) -> Option<String> {
        self.editor.current_database()
    }

    async fn close(&self) {
        self.editor.close().await;
        self.meta.close().await;
    }

    async fn execute(
        &self,
        sql: &str,
        row_limit: usize,
        cell_limit: CellLimit,
        timeout: Duration,
    ) -> AppResult<ExecuteResponse> {
        let started = Instant::now();
        let mut conn = self.editor.lock().await?;
        let run = async {
            let outcome = run_script(&mut conn, sql, row_limit, cell_limit).await;
            // Also after a failure: a `USE` or `SET` before the failing statement still counts.
            let state = session_state::read(&mut conn).await;
            Ok((outcome, state))
        };
        let (ScriptOutcome { results, failure }, probe) = match query_within(timeout, run).await {
            Ok(outcome) => outcome,
            Err(e) => return Err(self.recover_editor(e, &mut conn).await),
        };
        let database = self.remember_state(probe);
        let failure = match failure {
            Some(mut failure) => {
                failure.error = self.recover_editor(failure.error, &mut conn).await;
                Some(failure)
            }
            None => None,
        };
        if let Some(failure) = failure.as_ref().filter(|f| f.index == 0) {
            return Err(failure.error.clone());
        }
        Ok(ExecuteResponse {
            results,
            elapsed_ms: started.elapsed().as_millis() as u64,
            database,
            failure,
        })
    }

    /// Interrupts the statement running on the editor connection.
    async fn cancel(&self) -> AppResult<()> {
        self.editor.kill_query().await
    }

    async fn use_database(&self, database: &str) -> AppResult<()> {
        let sql = format!("USE {}", self.dialect().quote_ident(database));
        let mut conn = self.editor.lock().await?;
        query_within(self.query_timeout, async {
            sqlx::raw_sql(AssertSqlSafe(sql))
                .execute(&mut *conn)
                .await?;
            Ok(())
        })
        .await?;
        self.editor.set_database(Some(database.to_string()));
        Ok(())
    }

    async fn databases(&self) -> AppResult<Vec<DatabaseInfo>> {
        introspect::databases(&self.meta, self.query_timeout, self.dialect()).await
    }

    async fn tables(&self, database: &str) -> AppResult<Vec<TableInfo>> {
        introspect::tables(&self.meta, self.query_timeout, database).await
    }

    async fn structure(&self, database: &str, table: &str) -> AppResult<TableStructure> {
        introspect::structure(
            &self.meta,
            self.query_timeout,
            self.dialect(),
            database,
            table,
        )
        .await
    }

    async fn keys(&self, database: &str) -> AppResult<BTreeMap<String, TableKeys>> {
        keys::database_keys(&self.meta, self.query_timeout, database).await
    }

    async fn completion(&self, database: &str) -> AppResult<BTreeMap<String, Vec<String>>> {
        introspect::completion(&self.meta, self.query_timeout, database).await
    }

    async fn browse(
        &self,
        req: &BrowseRequest,
        cell_limit: CellLimit,
        timeout: Duration,
    ) -> AppResult<BrowsePage> {
        let (sql, filter) = browse_sql(req, self.dialect())?;
        let limit = page_limit(req);
        let results = pooled_within(timeout, &self.meta, &self.killer, async |conn| {
            run_script(conn, &sql, limit as usize, cell_limit)
                .await
                .into_results()
        })
        .await?;
        let mut result = results.into_iter().last().unwrap_or_default();
        let has_more = result.truncated;
        result.truncated = false;
        result.total_rows = result.rows.len() as u64;
        Ok(BrowsePage {
            table: req.table.clone(),
            result,
            keys: Vec::new(),
            has_more,
            limit,
            filter,
            columns_filter: columns_filter(req, self.dialect()),
        })
    }

    /// Runs the statements in one transaction (all or nothing for transactional tables).
    async fn apply(&self, writes: &[Write], timeout: Duration) -> AppResult<u64> {
        apply::in_transaction(&self.meta, &self.killer, writes, timeout).await
    }

    /// Runs a read query on the metadata pool and returns its (last) result set.
    async fn fetch(&self, sql: &str, timeout: Duration) -> AppResult<ResultSet> {
        let results = pooled_within(timeout, &self.meta, &self.killer, async |conn| {
            run_script(conn, sql, MAX_FETCH_ROWS, CellLimit::NONE)
                .await
                .into_results()
        })
        .await?;
        Ok(results.into_iter().last().unwrap_or_default())
    }

    async fn ping(&self) -> AppResult<()> {
        self.ping_pool().await?;
        match self.editor.try_lock() {
            Some(mut conn) => self.ping_editor(&mut conn).await,
            None => Ok(()),
        }
    }

    /// The pool replaces dead connections itself (it tests each before handing it out).
    async fn reconnect(&self) -> AppResult<()> {
        self.ping_pool().await?;
        let mut conn = connect_within(self.connect_timeout, self.editor.lock()).await?;
        self.ping_editor(&mut conn).await
    }
}
