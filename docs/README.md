# DataBee technical documentation

These docs are for developers and coding agents working on the code. For what the app does and how to
use it, see the [project README](../README.md).

| Page | Covers |
|---|---|
| [architecture.md](architecture.md) | Design rules, Burrow, process model, timers, data, repository map, webview hardening, one request end to end |
| [backend.md](backend.md) | Rust core: startup, `AppState`, Tauri commands, events, CLI and single-instance IPC, connection health, addresses, persistence, watches and snapshots, secrets, errors, windows and quitting, native menu, command catalog and bus, content security policy |
| [database.md](database.md) | MySQL driver: connection model and health, query execution, cell decoding, browsing, live check of table tabs, value counts, edits, adding an engine, statement counts |
| [presets.md](presets.md) | Presets and rules: the TOML format (including `[[icon]]`), placeholders, where user presets live, loading and errors, recipes, projects and the Project page, the Structure view, the readout and watched values, coverage, the built-in WordPress, WooCommerce and Action Scheduler presets |
| [decode.md](decode.md) | Decoding and editing stored values: PHP serialize, JSON, value trees |
| [ux.md](ux.md) | Design language: stable controls, motion, surfaces, color schemes and tokens, type, rows, inputs, overlays, Settings, value grammar, layout, readout, live mode, keys, palette |
| [frontend.md](frontend.md) | React app: boot, store, API boundary, commands (handlers for the Rust catalog), components (Settings pages, table icons, readout, connection health), styling, tests |
| [stage.md](stage.md) | Optional local HTTP API for the Stage presenter app |
| [testing.md](testing.md) | Unit and integration tests, Docker fixtures, scripts that drive the app in the background |
| [adapting.md](adapting.md) | Renaming, porting to Linux or Windows, removing layers, conventions to keep |
| [adr/](adr/README.md) | Architecture decision records: why the design is the way it is, one record per decision, updated when it changes |
| [roadmap.md](roadmap.md) | Ideas not built yet, version 2 first |

Suggested reading order: architecture, then the layer you are changing, then adapting. Pages for new layers
are added with their code.

## Sibling apps and Burrow

DataBee is one app of the owner's family and shares their stack, process and look. When this repo has no
answer yet, look in the family catalog (the `burrow` plugin's `app-blueprint` skill, `../burrow`): its
`references/apps.md` lists the sibling apps and what each is the reference for. Shared code comes from Burrow
by tag ([architecture → Burrow](architecture.md#burrow)). Read them; never write to them.

The rules in [`.claude/rules/`](../.claude/rules/) are binding for changes:
- [`testing.md`](../.claude/rules/testing.md)
- [`commits.md`](../.claude/rules/commits.md)
- [`presets.md`](../.claude/rules/presets.md)
- [`demo-data.md`](../.claude/rules/demo-data.md)
- [`stable-controls.md`](../.claude/rules/stable-controls.md)
- [`robustness.md`](../.claude/rules/robustness.md)
- [`plan.md`](../.claude/rules/plan.md)
- [`agents.md`](../.claude/rules/agents.md)
- [`rust-test-conventions.md`](../.claude/rules/rust-test-conventions.md)
- [`ts-test-conventions.md`](../.claude/rules/ts-test-conventions.md)
