# 0013. Per-session module data lives in `Session.ext`

## Status

Accepted (2026-10-16).
2026-10-20: the WordPress lens, the first user, is gone; the users are listed under Decision.

## Context

Modules need data tied to one connection, such as a schema cache or the effective rules. Keeping it in global `AppState` maps keyed by session id couples the core to every module, needs
manual cleanup on disconnect, and leaks memory whenever that cleanup is missed.

## Decision

`Session` carries a type-keyed extension map; a module stores a value of its own type there and reads it back
by type. Today's users: `SchemaCache` (`src-tauri/src/schema.rs`), `Previews` and `Watches`
(`src-tauri/src/document/commands.rs`) and `RulesCache` (`src-tauri/src/rules/effective.rs`). One field per module on `Session` was rejected: every module would edit the core, and a module could
not be removed by deleting its folder. Global maps keyed by session id were rejected for their lifetime bugs
and because the core would know module types.

## Consequences

- Per-session data is freed with the session, and the core never names a module type.
- Access goes through `Any` downcasts, so the compiler cannot show which modules attach what.
- Each extension type must be `Send + Sync` and handle its own interior locking.
