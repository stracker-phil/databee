import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settings } from "../test/settings";
import { applyInitialScheme, applyMetrics, schemeChoice, useResolvedScheme, useSettingsLook } from "./theme";

const root = document.documentElement;

function stubSystemMode(dark: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: dark && query.includes("dark"),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

function resetRoot() {
  delete root.dataset.scheme;
  delete root.dataset.accent;
  root.removeAttribute("style");
}

describe("schemeChoice", () => {
  it.each([
    ["light", { light: "github-light", dark: "github-light" }],
    ["dark", { light: "nord", dark: "nord" }],
    ["system", { light: "github-light", dark: "nord" }],
  ] as const)("maps theme %s to a scheme per macOS mode", (theme, expected) => {
    expect(schemeChoice(settings({ theme, lightScheme: "github-light", darkScheme: "nord" }))).toEqual(expected);
  });

  it("falls back to the first scheme of its side for an unknown scheme id", () => {
    expect(schemeChoice(settings({ theme: "system", lightScheme: "removed-light", darkScheme: "removed-dark" }))).toEqual({ light: "ayu-light", dark: "ayu-mirage" });
  });

  it("uses the default schemes before settings load", () => {
    expect(schemeChoice(null)).toEqual({ light: "ayu-light", dark: "ayu-mirage" });
  });
});

describe("useResolvedScheme", () => {
  const resolved = (s: Parameters<typeof useResolvedScheme>[0]) => renderHook(() => useResolvedScheme(s)).result.current;

  it.each([
    ["dark", "ayu-mirage", true],
    ["light", "ayu-light", false],
    ["system", "ayu-light", false],
  ] as const)("picks the scheme for theme %s with a light system", (theme, id, dark) => {
    expect(resolved(settings({ theme }))).toEqual({ id, dark });
  });

  it("uses the chosen scheme of the active side", () => {
    expect(resolved(settings({ theme: "light", lightScheme: "ayu-mirage" }))).toEqual({ id: "ayu-mirage", dark: true });
  });

  it("falls back to the default scheme before settings load", () => {
    expect(resolved(null)).toEqual({ id: "ayu-light", dark: false });
  });
});

describe("useSettingsLook", () => {
  beforeEach(resetRoot);
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["dark", false, "ayu-mirage"],
    ["light", true, "ayu-light"],
    ["system", true, "ayu-mirage"],
    ["system", false, "ayu-light"],
  ] as const)("sets the scheme for theme %s with system dark %s", (theme, systemDark, scheme) => {
    stubSystemMode(systemDark);
    renderHook(() => useSettingsLook(settings({ theme })));
    expect(root.dataset.scheme).toBe(scheme);
  });

  it("sets the scheme to the fallback when the saved scheme id is unknown", () => {
    stubSystemMode(true);
    renderHook(() => useSettingsLook(settings({ theme: "dark", darkScheme: "removed-dark" })));
    expect(root.dataset.scheme).toBe("ayu-mirage");
  });

  it("sets the accent from the settings", () => {
    renderHook(() => useSettingsLook(settings({ accent: "gold" })));
    expect(root.dataset.accent).toBe("gold");
  });

  it("prefers the accent passed in over the settings' accent", () => {
    renderHook(() => useSettingsLook(settings({ accent: "gold" }), "teal"));
    expect(root.dataset.accent).toBe("teal");
  });

  it("keeps the remembered look while the settings are loading, also for the next window", () => {
    stubSystemMode(false);
    renderHook(() => useSettingsLook(settings({ theme: "dark", darkScheme: "nord", accent: "gold" }))).unmount();
    resetRoot();

    renderHook(() => useSettingsLook(null)).unmount();
    expect(root.dataset.scheme).toBe("nord");
    expect(root.dataset.accent).toBe("gold");

    resetRoot();
    applyInitialScheme();
    expect(root.dataset.scheme).toBe("nord");
    expect(root.dataset.accent).toBe("gold");
  });

  it("applies the metrics once settings are loaded", () => {
    const { rerender } = renderHook(({ s }) => useSettingsLook(s), { initialProps: { s: null as ReturnType<typeof settings> | null } });
    expect(root.style.getPropertyValue("--pad")).toBe("");
    rerender({ s: settings({ rowPadding: 4 }) });
    expect(root.style.getPropertyValue("--pad")).toBe("8px");
  });
});

describe("applyInitialScheme", () => {
  beforeEach(resetRoot);
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [false, "ayu-light"],
    [true, "ayu-mirage"],
  ])("puts the default scheme for system dark %s on the page when no look is remembered", (systemDark, scheme) => {
    stubSystemMode(systemDark);
    applyInitialScheme();
    expect(root.dataset.scheme).toBe(scheme);
  });

  it("puts the look an earlier window showed on the page", () => {
    stubSystemMode(true);
    renderHook(() => useSettingsLook(settings({ theme: "light", lightScheme: "github-light", accent: "teal" }))).unmount();
    resetRoot();

    applyInitialScheme();

    expect(root.dataset.scheme).toBe("github-light");
    expect(root.dataset.accent).toBe("teal");
  });
});

describe("applyMetrics", () => {
  beforeEach(resetRoot);

  it.each([
    [1, "1px"],
    [2, "3px"],
    [3, "5px"],
    [4, "8px"],
  ])("maps row padding %i to --pad %s", (rowPadding, pad) => {
    applyMetrics(settings({ rowPadding }));
    expect(root.style.getPropertyValue("--pad")).toBe(pad);
  });

  it("sets the UI and data sizes independently", () => {
    applyMetrics(settings({ uiFontSize: 15, dataFontSize: 11 }));
    expect(root.style.getPropertyValue("--ui-font-size")).toBe("15px");
    expect(root.style.getPropertyValue("--data-font-size")).toBe("11px");
  });

  it("puts a custom mono font in front of the bundled one", () => {
    applyMetrics(settings({ fontMono: "Fira Code" }));
    expect(root.style.getPropertyValue("--font-mono")).toContain('"Fira Code"');
  });

  it("removes the font override when the font is cleared", () => {
    applyMetrics(settings({ fontMono: "Fira Code", fontUi: "Inter" }));
    applyMetrics(settings({ fontMono: null, fontUi: null }));
    expect(root.style.getPropertyValue("--font-mono")).toBe("");
    expect(root.style.getPropertyValue("--font-ui")).toBe("");
  });
});
