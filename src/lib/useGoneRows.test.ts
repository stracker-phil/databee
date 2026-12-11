import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useGoneRows, withGone } from "./useGoneRows";

const keyOf = (s: string) => s;
const keys = (rows: { item: string; gone: boolean }[]) => rows.map((r) => `${r.item}${r.gone ? "*" : ""}`);

describe("withGone", () => {
  it("returns the items as not gone when nothing is gone", () => {
    expect(keys(withGone(["a", "b"], [], keyOf))).toEqual(["a", "b"]);
  });

  it("puts a gone item back at the index it had", () => {
    expect(keys(withGone(["a", "c"], [{ item: "b", at: 1 }], keyOf))).toEqual(["a", "b*", "c"]);
  });

  it("appends a gone item whose index is past the end", () => {
    expect(keys(withGone(["a"], [{ item: "z", at: 5 }], keyOf))).toEqual(["a", "z*"]);
  });

  it("does not duplicate a gone item that is still among the items", () => {
    expect(keys(withGone(["a", "b", "c"], [{ item: "b", at: 1 }], keyOf))).toEqual(["a", "b*", "c"]);
  });

  it("restores several gone items in their original order", () => {
    const gone = [
      { item: "c", at: 2 },
      { item: "a", at: 0 },
    ];
    expect(keys(withGone(["b", "d"], gone, keyOf))).toEqual(["a*", "b", "c*", "d"]);
  });
});

describe("useGoneRows", () => {
  it("keeps a marked row in place, gone, while the items no longer hold it", () => {
    const { result, rerender } = renderHook(({ items }) => useGoneRows(items, keyOf), { initialProps: { items: ["a", "b", "c"] } });
    act(() => result.current.markGone("b"));
    rerender({ items: ["a", "c"] });
    expect(keys(result.current.rows)).toEqual(["a", "b*", "c"]);
  });

  it("drops gone rows when the pointer leaves the list", () => {
    const { result, rerender } = renderHook(({ items }) => useGoneRows(items, keyOf), { initialProps: { items: ["a", "b"] } });
    act(() => result.current.markGone("a"));
    rerender({ items: ["b"] });
    act(() => result.current.listProps.onMouseLeave());
    expect(keys(result.current.rows)).toEqual(["b"]);
  });

  it("shows a restored row as normal again", () => {
    const { result } = renderHook(() => useGoneRows(["a", "b"], keyOf));
    act(() => result.current.markGone("a"));
    expect(keys(result.current.rows)).toEqual(["a*", "b"]);
    act(() => result.current.restore("a"));
    expect(keys(result.current.rows)).toEqual(["a", "b"]);
  });

  it("does not duplicate a row marked gone twice, and one restore brings it back", () => {
    const { result } = renderHook(() => useGoneRows(["a", "b"], keyOf));
    act(() => result.current.markGone("a"));
    act(() => result.current.markGone("a"));
    expect(keys(result.current.rows)).toEqual(["a*", "b"]);
    act(() => result.current.restore("a"));
    expect(keys(result.current.rows)).toEqual(["a", "b"]);
  });

  it("ignores marking an item that is not shown", () => {
    const { result } = renderHook(() => useGoneRows(["a"], keyOf));
    act(() => result.current.markGone("x"));
    expect(keys(result.current.rows)).toEqual(["a"]);
  });
});
