# Design language

The reference for how DataBee looks and behaves. Update this page with every change that builds or changes
an item. Decisions: [ADR 0020](adr/0020-everything-is-rows.md) (one workspace),
[ADR 0024](adr/0024-color-schemes.md) (schemes). Content rules for data:
[`.claude/rules/presets.md`](../.claude/rules/presets.md). Implementation (files, registries, CSS
structure): [frontend.md](frontend.md#styling).

## Principles

- Everything is rows. Every object has a Document and a Rows view of the same data; every value renders the
  same way everywhere, decided by its kind, and names where it is stored.
- Mono for every database value (column names and meta keys shown as data included), sans for chrome and
  labels.
- Hierarchy comes from opacity and space, not from size, color or boxes. No pills, badges or cards.
- The accent marks interactive things only: keys, links, focus, selection, the live flash. Nothing else is
  colored unless a value style says so.
- Icons appear in chrome buttons and fields. In data only two kinds: a table's configured icon (`[[icon]]`) before
  its name and before references to it, and the passive click indicator on hover.

## Variations from the family

This page follows the family design language (the `burrow` plugin's `app-blueprint` skill, `references/ux.md`)
except where DataBee's job differs. Each variation and where it is recorded:

| Variation | Family | Record |
|---|---|---|
| Editor color schemes with accents, bundled Geist and JetBrains Mono, mono for every value | native look: system font, two native palettes | [ADR 0035](adr/0035-databee-keeps-its-own-look.md), [0024](adr/0024-color-schemes.md) |
| Text size as two free pixel sizes (UI and data) | Small / Medium / Large | [ADR 0044](adr/0044-text-size-stays-two-pixel-sizes.md) |
| The scheme pop-up instead of tiles; no System accent swatch | scheme tiles, System first | [ADR 0054](adr/0054-appearance-keeps-a-scheme-pop-up-and-no-system-accent.md) |
| No Privacy & Data page | a generic Settings page | [ADR 0055](adr/0055-there-is-no-privacy-and-data-page.md) |
| The page formats a database value's relative time, UTC and local text itself | the platform formats dates | [ADR 0056](adr/0056-the-page-formats-database-times-itself.md) |
| `--motion-highlight` 1600ms and DataBee's Reduce motion values; the spinner slows instead of stopping | Burrow's motion tokens | [Motion](#motion) |

Where DataBee does not yet do what the family describes, the section says so; those are gaps, not variations.

## Stable controls

Adopted from Taskboard (2026-11-03), for every control, list and popover (`.claude/rules/stable-controls.md`):

- **A click never changes what is under the cursor.** Clicking the same spot again does the same thing again:
  a toggle toggles back, a second ⌘⌫ on a row pending deletion discards the delete. Only closing an overlay or
  menu and navigating away may replace what was clicked.
- **Lists don't re-sort while they are used.** A popover, picker or palette keeps the order it opened with;
  ticking or switching an item changes only its box or switch.
- **Controls keep their size.** A toggle shows its state in color and outline, never by adding an icon or text
  that changes its width. Buttons that only sometimes apply keep their slot, invisible, so their neighbors
  don't move. New controls appear where the row has free room, not where they push others aside.
- **Hovering never moves anything.** Hover changes color only, never layout, scroll position or order. A cut-off
  name that shows whole on hover (the sidebar) is an overlay above the row, not a wider row.
- **A removed row keeps its place, grayed.** Where DataBee shows database rows, a row that went away stays where
  it was in `--text-muted`, struck through: in live mode until `x`, in a table tab's live check until Refresh,
  and a row pending deletion until the plan is applied or discarded. DataBee's own lists do the same: a watched
  value, a snapshot or a recent connection that was removed stays in its place, `--text-muted`, struck through
  and `inert` (`data-gone`; its buttons keep their slot, hidden), until the pointer leaves the list
  (`lib/useGoneRows.ts`). A failed removal brings the row back at once.
- **Nothing jumps; things move.** See Motion. A window resize may move things at once.
- **Folding into "…" follows the window width only**, never the content of the moment.
- **Stable in time.** A view of one thing is keyed by it: each tab's panel by its tab id (`Tabs.tsx`), a table
  tab's Data and Structure views by database and table (`TableTab.tsx`), so a draft, a scroll position or an
  open editor never shows under another table. A table tab keeps its loaded page while the next one loads; a
  failed part shows its error in its place and goes with it. The palette's row hits keep the previous search's
  hits while the next one loads (`useRowHits`, `keepData`).
- **One action, one run.** A held key never repeats a write: Burrow's key handler swallows auto-repeat for every
  command outside `REPEATABLE` (`commands/index.ts`: zoom, back and forward, next and previous tab, the column
  stack's moves). Writes are queued as plans and applied once: while an apply runs, Apply and Undo are disabled
  and ⌘S does nothing (`changes.ts` `applying`), whether it came from the button, the key or the palette. A
  second ⌘⌫ on a row pending deletion takes the delete back instead of queuing it again.

## Motion

Nothing jumps from one state to another. Every duration is a token of `src/styles/motion.css`; no literal
duration appears anywhere else (`src/styles/motion.test.ts` scans the CSS and the TSX):

| Token | Value | Used for |
|---|---|---|
| `--motion-fast` | 120ms | hover and press, popovers and the palette appearing |
| `--motion-base` | 150ms | fades, toggles (the settings switch), popover exit |
| `--motion-slow` | 200ms | sheets (`.dialog`) entering, menus and toasts rising in |
| `--motion-highlight` | 1600ms | a changed value (the live flash) or a found Settings row fading back |
| `--motion-spin` | 900ms | one turn of the busy spinner |
| `--motion-delay` | 250ms | the wait before a first load shows its skeleton |
| `--motion-pulse` | 1400ms | one breath of a skeleton's bars |

Easing is `--ease-out` (things arriving) or `--ease-in-out` (things moving). With macOS's Reduce motion, movement
becomes instant, fades shorten to 80ms and the spinner slows down. A container with Burrow's
`data-motion-off` shows a new state at once where a glide would mislead. A view switch is instant.

The family's popovers rise in and fade out (`usePresence`, inert while leaving), and expand and collapse
animate height (`useHeightGlide`) while what is below glides. Menus, questions,
sheets, the palette and the value counts fade out over `--motion-base`: Burrow's hosts do it for menus and
questions, and DataBee's hosts keep a closed sheet or popover mounted with Burrow's `usePresentValue` (`Dialogs`,
`CommandPalette` through `LeavingSheet` in `components/Modal.tsx`; `ValueCountsPopover`). While it leaves it is
`inert`, has no Stage anchor and is no longer the top overlay, so Esc and the keys already belong to what is
under it. The shortcut overview (Burrow's `ShortcutsDialog`) has no fade and closes at once.
Collapsing or expanding glides over `--motion-slow`: `lib/useFoldGlide.ts` runs Burrow's `useHeightGlide` on each group of the readout,
the Document view (`.document-group`, a flex column like the document, so the layout stays the same), the Rows
view, the Project page's tables and the sidebar's database tree to its new height, keyed by the
collapsed groups (`useCollapsedGroups`'s `keys`) or the tree's open databases, so what is below glides along. A
growing group clips its content vertically (`overflow-y: clip`), and what it adds (its rows) fades in over
`--motion-base` (80ms under Reduce motion); a first render or a view switch shows its rows at once. A filter that opens or narrows the tree shows its result at once.
When a change adds an exit or a height animation, it takes the helper from `@burrow/ui` (`usePresence`,
`useGlide`, `useHeightGlide`, `useListGlide`); none is ported.

Burrow's `@burrow/ui` styles declare the same tokens in `@layer burrow`; DataBee's `motion.css` is unlayered,
so its values win. They differ from Burrow's in three places: `--motion-highlight` is 1600ms (Burrow 1200ms,
so a changed value stays readable while it fades), and under Reduce motion `--motion-fast` and
`--motion-slow` are 1ms and `--motion-base` 80ms (Burrow: base as fast, slow 0ms). `--motion-spin` keeps
the spinner turning under Reduce motion, slower (2400ms), instead of stopping, so a running query still shows
that it runs; DataBee had it before Burrow took it. `--motion-delay` and `--motion-pulse` repeat Burrow's
values (the skeleton, see [Overlays](#overlays)).


## Scrollbars

None are styled ([ADR 0032](adr/0032-native-overlay-scrollbars.md)): every scroll box keeps macOS's overlay
scrollbars, shown only while scrolling (with "Show scroll bars: Automatically"). No `::-webkit-scrollbar` rule
exists, because one makes WebKit draw a permanent bar. A bar takes no room, so nothing reserves a gutter and
content never shifts when it starts to scroll. A scroll box starts below its title row, never under the traffic
lights.

Every scroll box carries one of Burrow's classes, and only these set overflow:

| Class | Scrolls | Used by |
|---|---|---|
| `.scroller` | both ways (`overflow: auto`), in its own stacking context (`isolation: isolate`) | panes (`.object`, `.readout`, `.project`, `.structure`, `.value-body`), grids, the sidebar's lists, the palette list, the pending tray, the connect screen; a box narrows it with `overflow-x: hidden` (`.object` scrolls only down) |
| `.scroller--x` (with `.scroller`) | sideways only | wide document tables (`.wide-table`), the tab bar |
| `.scroller--bare` (with `.scroller--x`) | sideways, without a bar | the tab bar |

The tab bar scrolls just far enough to show a newly active tab whole, at once (a smooth scroll stalls while the
window is in the background); a clicked tab stays under the pointer, and nothing around the bar moves.

WebKit keeps a nested scroller's bar with its own layers only inside its own stacking context, so overlays never
render inside a scroll box: menus and `Modal` portal to `body`. No other selector sets `overflow: auto | scroll`
or `scrollbar-width`; `styles/scroll.test.ts` runs Burrow's `scrollRuleProblems` over every stylesheet.

## Surfaces

| Token | Used for |
|---|---|
| `--window-bg` | toolbar, tab bar, status bar |
| `--sidebar-bg`, `--settings-nav-bg` | the sidebar and the Settings page list: `--app-hue` (yellow) at `--window-bg`'s lightness, with 6% of its chroma light and 12% dark (ADR 0057) |
| `--panel-bg` | content: grids, documents, the active tab |
| `--control` | overlays: palette, peek, popovers, context menus, dialogs; clearly brighter than `--panel-bg` |

Separators between surfaces are `--hairline` hairlines. No inset panels, nested surfaces or tinted cards; the
inset canvas and its tokens (`--bg-panel`, `--bg-surface`, `--shadow-panel`, `--radius-panel`, `--panel-gap`)
are gone. Inside content, bars (the table filter bar, the query action bar, the pending tray) stay on `--panel-bg`
and are separated by hairlines.

## Color schemes and tokens

A scheme is a complete token set in `src/styles/schemes/<id>.css`, applied through
`[data-scheme="<id>"]` on `<html>` (and on the swatches that preview it in Settings). Settings → Appearance
picks one scheme for light and one for dark; the theme setting (system, light, dark) decides which applies.
Built-in dark: `ayu-mirage` (default), `monokai`, `nord`, `solarized-dark`; light: `ayu-light` (default),
`catppuccin-latte`, `github-light`, `solarized-light`. Either slot may pick any scheme; its select lists the
schemes of its own kind first. No color literal outside a scheme
file; a Vitest scan enforces it. The names follow Burrow's token contract (`PALETTE_TOKENS` in `@burrow/ui`,
Burrow `docs/ui.md` → Styles), so Burrow's shared stylesheets read DataBee's colors; the editor tokens
(`--code-*`, ADR 0035), `--bg-quiet`, `--band`, `--shade`, `--shadow-inset`, the value-style colors and the
text mixes are DataBee's own additions.

| Token | Ayu Mirage | Ayu Light | Role |
|---|---|---|---|
| `--window-bg` | `#1f2430` | `#eef0f2` | chrome surface |
| `--panel-bg` | `#242936` | `#fcfcfc` | content surface |
| `--bg-quiet` | `#1b1f29` | `#f1f2f4` | a pane beside the active one, darker than `--panel-bg` |
| `--shade` | `#000000` | `#000000` | what a pressed primary button mixes into the accent |
| `--control` | `#323a4c` | `#ffffff` | overlay surface |
| `--field` | `#1a1f29` | `#ffffff` | input background (inset) |
| `--field-line` | `#3b4254` | `#cdd1d6` | input and overlay border, key caps |
| `--text` | `#cccac2` | `#5c6166` | primary text; `--text-secondary`/`--text-muted` derive from it |
| `--text-strong` | `#ffffff` | `#000000` | the strongest text: the selected segment's label (white in every dark scheme, black in every light one) |
| `--hairline` | `#2f3545` | `#e6e8eb` | hairlines: rows, separators |
| `--border` | `#2f3545` | `#e6e8eb` | the same color, for Burrow's outlined boxes |
| `--band` | `#2a3040` | `#f2f3f5` | section header band |
| `--fill-hover` | `#2b3142` | `#f0f2f5` | hovered row |
| `--shadow-popover` | `0 0 28px rgba(0,0,0,.38)` | `0 0 28px rgba(30,40,60,.16)` | overlay glow, zero offset |
| `--shadow-raised` | `0 1px 2px rgba(0,0,0,.25)` | `0 1px 2px rgba(30,40,60,.2)` | switch thumb, the timestamp's ⌥ peek |
| `--shadow-inset` | `inset 0 1px 2px rgba(0,0,0,.15)` | `inset 0 1px 2px rgba(30,40,60,.08)` | field inset |
| `--scrim` | `rgba(10,12,18,.55)` | `rgba(40,50,70,.2)` | behind modal dialogs |
| `--text-on-accent` | `#1f2430` | `#ffffff` | text on an accent or value-style fill |
| `--accent-text-max-l` | `1` | `0.5` | the highest OKLCH lightness of `--accent-text` |
| `--knob` | `#cccac2` | `#ffffff` | switch thumb while off; on, it is `--text-on-accent` on the accent track |
| `--accent-hue-orange` | `#ffa659` | `#fa8d3e` | accent hue (default) |
| `--accent-hue-gold` | `#ffcc66` | `#f2ae49` | accent hue |
| `--accent-hue-blue` | `#73d0ff` | `#399ee6` | accent hue |
| `--accent-hue-purple` | `#d4bfff` | `#a37acc` | accent hue |
| `--accent-hue-red` | `#f28779` | `#e65050` | accent hue; close to `--danger-text`, so danger never relies on color alone |
| `--accent-hue-magenta` | `#f29ed4` | `#c75aa3` | accent hue |
| `--accent-hue-indigo` | `#a6b0ff` | `#6672d9` | accent hue |
| `--accent-hue-teal` | `#95e6cb` | `#2ea38a` | accent hue |
| `--accent-hue-graphite` | `#8a919e` | `#8a9199` | accent hue |
| `--danger-text`, `--positive-text`, `--warning-text` | `#ff6666`, `#87d96c`, `#ffcc66` | `#e65050`, `#6cbf43`, `#eba400` | errors, success, warnings |
| `--style-red` | `#ff6666` | `#e65050` | value-style color |
| `--style-green` | `#87d96c` | `#6cbf43` | value-style color |
| `--style-yellow` | `#ffcc66` | `#eba400` | value-style color |
| `--style-blue` | `#73d0ff` | `#399ee6` | value-style color |
| `--style-purple` | `#dfbfff` | `#a37acc` | value-style color |
| `--code-keyword`, `-string`, `-number`, `-comment`, `-function`, `-type`, `-operator`, `-name`, `-property`, `-invalid` | Ayu Mirage syntax | Ayu Light syntax | SQL editor and value tree syntax colors |
| `--code-cursor`, `-selection`, `-active-line`, `-gutter`, `-match` | per scheme | per scheme | SQL editor chrome |

Derived design tokens in `src/styles/theme.css`, the same for every scheme:

| Token | Value | Role |
|---|---|---|
| `--accent` | `var(--accent-hue-<choice>)` via `[data-accent]` on `<html>`: the open database's own accent, else the setting; the Settings window always uses the setting; `--accent-hue-graphite` in either window while it is in the background (`data-window-blurred`) | interactive things only |
| `--text-secondary`, `--text-muted` | `--text` at the scheme's own share | secondary and tertiary text (see opacity levels) |
| `--cell` | `--accent` at 24% | linked table highlight, a changed value's flash |
| `--sel` | `--accent` at 20% | selected row or sidebar entry |
| `--value-hover` | `--accent` at 8% | hovered value or cell, in every view |
| `--lit-solid` | `--accent` at 15% over `--panel-bg` | the linked table highlight's rows and bands, opaque so a pinned key column matches its row |
| `--accent-text` | `--accent` with its OKLCH lightness capped at `--accent-text-max-l` | the accent as text (links, keys, selected labels), readable on light surfaces |
| `--accent-quiet` | `--accent` at 45%, the rest `--accent-hue-graphite` (oklab) | the accent of a pane beside the active one |
| `--focus-ring-color` | `--accent` | the focus outline |
| `--fill-subtle`, `--fill-pressed` | `--text` at 6% and 12% | a faint fill; a pressed button or a badge |
| `--control-pressed`, `--control-shadow` | `--text` at 12% over `--control`; `none` | Burrow's pressed bezel; DataBee's buttons draw a border instead of a shadow |
| `--tooltip-bg`, `--tooltip-text`, `--tooltip-border` | `--control`, `--text`, `--field-line` | the tooltip bubble |
| `--dimmed` | 0.3 | opacity of what the linked table highlight fades (`TableFocus.tsx`) |
| `--pad` | 1, 3, 5 or 8px | row padding (see row anatomy) |
| `--row-h` | `20px + 2 × --pad` (the line grows with data sizes above 12.5px) | row height for CSS and the virtualizer |
| `--grid-head-h` | `2 × --pad` + 1.3 × (data size + type size) + 1px | the height of a grid header with its type line (the tallest `.grid-head`), which Rows view grids are sized by |
| `--row-gap`, `--row-inset`, `--focus-out` | 20px, 12px, 8px | document rows: the gap between columns, the inset at both ends, how far a focused value's outline reaches past its text; a pinned key cell covers the inset and half the gap |
| `--ui-font-size`, `--data-font-size` | 13px, 12px | UI and data size; `applyMetrics` (`lib/theme.ts`) sets them from Settings through Burrow's `applyTextSize` |
| `--fs-small`, `--fs-large` | 11.5 and 17px in rem; the 13px base is Burrow's `--fs-body` | see type |
| `--font-ui`, `--font-mono` | Geist, JetBrains Mono | bundled defaults; Settings accepts any installed family |

`--cell`, `--sel`, `--value-hover` and `--lit-solid` are derived again inside a quiet pane (`:root, .column[data-quiet]`), so
a quiet pane's come from its `--accent-quiet` and `--bg-quiet`. Layout tokens in the same `:root`, in rem
(px at the default UI size): `--radius` 9px, `--sidebar-width` 250px, `--toolbar-height` 44px; `--font-ui-bundled` /
`--font-mono-bundled` hold the bundled stacks. The window's own buttons don't scale, so their tokens are px:
`--traffic-lights` 88px (the toolbar's left inset) and `--title-bar` 40px (the connect screen's drag strip).

**Burrow's metrics** (`@burrow/ui/styles.css`, Burrow `docs/ui.md` → Styles) are sizes in multiples of `--px`;
`theme.css` sets `--px: calc(1rem / 13)`, so they are px at the default 13px UI size and scale with ⌘= and ⌘-.
DataBee takes `--radius-sm` (6px: buttons, fields, segmented controls, inline panels), `--radius-lg` (12px) and
`--fs-body` from them and overrides `--ui-font-size` (13px, not 14px), `--radius` (9px, not 10px) and
`--keycap-h` (18px, not 16px). Burrow's controls show their own focus ring where they style one (`.btn`: a
3px `--focus-ring-color` ring); everything else takes Burrow's global 2px outline, 1px outside the element.

**Accent:** Settings → Appearance → Look "Accent" picks the app accent from nine swatches (Burrow's `AccentRow` without the System
swatch, in `settings/pages.tsx`); a database overrides it on its Project page, and the row names the open database's own
accent when it has one.

Status colors (`--success`, `--warning`, `--danger`, `--info` and their `-soft` variants), `--type-*`,
`--chart-*`, `--category-*` and `--tile-*` are removed. Core components use only the tokens above (an error
or warning background is a `color-mix()` of `--danger-text` or `--warning-text`; the `--style-*` colors are
for value styles only). `--chart-green` and `--chart-orange` survive
as aliases in `theme.css` for the Stage settings page's `.pill.tone-*` (`src/stage/PresentationsPage.tsx`).
New CSS uses only the tokens above.

**Fonts:** Geist (400, 500, 600) and JetBrains Mono (400, 500, 600, italic 400) are bundled (SIL OFL).
Settings → Appearance "UI font" and "Mono font" take any installed family name; empty means the bundled one.

## Type

| Token | Size | Used for |
|---|---|---|
| `--fs-small` | 11.5px | column header labels, relation text and counts in section bands, captions |
| `--fs-body` | 13px (sans, the UI size, from Burrow's metrics); mono values use `--data-font-size`, 12px | everything else |
| `--fs-large` | 17px | the object header (table name and `#key`), the readout title, anomaly counts (`.readout-title`, `.attention-count`) |

Both sizes are settings: Appearance → Text "UI size" (13px, 10–24) and "Data size" (12px, 9–28,
`store/settings.rs`); ⌘= and ⌘- zoom both. Chrome sizes are in rem of the UI size. Line height is 20px at the base size. Weights: 400, 500,
and 600 for the table name in section bands and the object's `#key`. Numbers use tabular figures and are
right-aligned in grids.

## Opacity levels

| Level | Token | Opacity | Used for |
|---|---|---|---|
| Primary | `--text` | 100% | the value you came for |
| Secondary | `--text-secondary` | `--text-secondary-mix` (68%, more in pale schemes) | keys in key/value rows, units, currency, relation text, relative times, inactive tabs |
| Tertiary | `--text-muted` | `--text-muted-mix` (52%, more in pale schemes) | column types, column header labels, counts, empty states, `NULL`, `""`, struck old values, key caps |

Each scheme sets its own `--text-secondary-mix` and `--text-muted-mix` so both levels keep 3:1 on every surface and `--text` keeps
4.5:1; the low-contrast schemes (Ayu Light, Catppuccin Latte, Solarized) raise them.

### Palette checks

- `src/styles/colors.test.ts`: no color literal outside a scheme file; every scheme defines the same tokens;
  every token of Burrow's contract (`PALETTE_TOKENS`, plus `--font-ui` and `--font-mono`, which it omits) is
  declared by each scheme file or by `theme.css`, and each scheme has every `--accent-hue-*` the accent row offers.
- `src/styles/contrast.test.ts`: in every scheme, `--text` reaches 4.5:1 and `--text-secondary`/`--text-muted` 3:1 on `--panel-bg`,
  `--window-bg` and `--control`; `--text-secondary-mix` stays above `--text-muted-mix`.
- `scripts/dev/screenshot-looks.sh` captures the main window in every scheme for a look at all of them.

## Row anatomy

Every list shares one row: document rows, grid rows, sidebar items, palette results, Project page lists.

- **Padding:** `--pad` above and below a 20px line. Settings → Appearance "row padding" has four steps
  (1px, 3px, 5px, 8px); the default is step 2 (3px). Grid rows, sidebar items and palette results use it;
  document rows and Project page lists too.
- **Hairline:** every row has a 1px `--hairline` below it.
- **Row hover:** the whole row takes `--fill-hover` (subtle).
- **Cell hover:** the hovered cell takes the subtle `--value-hover`, with a 3px radius, in every view and for
  every kind of value, trees included. In the Document view hover and focus use the same box around the value
  (`.field`); a cell of several values (a summary) tints only the hovered value.
- **Selected or focused cell:** a 1.5px accent outline and no fill, so its content stays as readable as any
  other; hovered, it takes the same tint as any cell. Fill always means hover, the outline always means
  selection or focus, and the two never mix. The grid itself draws no focus outline (a focused grid without a
  selected cell underlines its header in the accent).
- **No row-number column.** The primary key identifies a row; result sets without one show no number.
- **Kinds without color:** numbers are right-aligned with tabular figures, `NULL` is italic tertiary, binary
  values are tertiary. There are no type tints.
- **Key/value rows** (Document): a 300px key column in `--text-secondary`, the value in primary text.
- **Column header row:** column names in `--text-muted`, small sans (document groups). Grids
  show the column name in mono and its type below it in `--text-muted` small text. Table groups always have one, so
  every value is labelled.
- **Sidebar items** (`.si`): 8px inset, 5px radius, mono, secondary text; hover `--fill-hover`; the active
  table `--sel` with its name in the accent. It is the only entry with a background besides the hovered one;
  a linked table only changes its text (see [linked table highlight](#section-header-band)). Each table
  shows its row estimate (or `view`) in `--text-muted`, each database its table count; a refresh button sits beside
  the filter (`Sidebar.tsx`). A cut-off name shows whole at once on hover: an overlay over the whole row, in its font,
  color and background from the name on, continues it past the sidebar's edge and draws the row's selection
  ring and focus outline around it (`useOverflowReveal`, `.overflow-reveal`); no `title` delay. History entries use the same row: a click
  or ↑↓ selects one, a double-click or ↩ opens its SQL in a new tab.

## Section header band

Each group in a document starts with a band: `--band` background, `--hairline` hairlines above and below, 28px
of space above it, 6px 12px inside.

- a disclosure chevron at the left in `--text-muted`: it, or a click on the band outside its buttons, collapses the
  group to its band (name, relation, count stay; rows, `WHERE` and grid go). Collapsed groups are remembered
  per connection and database for every document of the same table;
- table name: mono, semibold, primary text (sans for `events` and `changes`);
- relation in secondary small text, mirroring the group's link: `this row`, `meta · order_id`,
  `items · order_id → this row`, `pattern · <rule as SQL>`;
- count right-aligned in tertiary small text (`13 columns`, `9 keys · id order`, `2 rows`);
- capped groups end with `+n keys` / `+n rows` in the accent, which open the Rows view at that group; groups
  with 0 rows are left out;
- hovering a band shows the rule's origin (`preset …`, `foreign key …`, `inferred · same name`) in the status
  bar; clicking the table name opens the group's rows in a table tab.

The object header is its own block above the groups: table name (`--text-secondary`, large mono), `#key` (accent,
semibold), the Document/Rows segmented control with a `⌘1` / `⌘2` key cap on each segment, the [summary line](#summary-line),
closed by a hairline. While several panes show, only the active pane (the one `⌘1` / `⌘2` act on) has the
segmented control; the others name their view in `--text-muted` text (`Document`, `Rows`) in its place. The buttons right
of it are right-aligned and set the line's height (the pane's maximize button is taller than the control), so
activating a pane moves nothing. An `Actions` button (only when the row has actions) and a right-click on the block open
the row's actions (`Run <action>`, `(no undo)` when it cannot be undone), each with a tertiary second line of
what it writes (`ObjectAction.writes`, e.g. `wp_wc_orders: date_updated_gmt, status · wp_posts: post_status`;
`deletes rows` or `free SQL` for those). Menu items take that line through `MenuEntry.detail` (`ContextMenu.tsx`).
In a drilled pane the right-click menu adds, after a separator, "Open in new tab" and "Close pane" (the
`column.openInTab` and `column.close` commands, for the pane the right-click made active).
Running an action opens the action sheet (a modal like the palette, `ActionSheet.tsx`): the action name
(mono), `table #key · preset`, the writes line, a field per param, then every row it writes as
`table #key` with one `column  old → new` line per set column (raw values, mono column names, the arrow
tertiary), deleted rows as `table #key deleted`, or for free SQL "affects rows not known in advance" and
its statements. It previews again 250 ms after a param changes. Below: `<n> rows · undo available` or
`no undo`, and that the change is queued for review in the pending tray before `⌘S`. Buttons: Cancel and
Queue change (accent, disabled while the preview loads or failed; a failure shows in red). In the Document view the focused value has a 1.5px accent outline and no fill, the same for one line and a tree, so its text stays readable.

**Rows view:** per group the same band, the group's `WHERE` in tertiary mono, then a compact grid (grid header:
column name, type below) with the table's full columns, 12 rows high before it scrolls.

**Linked table highlight:** hovering a table in the sidebar lights everything of that table in the panes:
its bands (`--lit-solid` background, 3px accent bar on the left, accent table name), its rows (`--lit-solid`),
links naming it (accent text) and every reference into it from other rows (as if hovered: the
grid cell, or the value chip, in `--cell`); a pinned key column
takes the same color, so the row stays one band; everything else
(rows and bands of other tables, readout lines, needs-attention cards and entity chips of none or another)
fades to `--dimmed`, except the cells holding such a reference or link. Only tables of the current database
take part (`Sidebar.tsx` sets `data-table` only there); a pinned query's title stands for the first table
its SQL names (`PinnedLine.tables`). Selectors: `TableFocus.tsx`. Hovering a
table link in the panes (a band, a readout table name) lights the same without dimming. Hovering a band lights its sidebar
entry (its name in the accent; the icon keeps its color; no background). Hovering a value lights only its provenance table in the
sidebar (its name in the accent); hovering anywhere else on a row of a known table (Document, grid, readout,
palette hit) does the same for its table. The selected table keeps its `--sel` background, so at most one
entry has one; lit as well, it adds a 1px accent outline.

**Band layout:** the band is one line. The table name keeps its icon on its line and is never wrapped; the
relation takes the free space and is cut with an ellipsis first, then the name; the count always shows.

## Inputs

Inputs look like inputs, never like rows. Enter in a text field does nothing while an input method is
composing (`nativeEvent.isComposing`): that Enter confirms the composition, not the field.

- **Field:** `--field` background, 1px `--field-line` border, 6px radius, `--shadow-inset`, a leading
  icon, placeholder in `--text-muted`, optional key cap on the right (`InsetField` in `components/Field.tsx`). The
  toolbar search field ("Order ID, email, PayPal ID, table…", `⌘K`) opens the palette; the sidebar filter
  carries `⇧⌘F`, the table filter bar `⌘F`. Plain `.input` controls (dialogs, Settings) share the frame
  without the icon. Key caps follow the user's bindings.
- **Segmented control** (`.segmented`): a field-styled track (rounded, 1px inner padding); segments in `--text-secondary`,
  hover primary text; the selected segment is a rounded tile in `--field-line` (the track's border color), its
  label in `--text-strong`, its key cap's `--field-line` border blending into the tile (the box keeps its size);
  no underline. Used for Settings choices, the Tables/History switch, Data/Structure in table tabs, the query results picker, PHP/JSON/Raw in value
  columns and Document/Rows.
- **Key cap:** one per key (Burrow's `KeyCaps`, 2px apart), mono 11px, `--text-muted`, 1px `--field-line` border, 4px
  radius, `--keycap-h` tall. A field that ends in one keeps the same gap to its right edge as above and below it; in a segment the key cap is shorter
  and sits the same 3px (`--seg-inset`) from the segment's top, bottom and right edge.

## Buttons

- **Push button** (`.btn`): `--control` with a 1px `--field-line` border. No hover, as in macOS: it changes only
  while pressed (`--fill-pressed`). One size, also for the Connect button; `.btn--tiny` sits in rows.
- **Default action** (`.btn--primary`): the only filled button, in the accent; pressed, the accent mixed with
  `--shade`.
- **Destructive action** (`.btn--danger`): `--danger-text` on the plain bezel, never filled.
- **Icon buttons** (`.icon-btn`) have no bezel, so they tint with `--fill-hover` on hover.

## Overlays

Palette, peek, popovers and dialogs: `--control` background, 1px `--field-line` border, 10px radius,
`--shadow-popover` (a glow with zero offset, no 3D lift). Menus and toasts are Burrow's and take its look:
`--panel-bg`, `--shadow-popover`, menus with a 1px `--border` border, `--radius-lg` and 26px rows
(`--menu-row-h`). Modal dialogs and the palette sit over
`--scrim`. Overlays take `Esc` first. Palette results use the row anatomy; the active one is `--sel` with a
2px accent bar on the left, ↑↓ wrap at the ends, and command shortcuts show as key caps. A section's label (`.palette-section`, small
`--text-muted` text) is a list item of its own above the section's first result. Context menus use the UI font wherever they
open (grid, document, sidebar); the highlighted item, by pointer or keys, is filled with `--menu-highlight` (the
accent) with `--text-on-accent` text, disabled items `--text-muted` and `aria-disabled`, separators a hairline. An item that runs a command shows its key on the right in
`--text-muted` while the command's scope is active. Contents:

- grid cell (`cellMenu` in `grid/cellMenu.ts`): Copy value; Edit value and Set to NULL when editable; for a
  sourced cell Watch on readout, Add reference…, Kind…, Style… (no rule items for binary); Copy row as TSV /
  JSON; Copy all n rows as TSV / JSON; in a table tab the row's commands (Open as object, Duplicate row ⌘D, Delete row ⌘⌫);
- Document value (`DocumentView.tsx`): the grid cell's menu (`cellMenu` with `commands: "object"`, so the items
  show the `object.*` keys), its rows being the value's group;
- sidebar table (`tableMenu` in `Sidebar.tsx`): Open data, Show structure, New query: SELECT …, Copy name.

Every menu is Burrow's (`openMenu`, drawn by the one `MenuHost` per window). Menus move with ↑↓ (wrapping),
Home and End; a letter jumps to the next item starting with it; Enter or Space chooses, Esc closes and returns
the focus to the opener. A press outside, a scroll, leaving the window or resizing it closes them too. While a
menu is open the window's own keys rest, so a bare letter jumps in the menu instead of running a command. Rows
carry ARIA `menuitem`, or `menuitemradio` / `menuitemcheckbox` for a choice (a pop-up button's options);
the menu is `menu`. Pickers whose choices come from the data open their menu with a search field on top
(`PopUpButton`'s `search`, passed to `openMenu`): the table and column pickers of the project forms ("Search
tables", "Search columns") and the toolbar's database pop-up ("Search databases"). Typing narrows the rows, ↑↓ and
↩ still choose, and a query that leaves nothing says `No match for “…”`. Burrow's menus also open submenus with →
and close them with ←; no DataBee menu needs one: every menu is short, and the catalog names none.

**Toasts** (Burrow's `Toasts`, one stack per window, bottom right, newest on top) dismiss themselves: success
after 2.5 s, info 4 s, error 8 s, one with an action 10 s. The same message while it shows counts up (×3) and
starts its time again; the time runs only while the window shows, so a toast from a CLI or MCP call waits for
the owner. An error toast reads "Something went wrong" with the message under Details; a failed call's label
and kind go to the log (`state/requests.ts` `fail`).

**Sheets** (`Modal`, `confirm`, `prompt`) take Esc first, trap Tab and return the focus to the opener. A press
beside a sheet does nothing, so a stray click never throws away what was typed; a button or Esc closes it. The
palette, menus and popovers close on an outside press. A question that loses something says what goes in its text: removing a recent
connection that owns project rules, snapshots or recent objects lists them ("Its project rules and 2 snapshots
go too."; one that owns nothing goes without asking), reassigning a shortcut names the command that loses its
key, and a destructive statement shows Rust's reason. A question that loses the owner's setup also says what
stays: removing a recent connection adds "The saved password, the query history and the database itself stay.",
and deleting a saved query says the tab keeps its SQL. Clearing the query history asks too, since nothing
brings it back.

**Loading** never blanks a view that has content: a table tab keeps its page while the next one loads (the
Reload button spins), the palette keeps its row hits, the Status page draws its groups before the values
arrive. A view with nothing to show yet stays blank for `--motion-delay` (250 ms), then a skeleton fades in:
`--fill-hover` bars of three widths that breathe with `--motion-pulse` (Burrow's `Skeleton`, a `status` named "Loading…"),
so a fast load never flashes it. It stands in for a table tab's first page, the readout, the Project page, an
object, a comparison, the Structure view (six bars), and compact for a database's tables in the sidebar, a Rows
view group and a peek.

**Empty states** say why in a few words: `No matching tables` or `No tables`, `No changes: this database uses the
presets as shipped.`, `No problems found.`, `No saved connections yet.`, `no watched values`. One that a filter
narrowed offers one button per narrowing after its text (`ClearButton`, accent text): the sidebar's `No matching
tables` and the Project page's `no table matches` have Clear filter, which empties the filter field (the sidebar's
keeps the focus); a table tab whose filter leaves no rows says `No matching rows` under the grid's header (the
grid's `empty`) with Clear filter for the WHERE filter and Clear column filter for a column filter.

**Pop-up buttons** (`PopUpButton`) replace native selects, which ignore the color schemes: the current choice
and a chevron in the field frame, as wide as the widest choice so a new choice never resizes it. A click, Space,
Enter or ↓ opens the same menu under the button, the current choice checked and focused; a second press on the
button closes it. Choices may be grouped under a small `--text-muted` caption. Table and column pickers use the data
font for the button and its menu. In the toolbar the connection and database names are plain pop-up buttons:
text only, no frame or chevron.

## Tooltips

Burrow's `TooltipHost`, mounted once per window (main and Settings), replaces the native
tooltip. Components write the text as `data-tooltip` (an icon-only control keeps its `aria-label`); any
`title` left (a library's, a stray one) is taken over as `data-tooltip` when the pointer reaches it, so the
native tooltip never shows. It draws one bubble (`.tooltip` in `styles/tooltip.css`: `--tooltip-bg`,
1px `--tooltip-border` border, `--shadow-raised`, small text) below the control, above it when there's no room,
centered on it but kept 8px inside the window, as wide as its longest line up to 420px; line breaks in the
text stay. It shows after the pointer rests 450 ms, at once while moving between controls within 600 ms of
the last one, and on keyboard focus; a press, a key, the wheel or leaving hides it. Text cut off with an
ellipsis (or clamped) shows its whole text the same way, before any tooltip around it; a label that reveals
itself on hover (`data-reveals`, the sidebar's table names) is left to that.

A control that runs a catalog command carries its id (`data-command="view.sidebar"`), and its tooltip ends
with that command's binding as it is now, "Toggle sidebar (⌃⌘S)": the host reads it from the registry with
the store's keybindings when it shows, so rebinding in Settings → Shortcuts shows up at once. No tooltip
spells a key itself. Controls with a binding suffix: back and forward, New connection, New query, Settings,
New query tab, Toggle sidebar, pending n, live, the filter mode, Save query, Pin to the readout and Maximize
pane.
## Settings

Settings is a window of its own (⌘,, the toolbar's gear), about 880×720, not maximizable. On the left, under a
drag strip that holds the traffic lights, a search field and the page list (only the list scrolls); on the
right, the page title as a drag strip and the page. Every change applies at once, in every window; there is
no Save and no ✕: closing (⌘W, the red light, or Esc outside a field) hides the window, which reopens on the
same page.

- **Layout** is Burrow's `SettingsWindow` (the family's System Settings metrics, `--settings-*` tokens): a 190px
  page list on `--settings-nav-bg`; the current page filled with the accent; page title in the drag strip, an optional
  one-line intro below it; groups 24px apart, each a semibold heading over an inset card (`--fill-subtle`, no
  border, rounded) of rows: label and description on the left, the control on the right, hairlines between them.
- **Fields** commit on blur or ↩. A value Rust refuses stays in the field with Rust's message below it; Esc brings
  the saved value back; a number outside its range says so below the field and is not saved.
- **No headline repeats the one above it:** a page with one group (Queries, Display, About) leaves it without a
  heading; Shortcuts has no "Commands" group, its groups say where the keys work.
- **Search** (⌘F) finds every row, not only pages: each page lists its rows (`rows`, by anchor) and a test fails
  when the list and the rendered page differ. Typing replaces the page list with one list of matching pages and
  rows, ranked like the palette (the label starting with the text, then a word of it, then every word, then the
  letters in order); a row hit shows two lines, the page and the row's title. ↩ or a click opens the page
  scrolled to the row and washes it in the accent once (`--motion-highlight`), again on every pick. A first Esc
  clears the search; nothing matching shows "No Results".
- **Pages:** Appearance (Theme Automatic/Light/Dark, the light and dark scheme pop-ups, accent, row padding,
  panes, sizes, fonts), Shortcuts; Queries, Display, Connections; Presentations (Stage), Status, About (the name, version,
  Data with Show Data Folder, Logs with Open Log Folder, license, source). There is no Privacy & Data page: DataBee keeps no data of its own beyond settings,
  saved connections, projects and the query history, all in the data folder About opens
  ([ADR 0055](adr/0055-there-is-no-privacy-and-data-page.md)); the usage log's two rows are on Status.
- **Appearance** picks each mode's scheme from a pop-up grouped Light and Dark, not from tiles, and the accent
  from nine swatches without the family's System swatch ([ADR 0054](adr/0054-appearance-keeps-a-scheme-pop-up-and-no-system-accent.md)).
- **Status** shows what Rust reports (`diagnostics.rs` `app_status`) through Burrow's `DiagnosticsGroups`: the log
  level, Usage (Record usage, Show Usage Log; [ADR 0058](adr/0058-a-usage-log-from-burrow.md)), Build (Version, Kind) and Open connections, one row per session with its health. Values only, in plain
  words (`Connected`, `Reconnecting…`, `Down: <error>`); a tone icon only for ok, warning and error, none for
  info. A click copies the value with a toast, and a clipboard icon shows on hover where the tone icon was. The
  connections group without rows says so (`No open connections.`); Refresh reads the health again.
- **Destructive actions** in Settings ask in an alertdialog sheet (Burrow's `confirm`); today the only one is
  reassigning a taken shortcut. Removing a connection lives on the connect screen and asks the same way.
- **Text size** is two pixel fields (UI size and Data size, also ⌘= / ⌘- / ⌘0), not the family's
  Small/Medium/Large: a data tool sets the grid and the chrome apart ([ADR 0044](adr/0044-text-size-stays-two-pixel-sizes.md)).
- While the window is in the background, its accent turns graphite (`data-window-blurred`), like the main window's and
  an inactive macOS window's.

### Shortcuts

Burrow's `ShortcutsPage` ([ADR 0052](adr/0052-settings-is-a-searchable-window-one-key-per-command.md)). One key per
command. A filter on top narrows the rows by title and group without reordering them. Rows are grouped by where
the key works: Everywhere, With a database open, In a table tab, In the SQL editor, In an object tab (module
scopes follow under their own label). Recording a key another command in an overlapping scope holds asks first
("⌘K is used by “…”"); Reassign moves the key as one change, Cancel and Esc keep both. A key a native menu item
holds (⌘Q, ⌘C, …) is refused with the reason on the row. Reset (↺) shows only while a row's key differs from its
default, Remove (✕) only while it has a key; both keep their slot when hidden; recording the default key is a
reset. While a key is recorded the menu bar's keys rest, so any key reaches the recorder.

## Value grammar

One component (`src/components/value/Value.tsx`) renders every value: grids, documents, peek, the
palette, the readout and the Project page. Hover never
opens a tooltip: the status bar shows the provenance of the hovered value, else of the focused (selected)
value, else the current address. The Hover column is what the status bar shows.

| Kind | Look | Click | Hover |
|---|---|---|---|
| PrimaryKey `#3297` | accent, mono, its table's icon before it (below); the click indicator on hover | opens the object (Rows view when already in its Document, and back; in an object tab another row's key opens as the next column); in grids double-click and Enter open it too | provenance |
| Reference, declared `customer_id 4` | accent, dotted underline, the target table's icon before it (below); the click indicator on hover | opens the target: in an object tab as the next column of its stack, in a table tab in place (the tab becomes the target's object tab; back returns), elsewhere in the preview tab | provenance, `→` target and source (`foreign key …`, `project …`, `preset …`); ⌥ peeks |
| Reference, inferred | accent, dashed underline, tertiary "inferred"; table icon and click indicator as declared | as declared; several targets: a menu to choose | `→` target `· inferred · same name · indexed` |
| Reference, dangling | tertiary, struck through | none | "no row `#4` in `wp_users`" |
| No reference (`0` or `NULL` in a reference column) | tertiary, no underline | none | "0 = no reference" |
| Enum (status slugs, gateways) `wc-failed` | raw string, default color | filters rows by this value | provenance |
| Number | tabular figures, right-aligned in grids | none | provenance |
| Money | amount primary, currency secondary (`95.40 EUR`) | none | both sources |
| Timestamp | raw value primary, relative time secondary 3px smaller (`1792167625  2 h ago`); its ⌥ peek shows the UTC date (`2026-10-20 14:03:09 UTC`) in an overlay below | none | UTC and local time |
| Null | italic tertiary `NULL` | none | provenance |
| Empty | tertiary `""` (never rendered like `NULL`) | none | provenance |
| Serialized | tertiary preview `▸ a:17{…}` / `{…17}`; in grids followed by the raw text, tertiary | expands inline as a tree (grids: opens a value column) | provenance; where it is collapsed (grids, Rows), its ⌥ peek shows the decoded tree (first two levels open) in an overlay below; a cut-off grid cell is read again by its row key |
| Secret | masked | reveals until it loses focus | provenance; its ⌥ peek reveals it |
| Binary | tertiary `<n bytes>` | none | provenance |

- **Click indicator:** everything whose click navigates or opens a column says so with one passive icon. A link
  with a leading icon swaps it for the indicator in place while its cell (grids), line cell (Document, readout;
  per pair in a summary) or the link itself is hovered, and while the selected grid cell has focus: the table
  icon of a reference or another row's primary key, the `▸` of serialized data in a grid, the table icon of a
  group band's table name, the object header's table, "Also matched", an entity query's table and the key of a
  readout's recently created or opened row (`OpenSwap`). Both share one box of 1em, so nothing shifts or is
  cut. A link without a leading icon (a reference whose targets are in different tables, a readout value's
  title, a pinned title, "Show rows") shows the indicator after its text while hovered (`OpenHint`).
  › (chevron) means the click **opens a column** (the side panel: the next column of an object tab's stack, a
  value column); ↗ (external link) means it **moves the whole view or opens a tab** (a table tab moves in place,
  elsewhere the preview tab). The icon is decorative (`aria-hidden`, no button, no tab stop, no pointer events):
  the value's own click acts. It comes from the same `clickEffect` the click follows, so they never disagree.
  No indicator where a click does not navigate: enums (filter), the own row's key (toggles Document/Rows), a
  Document's serialized value (expands in place), dangling references. The palette is a list chosen with ↩ and
  shows none.
- **Table icons:** every table has an icon (`[[icon]]` rules, [presets.md](presets.md#icon-table-icons); `table`
  where no rule gives one, and until the database's rules are loaded), drawn in `--text-secondary` at the size of the text
  before the table's name wherever it is named (sidebar, tab strip, group bands, object header, "Also matched",
  palette, readout, Project page, Structure view), before every reference into it (a reference whose targets
  are in different tables shows none) and before every primary key of its rows (the own row's key too, which
  keeps its icon on hover since its click only toggles the view). It is decorative; the name stays.
- **Trees** (`ValueTree`): a hairline guide on the left, Ayu syntax colors like the SQL editor (keys `--code-property`, integer keys secondary, strings `--code-string`, numbers, booleans and null `--code-number`, enums `--code-type`), container types tertiary
  (`array(2)`), strings in dim quotes so `"2.04"` and `2.04` differ, leaf pairs of a small array (up to 4
  leaves, 60 characters with their visibility hints) on one line unless the tree is editable. Tree rows keep the row anatomy. A
  right-click on a node of a sourced value's tree (or on one pair of an inline line) offers "Watch on readout"
  for that node.
- **Value styles:** a project (or preset, off by default) rule `{ columns or meta keys, match:
  = | LIKE | REGEXP, value, color }` colors matching values with `--style-<color>` (`red`, `green`, `yellow`,
  `blue`, `purple`). A style is always scoped to columns or meta keys, never global. There is no status kind
  and no default status color.
- **Provenance text:** `wp_wc_orders_meta.meta_value · id 9123`, plus `→ wp_users #12 · preset woocommerce`
  for references, `UTC … · local …` for timestamps with a known zone (`zone not stored` otherwise; zero
  dates have neither) and `currency <source>` for money. Query results carry no row, so only the kind's
  part shows.
- **Secondary text** (`Value.secondary`, a relative time, a currency, a formatted amount) follows the raw
  value in `--text-secondary`, never instead of it.
- **Change marks:** a changed value flashes (`--cell` fading out over 1.6s), then shows the old
  value tertiary and struck through, with a 3px accent bar on the row ([Live mode](#live-mode-snapshots-compare)).
- **Pending marks:** in a table tab, a row a pending plan deletes is struck through in `--danger-text` on a light
  red tint; a row it duplicates carries a 3px `--text-muted` bar; a cell it sets an accent underline. The row's tooltip
  lists the plans. The marks go away when the plan is applied or discarded. The red is change state (the
  user's own queued write), not a value colored by its content, so it is not a value style.

## Layout

- **Toolbar** (`--window-bg`): connection and database as plain mono text (`my-shop / db`; a click opens the
  connection or database picker; a database with its own accent has a dot in that hue before its name), back and forward (← →, for a table or object tab, disabled without history),
  a Disconnect icon button after the connection text (and its health warning), the search field on the right,
  then the icon buttons New connection, New query and Settings (`Toolbar.tsx`). An object tab shows where it stands in its trail (below),
  a table tab its table in its title and header. There is no mode switch: WordPress is a preset.
- **Connection lost** (the server stopped answering, e.g. a stopped DDEV or Docker container): a warning
  triangle (`--danger-text`) and a small Retry button follow the connection text; the tooltip says `Connection
  lost since 10:42 · <error> · retries by itself at 10:43:10` (`… · reconnecting…` while a retry runs,
  `healthTitle` in `ConnectionHealth.tsx`), and Retry reads `Reconnecting…` meanwhile. The palette offers
  "Retry connection" (`connection.retry`) only while the connection is down.
  One `info` toast says so when it happens, a `success` toast when it is back. While lost, everything
  loaded stays visible and readable: open tabs, their pages and results, loaded documents, the sidebar's
  table list, the readout. What needs the server stops with a short `info` toast (`Connection lost: can't run
  queries until it is back`) instead of an error: running queries, opening a table or a row that is not
  loaded (switching to an open tab works), paging, sorting and filtering, back and forward to what is not
  loaded, switching databases, ⌘R, edits, apply and undo. Live mode pauses, the palette's row search is off
  (its footer says so), and the ⇧⌘P switcher badges the session `connection lost`. Retry needs no password;
  coming back to the window retries once, and DataBee retries by itself after 10 s, 30 s, then every 60 s.
  When the connection is back, the view reloads as with ⌘R.
- **Tab bar** (`--window-bg`): tabs are cells separated by `--hairline`; the active tab takes `--panel-bg` and joins the
  content; preview tabs show italic titles. Tabs: readout (first, one per connection), query, table, object,
  project.
- **Sidebar** (`--sidebar-bg`): the Tables/History switch, the filter field, a `db · N tables` caption, then the
  database tree. `view.sidebar` (⌃⌘S, the palette, or the ▤ button) hides it entirely (no rail); the state
  is persisted per connection (`sidebarHidden` in `ui_state.json`).
- **Status bar** (`--window-bg`), left to right: ▤ sidebar toggle, the active tab's address in mono
  (`databee://my-shop/db/wp_posts?post_type=page`; a click copies it; `· filtered` follows when a typed SQL
  filter applies, which no address holds; replaced by the provenance of the hovered or selected value), for a
  query tab its result summary after it,
  spacer, `presets wordpress · woocommerce` (the presets that apply to the current database; a click opens its
  Project page), `pending n` (a button to the tray when n > 0), `● live 2 s` in the accent while the
  active column is live (a click ends it). Plain text, no chips; the theme lives in Settings and the palette.
- **Column stack:** an object tab is a stack of columns. Enter or a click on a reference (or on another row's
  key, or the reference's › icon) opens its target as a new column right of the column it is in, closing any
  columns to the right of it; the ↗ icon moves the whole tab to the target instead. Columns show as panes side
  by side: at most **Panes side by side** (Settings → Appearance → Layout: 1, 2 or 3; default 2), and only as
  many as fit at 560px each (one always). The panes end at the newest column unless the active one lies further
  left; the other columns are hidden and live only in the trail. Value columns are panes too. While several
  panes show, the active one has a 2px accent line on top and the others are quiet: their accent leans toward
  graphite (`--accent-quiet`, so keys, links, the focused value's outline and `--sel` in them are muted), their
  background is the darker scheme token `--bg-quiet` and their content is at 85% opacity, so one pane and one strong focus
  ring stand out. A single pane is never quiet; `h`/`l` move it (to a hidden column too, which then
  shows), a click in a pane activates it; ⌥⌘← / ⌥⌘→ do the same from anywhere in the tab (the keyboard focus
  moves into the pane, also from the sidebar), but not while text is edited. Every column after the first has a
  close button (×) in its header, which pops back to the column left of it; ⇧⌘W does that for the active pane.
  The columns right of a closed one were drilled from it, so they close with it; the first column never closes
  as a pane (⌘W closes the tab). ⌥⌘↩ opens the active pane's row (a value column's: the row it came from) as a
  tab of its own, not a preview, and leaves the current tab as it is; a tab rooted at that row is reused. It is
  offered for every pane whose row is not the tab's first row. Back and forward restore the stack each address had.
- **Scrollbars:** see [Scrollbars](#scrollbars).
- **Wide tables:** document tables of related rows, events and changes scroll sideways in their own box with
  their header (`WideTable.tsx`, `.wide-table`); only that box scrolls, never the pane. A primary-key first
  column stays pinned on the opaque row background and carries the change mark (`.wide-table[data-pinned]`,
  `keyFirst` in `groups.tsx`); grids pin it the same way (`pinned` in `ResultsGrid.tsx`, `.grid[data-pinned]`).
  While scrolled a `--hairline` hairline marks its edge (`[data-scrolled]`); a revealed value stays right of it
  (`scroll-padding-left` on `.wide-table[data-pinned]`; `revealColumn` in grids, where `revealRow` also keeps the
  selected row below the sticky header). The pinned header cell sits above the other columns' resize handles.
- **Pane dividers:** a `--hairline` hairline between two panes, accent on hover and keyboard focus; dragging it (or ← / → while it has the focus)
  resizes the two panes next to it, never below 560px; a double-click makes all panes equal. The widths belong
  to the tab (not saved, not in history) and start equal again when the number of panes changes.
- **Maximize:** the ⤢ button in a pane's header (⇧⌘↩, `column.maximize`) shows only that pane, at the full
  width; the button (now ⤡, "Restore panes") or ⇧⌘↩ restores the panes, and `Esc` restores them before it
  closes any column. Drilling while maximized keeps the stack maximized on the new column; `h`/`l` and the trail
  switch the maximized pane. The trail stays. It is offered while a tab has several columns and Panes side by
  side is more than 1; a stack down to one column is no longer maximized.
- **Table and object in one tab:** an object belongs to its table. The table name in an object header and the
  table crumb of the trail show the whole table in the same tab (where its structure is too); back returns to
  the object with its columns. A table tab's history and an object tab's history are one: a tab moves between
  table and row in place, keeping its place in the tab bar.
- **Trail:** one line above an object tab's panes, in the UI font at the small size: the root row's table,
  then a crumb per column, `wp_wc_orders › order #4711 › user #12 › payment_token #7` (the entity name the rules
  give the row, else the table name, then `#key`; a value column shows its column name). The crumbs of the
  panes shown share a `--band` pill in `--text`, hidden ones are `--text-secondary`; the active column is the current
  location (semibold, its key in the accent). The table crumb shows the whole table in the tab; a column crumb
  makes its column active, showing a hidden one without closing any column. When the line doesn't fit, hidden
  crumbs fold into a "…" item whose menu lists them: first those between the root row and the panes, then the
  root row, then those right of the panes, then the table. Crumbs of shown panes never fold; only when nothing
is left to fold do names end in an ellipsis (`.trail[data-tight]`, `.trail-name`). A non-active crumb's `#key` is
`--text-muted` (`.trail-key`).
- **Value column:** Enter on a serialized value, or Enter in a grid cell with serialized data or long text,
  opens the value as a column: in an object tab the next column of the stack, in table and query tabs a
  column on the right of the tab. Its divider resizes it (drag, or ← / → while focused; never below 280px;
  by default 36% of the window, at least 420px); the width is saved per connection (`valueColumnWidth`) and a
  double-click on the divider goes back to the default. Its head names `table.column` and the row key, offers
  PHP/JSON or Raw, copy and close; the tree edits leaves (`edit_serialized`, queued as a cell edit through the
  pending tray) when the value's row has a single-column key. It reads its value again by the row's key (not
  its position, so a changed row order does not matter) on ⌘R, after an applied write, when its pane shows again
  after such a change, and on a table tab's Reload button. A row that is gone shows "Row `wp_options option_id =
  42` no longer exists" instead of the old text (no copy, no tree). While an edit queued from the column is
  pending, it keeps the edited text. There is no docked inspector.
- **⌥ peeks, one rule for all:** pressing ⌥ alone peeks the peekable value under the pointer (a reference, a
  timestamp, a serialized value, a secret, a changed cell). While ⌥ is held, moving onto another peekable value peeks that one;
  moving anywhere else keeps the peek open. Releasing ⌥ (or the window losing focus) closes it. One peek shows at
  a time.
- **Peek:** holding ⌥ over a reference, or with a reference focused, shows a `--control` overlay below it: head
  `table #key` with "⌥ peek · ↩ open", the target's [summary](#summary-line) as a two-column table (name in `--text-secondary`, value with its secondary text;
  one line per value, the card 320–560px wide by its content, a longer value ends in an ellipsis), footer
  `via customer_id → wp_users.ID · preset woocommerce`. A reference to a set (a table address, e.g. a guest
  order's `billing_email`) heads the card `wp_wc_orders · billing_email = x` and lists "N rows match" with up to
  5 rows (`#key` and summary, each opens its row on click), "N more · ↩ opens all" beyond them, and "no row
  matches" for none. The row the reference is stored in is left out of the set and the count ("N other rows
  match", "no other row matches"). Releasing ⌥ hides it; ↩ while it shows opens the target like Enter.
- **Shortcut overview:** `?` opens a dialog listing the bound commands of the scopes active at that moment,
  most specific scope first, with their key caps (Burrow's `ShortcutsDialog`; only its list scrolls); `?` or Esc closes it.

## Project page

A `project` tab (`databee://<slug>/<db>/?project`; the `project.open` command, palette `>Project`; the status
bar's preset text) answers two questions first: what did I change about the presets, and what looks
broken. Every rule per table sits one click further. Details and behavior:
[presets.md](presets.md#the-project-page). The patterns: VS Code's "Modified" settings with reset, Xcode's
build-setting levels, a Problems panel.

- **Header:** one compact row in `--fs-small`: `presets` in `--text-secondary`, a switch per preset (marker tables in its
  tooltip), `auto` in `--text-muted` or "back to auto", the prefix field with `suggested: wp_` in `--text-muted`, `accent` in
  `--text-secondary` with small swatches and "default (app accent: orange)" (the database's own accent replaces the app's
  while it is open: one hue per site shows which database is open), "Export as preset…" (a save panel), and on
  the right a segmented control **Overview | All rules**.
- **Overview**, two bands and a link:
  - **Your changes:** only the project's deviations from the presets, one row each: what in UI type and
    `--text-secondary` (`switched off reference · preset woocommerce · guest_orders`), the rule in mono with real names
    (a link to the table's Structure view; `· was …`, `· suggested …`, `· auto …`, `· off` in `--text-muted`), then
    edit and the undo ("reset", "remove", "switch off"). Empty: "No changes — this database uses the presets
    as shipped."
  - **Problems:** coverage counts on its own (`counting n of m references…` in the band, "Refresh
    coverage" on the right) but only problems show: `wp_woocommerce_order_items.order_id → wp_posts.ID: 1 of 3
    point nowhere (4713) · preset woocommerce` with "Open rows" (the table filtered to those rows) and "Open table"; failing
    anomaly queries too. Empty: "No problems found."
  - "All rules…" opens the per-table listing.
- **All rules:** a mono field "filter tables" with `n of m tables` in `--text-muted` and "Refresh coverage", then
  **tables:** a section band per table (chevron, mono table name, counts on the right), collapsible and
  remembered like document groups. Inside, small `--text-muted` captions (references, value styles, kinds) over mono
  rows with the row anatomy:
  - **References:** source column (`when …` in `--text-muted`), `→ target` (`where …`), origin in UI type
    (`project`, `preset woocommerce`, `inferred · same name · indexed`, `foreign key …`, plus `· edited in
    project`), coverage, a small switch, actions. Project and edited rows in primary text, preset and
    foreign-key rows in `--text-secondary`, inferred targets dashed, switched-off rows in `--text-muted` and struck through.
    Coverage counts on its own: `counting…`, then a 3rem bar (resolved in `--text-secondary`, 0 or NULL lighter) and
    `6 of 7`; `1 is 0 or NULL · unresolved 9` is the tooltip; `timed out`, or `off` / `not applied`.
  - A **referenced by** line in `--text-secondary`: the sources pointing at the table, struck through when off.
  - **Value styles:** column or meta key, match (`= 'wc-failed'`), color (its name in its `--style-*` color),
    origin, switch, actions. None by default.
  - **Kinds:** column or meta key, kind (`money · currency from currency`, `timestamp · unix`), origin.
  - **Entities and actions:** read-only `--text-secondary` lines `entity order where … · preset woocommerce`,
    `action mark_paid · row · preset woocommerce`.
- **Rule sheet:** forms open in a modal sheet styled like the palette (same width, pop animation): a head
  with the title (`edit reference`) and `from <opener>` in mono `--text-muted`, labelled fields in two columns
  (source and target as table and column selects, `when` as column `=` value, label), a foot with the live
  coverage line (`0 of 1 resolve`, the warning "no source value matches a target; the rule is probably wrong ·
  unresolved: …" in `--text-secondary`), Cancel `⎋` (`--text-secondary`) and Save to project `⌘↩` (accent). A Rust error shows in
  `--danger-text` small text under the field it names. ⎋ closes, ⌘↩ saves.
- Actions are plain accent text buttons separated by ` · `: edit, reset (an edited preset or inferred rule),
  remove (a project rule); no chips or icons.

## Structure view

A table tab's Structure view lists one row per column with everything that applies to it, in the
Project page's language. Details: [presets.md](presets.md#the-structure-view).

- **Columns grid:** `--fs-small` `--text-secondary` headers (name, type, keys, kind, references, value styles), then a row
  per column: the mono name in semibold, the mono type over a small `--text-muted` line `nullable · default NULL` (or `not null`, extras like `auto_increment`, the comment),
  key marks (`PK` badge, `UNI`/`idx` plus the index name and, past the first, the column's position), then
  stacked rule items. Each item is a mono main line (`timestamp · utc`, `→ wp_users.ID` with `(rows with …)` for the target's condition and `when this row has …` for the
  source's in `--text-muted`; a column referencing itself reads `→ other wp_wc_orders rows with the same billing_email`, `= 'pending' → yellow` in its `--style-*` color) over a small `--text-secondary` meta line: origin in UI type in
  `--text-muted` (`preset wordpress: *.*_gmt` names the glob that matched), coverage bar, small switch, actions.
  Switched-off rules and overridden kinds are struck through in `--text-muted`; inferred targets are dashed.
  Tracks are at least as wide as their content, a main line breaks only between its tokens (never inside a
  quoted value or after an arrow) and the meta line never breaks. A view narrower than 76rem (a container
  query on `.structure`) keeps name, type and keys on the row's first line and lists the kind, reference and
  value-style items below them, each group behind a small `--text-muted` label; empty groups are left out.
- **Column menu:** right-click or the `⋯` button: "Add reference…", "Add value style…", "Add kind…",
  separator, "Open rows". The forms open in the Project page's rule sheet.
- **Blocks below:** `--fs-small` uppercase `--text-secondary` headings: "meta keys · <meta table> (key → value)" with a
  line per rule (the key condition or scope in mono, then the rule item), "Referenced by" (rule items naming
  the source), "Entities" (name, `where`, `summary`, `created`, preset), "Actions" (name, scope, what it
  writes, preset), then the DDL with its copy button.

## Readout

The readout tab (`databee://<slug>/<db>/`) is the home of a database; connecting opens it and no other tab
(`connect` in `state/slices/session.ts`). It uses the full
width of the tab on `--panel-bg` and reads top to bottom, calm and scannable; SQL is provenance, never inline by
default. A header block like the object view's: the database as the title in mono, one meta line in `--text-secondary`
(host · prefix · presets · server version), then the value-pinned queries as a compact key/value list (query
title | value | source table in `--text-muted`). Then a collapsible section band per part (chevron, name, hint in
`--text-secondary`, count in `--text-muted`), remembered per database like the object view's groups:
- **needs attention** (anomalies), only while an anomaly's value is above 0: one card-like row per anomaly
  (`--window-bg`, rounded, 1px `--hairline`): the count large in mono and uncolored | the rule text as stored, with
  `preset · id` in `--text-muted` below | buttons "Show rows" and, when the preset offers one, the fix action's name
  (mono, accent), which opens the action sheet;
- **watched**, always (`no watched values` while empty; the band's hint says how to watch): one line per watched
  value, in the order they were added: its label (mono; opens the row once it is found) | the value as stored now, by its
  kind (an array or object as a tree, serialized data expandable) | where it is read, in `--text-muted`
  (`wp_options.option_value · option_name woocommerce-ppcp-data-common › merchant_country`) | a rename and a
  remove icon on hover. Renaming (`LabelField`, Burrow's `InlineText`): ↩ or blur saves, an empty label restores the default, ⎋ cancels; leaving the app keeps the field open. The field covers the label exactly, its padding and border reaching past it, so the row, the label column and the value keep their place. A value whose row, column or key is gone says `missing` in italic `--text-muted` and why;
  it never disappears. "Watch on readout" is in the context menu of every sourced grid cell, Document value
  and value tree node, and the `value.watch` / `object.watch` commands (no default key);
- **recently created**: one timeline of the newest rows across every entity with a `created` column, newest
  first. Above it a text toggle per entity (entity name and its count in the window, no fill or border: a shown
  entity's name in `--text`, a hidden one's in `--text-muted`, the table and count in `--text-muted`, `--fill-hover` on hover; a
  failed entity says `failed` in `--danger-text`, its error in the tooltip). A toggle shows or hides its entity in
  the timeline (all on by default); its
  chevron discloses the entity's table (opens it), preset and SQL. Each line: relative time in `--text-muted` (the
  stored value and its source column on hover) | entity in `--text-secondary` | the table's icon and `#key` in the accent | the
  [summary](#summary-line);
- **pinned**: count lines (count | title | SQL in `--text-muted`) and full-width row blocks; the band's hint says how
  to pin;
- **recently opened**: table in `--text-secondary` | the table's icon and `#key` in the accent | the summary | the relative
  time in `--text-muted`.

Every line opens its address and lights its table in the sidebar on hover; counts refresh after every apply.
A failed part or line shows its error in `--danger-text` in its place; the rest stands.

### Summary line

A row's summary (Rust's one summary rule) renders the same everywhere it shows: the object header, the peek's set matches,
the readout's timeline and recently opened rows (a single peeked row shows it as a name/value table). Each value is `name value`: the column or meta key in `--text-muted`,
then the value with its kind (`Value`, grid density); NULL shows as NULL, never dropped.

## Live mode, snapshots, compare

Changes show in the object itself (`data-row-change`, `.flash`, `.old`, the `changes` band), never in a
separate tool.

- **Live mode** (`w`) reads the active column's row again every few seconds (Settings → Queries → Live
  interval, default 2 s); the status bar shows `● live 2 s` in the accent at its right end.
- **A changed value** flashes once (`--cell` fading to transparent over 1.6 s), then keeps its old value next
  to it in `--text-muted`, struck through; its row gets a 3px accent mark on the left. A new row gets the same mark,
  and a new meta value shows `no row` struck through. A removed row stays where it was, in `--text-muted` and struck
  through, until `x` dismisses the marks of the column.
- **The change list** is a section band `changes` at the bottom of the column (`since live started` or
  `since snapshot <label> (2 h ago)`, `in key order within one poll`, the `x` key, the count), then rows of
  time, table, column or meta key (a row's key for a new or removed row) and `old → new` (old in `--text-muted`;
  `NULL`, `no row`). Lines are in the order they were seen; changes found by one poll have no order of their
  own, so they are listed by table, primary key and column. A line jumps to the value (the Document view, the
  value focused).
- **Table tabs** check the rows they show without live mode (Settings → Queries "Live check in table tabs",
  default on): every 4 s while the tab is active and the window has the focus, each shown row is read again by
  its primary key. Nothing on screen changes by itself. A changed row gets the 3px accent mark on its first
  cell (beside the selection ring when that cell is selected), each changed value an accent corner (top right, flashing once when first seen), a removed row stays in
  place in `--text-muted`, struck through. A bar above the grid counts them, `3 rows changed in the database ·
  Refresh` (`… and 1 row removed …`, or `1 row removed from the database` alone; `changesText` in
  `lib/tableCheck.ts`), with the accent mark on its left and `⌥ on a marked value shows old →
  new` at its right in `--text-muted`; Refresh reloads the page and clears the marks. ⌥ over a marked value opens a
  small `--control` overlay (`grid/ChangePeek.tsx`): the head "`<column>` changed in the database" (column mono,
  `--text-secondary`), then the shown value in `--text-muted` → the stored one, mono and wrapping (`.db-peek-values`, at most
  36rem, cut at `MAX_CHARS`). The table head says in `.hint` text when a tab does not check (`TableCheckHint`):
  `no live check · no primary key` (or `· the primary key is not readable as text`), `live check
  paused · pending changes` (until they are applied or discarded), `live check paused · connection lost` (until it is
  back), `live check stopped · Refresh to retry`.
  Editing a cell pauses it silently.
- **Snapshots:** `s` stores the active column's row (palette: "Snapshot saved query results…" stores the first
  1,000 rows of a saved query's tab, keyed by primary key). "Changes since snapshot…" (palette) lists the
  snapshots of the row or query, newest first, and draws the same marks and list against the one picked; in a
  saved query's tab the list sits under the results, and a line opens its row.
- **Compare** (`databee://…/<table>/<key>?compare=<key2>`, palette "Compare with another row…"): the column
  shows both rows side by side, each with its header, and marks every value and row that differs on both
  sides; nothing is struck through. A line on top says how many differences there are and how they align:
  groups by rule, meta rows by key, other rows by position.

## Keys

Defaults; every key is a rebindable command (Settings → Shortcuts, `keybindings.json`), declared with its
default in Rust's command catalog (`bus/catalog.rs`, [ADR 0036](adr/0036-commands-live-in-a-rust-catalog.md)),
which also gives the native menu items their keys. Bare keys fire only in
the `table` and `object` scopes (`commands/values.ts` for the value keys; `p` also in a query tab's results), never in inputs, the editor or dialogs. `Tab` is never bound: it moves the keyboard focus everywhere. The
column keys act only while the keyboard focus is in the stack (or nowhere), so the sidebar and the tab bar
keep their arrow keys; the ⌥⌘ and ⇧⌘ pane keys act from anywhere in an object tab, except while text is edited. A key and its arrow are two commands (`object.down`, `object.downArrow`), each
rebindable. Labels are written as macOS writes them, the same on the page and in the menu: modifiers in the
order ⌃⌥⇧⌘, then the key, `↩` for Enter and `Space` for the space bar (`⇧⌘K`, `⌥↩`).

Page keys run on Burrow's registry (`handlePageKeydown`, `keyVerdict`), which decides for every key press:

- **Window keys rest under an overlay.** While a sheet, popover, menu or the palette is open, only Settings, the
  shortcut overview and zoom run (`ABOVE_OVERLAYS` in `commands/index.ts`); every other key belongs to the
  overlay. Native menu items follow the same rule; `databee command` is deliberate and runs under an
  overlay too (`runNamedCommand`).
- **A held key never repeats a write.** Auto-repeat runs only the commands in `REPEATABLE` (zoom, back and
  forward, next and previous tab, the column stack's moves); for any other command the repeats are swallowed.
- **Return that confirms composed text is not a command.** A key press during IME composition is the input
  method's; text fields ignore that Enter too ([Inputs](#inputs)).
- **Esc closes the topmost overlay only**: a menu in a sheet before the sheet, a nested sheet before the one
  under it (Burrow's overlay registry, `isTopOverlay`). Only with no overlay open does Esc reach `columns.close`.
- Return or Space on a focused button, link or option activates it, even when a command is bound to that key.

| Key | Scope | Action |
|---|---|---|
| `⌘1` / `⌘2` | object | Document / Rows of the active column; focus stays on the same provenance (`object.viewDocument`, `object.viewRows`) |
| `j` / `k`, ↓ / ↑ | object | move the focused value in a Document column (an accent outline; the status bar shows its provenance when nothing is hovered); grids keep their arrow keys |
| `h` / `l`, ← / → | object | move the active column (a focused grid keeps ← / →) |
| `Enter` | object | drill into the focused reference or another row's key (next column), open serialized data as a value column (`object.drill`); grids handle Enter themselves: open the row as an object, a reference's target, a value column for serialized data or long text |
| `Esc` | global | restore a maximized stack, else close the rightmost column, a stack's or a tab's value column (`columns.close`); overlays, menus and inputs take `Esc` first |
| ⇧⌘↩ | object | maximize the active pane, or restore the panes (`column.maximize`) |
| ⌥⌘← / ⌥⌘→ | object | make the pane on the left / right active and focus it, from anywhere in the tab but not while text is edited (`column.focusLeft`, `column.focusRight`) |
| ⇧⌘W | object | close the active pane and the panes drilled from it (those to its right); the first column stays, ⌘W closes the tab (`column.close`) |
| ⌥⌘↩ | object | open the active pane's row (a value column's: the row it came from) as a new tab, not a preview; the current tab stays as it is (`column.openInTab`) |
| ⌘[ / ⌘] | global | back / forward through the active tab's address history (also the ← → toolbar buttons of table and object tabs); without history the keys stay with the editor |
| `⌥` (held) | object, grid | peek the hovered or focused reference; ↩ opens it (not a command) |
| `y` / `Y` / `e` / `f` | table, object | copy raw / copy as SQL condition / edit / filter by value (table grids: the `table` scope; documents and Rows grids: the `object` scope) |
| `r` | table, object | add a reference from this column or meta key: opens the Project page with the rule sheet prefilled (context menu: "Add reference…", "Kind…", "Style…") |
| `w` | object | live mode on/off for the active column (`object.live`) |
| `s` | object | take a snapshot of the active column's row, after a label prompt (`object.snapshot`) |
| `x` | object | dismiss the change marks of the active column (`object.dismissChanges`) |
| `p` | editor (focus in the results) | pin the tab's saved query: Not pinned, Count, Value or Rows(n) (`query.pin`) |
| ⌘⌫ / ⌘D / ⇧⌘⌫ | table | delete / duplicate the selected row, set the selected cell to NULL (queued for review; ⌘⌫ on a row already pending deletion takes the delete back); not in text fields or the editor |
| ⌘S | global, editor | `changes.apply` applies pending changes; with nothing pending, `query.save` (its fallback) saves the query tab |
| ⌘↩ / ⇧⌘↩ | editor | run the statement at the cursor / all statements |
| ⌘F | table | focus the table's `WHERE` filter |
| ⇧⌘F | db | focus the sidebar filter |
| ⌘K / ⌘P | global | palette / palette with `t:` (tables) |
| ⇧⌘P | global | switch connection or database: the palette with `c:` (`connection.switch`, also File menu) |
| ⌘T / ⌘W | global | new query tab / close the tab, or hide the window when no tab is open (`tabs.close`); DataBee keeps running until ⌘Q |
| ⌃Tab / ⌃⇧Tab | db | next / previous tab |
| ⌘R | global | refresh the current view |
| ⌘N / ⌘, | global | new connection / Settings |
| ⌘= / ⌘- / ⌘0 | global | zoom in / out / reset |
| ⌃⌘S | global | toggle the sidebar |
| `?` | global | shortcut overview |

Scopes are the registry's (`src/commands/index.ts`, `registerCoreScopes`): `global`, `db` under it, `table`
(a table tab) and `editor` (a query tab) under `db`, and `object` (an object tab) under `global`.

Menus are in Mac order (DataBee, File, Edit, View, Data, Go, Window, Help); Help holds Keyboard Shortcuts, Open
Log Folder and Show Data Folder. One binding per command (Settings → Shortcuts moves a taken key after
asking). Each Settings page can be opened by a command (`settings.<page>`, e.g. `databee command
settings.status`), also from the palette.

## Palette prefixes

The palette is the main navigation. Sections, in order: Recent, row hits, saved queries, Connections and Databases (`c:`), Tables, Commands. Row hits are
grouped in sections titled by what they are (`objects with id 4711`, `rows that reference 4711`) and render
with the value grammar: the table name (or `table.column`) in `--text-secondary`, `#key` in the accent, then the summary
values. Enter opens a hit in the current object tab's column stack (or a new object tab); ⌘↩ opens a new
tab; holding ⌥ peeks the selected hit. The footer lists the keys and the prefixes.

| Input | Result |
|---|---|
| `>` | commands |
| `t:orders` | tables |
| `#3297` | every object with that id across the entities, each with its table name, and the rows that reference it (incoming references and patterns). Without entities, the primary keys of every table under 1M estimated rows (the footer says so) |
| `@john` | entities whose rule marks them `people = true`, searched on their `search` and `search_exact` columns and meta keys |
| text of 6+ characters | values in the entities' `search` columns and non-key reference targets (external ids); shorter text matches only tables and commands |
| `q:` | saved queries: the project's, the global ones and the presets' pinned ones, with their origin |
| `c:` | switch connection (⇧⌘P): open sessions (the active one marked `current`, others `open`), then recent connections, each with its name, `host:port / database` and slug; then the active connection's databases (`current` marked). A database with its own accent has a dot in that hue before its name. Fuzzy: substring, else the characters in order within one field. Enter activates an open session, connects a recent one (asking for the password when needed; the other sessions stay open), or switches the database |
| `=value` | find everywhere: every `[[meta]]` value, the `[[find]]` sources and the entities' search columns, one section per table and column |
| `databee://…` | open the address |
