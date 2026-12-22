# 0053. DataBee imports `@burrow/ui` directly

## Status

Accepted (2026-12-09). Follows Burrow's adoption guide (`docs/adopting.md` → Wrap once, use everywhere) as it
applies to an English-only app; taken with Burrow 0.8.0.

## Context

Burrow's guide has an app put each shared piece behind one wrapper in the app, so that a prop change in an
upgrade touches one file. Most wrappers in the sibling apps exist to pass their translated texts. DataBee is
English only, and Burrow's components default to English, so a wrapper per piece would forward props and add
nothing. Some pieces do need DataBee's additions: its log, its store, its error type, or the `data-stage`
anchors through which Stage drives the page ([ADR 0010](0010-inline-tauri-plugins.md),
[stage.md](../stage.md)).

## Decision

Components, hooks and helpers import from `@burrow/ui` directly (`SegmentedControl`, `Splitter`, `KeyCaps`,
`InlineText`, `useBinding`, `useBindingLabel`, `bindingOf`, `chordLabel`, the Settings blocks and fields, the hosts in
`App.tsx` and `windows/settings/SettingsApp.tsx`). A wrapper exists only where DataBee adds something, and then
every caller uses it:

| Wrapper | Over Burrow's | Adds |
|---|---|---|
| `components/Modal.tsx` | `Modal` | Stage's `dialog` / `<window>:sheet` anchor and `data-stage-window` |
| `lib/questions.ts` (`askConfirm`, `askPrompt`) | `confirm`, `prompt` | Stage's `dialog` anchor on the sheet and `dialog:cancel` / `dialog:confirm` on its buttons |
| `components/WindowRoot.tsx` | `WindowRoot` | the crash written to DataBee's log, Open log folder, the SQL editor's native menu |
| `components/ContextMenu.tsx` (`showContextMenu`) | `openMenu` | DataBee's menu entries, a command's key only while its scope is active |
| `state/requests.ts` (`fail`) | `createErrorReporting` | returns DataBee's `AppError`; a lost connection is an info toast |
| `lib/useApiResult.ts` | `useApiResult` | `toAppError` as `toError` |
| `components/useStoredPaneSize.ts` | `usePaneSize` | the size stored per connection in the UI state |
| `components/settings/SettingsWindow.tsx` | `SettingsWindow` | the registered pages, Rust's `open_settings`, waits for loaded settings |
| `components/settings/ShortcutsPage.tsx` | `ShortcutsPage` | the catalog's commands, the store's keybindings, Rust's refusal ([0052](0052-settings-is-a-searchable-window-one-key-per-command.md)) |
| `components/settings/SystemPages.tsx` | `DiagnosticsGroups`, `AboutPage`, `DataFolderRow`, `LogFolderRow` | Rust's status, the group anchors, the connections group's empty text and Refresh |
| `lib/theme.ts` | `applyAppearance`, `applyTextSize`, `resolveScheme` | the free UI and data sizes, the open database's accent |

DataBee keeps its own component where Burrow's cannot do the job yet, each with its gap in the adoption review:
`CommandPalette` (it fades out on close, which Burrow's `Palette` does not; it would take its preview card
as `overlay`; it also has the ⌥ peek, ⌘↩, row hits and prefixes of several characters).

It keeps these because its job differs, not because of a gap:

| Own | Because |
|---|---|
| the rows of `Sidebar.tsx` | a tree of databases and tables with its ARIA roles and one roving tab stop |
| `InsetField` (`Field.tsx`) | the filter fields show their key cap, and the WHERE filter holds the smart/SQL button |
| the toolbar's search button | it opens the palette and takes no text |
| `useWidth` | a pane counts as wide until it is measured, so columns never fold on the first frame |
| the form sheets of the Project page | their preview, rule text and anchors sit between the fields and the buttons |
| `applyMetrics` (`lib/theme.ts`) | the free UI and data sizes and the row padding |

- Rejected: a wrapper for every piece, as the guide's bilingual example has (it would only forward props; an
  upgrade that renames a prop touches the callers either way, and tsc lists them); wrapping nothing and
  repeating the Stage anchors, the log call or `toAppError` at each caller (a missed anchor breaks Stage
  silently); re-exporting all of `@burrow/ui` from one DataBee barrel file (hides which pieces are Burrow's).

## Consequences

- An upgrade that changes a prop of a directly imported piece touches its callers; tsc finds them.
- A new caller of a wrapped piece uses the wrapper; importing `Modal`, `confirm`, `prompt` or
  `WindowRoot` from `@burrow/ui` outside the wrapper loses an anchor or a log line.
- When Burrow closes a gap, the own component is swapped and its row here goes.
- Adding a second language would bring a wrapper per piece with visible text.
