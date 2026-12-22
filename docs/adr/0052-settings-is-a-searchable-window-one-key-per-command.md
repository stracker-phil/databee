# 0052. Settings is a window of its own that finds every row; one key per command

## Status

Accepted (2026-11-12), implemented. Inherited from the family catalog (settings-window, keyboard-first,
palette-runs-the-menus). Shortcut editing, the Help menu and the Settings commands extend
[0036](0036-commands-live-in-a-rust-catalog.md).
2026-12-09: the Shortcuts page is Burrow's: it filters, removes and refuses.
2026-12-22: folded in 0042 (the window, its search, one key per command), which this record had amended.

## Context

Settings was a modal sheet in the main window: it covered the work it configures, had no search, and pages
read the main window's store directly. A search over page labels and section titles found a setting only
through the heading above it. Shortcuts warned about a key two commands shared but kept both, showed Reset even
when a key equaled its default, had no Remove, and accepted a key that a native menu item holds (⌘Q, ⌘C, …),
which then never reached the page.

## Decision

- **A window of its own**: a second webview window (`window/settings.rs`, label `settings`), built hidden on
  first use. `open_settings(page)` shows it and brings it to the front; with a page or row anchor it emits
  `open_settings` to switch. Closing hides it, so it reopens on its last page. One open path: the store's
  `openSettings` (⌘, menu item, toolbar button, Stage) calls Rust.
- **Each window has its own store.** Rust emits `settings_changed` to every window after every settings or
  keybindings update; each reloads, so appearance and keys apply everywhere at once.
- **Stage** opens and closes the window and reports it as open, but reaches no anchor inside it (owner's
  choice, 2026-11-03).
- **Every row is searchable.** Each page lists its rows and titled groups by anchor (`rows`);
  `searchIndex.test.tsx` fails when the list and the page differ. Typing replaces the page list with the ranked
  pages and rows; picking a row opens its page scrolled to it and washes it in the accent once, again on every
  pick. Command rows also carry their group's title as a keyword, as Burrow's groups have no anchor.
- **One ranking** (Burrow's `ranked`) for the Settings search and the palette's commands: the label starting
  with the text, a word of it, every word, the letters in order.
- **One key per command.** Settings → Shortcuts is Burrow's `ShortcutsPage`: a filter narrows rows by title and
  group title without reordering; each row has a recorder with Reset (only off the default) and Remove (only
  with a key), each keeping its slot. A key another command holds moves only after Reassign, in one save.
- **A key a native menu item holds is refused** with the reason on the row ("⌘Q belongs to Quit DataBee in the
  menu."). Rust decides (`menu::shortcut_refusal`, `check_shortcut`), as it builds the menu. A key without ⌘
  or ⌃ is accepted: the page runs it and the menu writes it after the label.
- While a key is recorded, the menu's keys rest (`pause_menu_keys`), so ⌘S or ⌘Q reaches the recorder.
- **Commands** open each Settings page (`settings.<page>`), and Help has Open Log Folder and Show Data Folder.

- Rejected: Settings as a sheet, with or without search (it covers the main window and can't stay open beside
  it); one store shared across windows through Rust (reloading on an event is enough for settings that change
  rarely); full Stage support for the second window (Stage's page protocol assumes one page); searching only
  page labels and section titles (one hit per page hides the rest); reading rows from the rendered pages at
  runtime (a page not shown can't be searched); a warning for shared keys (two commands keep fighting over one
  key); a separate ranking per list; a Shortcuts page without a filter, relying on the Settings search (it
  leaves the page and lists hits one per row); DataBee's own Shortcuts page (a second copy of the family flow);
  checking native keys in TypeScript (a second list of the menu Rust builds); refusing every key without ⌘ or
  ⌃ (DataBee's single-letter keys are page keys by design).

## Consequences

- Settings can stay open next to the main window; changes show in both at once.
- Stage presentations can open Settings on a page but can't spotlight its controls.
- Main window code must not assume Settings lives in its DOM.
- A new setting is a row with an anchor plus an entry in its page's `rows`, or a test fails.
- A native menu key can't be recorded for a command.
- The menu bar loses its keys for the length of a recording.
