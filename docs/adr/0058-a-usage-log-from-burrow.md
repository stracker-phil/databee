# 0058. A usage log from Burrow

## Status

Accepted (2026-12-15; commands named by catalog id 2026-12-17). Inherited from the family catalog
(app-blueprint: usage-log).

## Context

The owner reads the usage logs of all family apps side by side to find patterns: what is done when, what goes
unused, where two apps could hand over to each other. Burrow 0.12.0 ships the writer (`burrow_core::usage`,
`burrow_tauri::usage`) and the page's recorder (`@burrow/ui` → Usage log).

## Decision

DataBee writes Burrow's usage log to `<log folder>/usage/usage-YYYY-MM.jsonl` (the debug build into its own
log folder) and adds no recorder of its own:

- Rust (`usage.rs`): `manage` at setup with `Settings::record_usage`, `launch` (`how`: dock, login, cli) and
  `quit`; `window` events where the main window and Settings show and hide; `command` events for a menu click
  (`bus::run_from_menu`, via menu), a command from another process (`bus::run`, via cli; MCP reaches the app
  through the same socket and is recorded as cli), other IPC messages (`cli.<kind>`) and links (`link.open`).
- The page: `setUsageRecorder(api.usageRecord)` in `installModules`; every registered page command records
  itself (via key, or palette inside `runVia("palette")`; menu and remote runs inside `runVia(null)`, since
  Rust recorded them); views (`connect`, `workspace`, `tab/<kind>`, `settings/<page>`); overlays; the kind of
  every error `fail()` shows.
- Settings → Status has a Usage group: "Record usage" (on by default) and "Show Usage Log"
  (`help.showUsageLog`, also in the Help menu). There is still no Privacy & Data page (ADR 0055).

Lines carry ids and kinds only: no SQL, values, table, database or connection names (Burrow cuts every text
field to id characters and a command's argument). A command is recorded under its catalog id
(`usage::command_name`, passed to Burrow's `name_commands_by`); besides those only `link.open` and
`cli.<kind>`, which DataBee names itself. Any other id is not recorded.

- Rejected: a Privacy & Data page for two rows (ADR 0055; the log sits beside the log level it resembles); a
  DataBee recorder (Burrow's cleans every field, so no call site can leak content); recording the table or
  tab a view shows (content).

## Consequences

- `docs/adapting.md` names the usage log for removal: delete `usage.rs`, its calls and the Usage group.
