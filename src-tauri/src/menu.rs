//! The native menu bar as a table of catalog ids, put up and kept current through Burrow's `MenuBar`.

use burrow_core::bus::CommandStatus;
use burrow_core::keys::{binding_label, effective_binding, normalize};
use burrow_tauri::menu::{
    Entry, Item, KeyOverrides, KeyRefusal, MenuBar, MenuSpec, Native, Plan, PlanOptions, plan_with,
};
use tauri::{AppHandle, Manager};

use crate::bus::{self, catalog::CATALOG};
use crate::state::AppState;
use crate::store::keybindings::DEFAULTS;

/// The catalog as the menu asks it: every command can run, none has a checkmark.
struct Catalog;

impl CommandStatus for Catalog {
    fn knows(&self, id: &str) -> bool {
        bus::find(id).is_some()
    }

    fn is_enabled(&self, _id: &str) -> bool {
        true
    }

    fn is_checked(&self, _id: &str) -> bool {
        false
    }
}

/// The command whose binding the item shows (a `fallback_for` command has none of its own).
fn binding_owner(id: &str) -> &str {
    bus::find(id)
        .and_then(|command| command.fallback_for)
        .unwrap_or(id)
}

fn item(id: &str) -> Entry {
    let label = match bus::find(id).map(|command| command.menu) {
        Some(bus::MenuSlot::Item(label)) => label,
        _ => {
            log::warn!("Menu item {id} has no menu label in the catalog");
            id
        }
    };
    let mut item = Item::new(label, id);
    if let Some(key) = DEFAULTS.of(binding_owner(id)) {
        item = item.key(key);
    }
    item.into()
}

fn items(ids: &[&str]) -> Vec<Entry> {
    ids.iter().map(|id| item(id)).collect()
}

fn grouped(title: &str, groups: &[&[&str]]) -> MenuSpec {
    MenuSpec::grouped(title, groups.iter().map(|group| items(group)))
}

fn menus() -> Vec<MenuSpec> {
    let app = MenuSpec::grouped(
        "DataBee",
        [
            vec![Native::About.into()],
            items(&["settings.open"]),
            vec![Native::Services.into()],
            vec![
                Native::Hide.into(),
                Native::HideOthers.into(),
                Native::ShowAll.into(),
            ],
            vec![Native::Quit.into()],
        ],
    );
    let file = grouped(
        "File",
        &[
            &["connection.new", "connection.switch", "connection.retry"],
            &["tabs.new", "palette.openTable", "column.openInTab"],
            &[
                "query.save",
                "query.pin",
                "query.delete",
                "changes.apply",
                "changes.undo",
            ],
            &["column.close", "tabs.close"],
        ],
    );
    let edit = MenuSpec::grouped(
        "Edit",
        [
            vec![Native::Undo.into(), Native::Redo.into()],
            vec![
                Native::Cut.into(),
                Native::Copy.into(),
                Native::Paste.into(),
                Native::SelectAll.into(),
            ],
            items(&["value.copyRaw", "value.copyCondition", "value.edit"]),
        ],
    );
    let view = grouped(
        "View",
        &[
            &["view.sidebar"],
            &["object.viewDocument", "object.viewRows", "column.maximize"],
            &["readout.open", "project.open"],
            &["view.zoomIn", "view.zoomOut", "view.zoomReset"],
            &["view.refresh"],
        ],
    );
    let data = grouped(
        "Data",
        &[
            &["editor.run", "editor.runAll"],
            &[
                "table.focusFilter",
                "table.filterMode",
                "value.filter",
                "sidebar.focusFilter",
            ],
            &[
                "object.live",
                "object.snapshot",
                "object.sinceSnapshot",
                "object.dismissChanges",
                "object.compare",
            ],
            &[
                "value.addReference",
                "value.setKind",
                "value.setStyle",
                "value.watch",
            ],
        ],
    );
    let go = grouped(
        "Go",
        &[
            &["palette.open"],
            &["nav.back", "nav.forward"],
            &["tabs.next", "tabs.previous"],
            &["column.focusLeft", "column.focusRight"],
        ],
    );
    let window = MenuSpec::grouped(
        "Window",
        [
            vec![
                Native::Minimize.into(),
                Native::Maximize.into(),
                Native::Fullscreen.into(),
            ],
            vec![Native::BringAllToFront.into()],
        ],
    );
    let help = grouped(
        "Help",
        &[
            &["help.shortcuts"],
            &["help.openLogFolder", "help.showDataFolder"],
        ],
    );
    vec![app, file, edit, view, data, go, window, help]
}

/// The owner's overrides, plus each `fallback_for` command on its owner's binding: Burrow's plan reads an
/// item's key by its own command id only (gap R1).
fn menu_overrides(overrides: &KeyOverrides) -> KeyOverrides {
    let mut all = overrides.clone();
    for command in CATALOG {
        if let Some(owner) = command.fallback_for {
            let binding = effective_binding(owner, DEFAULTS.of(owner), overrides);
            all.insert(command.id.to_string(), binding.map(str::to_string));
        }
    }
    all
}

fn plan(overrides: &KeyOverrides, keys_paused: bool) -> Plan {
    plan_with(
        &menus(),
        &Catalog,
        &menu_overrides(overrides),
        PlanOptions { keys_paused },
    )
}

fn show(app: &AppHandle, bar: &MenuBar) {
    let turn = bar.begin();
    let overrides = app.state::<AppState>().keybindings.get();
    bar.show(app, turn, plan(&overrides, bar.keys_paused()));
}

/// Puts the menu bar up; called once from `setup`, on the main thread.
pub fn show_first(app: &AppHandle) {
    let bar = MenuBar::new();
    show(app, &bar);
    app.manage(bar);
}

/// Shows changed key bindings; items whose label and key stay are left in place.
pub fn refresh(app: &AppHandle) {
    show(app, app.state::<MenuBar>().inner());
}

/// Rests the menu's keys while Settings records a shortcut, so a key the menu holds reaches the recorder.
#[tauri::command]
pub fn pause_menu_keys(app: AppHandle, recording: bool) {
    if app.state::<MenuBar>().pause_keys(recording) {
        refresh(&app);
    }
}

/// The keys of the native items in `menus()`: macOS takes them before the page sees them.
const NATIVE_KEYS: &[(&str, &str)] = &[
    ("Mod+Q", "Quit DataBee"),
    ("Mod+H", "Hide DataBee"),
    ("Mod+Alt+H", "Hide Others"),
    ("Mod+Z", "Undo"),
    ("Mod+Shift+Z", "Redo"),
    ("Mod+X", "Cut"),
    ("Mod+C", "Copy"),
    ("Mod+V", "Paste"),
    ("Mod+A", "Select All"),
    ("Mod+M", "Minimize"),
    ("Mod+Ctrl+F", "Enter Full Screen"),
];

/// Why `command` can't have `binding`, for Settings → Shortcuts: a native menu item holds the key, or the
/// command's menu item can't carry it. A key a menu item can't show (no ⌘ or ⌃) is fine: the page runs it.
pub fn shortcut_refusal(command: &str, binding: &str) -> Option<String> {
    let Some(stored) = normalize(binding) else {
        return Some(KeyRefusal::Unreadable.to_string());
    };
    if DEFAULTS.of(command).and_then(normalize).as_deref() == Some(stored.as_str()) {
        return None;
    }
    if let Some((_, owner)) = NATIVE_KEYS.iter().find(|(key, _)| *key == stored) {
        return Some(format!(
            "{} belongs to {owner} in the menu.",
            binding_label(&stored)
        ));
    }
    match plan(&KeyOverrides::new(), false).check_key(command, &stored) {
        Ok(_) | Err(KeyRefusal::NotOnMenu(_)) => None,
        Err(refusal) => Some(refusal.to_string()),
    }
}

#[tauri::command]
pub fn check_shortcut(command: String, binding: String) -> Option<String> {
    shortcut_refusal(&command, &binding)
}

#[cfg(test)]
mod tests {
    use super::*;
    use burrow_tauri::menu::PlannedItem;

    fn planned(overrides: &[(&str, Option<&str>)], keys_paused: bool) -> Plan {
        let overrides = overrides
            .iter()
            .map(|(id, binding)| (id.to_string(), binding.map(String::from)))
            .collect();
        plan(&overrides, keys_paused)
    }

    fn shown(plan: &Plan, id: &str) -> (String, Option<String>) {
        let item: &PlannedItem = plan.item(id).unwrap();
        (item.text(), item.accelerator.clone())
    }

    fn pair(text: &str, accelerator: Option<&str>) -> (String, Option<String>) {
        (text.to_string(), accelerator.map(String::from))
    }

    #[test]
    fn chord_binding_becomes_an_accelerator_with_the_plain_label() {
        let plan = planned(&[], false);
        assert_eq!(
            shown(&plan, "tabs.close"),
            pair("Close", Some("CmdOrCtrl+W"))
        );
        assert_eq!(
            shown(&plan, "view.sidebar"),
            pair("Toggle Sidebar", Some("CmdOrCtrl+Ctrl+S"))
        );
    }

    #[test]
    fn plain_key_binding_is_appended_to_the_label_without_accelerator() {
        let plan = planned(&[], false);
        assert_eq!(shown(&plan, "value.copyRaw"), pair("Copy Value (Y)", None));
        assert_eq!(
            shown(&plan, "value.copyCondition"),
            pair("Copy Value as SQL Condition (⇧Y)", None)
        );
        assert_eq!(
            shown(&plan, "help.shortcuts"),
            pair("Keyboard Shortcuts (⇧?)", None)
        );
    }

    #[test]
    fn command_without_binding_keeps_its_label() {
        assert_eq!(
            shown(&planned(&[], false), "readout.open"),
            pair("Readout", None)
        );
    }

    #[test]
    fn delete_saved_query_is_a_menu_item_without_an_accelerator() {
        assert_eq!(
            shown(&planned(&[], false), "query.delete"),
            pair("Delete Saved Query…", None)
        );
    }

    #[test]
    fn owner_override_replaces_the_default_and_null_removes_it() {
        let plan = planned(
            &[("tabs.new", Some("Mod+Shift+T")), ("view.refresh", None)],
            false,
        );
        assert_eq!(
            plan.item("tabs.new").unwrap().accelerator.as_deref(),
            Some("CmdOrCtrl+Shift+T")
        );
        assert_eq!(plan.item("view.refresh").unwrap().accelerator, None);
    }

    #[test]
    fn a_fallback_item_shows_its_owners_binding_including_the_override() {
        let apply = planned(&[], false)
            .item("changes.apply")
            .unwrap()
            .accelerator
            .clone();
        assert!(apply.is_some());
        assert_eq!(
            planned(&[], false).item("query.save").unwrap().accelerator,
            apply
        );

        let moved = planned(&[("changes.apply", Some("Mod+Alt+S"))], false);
        assert_eq!(
            moved.item("query.save").unwrap().accelerator.as_deref(),
            Some("CmdOrCtrl+Alt+S")
        );
        let cleared = planned(&[("changes.apply", None)], false);
        assert_eq!(cleared.item("query.save").unwrap().accelerator, None);
    }

    #[test]
    fn paused_keys_leave_every_item_without_an_accelerator() {
        let plan = planned(&[], true);
        assert!(plan.items().all(|(_, item)| item.accelerator.is_none()));
        assert_eq!(plan.menus.len(), menus().len());
    }

    #[test]
    fn every_menu_item_names_a_catalog_command_with_a_label() {
        for spec in menus() {
            for entry in &spec.entries {
                if let Entry::Item(item) = entry {
                    assert!(
                        matches!(
                            bus::find(&item.command).map(|c| c.menu),
                            Some(bus::MenuSlot::Item(_))
                        ),
                        "{}",
                        item.command
                    );
                }
            }
        }
    }

    #[test]
    fn a_key_a_native_item_holds_is_refused_with_its_label_and_owner() {
        assert_eq!(
            shortcut_refusal("tabs.new", "Mod+Q").as_deref(),
            Some("⌘Q belongs to Quit DataBee in the menu.")
        );
        for (binding, owner) in [
            ("Mod+Alt+H", "Hide Others"),
            ("Mod+Ctrl+F", "Enter Full Screen"),
        ] {
            let label = binding_label(&normalize(binding).unwrap());
            assert_eq!(
                shortcut_refusal("tabs.new", binding),
                Some(format!("{label} belongs to {owner} in the menu.")),
                "{binding}"
            );
        }
    }

    #[test]
    fn a_native_key_is_refused_in_any_spelling() {
        for binding in ["CmdOrCtrl+C", "Mod+C", "cmd+c"] {
            assert_eq!(
                shortcut_refusal("tabs.new", binding).as_deref(),
                Some("⌘C belongs to Copy in the menu."),
                "{binding}"
            );
        }
    }

    #[test]
    fn a_free_key_with_command_for_a_menu_command_is_allowed() {
        assert_eq!(shortcut_refusal("tabs.new", "Mod+Shift+J"), None);
    }

    #[test]
    fn a_menu_command_may_take_a_key_without_command_or_control() {
        assert_eq!(shortcut_refusal("value.copyRaw", "Shift+J"), None);
    }

    #[test]
    fn a_command_outside_the_menu_may_take_a_free_key() {
        for command in ["row.copyTsv", "no.such.command"] {
            assert_eq!(shortcut_refusal(command, "Mod+Shift+J"), None, "{command}");
        }
    }

    #[test]
    fn an_unreadable_binding_is_not_a_key() {
        for binding in ["Mod+", ""] {
            assert_eq!(
                shortcut_refusal("tabs.new", binding).as_deref(),
                Some("This is not a key."),
                "{binding:?}"
            );
        }
    }

    #[test]
    fn a_commands_own_default_is_never_refused() {
        assert_eq!(shortcut_refusal("tabs.close", "Mod+W"), None);
        assert_eq!(shortcut_refusal("tabs.close", "CmdOrCtrl+W"), None);
    }
}
