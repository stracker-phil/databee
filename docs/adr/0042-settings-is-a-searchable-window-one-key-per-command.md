# 0042. Settings is a window of its own that finds every row; one key per command

## Status

Accepted (2026-11-12), implemented. Inherited from the family catalog (settings-window, keyboard-first,
palette-runs-the-menus; reference: Launcher ADRs 0032, 0045, 0046). Shortcut editing, the Help menu and the
Settings commands extend [0036](0036-commands-live-in-a-rust-catalog.md).
2026-12-09: folded in 0031 (Settings as a window of its own, adopted from Taskboard's ADR 0010 on 2026-11-03),
whose search over page labels and section titles this record replaced.

## Context

Settings was a modal sheet in the main window: it covered the work it configures, had no search, and pages
read the main window's store directly. The first window's search matched page labels and section titles, so
a setting was found only through the heading above it. Shortcuts warned about a key two commands shared but
kept both, showed Reset even when a key equaled its default and listed every command in one group. The
palette ranked commands by prefix and substring only.

## Decision

- **A window of its own**: a second webview window (`window/settings.rs`, label `settings`, 880×720, not
  maximizable), built hidden on first use. `open_settings(page)` shows it and brings it to the front; with a
  page or row anchor it emits `open_settings` to switch. Closing hides it, so it reopens on its last page.
  One open path: the store's `openSettings` (⌘, menu item, toolbar button, Stage) calls Rust.
- **Each window has its own store.** Rust emits `settings_changed` to every window after every settings or
  keybindings update; each reloads, so appearance and keys apply everywhere at once.
- **Stage** opens and closes the window and reports it as open, but reaches no anchor inside it (owner's
  choice, 2026-11-03).
- **Every row is searchable.** Each page lists its rows and titled groups by anchor (`rows`); every `Row` and
  `Group` renders its anchor; `searchIndex.test.tsx` fails when the list and the page differ. Typing replaces
  the page list with the ranked pages and rows; a row hit shows the page and the row's title; picking it opens
  the page scrolled to the row and washes it in the accent once, again on every pick.
- **One ranking** (`src/lib/rank.ts`) for the Settings search and the palette's commands: the label starting
  with the text, a word of it, every word, the letters in order. The palette reads which commands can run once
  per opening.
- **One key per command.** A taken key asks before it moves (Reassign, one save); Reset shows only while a
  key differs from its default; recording the default resets; rows are grouped by where the key works.
- **Family Settings layout**: 190px page list, the current page filled with the accent, inset groups (12px
  corners, 16px padding, 24px apart), no heading that repeats the page title. Pages Status and About; the
  Logging page folds into Status.
- **Commands** open each Settings page (`settings.<page>`), and Help has Open Log Folder and Show Data Folder.
- Rejected: Settings as a sheet, with or without search (it covers the main window and can't stay open beside
  it); one store shared across windows through Rust (every page would need its own commands; reloading on an
  event is enough for settings that change rarely); full Stage support for the second window now (Stage's
  page protocol assumes one page); searching only page labels and section titles (the 2026-11-03 search: one
  hit per page hides the rest); reading rows from the rendered pages at runtime (a page not shown can't be
  searched); a warning for shared keys (two commands keep fighting over one key); a separate ranking per list.

## Consequences

- Settings can stay open next to the main window; changes show in both at once.
- Stage presentations can open Settings on a page but can't spotlight its controls.
- Main window code must not assume Settings lives in its DOM.
- A new setting is a row with an anchor plus an entry in its page's `rows`, or a test fails.
- The Shortcuts page has no search field of its own; the Settings search finds each command.
