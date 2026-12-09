//! A statement of a planned change with the row count it must affect, so a row changed or
//! deleted since planning stops the whole batch instead of being overwritten.

use crate::error::{AppError, AppResult};

/// Long statements are cut in the error so it stays readable.
const MAX_SHOWN_SQL: usize = 200;

#[derive(Debug, Clone, PartialEq)]
pub struct Write {
    pub sql: String,
    /// Rows the statement matches when nothing changed since planning; `None` is not checked.
    pub rows: Option<u64>,
}

impl Write {
    pub fn exact(sql: impl Into<String>, rows: u64) -> Self {
        Self {
            sql: sql.into(),
            rows: Some(rows),
        }
    }

    pub fn unchecked(sql: impl Into<String>) -> Self {
        Self {
            sql: sql.into(),
            rows: None,
        }
    }

    /// The error that rolls the batch back when the statement matched another number of rows.
    pub fn check(&self, affected: u64) -> AppResult<()> {
        match self.rows {
            Some(expected) if expected != affected => Err(AppError::Database {
                message: format!(
                    "Nothing was written: `{}` matched {affected} of {expected} planned rows; \
                     the data changed since the change was planned",
                    shown(&self.sql)
                ),
                code: None,
            }),
            _ => Ok(()),
        }
    }
}

/// The SQL of each write, for display.
pub fn sql_of(writes: &[Write]) -> Vec<String> {
    writes.iter().map(|w| w.sql.clone()).collect()
}

fn shown(sql: &str) -> String {
    if sql.len() <= MAX_SHOWN_SQL {
        return sql.to_string();
    }
    format!("{}…", &sql[..sql.floor_char_boundary(MAX_SHOWN_SQL)])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorKind;

    #[test]
    fn a_write_that_matches_its_planned_rows_passes() {
        assert!(Write::exact("UPDATE t SET a = 1", 2).check(2).is_ok());
        assert!(Write::unchecked("UPDATE t SET a = 1").check(7).is_ok());
    }

    #[test]
    fn a_write_that_matches_other_rows_fails_naming_the_statement() {
        let err = Write::exact("DELETE FROM t WHERE id = 7", 1)
            .check(0)
            .unwrap_err();

        assert_eq!(err.kind(), ErrorKind::Database);
        let message = err.to_string();
        assert!(message.contains("DELETE FROM t WHERE id = 7"), "{message}");
        assert!(message.contains("matched 0 of 1"), "{message}");
    }

    #[test]
    fn a_long_statement_is_cut_in_the_error() {
        let sql = format!("UPDATE t SET a = '{}'", "x".repeat(500));

        let message = Write::exact(sql, 1).check(0).unwrap_err().to_string();

        assert!(message.len() < 400, "{message}");
        assert!(message.contains('…'));
    }
}
