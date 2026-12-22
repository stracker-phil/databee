# 0059. App data is JSON files

## Status

Accepted (2026-12-22). Inherited from the family catalog (app-blueprint: storage, its option "JSON files
only"); records what DataBee has done since its first version.

## Context

The data a user works on lives in their database servers. DataBee's own data is small: settings, keybindings,
recent connections, projects, history, recent objects, snapshots and view state. The family's apps store
either JSON files or SQLite.

## Decision

- Each kind of data is one JSON file in the config folder (snapshots: an index and one file per snapshot),
  read once at startup and written atomically by its store in `src-tauri/src/store/`, over Burrow's
  `JsonStore`. History and snapshots are capped, so a file stays small enough to write whole.
- A file that can't be read is moved aside and reported in a notice.
- Rejected: SQLite (nothing needs a query, a join or a partial write; it would bring migrations and a second
  database engine beside the one DataBee is a client of).

## Consequences

- The files can be read, compared and backed up with any tool; projects are meant to be shared as files.
- Every write rewrites its file. Data that grows without a cap, or needs a search over many entries, reopens
  this decision.
