# 0057. The sidebar is tinted yellow

## Status

Accepted (2026-12-15). Inherited from the family catalog (app-blueprint: app-identity).

## Context

The family's apps share one layout and one dark sidebar, so at first glance they looked alike. Each app now has
a signature hue close to its Dock icon; DataBee's is yellow (catalog `apps.md` → Signature hues).

## Decision

Every scheme in `src/styles/schemes/` defines `--app-hue` (the macOS system yellow of its mode: `#ffcc00`
light, `#ffd60a` dark) and mixes `--sidebar-bg` and `--settings-nav-bg` from `--window-bg` and the hue
(`color-mix(in oklch, …)`, 6% on a light scheme, 12% on a dark one). The sidebar and the Settings page list
take those; nothing else takes the hue. The accent stays the owner's choice and data hues stay data.

- Rejected: a colored strip or band (web chrome, not Mac); an accent per app (the accent is the owner's and,
  in DataBee, a database's choice, ADR 0054); a logo in the sidebar; the scheme's own yellow (it differs per
  scheme, so the app would not read as one hue).

## Consequences

- The contrast checks cover the tinted surfaces (`src/styles/contrast.test.ts`); to pass them, Solarized
  Light's `--text` went one step darker (`#546a71`) and Nord's `--text-muted-mix` from 54% to 58%.
- `docs/ux.md` → Surfaces names the tokens.
