import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { installCommands } from "../commands";
import { openOrder, stubDocuments } from "../test/columnFixtures";
import { collectAnchors, findAnchor } from "../stage/anchors";
import { connectedStore } from "../test/fixtures";

const mocked = vi.mocked(api, true);
const questionMark = "{Shift>}?{/Shift}";

describe("ShortcutsDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [] });
    installCommands();
    stubDocuments(mocked);
  });

  it("lists the object commands with their key caps on an object tab and closes on a second press", async () => {
    await openOrder();
    await userEvent.keyboard(questionMark);

    const dialog = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    const section = within(dialog).getByRole("region", { name: "Object" });
    const row = within(section).getByText("Focus the next value").parentElement!;
    expect(within(row).getByText("J")).toBeInTheDocument();

    await userEvent.keyboard(questionMark);
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).not.toBeInTheDocument();
  });

  it("exposes the Close button to Stage as shortcuts:close", async () => {
    await openOrder();
    await userEvent.keyboard(questionMark);
    const close = await screen.findByRole("button", { name: "Close" });
    const layout = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, width: 80, height: 24, top: 0, left: 0, right: 80, bottom: 24, toJSON: () => ({}) });
    try {
      expect(collectAnchors().find((a) => a.id === "shortcuts:close")).toMatchObject({ role: "button", label: "Close" });
      expect(findAnchor("shortcuts:close")).toBe(close);
      expect(collectAnchors().map((a) => a.id)).toContain("dialog");
    } finally {
      layout.mockRestore();
    }
  });

  it("closes with the Close button", async () => {
    await openOrder();
    await userEvent.keyboard(questionMark);
    await userEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).not.toBeInTheDocument();
  });
});
