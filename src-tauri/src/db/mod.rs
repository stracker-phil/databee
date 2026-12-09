pub mod browse;
pub mod cell;
pub mod cell_cache;
pub mod changes;
pub mod classify;
pub mod dialect;
#[cfg(any(test, feature = "test-util"))]
mod fake;
pub mod id_filter;
pub mod lexer;
pub mod mysql;
pub mod narrow;
pub mod plans;
pub mod safety;
mod types;
pub mod where_changes;
mod write;

use std::collections::BTreeMap;
use std::time::Duration;

use async_trait::async_trait;

pub use cell::{Cell, CellLimit};
pub use dialect::{Dialect, escape_like};
#[cfg(any(test, feature = "test-util"))]
pub use fake::FakeDatabase;
pub use types::*;
pub use write::{Write, sql_of};

use crate::connection::{ConnectionSpec, Secret};
use crate::error::AppResult;

/// One open connection to a database server, whatever the engine (ADR 0011).
#[async_trait]
pub trait Database: Send + Sync {
    /// How identifiers and string literals for this server are spelled.
    fn dialect(&self) -> Dialect;
    fn server_version(&self) -> &str;
    fn current_database(&self) -> Option<String>;
    /// Ends a running query and closes every connection; later calls fail.
    async fn close(&self);
    /// Runs a user script on the editor connection, which keeps session state. A failure
    /// after the first statement comes back as `ExecuteResponse::failure` with the earlier
    /// results; a failure of the first statement is an `Err`.
    async fn execute(
        &self,
        sql: &str,
        row_limit: usize,
        cell_limit: CellLimit,
        timeout: Duration,
    ) -> AppResult<ExecuteResponse>;
    async fn cancel(&self) -> AppResult<()>;
    async fn use_database(&self, database: &str) -> AppResult<()>;
    async fn databases(&self) -> AppResult<Vec<DatabaseInfo>>;
    async fn tables(&self, database: &str) -> AppResult<Vec<TableInfo>>;
    async fn structure(&self, database: &str, table: &str) -> AppResult<TableStructure>;
    /// Primary keys, indexes and foreign keys of every table in `database` that has any, read
    /// in bulk; a table without keys is absent.
    async fn keys(&self, database: &str) -> AppResult<BTreeMap<String, TableKeys>>;
    /// Table → column names, for editor autocompletion.
    async fn completion(&self, database: &str) -> AppResult<BTreeMap<String, Vec<String>>>;
    async fn browse(
        &self,
        req: &BrowseRequest,
        cell_limit: CellLimit,
        timeout: Duration,
    ) -> AppResult<BrowsePage>;
    /// One read-only query off the editor connection; text cells come back in full.
    async fn fetch(&self, sql: &str, timeout: Duration) -> AppResult<ResultSet>;
    /// Runs the statements in one transaction; returns the affected row count. A statement that
    /// matches other rows than it planned rolls the whole transaction back (`Write::check`).
    async fn apply(&self, writes: &[Write], timeout: Duration) -> AppResult<u64>;
    /// A cheap, bounded check that the server still answers. Connections that are busy count as
    /// alive; an idle editor connection that is gone is replaced with its session state restored.
    async fn ping(&self) -> AppResult<()>;
    /// Gets every connection working again with the credentials the session holds (no
    /// password lookup). A connection that still answers is kept, session state and all.
    async fn reconnect(&self) -> AppResult<()>;
}

/// Opens connections; the app uses `MySqlConnector`, tests swap in one that hands out fakes.
#[async_trait]
pub trait Connector: Send + Sync {
    async fn open(
        &self,
        spec: &ConnectionSpec,
        password: Option<&Secret>,
        connect_timeout: Duration,
        query_timeout: Duration,
    ) -> AppResult<Box<dyn Database>>;
}

pub struct MySqlConnector;

#[async_trait]
impl Connector for MySqlConnector {
    async fn open(
        &self,
        spec: &ConnectionSpec,
        password: Option<&Secret>,
        connect_timeout: Duration,
        query_timeout: Duration,
    ) -> AppResult<Box<dyn Database>> {
        let session =
            mysql::MySqlSession::connect(spec, password, connect_timeout, query_timeout).await?;
        Ok(Box::new(session))
    }
}
