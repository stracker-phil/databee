# 0057. The sidebar is tinted yellow

## Status

Accepted (2026-12-15; tint at the surface's lightness 2026-12-17). Inherited from the family catalog (app-blueprint: app-identity).

## Context

The family's apps share one layout and one dark sidebar, so at first glance they looked alike. Each app now has
a signature hue close to its Dock icon; DataBee's is yellow (catalog `apps.md` → Signature hues).

## Decision

Every scheme in `src/styles/schemes/` defines `--app-hue` (the macOS system yellow of its mode: `#ffcc00`
light, `#ffd60a` dark) and tints `--sidebar-bg` and `--settings-nav-bg` toward it at the lightness of the
scheme's `--window-bg`: `oklch(from var(--app-hue) <L> calc(c * 0.06) h)` on a light scheme, `calc(c * 0.12)` on
a dark one, with `<L>` the OKLCH lightness of `--window-bg` (`contrast.test.ts` checks that it matches). The sidebar and the Settings page list
take those; nothing else takes the hue. The accent stays the owner's choice and data hues stay data.

- Rejected: a colored strip or band (web chrome, not Mac); an accent per app (the accent is the owner's and,
  in DataBee, a database's choice, ADR 0054); a logo in the sidebar; the scheme's own yellow (it differs per
  scheme, so the app would not read as one hue); `color-mix(in oklch, var(--window-bg), var(--app-hue) …)`, the
  first form, which pulls the surface toward the hue's lightness and lifted the dark sidebars (catalog change
  of 2026-12-15, reference Daybook).

## Consequences

- The contrast checks cover the tinted surfaces (`src/styles/contrast.test.ts`, which computes the tint as
  CSS does: `hueTint`, `tintOklch` in `src/styles/contrast.ts`); every scheme keeps its own text colors.
- `docs/ux.md` → Surfaces names the tokens.
