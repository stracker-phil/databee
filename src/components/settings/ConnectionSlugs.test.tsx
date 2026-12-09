import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));

import { api, type RecentConnection } from "../../api";
import { useStore } from "../../state/store";
import { connectedStore, session } from "../../test/fixtures";
import { ConnectionSlugs } from "./ConnectionSlugs";

const mocked = vi.mocked(api, true);

const recent = (patch: Partial<RecentConnection> = {}): RecentConnection => ({
  identity: session.identity,
  account: session.account,
  spec: session.spec,
  lastUsed: new Date().toISOString(),
  slug: session.slug,
  ...patch,
});

const blog = recent({ identity: "root@127.0.0.1:52959/db", spec: { ...session.spec, name: "Blog", port: 52959 }, slug: "blog" });

describe("ConnectionSlugs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore();
    mocked.listRecents.mockResolvedValue([recent(), blog]);
  });

  it("lists every saved connection with its slug", async () => {
    render(<ConnectionSlugs />);
    expect(await screen.findByLabelText("Shop")).toHaveValue("shop");
    expect(screen.getByLabelText("Blog")).toHaveValue("blog");
  });

  it("shows the Addresses section with a note and no fields without saved connections", async () => {
    mocked.listRecents.mockResolvedValue([]);
    render(<ConnectionSlugs />);
    const region = screen.getByRole("region", { name: "Addresses" });
    expect(await within(region).findByText("No saved connections yet.")).toBeInTheDocument();
    expect(within(region).queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("renames the connection when the slug is committed", async () => {
    render(<ConnectionSlugs />);
    const field = await screen.findByLabelText("Shop");
    await userEvent.clear(field);
    await userEvent.type(field, " store {Enter}");
    expect(mocked.renameConnectionSlug).toHaveBeenCalledWith(session.identity, "store");
    expect(useStore.getState().sessions[0].slug).toBe("store");
  });

  it("shows the new slug in the address once the rename is saved", async () => {
    render(<ConnectionSlugs />);
    const field = await screen.findByLabelText("Shop");
    await userEvent.clear(field);
    await userEvent.type(field, "store{Enter}");
    expect(await screen.findByText(/databee:\/\/store\//)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the typed slug with Rust's message below when the rename is refused", async () => {
    mocked.renameConnectionSlug.mockRejectedValueOnce({ kind: "invalid", message: "Slug is taken", code: null, account: null });
    render(<ConnectionSlugs />);
    const field = await screen.findByLabelText("Shop");
    await userEvent.clear(field);
    await userEvent.type(field, "blog{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Slug is taken");
    expect(field).toHaveValue("blog");
    expect(useStore.getState().sessions[0].slug).toBe("shop");
  });

  it("brings the saved slug back on Escape after a refusal", async () => {
    mocked.renameConnectionSlug.mockRejectedValueOnce({ kind: "invalid", message: "Slug is taken", code: null, account: null });
    render(<ConnectionSlugs />);
    const field = await screen.findByLabelText("Shop");
    await userEvent.clear(field);
    await userEvent.type(field, "blog{Enter}");
    await screen.findByRole("alert");
    await userEvent.keyboard("{Escape}");
    expect(field).toHaveValue("shop");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("restores the saved slug instead of renaming to an empty one", async () => {
    render(<ConnectionSlugs />);
    const field = await screen.findByLabelText("Shop");
    await userEvent.clear(field);
    await userEvent.type(field, "{Enter}");
    expect(field).toHaveValue("shop");
    expect(mocked.renameConnectionSlug).not.toHaveBeenCalled();
  });
});
