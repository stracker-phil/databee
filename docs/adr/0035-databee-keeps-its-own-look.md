# 0035. DataBee keeps its own look

## Status

Rejected (2026-11-03), owner's decision. Taskboard moved to a native look (its ADRs 0010, 0028, 0034);
DataBee does not adopt it.
2026-12-09: the menus part moved to [0045](0045-pop-up-buttons-and-one-menu-panel.md), which took the family's
menu panel on 2026-11-12; this record keeps the fonts and color schemes.

## Context

Taskboard uses the system font, two native palettes and one in-page menu component. DataBee bundles Geist
and JetBrains Mono, offers editor color schemes with accents
([ADR 0024](0024-color-schemes.md)) and renders every database value in mono.

## Decision

Keep the bundled fonts, the color schemes and the accents. Adopt only the native parts that don't change the
look: macOS overlay scrollbars ([ADR 0032](0032-native-overlay-scrollbars.md)) and Settings as a window of
its own ([ADR 0052](0052-settings-is-a-searchable-window-one-key-per-command.md)).

Rejected:
- The system font for chrome and data: DataBee is a data tool; mono for every value is a principle
  (`docs/ux.md` → Principles), and the bundled fonts keep widths the same on every Mac.
- Two native palettes instead of the schemes: developers read code in these schemes all day; matching their
  editor is the point of the setting.

## Consequences

- Visual decisions keep following `docs/ux.md`, not Taskboard's.
- Scheme files stay the only place for color literals.
