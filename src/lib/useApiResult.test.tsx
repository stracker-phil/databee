import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useApiResult } from "./useApiResult";

const appError = { kind: "database", message: "boom", code: "1064", account: null };

describe("useApiResult", () => {
  it("stays loading and does not fetch while the key is null", () => {
    const fetcher = vi.fn(() => Promise.resolve("x"));
    const { result } = renderHook(() => useApiResult(null, fetcher));
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ state: "loading", data: null });
  });

  it("goes from loading to loaded with the data", async () => {
    let resolve!: (v: string) => void;
    const { result } = renderHook(() => useApiResult("a", () => new Promise<string>((res) => (resolve = res))));
    expect(result.current).toMatchObject({ state: "loading", data: null, error: null });
    await act(async () => resolve("A"));
    expect(result.current).toMatchObject({ state: "loaded", data: "A", error: null });
  });

  it("fails with an AppError as it was rejected and hands it to onError", async () => {
    const onError = vi.fn();
    const { result } = renderHook(() => useApiResult("a", vi.fn().mockRejectedValue(appError), { onError }));
    await waitFor(() => expect(result.current.state).toBe("failed"));
    expect(result.current.error).toEqual(appError);
    expect(onError).toHaveBeenCalledWith(appError);
  });

  it.each([
    ["an Error", new Error("socket closed"), "socket closed"],
    ["a string", "disk full", "disk full"],
  ])("turns a rejection with %s into an AppError", async (_name, rejection, message) => {
    const onError = vi.fn();
    const { result } = renderHook(() => useApiResult("a", vi.fn().mockRejectedValue(rejection), { onError }));
    await waitFor(() => expect(result.current.state).toBe("failed"));
    expect(result.current.error).toEqual({ kind: "io", message, code: null, account: null });
    expect(onError).toHaveBeenCalledWith(result.current.error);
  });
});
