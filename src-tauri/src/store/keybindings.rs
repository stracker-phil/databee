//! The owner's shortcut overrides (`keybindings.json`) on Burrow's store: `{ "commandId": "Mod+Shift+X" | null }`.
//! The webview resolves most shortcuts; the native menu reads the same overrides for its accelerators so the
//! two never disagree.

use burrow_core::keybindings::{self, KeyDefaults, KeyEdit};
use std::path::Path;
use std::sync::LazyLock;

use crate::bus;
use crate::error::AppResult;
use crate::store::moved_aside;

pub use burrow_core::keys::KeyOverrides as Keybindings;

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
    /// Unreadable bindings and overrides of commands the catalog doesn't know are dropped on load. Comes with
    /// the backup's file name if `keybindings.json` could not be read and was moved aside.
    pub fn open(dir: &Path) -> (Self, Option<String>) {
        let store =
            keybindings::KeybindingsStore::open_known(dir.join("keybindings.json"), &[], known);
        let lost = moved_aside(store.loaded());
        (Self { store }, lost)
    }

    pub fn get(&self) -> Keybindings {
        self.store.overrides()
    }

    /// Applies one edit and returns the overrides after it; an unreadable binding is refused.
    pub async fn edit(&self, edit: KeyEdit) -> AppResult<Keybindings> {
        self.store.apply_async(edit, DEFAULTS.clone()).await?;
        Ok(self.get())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorKind;

    fn overrides(entries: &[(&str, Option<&str>)]) -> Keybindings {
        entries
            .iter()
            .map(|(id, binding)| (id.to_string(), binding.map(String::from)))
            .collect()
    }

    fn stored_file(dir: &Path) -> serde_json::Value {
        let raw = std::fs::read(dir.join("keybindings.json")).unwrap();
        serde_json::from_slice(&raw).unwrap()
    }

    #[tokio::test]
    async fn an_edit_returns_the_overrides_and_persists_them_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let (store, _) = KeybindingsStore::open(dir.path());

        let saved = store
            .edit(KeyEdit::set("tabs.new", "shift+cmd+t"))
            .await
            .unwrap();

        let expected = overrides(&[("tabs.new", Some("Mod+Shift+T"))]);
        assert_eq!(saved, expected);
        assert_eq!(KeybindingsStore::open(dir.path()).0.get(), expected);
    }

    #[tokio::test]
    async fn clearing_a_command_stores_null() {
        let dir = tempfile::tempdir().unwrap();
        let (store, _) = KeybindingsStore::open(dir.path());

        store.edit(KeyEdit::clear("view.refresh")).await.unwrap();

        assert_eq!(
            stored_file(dir.path()),
            serde_json::json!({ "view.refresh": null })
        );
        assert_eq!(
            KeybindingsStore::open(dir.path()).0.get(),
            overrides(&[("view.refresh", None)])
        );
    }

    #[tokio::test]
    async fn an_edit_equal_to_the_default_removes_the_override() {
        let dir = tempfile::tempdir().unwrap();
        let (store, _) = KeybindingsStore::open(dir.path());
        store
            .edit(KeyEdit::set("tabs.new", "Mod+Shift+T"))
            .await
            .unwrap();

        let saved = store.edit(KeyEdit::set("tabs.new", "cmd+t")).await.unwrap();

        assert_eq!(saved, Keybindings::new());
        assert_eq!(stored_file(dir.path()), serde_json::json!({}));
    }

    #[tokio::test]
    async fn taking_a_key_leaves_its_previous_holder_without_one() {
        let dir = tempfile::tempdir().unwrap();
        let (store, _) = KeybindingsStore::open(dir.path());

        let saved = store
            .edit(KeyEdit::set("tabs.new", "Mod+W").taking_from(["tabs.close"]))
            .await
            .unwrap();

        let expected = overrides(&[("tabs.new", Some("Mod+W")), ("tabs.close", None)]);
        assert_eq!(saved, expected);
        assert_eq!(KeybindingsStore::open(dir.path()).0.get(), expected);
    }

    #[tokio::test]
    async fn an_unreadable_binding_is_refused_and_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (store, _) = KeybindingsStore::open(dir.path());
        let before = store
            .edit(KeyEdit::set("tabs.new", "Mod+Shift+T"))
            .await
            .unwrap();

        for binding in ["Mod+", "Hyper+K", "Mod+K+J"] {
            let err = store
                .edit(KeyEdit::set("tabs.new", binding).taking_from(["tabs.close"]))
                .await
                .unwrap_err();

            assert_eq!(err.kind(), ErrorKind::InvalidInput, "{binding}");
            assert_eq!(store.get(), before, "{binding}");
            assert_eq!(
                KeybindingsStore::open(dir.path()).0.get(),
                before,
                "{binding}"
            );
        }
    }

    #[tokio::test]
    async fn an_edit_as_the_page_sends_it_deserializes_and_applies() {
        let dir = tempfile::tempdir().unwrap();
        let (store, _) = KeybindingsStore::open(dir.path());
        let edit: KeyEdit = serde_json::from_str(
            r#"{"action":"set","command":"tabs.new","binding":"Mod+Shift+T","takenFrom":[]}"#,
        )
        .unwrap();

        let saved = store.edit(edit).await.unwrap();

        assert_eq!(saved, overrides(&[("tabs.new", Some("Mod+Shift+T"))]));
    }

    #[test]
    fn hand_edited_file_loads_without_malformed_entries_and_unknown_ids() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("keybindings.json"),
            r#"{"tabs.new": "Mod+", "tabs.close": "Mod+Q", "nope.unknown": "Mod+K", "view.refresh": 3}"#,
        )
        .unwrap();
        let (store, backup) = KeybindingsStore::open(dir.path());
        assert_eq!(store.get(), overrides(&[("tabs.close", Some("Mod+Q"))]));
        assert_eq!(backup, None);
    }

    #[test]
    fn unparsable_file_opens_with_defaults_and_reports_its_backup() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("keybindings.json"), "{ not json").unwrap();

        let (store, backup) = KeybindingsStore::open(dir.path());

        assert_eq!(store.get(), Keybindings::new());
        let backup = backup.expect("a backup name");
        assert!(backup.starts_with("keybindings.json"), "{backup}");
        assert!(dir.path().join(&backup).exists(), "{backup}");
    }

    #[test]
    fn missing_file_reports_no_backup() {
        let dir = tempfile::tempdir().unwrap();

        let (store, backup) = KeybindingsStore::open(dir.path());

        assert_eq!(store.get(), Keybindings::new());
        assert_eq!(backup, None);
    }
}
