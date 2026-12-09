import { resolveSettingsTarget, searchSettings } from "@burrow/ui";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installCommands } from "../commands";
import { registerSettingsPage, settingsPages, useSettingsPagesVersion, type RegisteredSettingsPage } from "./settingsPages";

const page = (patch: Partial<RegisteredSettingsPage> & Pick<RegisteredSettingsPage, "id">): RegisteredSettingsPage => ({
  title: patch.id,
  group: "Test Group",
  component: () => null,
  ...patch,
});

const idsIn = (group: string) => settingsPages().filter((p) => p.group === group).map((p) => p.id);
const hitIds = (query: string) => searchSettings(settingsPages(), query).map(({ page: hit, row }) => row?.id ?? hit.id);

describe("settingsPages", () => {
  it("lists the core pages by group in nav order, each group by its pages' order", () => {
    const ids = settingsPages().map((p) => p.id);
    expect(ids.slice(0, 7)).toEqual(["appearance", "shortcuts", "queries", "display", "connections", "status", "about"]);
    expect(idsIn("Interface")).toEqual(["appearance", "shortcuts"]);
    expect(idsIn("System")).toEqual(["status", "about"]);
  });

  it("puts groups it does not know after the known ones, by name", () => {
    registerSettingsPage(page({ id: "zeta-page", group: "Zeta" }));
    registerSettingsPage(page({ id: "alpha-page", group: "Alpha" }));
    const ids = settingsPages().map((p) => p.id);
    expect(ids.indexOf("about")).toBeLessThan(ids.indexOf("alpha-page"));
    expect(ids.indexOf("alpha-page")).toBeLessThan(ids.indexOf("zeta-page"));
  });

  it("orders a group's pages by `order`, then pages without one by title", () => {
    registerSettingsPage(page({ id: "o-second", group: "Order Group", title: "Second", order: 2 }));
    registerSettingsPage(page({ id: "o-beta", group: "Order Group", title: "Beta" }));
    registerSettingsPage(page({ id: "o-first", group: "Order Group", title: "First", order: 1 }));
    registerSettingsPage(page({ id: "o-alpha", group: "Order Group", title: "Alpha" }));
    expect(idsIn("Order Group")).toEqual(["o-first", "o-second", "o-alpha", "o-beta"]);
  });

  it("keeps one page per id, the later registration", () => {
    registerSettingsPage(page({ id: "twice", title: "Old" }));
    registerSettingsPage(page({ id: "twice", title: "New" }));
    const same = settingsPages().filter((p) => p.id === "twice");
    expect(same.map((p) => p.title)).toEqual(["New"]);
  });

  it("re-renders a subscriber when a page is registered", () => {
    const { result } = renderHook(() => useSettingsPagesVersion());
    const before = result.current;
    act(() => registerSettingsPage(page({ id: "late-page" })));
    expect(result.current).toBeGreaterThan(before);
  });
});

describe("where an id leads", () => {
  it.each([
    ["a page id", "status", "status", undefined],
    ["a row id", "queries-row-limit", "queries", "queries-row-limit"],
    ["a group id", "connections-addresses", "connections", "connections-addresses"],
    ["a row id on the Status page", "status-log-level", "status", "status-log-level"],
  ])("%s opens its page", (_what, id, expectedPage, expectedRow) => {
    expect(resolveSettingsTarget(settingsPages(), id)).toEqual({ page: expectedPage, ...(expectedRow && { row: expectedRow }) });
  });

  it("opens the Shortcuts page at the row of a command", () => {
    installCommands();
    expect(resolveSettingsTarget(settingsPages(), "shortcut:palette.open")).toEqual({ page: "shortcuts", row: "shortcut:palette.open" });
  });

  it.each([["an unknown id", "no-such-page"], ["no id", undefined]])("opens the first page for %s", (_what, id) => {
    expect(resolveSettingsTarget(settingsPages(), id)?.page).toBe("appearance");
  });

  it("reads rows a page gives as a getter when asked, so they follow other state", () => {
    let titles = ["First"];
    registerSettingsPage({ ...page({ id: "test-dynamic" }), get rows() { return titles.map((title) => ({ id: `dyn-${title}`, title })); } });
    expect(resolveSettingsTarget(settingsPages(), "dyn-Second")?.page).toBe("appearance");
    titles = ["First", "Second"];
    expect(resolveSettingsTarget(settingsPages(), "dyn-Second")).toEqual({ page: "test-dynamic", row: "dyn-Second" });
  });

  it("leads to a row of a page registered later", () => {
    registerSettingsPage(page({ id: "test-search", rows: [{ id: "test-search-row", title: "Zebra stripes" }] }));
    expect(resolveSettingsTarget(settingsPages(), "test-search-row")).toEqual({ page: "test-search", row: "test-search-row" });
    expect(hitIds("zebra")).toContain("test-search-row");
  });
});

describe("the search over the registered pages", () => {
  it("finds a row by its title, on its page", () => {
    const [first] = searchSettings(settingsPages(), "dark scheme");
    expect(first.page.id).toBe("appearance");
    expect(first.row).toMatchObject({ id: "appearance-dark-scheme", title: "Dark scheme" });
  });

  it("finds a page by its group name", () => {
    expect(hitIds("database")).toEqual(expect.arrayContaining(["queries", "display", "connections"]));
  });

  it("finds rows by a keyword they do not show", () => {
    expect(hitIds("typeface")).toEqual(expect.arrayContaining(["appearance-font-ui", "appearance-font-mono"]));
  });

  it("finds the log level row on Status by 'logging'", () => {
    expect(hitIds("logging")).toContain("status-log-level");
  });

  it("finds a shortcut by its command id", () => {
    installCommands();
    expect(hitIds("view.sidebar")).toContain("shortcut:view.sidebar");
  });

  it("finds nothing for text that matches nothing", () => {
    expect(searchSettings(settingsPages(), "zzzz")).toEqual([]);
  });
});
