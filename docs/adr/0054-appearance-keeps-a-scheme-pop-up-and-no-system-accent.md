# 0054. Appearance keeps a scheme pop-up and no System accent

## Status

Accepted (2026-12-09). Deviates from the family design language (catalog `ux.md` → Settings: "accent swatches
with System first; scheme tiles where an app has more schemes"; appearance). Builds on
[0024](0024-color-schemes.md) and [0035](0035-databee-keeps-its-own-look.md).

## Context

Burrow's Appearance page offers a `SchemePicker` of tiles and an `AccentRow` whose first swatch follows the
macOS accent color. DataBee has eight editor schemes (four light, four dark), one chosen for each mode, and its
accent hues are tokens of each scheme (`--accent-hue-*`), tuned to that scheme's colors; a database may also
carry its own accent so that the open site can be told apart at a glance.

## Decision

- Settings → Appearance picks the light and the dark scheme with a pop-up each (`SchemeSelect` in
  `settings/pages.tsx`): the schemes grouped Light and Dark, its own kind first, each with a small preview.
- The accent is Burrow's `AccentRow` with `withSystem={false}`: nine swatches from the scheme's own hues.
- Rejected: Burrow's scheme tiles (eight tiles twice take a page of their own; a grouped pop-up, Burrow's `PopUpButton`, fits
  both on one row each); a System accent (the macOS accent is one color for every scheme, so it would not follow a
  scheme's tuned hues or keep text contrast, and it would compete with a database's own accent).

## Consequences

- `SchemeSelect` stays DataBee's until Burrow offers a grouped pop-up variant.
- The accent never follows System Settings; a per-database accent replaces the app's while that database is open.
