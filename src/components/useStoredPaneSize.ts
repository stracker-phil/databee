import { usePaneSize } from "@burrow/ui";
import type { PaneSize } from "../api";
import { selectActiveSession, useStore } from "../state/store";

/** Burrow's pane size for a `Splitter`, stored per connection. */
export function useStoredPaneSize(pane: PaneSize, fallback: number, min: number, max: number) {
  const session = useStore(selectActiveSession);
  const stored = useStore((s) => (session ? s.uiState[session.identity]?.[pane] : null));
  return usePaneSize({
    stored,
    fallback,
    min,
    max,
    onStore: (px) => {
      if (session) useStore.getState().setPaneSize(session.identity, pane, px);
    },
  });
}
