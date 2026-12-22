//! What `projects.json` holds, read entry by entry: one that does not fit costs itself, not the others.

use std::collections::BTreeMap;
use std::path::Path;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use super::{Project, SavedQuery};

#[derive(Serialize, Deserialize, Debug, Clone, Default)]
pub(super) struct ProjectsFile {
    #[serde(default, deserialize_with = "readable_projects")]
    pub(super) projects: BTreeMap<String, Project>,
    /// Saved queries offered in every project.
    #[serde(default, deserialize_with = "readable_queries")]
    pub(super) global: Vec<SavedQuery>,
}

fn readable<T: DeserializeOwned>(entry: Value) -> Option<T> {
    serde_json::from_value(entry)
        .inspect_err(|e| log::warn!("Leaving out a projects.json entry ({:?})", e.classify()))
        .ok()
}

/// One project that no longer fits costs itself, not the others.
fn readable_projects<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<BTreeMap<String, Project>, D::Error> {
    let Value::Object(entries) = Value::deserialize(deserializer)? else {
        return Ok(BTreeMap::new());
    };
    Ok(entries
        .into_iter()
        .filter_map(|(key, entry)| Some((key, readable(entry)?)))
        .collect())
}

fn readable_queries<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<SavedQuery>, D::Error> {
    let Value::Array(entries) = Value::deserialize(deserializer)? else {
        return Ok(Vec::new());
    };
    Ok(entries.into_iter().filter_map(readable).collect())
}

fn stored_entries(field: Option<&Value>) -> usize {
    match field {
        None | Some(Value::Null) => 0,
        Some(Value::Object(entries)) => entries.len(),
        Some(Value::Array(entries)) => entries.len(),
        Some(_) => 1,
    }
}

/// The projects and queries that fit, and whether any had to be left out.
pub(super) fn keep_readable(raw: Value) -> (ProjectsFile, bool) {
    let stored = match &raw {
        Value::Object(_) => stored_entries(raw.get("projects")) + stored_entries(raw.get("global")),
        other => stored_entries(Some(other)),
    };
    let file: ProjectsFile = readable(raw).unwrap_or_default();
    let dropped = file.projects.len() + file.global.len() < stored;
    (file, dropped)
}

/// How `projects.json` lost something when it opened.
pub enum LostProjects {
    /// No JSON at all: moved aside to this backup.
    All { backup: String },
    /// Entries that do not fit were left out; this copy holds the whole file.
    Some { backup: String },
}

/// The copy Burrow kept of a `projects.json` holding `original`, whose entries it left out in part.
pub(super) fn dropped_copy(dir: &Path, original: &[u8]) -> Option<String> {
    std::fs::read_dir(dir)
        .ok()?
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| name.starts_with("projects.json.") && name.ends_with(".dropped"))
        .find(|name| std::fs::read(dir.join(name)).is_ok_and(|copy| copy == original))
}
