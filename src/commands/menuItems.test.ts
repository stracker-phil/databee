import { MenuHost, setPageCommandErrorHandler, setUsageRecorder, type UsageEvent } from "@burrow/ui";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { showContextMenu, type MenuItem } from "../components/ContextMenu";
import { connectedStore, tableTab } from "../test/fixtures";
import { installCommands } from "./index";
import { commandItem } from "./menuItems";

function openWith(item: MenuItem) {
  render(createElement(MenuHost));
  act(() => showContextMenu({ x: 10, y: 10 }, [item]));
}

const choose = (name: string) => userEvent.click(screen.getByRole("menuitem", { name }));

describe("commandItem", () => {
  let events: UsageEvent[];

  beforeEach(() => {
    vi.clearAllMocks();
    events = [];
    connectedStore({ tabs: [tableTab()] });
    installCommands();
    setUsageRecorder((event) => events.push(event));
  });

  it.each([
    ["with its own action", { action: () => {} }],
    ["running the command itself", {}],
  ])("records the command once as chosen from a context menu, %s", async (_case, options) => {
    openWith(commandItem("help.shortcuts", options));
    await choose("Keyboard shortcuts");
    expect(events.filter((event) => event.event === "command")).toEqual([{ event: "command", id: "help.shortcuts", via: "context" }]);
  });

  it.each([
    [
      "throws",
      () => {
        throw new Error("refused");
      },
    ],
    ["rejects", () => Promise.reject(new Error("refused"))],
  ])("hands the error of an action that %s to the command error handler", async (_case, action) => {
    const failures: [string, string][] = [];
    setPageCommandErrorHandler((error, command) => failures.push([command.id, (error as Error).message]));
    openWith(commandItem("help.shortcuts", { action }));
    await choose("Keyboard shortcuts");
    await waitFor(() => expect(failures).toEqual([["help.shortcuts", "refused"]]));
  });

  it("refuses an id no command has", () => {
    expect(() => commandItem("no.such.command")).toThrow('Unknown command "no.such.command"');
  });
});
