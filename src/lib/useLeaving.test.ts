import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLeaving } from "./useLeaving";

const setup = () => renderHook<{ shown: string | null; leaving: boolean }, { v: string | null }>(({ v }) => useLeaving(v), { initialProps: { v: "a" } });

describe("useLeaving", () => {
  afterEach(() => {
    document.documentElement.style.removeProperty("--motion-base");
    vi.useRealTimers();
  });

  it("shows the value while it is set", () => {
    const { result } = renderHook(() => useLeaving("a"));
    expect(result.current).toEqual({ shown: "a", leaving: false });
  });

  describe("without a motion duration", () => {
    it("hides at once when the value turns null", () => {
      const { result, rerender } = setup();
      rerender({ v: null });
      expect(result.current).toEqual({ shown: null, leaving: false });
    });
  });

  describe("with a motion duration", () => {
    beforeEach(() => {
      document.documentElement.style.setProperty("--motion-base", "150ms");
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    it("keeps the last value, leaving, until the duration has passed", async () => {
      const { result, rerender } = setup();
      rerender({ v: null });
      expect(result.current).toEqual({ shown: "a", leaving: true });

      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(result.current.shown).toBe("a");

      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(result.current).toEqual({ shown: null, leaving: false });
    });

    it("cancels the exit when a new value arrives meanwhile", async () => {
      const { result, rerender } = setup();
      rerender({ v: null });
      rerender({ v: "b" });
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(result.current).toEqual({ shown: "b", leaving: false });
    });
  });
});
