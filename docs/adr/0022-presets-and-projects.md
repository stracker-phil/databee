# 0022. Presets and projects instead of WordPress code

## Status

Accepted (2026-10-17), implemented.
2026-12-09: folded in 0008 (the WordPress layer's own rules, accepted 2026-10-16), whose rules now hold for
every preset and project rule.

## Context

The WordPress lens (`src-tauri/src/wp/`, `src/components/wp/`) encoded WordPress and WooCommerce knowledge
as Rust and React code next to two TOML files: entity views, peek facts, log matching, lists, dashboard
insights, the options screen and the writes. Each new view meant new code, nothing of it helped a
non-WordPress database, and the rules for showing stored data (real names, no naming heuristics) applied to
one layer only.

## Decision

WordPress is a preset. A generic rule engine (`src-tauri/src/rules/`) interprets:

- **Presets**: read-only TOML bundles of rules (meta tables, references, entities, kinds, value styles,
  patterns, pinned queries, anomalies, actions). Built-ins are compiled in (`src-tauri/presets/*.toml`);
  user presets in `<config dir>/presets/*.toml` replace a built-in of the same name. A preset applies when
  its marker tables exist under the project's prefix; there is no version or storage detection.
- **Projects**: per connection slug and database, stored as JSON (`projects.json`, edited in the UI): the
  table prefix, the enabled presets, and own rules of the same shapes that add to or override preset rules.
  A project exports as a preset file.

The presets are the acceptance test: what a WordPress or WooCommerce view needs and the rules cannot
express becomes a generic engine feature, never WordPress code. Every preset and project rule follows
[`.claude/rules/presets.md`](../../.claude/rules/presets.md): real names next to any label, only facts the
database proves, nothing hidden for looking internal (collapsed at most), every derived value names its
source key and can be opened as rows, secrets masked until clicked.

- Rejected: keeping WordPress as a code lens (it never generalizes); JSON for presets (hand-written rule files
  need comments); rules for the WordPress layer alone (`.claude/rules/wp-layer.md`, 2026-10-16 to
  2026-10-17: they stopped fitting once WordPress became a preset, so they moved to `presets.md` and gained
  inferred references, value styles and virtual references).

## Consequences

- Config size measures whether the engine works; it is not a risk to minimize.
- Some WordPress conveniences are dropped (version and HPOS detection, site time zone and currency options,
  humanized log titles, computed blocks, charts).
- Rule errors must name the file, the rule and the field, since users write presets by hand.
- A `Lens` trait stays as the seam between commands and rule sources, so a code lens remains possible if
  configuration hits a real wall.
