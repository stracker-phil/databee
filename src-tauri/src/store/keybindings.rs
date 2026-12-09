//! The owner's shortcut overrides (`keybindings.json`) on Burrow's store: `{ "commandId": "Mod+Shift+X" | null }`.
//! The webview resolves most shortcuts; the native menu reads the same overrides for its accelerators so the
//! two never disagree.

use burrow_core::keybindings::{self, KeyDefaults, KeyEdit};
use std::path::Path;
use std::sync::LazyLock;

use crate::bus;
use crate::error::AppResult;

pub use burrow_core::keybindings::KeyOverrides as Keybindings;

/// Every catalog command with its default binding.
pub static DEFAULTS: LazyLock<KeyDefaults> = LazyLock::new(|| {
    KeyDefaults::new(
        bus::catalog::CATALOG
            .iter()
            .map(|command| (command.id, command.default_binding)),
    )
});

fn known(id: &str) -> bool {
    bus::find(id).is_some()
}

pub struct KeybindingsStore {
    store: keybindings::KeybindingsStore,
}

impl KeybindingsStore {
    /// Unreadable bindings and overrides of commands the catalog doesn't know are dropped on load.
    pub fn open(dir: &Path) -> Self {
        Self {
            store: keybindings::KeybindingsStore::open_known(
                dir.join("keybindings.json"),
                &[],
                known,
            ),
        }
    }

    pub fn get(&self) -> Keybindings {
        self.store.overrides()
    }

    /// Replaces all overrides and returns what was kept: unreadable bindings, unknown commands and
    /// overrides equal to their default are left out.
    pub async fn update(&self, bindings: Keybindings) -> AppResult<Keybindings> {
        let edit = KeyEdit::replace(keybindings::retain_known(bindings, known));
        self.store.apply_async(edit, DEFAULTS.clone()).await?;
        Ok(self.get())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn overrides(entries: &[(&str, Option<&str>)]) -> Keybindings {
        entries
            .iter()
            .map(|(id, binding)| (id.to_string(), binding.map(String::from)))
            .collect()
    }

    #[tokio::test]
    async fn override_persists_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let bindings = overrides(&[("tabs.new", Some("Mod+Shift+T")), ("view.refresh", None)]);
        KeybindingsStore::open(dir.path())
            .update(bindings.clone())
            .await
            .unwrap();
        assert_eq!(KeybindingsStore::open(dir.path()).get(), bindings);
    }

    #[tokio::test]
    async fn update_drops_bad_syntax_unknown_ids_and_defaults_and_persists_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        let store = KeybindingsStore::open(dir.path());
        let saved = store
            .update(overrides(&[
                ("tabs.close", Some("Mod+")),
                ("tabs.next", Some("Hyper+K")),
                ("tabs.previous", Some("Mod+K+J")),
                ("nope.unknown", Some("Mod+K")),
                ("nope.unbound", None),
                ("bad id!", Some("Mod+K")),
                ("tabs.new", Some("shift+cmd+t")),
                ("view.refresh", None),
                ("view.zoomIn", Some("Mod++")),
                ("connection.new", Some("Mod+N")),
            ]))
            .await
            .unwrap();
        let expected = overrides(&[
            ("tabs.new", Some("Mod+Shift+T")),
            ("view.refresh", None),
            ("view.zoomIn", Some("Mod++")),
        ]);
        assert_eq!(saved, expected);
        assert_eq!(KeybindingsStore::open(dir.path()).get(), expected);
    }

    #[test]
    fn hand_edited_file_loads_without_malformed_entries_and_unknown_ids() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("keybindings.json"),
            r#"{"tabs.new": "Mod+", "tabs.close": "Mod+Q", "nope.unknown": "Mod+K", "view.refresh": 3}"#,
        )
        .unwrap();
        let store = KeybindingsStore::open(dir.path());
        assert_eq!(store.get(), overrides(&[("tabs.close", Some("Mod+Q"))]));
    }
}
