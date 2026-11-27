import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));

import type { Group } from "../../api";
import { installCommands, runCommand } from "../../commands";
import { connectedStore, text, value } from "../../test/fixtures";
import { objectDocument, orderAddress } from "../../test/objectFixtures";
import { RowsView } from "./RowsView";

const patternGroup = (id: string, table: string, cells: string[]): Group => ({
  id,
  table,
  via: { kind: "own" },
  shape: "rows",
  columns: ["c"],
  total: cells.length,
  rows: cells.map((cell) => ({ key: null, fields: [["c", value({ raw: text(cell) })]] })),
  capped: false,
  rowsAddress: null,
  error: null,
});

describe("RowsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore();
    installCommands();
  });

  describe("groups without a rows address", () => {
    const document = objectDocument({
      groups: [patternGroup("first", "wp_posts", ["first-a", "first-b"]), patternGroup("second", "wp_postmeta", ["second-a"])],
    });

    it.each([
      ["first-b", "c\nfirst-b"],
      ["second-a", "c\nsecond-a"],
    ])("copies the row of the group the selected cell %s is in", async (cell, tsv) => {
      render(<RowsView document={document} owner={orderAddress} focus={null} scrollTo={null} />);
      await userEvent.click(screen.getByText(cell));
      runCommand("row.copyTsv");
      await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(tsv));
    });
  });
});
