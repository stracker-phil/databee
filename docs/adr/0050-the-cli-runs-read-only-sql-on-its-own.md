# 0050. The CLI runs read-only SQL in its own process

## Status

Accepted (2026-12-04), implemented. Updated 0025.

## Context

A developer in the terminal wants to inspect a local database the way an agent does through MCP: run a
SELECT and read the rows on stdout, pipe them into `jq` or `cut`, without switching to the window. The CLI
could only start the app, open addresses and run commands.

## Decision

`databee query [SQL] [-c slug] [-d database] [-l limit] [-f table|tsv|json]` runs in the calling process
through `reader::Reader`, the data core `databee mcp` uses (moved from `mcp/data.rs` to `reader.rs`):
saved connections, Keychain passwords, `db::classify::is_read_only` before any connection, the settings'
query timeout and the row cap of MCP (default 200, at most 1000). Values print in full (`CellLimit::NONE`).
Without `--connection` it asks the running app for the active tab (`IpcMessage::Current`) and uses its
connection and database. `databee connections` lists the slugs. Output and exit codes are in
`terminal/`: a table in a terminal, tab-separated values in a pipe, JSON on request; 0 ok, 1 query error,
2 usage error.

- Rejected: running the query in the app over the socket (needs the app, and the 64 KiB line and 5 s
  timeout of the socket do not fit result sets); writes from the CLI (they would bypass the review step of
  [0007](0007-plan-review-apply-undo.md), as in [0049](0049-outside-callers-never-write-on-their-own.md));
  a TTY-only format (pipes need stable, escaped lines).

## Consequences

- MCP and the CLI share one read path; a change to `Reader::query` applies to both.
- Only connections opened in DataBee once can be queried, as with MCP.
- Results larger than the cap are cut, with a note on stderr.
