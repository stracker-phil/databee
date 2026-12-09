use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use sqlx::AssertSqlSafe;
use sqlx::mysql::MySqlPool;

use super::kill::Killer;
use super::timeouts::pooled_within;
use crate::db::Write;
use crate::error::{AppError, AppResult};

pub(super) async fn in_transaction(
    meta: &MySqlPool,
    killer: &Killer,
    writes: &[Write],
    timeout: Duration,
) -> AppResult<u64> {
    use sqlx::Connection;
    let commit_sent = AtomicBool::new(false);
    let applied = pooled_within(timeout, meta, killer, async |conn| {
        let mut tx = conn.begin().await?;
        let mut affected = 0;
        for write in writes {
            // The connection reports matched rows (CLIENT_FOUND_ROWS), so an UPDATE that
            // writes an unchanged value still counts.
            let rows = sqlx::raw_sql(AssertSqlSafe(write.sql.clone()))
                .execute(&mut *tx)
                .await?
                .rows_affected();
            // Dropping the transaction unsent rolls it back.
            write.check(rows)?;
            affected += rows;
        }
        commit_sent.store(true, Ordering::SeqCst);
        tx.commit().await?;
        Ok(affected)
    })
    .await;
    match applied {
        Err(AppError::Timeout { .. }) if commit_sent.load(Ordering::SeqCst) => {
            Err(AppError::Database {
                message:
                    "Timed out after COMMIT was sent; whether the changes were saved is unknown"
                        .into(),
                code: None,
            })
        }
        other => other,
    }
}
