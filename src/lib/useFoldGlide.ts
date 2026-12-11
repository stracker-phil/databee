import { type RefObject, useLayoutEffect, useRef } from "react";
import { motionMs, useHeightGlide } from "@burrow/ui";

function partsOf(container: HTMLElement): Set<Element> {
  const parts = new Set<Element>();
  for (const group of container.children) for (const part of group.children) parts.add(part);
  return parts;
}

/**
 * The groups inside `container` (its children) glide to their new height when `folds` changes, and what an
 * expanding group adds (its rows) fades in instead of being uncovered by the clip.
 */
export function useFoldGlide(container: RefObject<HTMLElement | null>, folds: unknown) {
  useHeightGlide(container, folds);
  const shownFolds = useRef(folds);
  const shownParts = useRef<Set<Element> | null>(null);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const folded = shownFolds.current !== folds;
    shownFolds.current = folds;
    const before = shownParts.current;
    const now = partsOf(element);
    shownParts.current = now;
    const ms = motionMs("--motion-base");
    if (!folded || !before || ms === 0) return;
    const easing = getComputedStyle(document.documentElement).getPropertyValue("--ease-out").trim() || "ease-out";
    for (const part of now) {
      if (before.has(part) || !(part instanceof HTMLElement) || typeof part.animate !== "function") continue;
      part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing });
    }
  });
}
