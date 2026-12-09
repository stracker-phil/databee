import { bindingOf, getPageCommand, listPageCommands } from "@burrow/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { useStore } from "../state/store";
import { CATALOG, catalogCommands, menuItemOf } from "./catalog";
import { installCommands, runCommand } from "./index";

const mocked = vi.mocked(api, true);

const pageIds = CATALOG.filter((info) => info.runs === "page").map((info) => info.id);
const pageHandlers = () => pageIds.map((id) => ({ id, run: vi.fn() }));

describe("catalogCommands", () => {
  beforeEach(() => vi.clearAllMocks());

  it("throws for a handler whose id is not in the catalog", () => {
    expect(() => catalogCommands([...pageHandlers(), { id: "no.such.command", run: vi.fn() }])).toThrow('Command "no.such.command" is missing from the catalog');
  });

  it("throws for a page command without a handler", () => {
    expect(() => catalogCommands(pageHandlers().slice(1))).toThrow(`Page command "${pageIds[0]}" has no handler`);
  });

  it("throws for a handler given to a command that runs in Rust", () => {
    expect(() => catalogCommands([...pageHandlers(), { id: "view.zoomIn", run: vi.fn() }])).toThrow('Command "view.zoomIn" runs in Rust; remove its page handler');
  });

  it("runs a Rust command through the api", async () => {
    const zoomIn = catalogCommands(pageHandlers()).find((command) => command.id === "view.zoomIn")!;
    await zoomIn.run();
    expect(mocked.runCommand).toHaveBeenCalledWith("view.zoomIn");
  });

  it("runs a page command through its handler instead of the api", async () => {
    const handlers = pageHandlers();
    await catalogCommands(handlers).find((command) => command.id === "tabs.close")!.run();
    expect(handlers.find((handler) => handler.id === "tabs.close")!.run).toHaveBeenCalled();
    expect(mocked.runCommand).not.toHaveBeenCalled();
  });

  describe("metadata from the catalog", () => {
    const command = (id: string) => catalogCommands(pageHandlers()).find((c) => c.id === id)!;

    it("takes title and binding from the catalog", () => {
      expect(command("tabs.close")).toMatchObject({ title: "Close tab or window", defaultBinding: "Mod+W" });
    });

    it("carries the command it is a fallback for", () => {
      expect(command("query.save").fallbackFor).toBe("changes.apply");
    });

    it("carries skipInText", () => {
      expect(command("row.delete").skipInText).toBe(true);
    });
  });
});

describe("menuItemOf", () => {
  it("returns the command's own id when it has a menu item of its own", () => {
    expect(menuItemOf("tabs.close")).toBe("tabs.close");
  });

  it("returns the id of the item a command shares", () => {
    expect(menuItemOf("object.copyRaw")).toBe("value.copyRaw");
  });

  it.each(["window.hide", "no.such.command"])("returns undefined for %s, which has no menu item", (id) => {
    expect(menuItemOf(id)).toBeUndefined();
  });
});

describe("installCommands", () => {
  beforeEach(() => vi.clearAllMocks());

  it("registers every command of the catalog", () => {
    installCommands();
    expect(listPageCommands().map((command) => command.id).sort()).toEqual(CATALOG.map((info) => info.id).sort());
  });

  it("runs a zoom command in Rust", () => {
    installCommands();
    expect(runCommand("view.zoomIn")).toBe(true);
    expect(mocked.runCommand).toHaveBeenCalledWith("view.zoomIn");
    expect(getPageCommand("view.zoomIn")?.title).toBe("Zoom in");
  });

  it("follows the store's keybindings after it ran", () => {
    installCommands();
    expect(bindingOf("tabs.new")).toBe("Mod+T");
    useStore.setState({ keybindings: { "tabs.new": "Mod+Shift+J" } });
    expect(bindingOf("tabs.new")).toBe("Mod+Shift+J");
    useStore.setState({ keybindings: {} });
    expect(bindingOf("tabs.new")).toBe("Mod+T");
  });
});
