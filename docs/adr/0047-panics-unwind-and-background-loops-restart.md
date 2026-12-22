# 0047. Panics unwind, and background loops restart after a panic

## Status

Accepted (2026-11-12), implemented. Inherited from the family catalog (panics-unwind; reference: Taskboard
`src-tauri/src/lock.rs`, TimeTracker's supervised tasks).
2026-12-09: folded in 0017 (keep `panic = "unwind"`, accepted 2026-10-16); the title now names both parts.

## Context

The release profile used `panic = "abort"`, the Tauri template default for smaller binaries. DataBee holds
open editor connections, possibly with a user transaction in progress and a query running. With `abort`, a
panic in any command handler or spawned task killed the whole process and took that state with it. Tauri and
tokio already isolate unwinding panics per command and per task, and binary size matters little for a local
desktop tool. A panic in a long-running loop (the health events, the health tick, the history writer) still
ended that loop for the rest of the session, silently.

## Decision

- `[profile.release]` states `panic = "unwind"` explicitly. Panics are bugs, but survivable ones: the failing
  command or task ends, everything else keeps running. Runtime-reachable `unwrap`/`expect` calls with a
  plausible failure are replaced by an `AppError` or a fallback; provably infallible ones (constant data,
  checked invariants) stay. Locks survive poisoning through `burrow_core::lock`.
- `burrow_tauri::task::supervise` runs the long-running loops and starts one again a second after it panicked; a loop
  that returns is done. Socket and Stage connections need nothing extra: each runs in a task of its own.
- Rejected: `abort` (one bug would cost the user every open session); `catch_unwind` around each command (the
  runtime already does it) or inside each loop (every loop repeats it); restarting the app.

## Consequences

- A failing command returns an error to the page, and the app keeps its sessions and transactions.
- A bug in a background loop costs a moment of that loop and an error line in the log.
- The binary is slightly larger (unwind tables and landing pads).
- A panic while a `std::sync::Mutex` or `RwLock` guard is held poisons the lock, so every lock user goes
  through `burrow_core::lock` (or a lock without poisoning) instead of calling `unwrap()`.
- State a panicking call left half-updated stays visible to later calls; guarded sections are kept to single
  updates so this cannot leave data inconsistent.
