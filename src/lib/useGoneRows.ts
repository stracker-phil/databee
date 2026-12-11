import { useState } from "react";

export interface ShownRow<T> {
  item: T;
  gone: boolean;
}

interface Gone<T> {
  item: T;
  at: number;
}

/** `items` with the gone ones back at the places they were shown at. */
export function withGone<T>(items: readonly T[], gone: readonly Gone<T>[], keyOf: (item: T) => string): ShownRow<T>[] {
  const goneKeys = new Set(gone.map((g) => keyOf(g.item)));
  const rows: ShownRow<T>[] = items.filter((item) => !goneKeys.has(keyOf(item))).map((item) => ({ item, gone: false }));
  for (const g of [...gone].sort((a, b) => a.at - b.at)) rows.splice(Math.min(g.at, rows.length), 0, { item: g.item, gone: true });
  return rows;
}

/** A row the page removed keeps its place, grayed, until the pointer leaves the list (ux.md → Stable controls):
 *  spread `listProps` on the list, call `markGone` when the removal starts and `restore` if it fails. */
export function useGoneRows<T>(items: readonly T[], keyOf: (item: T) => string) {
  const [gone, setGone] = useState<Gone<T>[]>([]);
  const rows = withGone(items, gone, keyOf);
  const markGone = (item: T) => {
    const at = rows.findIndex((row) => keyOf(row.item) === keyOf(item));
    if (at >= 0 && !rows[at].gone) setGone((list) => [...list, { item, at }]);
  };
  const restore = (item: T) => setGone((list) => list.filter((g) => keyOf(g.item) !== keyOf(item)));
  const listProps = { onMouseLeave: () => setGone([]) };
  return { rows, markGone, restore, listProps };
}
