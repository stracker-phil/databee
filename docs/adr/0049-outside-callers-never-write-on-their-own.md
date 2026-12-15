# 0049. Outside callers never write on their own

## Status

Accepted (2026-11-27), implemented. Updated 0025.
Changed 2026-12-15: a saved query opened from outside no longer runs, read-only or not; it opens in its tab
(family catalog: links never run stored SQL).

## Context

ADR 0025 made the MCP server read-only, but two of its tools reached the running app: `command` ran any
catalog command, so an agent could apply the pending changes, undo a batch or run the editor's SQL, and `open`
on a saved-query address ran that query at once, as a `databee://` link from a web page does. The read-only
check of `query` also trusted the lexer where the server reads a script differently (`/*!…*/` comments,
`--` before a control character, `sql_mode`), which could hide a second statement.

## Decision

- The catalog marks the commands that run SQL or change rows (`CommandDef.writes` in `bus/catalog.rs`); MCP's
  `command` refuses them. The CLI and Stage keep them: the user runs those.
- A saved query opened from outside (`openFromOutside`: links, `databee open`, MCP `open`) opens in its tab
  with its SQL and does not run (`openSavedQuery` with `fromOutside`); the user runs it.
- `is_read_only` refuses every script the server could split differently than the lexer, and pinned queries
  on the readout must pass it too (`readout/parts/pinned.rs`).
- Rejected: running a read-only query opened from outside unasked, and asking first for the rest (used until
  2026-12-15; the family catalog says links never run stored SQL, and the lexer check was one more gate to
  trust); a list of allowed command ids in `mcp/` (it would drift from the catalog); a lexer that
  follows the server version and `sql_mode` (far more code than refusing the few ambiguous spellings).

## Consequences

- A read query with a `/*!…*/` comment, or with a backslash in double quotes, is refused by MCP `query`,
  snapshots and pinned lines; it still runs in the editor.
- A new command that writes must be marked `.writes()` in the catalog.
