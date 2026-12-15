pub mod history;
pub mod keybindings;
pub mod recent_objects;
pub mod recents;
pub mod settings;
pub mod slug;
pub mod snapshots;
pub mod ui_state;

use std::borrow::Cow;
use std::path::Path;

use burrow_core::json_file::Loaded;

/// A file's name for the log and the owner: never its folder, which sits under the owner's home.
pub fn file_name(path: &Path) -> Cow<'_, str> {
    path.file_name().unwrap_or_default().to_string_lossy()
}

/// The backup's file name when a broken file was moved aside on load.
pub fn moved_aside(loaded: Loaded) -> Option<String> {
    match loaded {
        Loaded::MovedAside { to } => Some(file_name(&to).into_owned()),
        _ => None,
    }
}
