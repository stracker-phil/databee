use std::sync::atomic::Ordering;
use std::time::Duration;

use sqlx::mysql::MySqlConnection;

use super::timeouts::connect_within;
use super::{META_POOL_SIZE, MySqlSession};
use crate::error::{AppError, AppResult};

/// A server that takes longer to answer a ping counts as gone (at most the connect timeout).
const PING_TIMEOUT: Duration = Duration::from_secs(5);

impl MySqlSession {
    /// After a timeout the abandoned connection is mid-result: kill it server-side and start
    /// fresh. A lost connection is rebuilt; other errors leave it as is. A timeout comes back
    /// telling the UI whether the editor session (temporary tables, variables, open
    /// transactions) went with the replaced connection.
    pub(super) async fn recover_editor(
        &self,
        error: AppError,
        conn: &mut MySqlConnection,
    ) -> AppError {
        match error {
            AppError::Timeout { limit, .. } => {
                if let Err(e) = self.editor.kill_connection().await {
                    log::warn!(
                        "Could not kill the timed-out editor thread: {}",
                        e.log_summary()
                    );
                }
                AppError::Timeout {
                    limit,
                    session_reset: self.reconnect_or_log(conn).await,
                }
            }
            AppError::Connection(_) => {
                log::warn!("Editor connection lost, reconnecting");
                self.reconnect_or_log(conn).await;
                error
            }
            other => other,
        }
    }

    fn ping_timeout(&self) -> Duration {
        self.connect_timeout.min(PING_TIMEOUT)
    }

    /// COM_PING on a pool connection. When every pool connection is busy, the server is
    /// answering queries, which proves more than a ping would, so none is waited for.
    pub(super) async fn ping_pool(&self) -> AppResult<()> {
        // Taken at once or not at all: waiting in line behind queued queries would time the ping out
        // on a server that is only busy.
        let idle = self.meta.try_acquire();
        if idle.is_none() && self.meta.size() >= META_POOL_SIZE {
            return Ok(());
        }
        connect_within(self.ping_timeout(), async {
            let mut conn = match idle {
                Some(conn) => conn,
                None => self.meta.acquire().await?,
            };
            sqlx::Connection::ping(&mut *conn).await?;
            Ok(())
        })
        .await
    }

    /// Pings the editor connection and replaces it when it is gone, its session state restored.
    pub(super) async fn ping_editor(&self, conn: &mut MySqlConnection) -> AppResult<()> {
        let ping = async { Ok(sqlx::Connection::ping(&mut *conn).await?) };
        if connect_within(self.ping_timeout(), ping).await.is_ok() {
            return Ok(());
        }
        log::warn!("Editor connection lost, reconnecting");
        let dialect = self.editor.reconnect(conn).await?;
        self.backslash_escapes
            .store(dialect.backslash_escapes, Ordering::SeqCst);
        Ok(())
    }

    /// Reconnects after a failed run. The run's own error is what the user sees; a failed
    /// reconnect only leaves the broken connection for the next run to replace.
    async fn reconnect_or_log(&self, conn: &mut MySqlConnection) -> bool {
        match self.editor.reconnect(conn).await {
            Ok(dialect) => {
                self.backslash_escapes
                    .store(dialect.backslash_escapes, Ordering::SeqCst);
                true
            }
            Err(e) => {
                log::warn!(
                    "Could not reconnect the editor connection: {}",
                    e.log_summary()
                );
                false
            }
        }
    }
}
