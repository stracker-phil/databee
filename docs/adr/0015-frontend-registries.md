# 0015. Frontend modules contribute through registries

## Status

Accepted (2026-10-16).
2026-10-17: no mode or slot registries; the WordPress lens left the core as a preset instead of becoming a
module ([0020](0020-everything-is-rows.md), [0022](0022-presets-and-projects.md)).
2026-11-03: command metadata moved to the Rust catalog; the page registers handlers
([0036](0036-commands-live-in-a-rust-catalog.md)).

## Context

Stage and the WordPress lens were wired into `App`, the store, Settings and the command list directly, so
removing or swapping one meant editing several core files, and a forgotten line only showed at runtime.

## Decision

The core exposes registries: store slices (`registerSlice`), Settings pages (`registerSettingsPage`) and
command scopes with their handlers (`registerScope`; titles, keys and menus come from the Rust catalog,
[0036](0036-commands-live-in-a-rust-catalog.md)). Each module registers from its own install function, and
`src/modules.ts` installs the core and then each module (today Stage) with one call. The core's components,
state, commands, registries and helpers never import a module, which a boundary test checks.

- Rejected: build-time feature flags (the code stays interleaved); a plugin loader (overkill for a single
  app); a mode registry (`registerMode`) and slot registries for the status bar, table row actions and
  palette sources (planned until 2026-10-17: the mode toggle went, and preset rules replace those
  contributions).

## Consequences

- Removing a module is deleting its folder and its line in `src/modules.ts`.
- Registries add indirection: a module's contributions are found through `modules.ts` and the registry
  files, not by reading `App`.
- Registration order matters where a registry orders by it; pages use `order` instead.
