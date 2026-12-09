# 0052. The Shortcuts page filters, removes and refuses

## Status

Accepted (2026-12-09). Amends [0042](0042-settings-is-a-searchable-window-one-key-per-command.md) (its
Shortcuts consequence "no search field of its own"). Adopted from Burrow 0.8.0's `ShortcutsPage` (family
catalog: settings-window, keyboard-first; Taskboard and Launcher take the same page).

## Context

0042 removed the Shortcuts page's own filter, as the Settings search finds each command. Taking Burrow's
`ShortcutsPage` brings back what the family page has and DataBee's lacked: a filter over a long list of rows, a
Remove button, a reason when a key can't be used, and resting menu keys while one is recorded. A key that a
native menu item holds (⌘Q, ⌘C, …) was accepted and then never reached the page.

## Decision

- Settings → Shortcuts is Burrow's `ShortcutsPage`: a filter on top that narrows rows by title and group title
  without reordering; per row a recorder with Reset (only off the default) and Remove (only with a key), each
  keeping its slot; a key another command holds moves only after Reassign, in one save (0042 unchanged).
- A key a native menu item holds is refused with the reason on the row ("⌘Q belongs to Quit DataBee in the
  menu."); Rust decides (`menu::shortcut_refusal`, `check_shortcut`), as it builds the menu. A key without ⌘ or
  ⌃ is accepted: the page runs it and the menu writes it after the label.
- While a key is recorded, the menu's keys rest (`pause_menu_keys`), so ⌘S or ⌘Q reaches the recorder.
- The Settings search still finds each command; its rows also carry their group's title as a keyword, since
  Burrow's groups have no anchor of their own (gap U19).
- Rejected: keeping DataBee's own page (a second copy of the family flow, without filter, Remove or refusal);
  relying on the Settings search alone (it leaves the page and lists hits one per row, not the page filtered);
  checking native keys in TypeScript (the menu is built in Rust, which would then hold a second list); refusing
  every key without ⌘ or ⌃ (DataBee's single-letter keys are page keys by design).

## Consequences

- The page has a filter field again; 0042's "no search field of its own" no longer holds.
- A native menu key can't be recorded for a command; a new native item needs its key in `NATIVE_KEYS`.
- The menu bar loses its keys for the length of a recording.
