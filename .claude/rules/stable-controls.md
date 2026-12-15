# Stable controls

UI changes follow [docs/ux.md → Stable controls](../../docs/ux.md#stable-controls) and
[Motion](../../docs/ux.md#motion):

- A click never changes what is under the cursor; clicking the same spot again does the same thing again.
- Lists and pickers keep their order while open; toggling an item changes only its box or switch.
- Toggles keep their size (state by color, not by an added icon); optional buttons keep their slot.
- Hovering never moves anything: hover changes color only, never layout, scroll position or order.
- What appears fades in (`usePresence`); what moves glides (`useGlide`, `useListGlide`); height animates
  (`useHeightGlide`), all from `@burrow/ui`; nothing jumps from one state to another. Durations are
  `src/styles/motion.css` tokens. Folding into "…" follows the window width only.

Before finishing a UI change, click every new or changed control twice in the debug app, run
`scripts/dev/e2e.sh`, and check that nothing beside it moved.
