# 0056. The page formats database times itself

## Status

Accepted (2026-12-09). Deviates from the family catalog (rust-formats-time-and-dates: dates and durations are
formatted by the platform, never by the app's own code).

## Context

The catalog decision is written for an app's own timestamps, stored as UTC milliseconds. DataBee's times are
values from the user's databases, in whatever form a column holds them: unix seconds, `DATETIME` text without
a zone, `*_gmt` columns. The value grammar shows the raw value first and derived text beside it, with its
source ([presets.md](../../.claude/rules/presets.md): nothing derived without a source); a database value
never takes the region's format. Burrow's `timeAgo` has no future times and switches to a short date (gap U7).

## Decision

The page formats these derived texts itself, in fixed forms that read the same on every Mac:

- `lib/format.ts`: the relative time beside a timestamp, past and future ("2 h ago", "in 3 d"), and the UTC
  date of the ⌥ peek (`2026-10-20 14:03:09 UTC`);
- `lib/provenance.ts`: the `UTC … · local …` provenance of a timestamp;
- `lib/diff.ts`: a snapshot's label time.

Times of DataBee's own events (the connection lost tooltip in `ConnectionHealth.tsx`) use the platform's
`toLocaleTimeString`.

- Rejected: Rust with the macOS region (`NSDateFormatter`) for database values (the region's format would hide
  the stored form a developer is debugging, and every hover would cross IPC); Burrow's `timeAgo` (no future
  times, a date instead of "3 mo ago"); a date library (the catalog rules it out, and the forms are few).

## Consequences

- The formatting lives in three small pure helpers with unit tests.
- When Burrow's `timeAgo` gains future times and a mode without dates, `lib/format.ts` can swap to it.
