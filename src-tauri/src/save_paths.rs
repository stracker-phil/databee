//! Paths the user chose in a native save panel. A command that writes a file takes its path from
//! here, so the page can only write where the user just said, never to a path of its own.

use std::sync::Mutex;

use burrow_core::lock::MutexExt;

use crate::error::{AppError, AppResult};

/// More answered panels than this never wait for their write at once.
const KEPT: usize = 8;

#[derive(Default)]
pub struct ChosenSavePaths {
    paths: Mutex<Vec<String>>,
}

impl ChosenSavePaths {
    pub fn allow(&self, path: &str) {
        let mut paths = self.paths.lock_unpoisoned();
        paths.retain(|kept| kept != path);
        paths.push(path.to_string());
        let excess = paths.len().saturating_sub(KEPT);
        paths.drain(..excess);
    }

    /// Spends the permission to write `path` once.
    pub fn take(&self, path: &str) -> AppResult<()> {
        let mut paths = self.paths.lock_unpoisoned();
        let at = paths.iter().position(|kept| kept == path).ok_or_else(|| {
            AppError::InvalidInput(format!("{path} was not chosen in a save panel"))
        })?;
        paths.remove(at);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_never_allowed_is_refused() {
        let chosen = ChosenSavePaths::default();

        let err = chosen.take("/tmp/demo/export.csv").unwrap_err();

        assert!(matches!(err, AppError::InvalidInput(_)), "{err:?}");
    }

    #[test]
    fn an_allowed_path_can_be_taken_once() {
        let chosen = ChosenSavePaths::default();
        chosen.allow("/tmp/demo/export.csv");

        assert!(chosen.take("/tmp/demo/export.csv").is_ok());
        assert!(matches!(
            chosen.take("/tmp/demo/export.csv"),
            Err(AppError::InvalidInput(_))
        ));
    }

    #[test]
    fn allowing_the_same_path_twice_still_permits_one_write() {
        let chosen = ChosenSavePaths::default();
        chosen.allow("/tmp/demo/export.csv");
        chosen.allow("/tmp/demo/export.csv");

        assert!(chosen.take("/tmp/demo/export.csv").is_ok());
        assert!(chosen.take("/tmp/demo/export.csv").is_err());
    }

    #[test]
    fn allowing_more_than_eight_paths_forgets_the_oldest() {
        let chosen = ChosenSavePaths::default();
        let paths: Vec<String> = (0..9)
            .map(|n| format!("/tmp/demo/export-{n}.csv"))
            .collect();
        for path in &paths {
            chosen.allow(path);
        }

        assert!(chosen.take(&paths[0]).is_err());
        for path in &paths[1..] {
            assert!(chosen.take(path).is_ok(), "{path}");
        }
    }
}
