import { act, screen } from "@testing-library/react";
import { Fragment, createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { address } from "../lib/address";
import { askConfirm, askPrompt } from "../lib/questions";
import { resetStore, useStore } from "../state/store";
import { renderWithHosts } from "../test/render";
import { connectedStore, readoutTab, session } from "../test/fixtures";
import { activeObject, objectDocument, orderAddress } from "../test/objectFixtures";
import { stageState, stageUi } from "./state";

describe("stageState readout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("names the database of the active readout tab", () => {
    const tab = readoutTab();
    connectedStore({ tabs: [tab] });
    expect(stageState()).toMatchObject({ tab: "readout: readout", readout: "db" });
  });

  it("reports no readout while another tab is active", () => {
    connectedStore();
    expect(stageState().readout).toBeUndefined();
  });
});

describe("stageState dialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore();
  });

  it("reports no dialog while nothing is open", () => {
    expect(stageState().dialog).toBeNull();
  });

  it("names a question sheet by its kind while it is open", async () => {
    renderWithHosts(createElement(Fragment));
    act(() => void askConfirm({ title: "Remove Shop?", text: "Its snapshots go too.", action: "Remove" }));
    await screen.findByRole("alertdialog");
    expect(stageState().dialog).toBe("confirm");
  });

  it("names a prompt sheet by its kind while it is open", async () => {
    renderWithHosts(createElement(Fragment));
    act(() => void askPrompt({ title: "Save query as", action: "Save" }));
    await screen.findByRole("textbox", { name: "Save query as" });
    expect(stageState().dialog).toBe("prompt");
  });
});

describe("stageState object", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api, true).document.mockResolvedValue(objectDocument());
    connectedStore({ tabs: [] });
    useStore.getState().openObject(orderAddress);
  });

  const objectLine = () => stageState().object;

  it("names the column and the stack size once the stack holds several columns", () => {
    useStore.getState().drill(activeObject().id, 0, address(session.slug, "db", { kind: "row", table: "wp_users", key: "12" }));
    expect(objectLine()).toMatch(/ · column 2 of 2$/);
  });

  it("adds maximized to the line while a pane is maximized", () => {
    useStore.getState().drill(activeObject().id, 0, address(session.slug, "db", { kind: "row", table: "wp_users", key: "12" }));
    useStore.getState().toggleMaximized(activeObject().id);
    expect(objectLine()).toMatch(/ · column 2 of 2 · maximized$/);
  });

  it("names only the address for a single column", () => {
    expect(objectLine()).toBe("databee://shop/db/wp_wc_orders/4711 (document)");
  });
});

describe("stageUi sidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
  });

  it("is open by default in the database view", () => {
    connectedStore();
    expect(stageUi().sidebar).toBe("open");
  });

  it("is closed after the sidebar is toggled away", () => {
    connectedStore();
    useStore.getState().toggleSidebar();
    expect(stageUi().sidebar).toBe("closed");
  });
});
