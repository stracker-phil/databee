import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import type { DecodedValue, ValueChild, ValueNode } from "../api";
import { installCommands } from "../commands";
import { useStore } from "../state/store";
import { connectedStore, tableTab } from "../test/fixtures";
import { renderWithHosts as render } from "../test/render";
import { ValueTree } from "./ValueTree";

const str = (text: string): ValueNode => ({ kind: "string", text });
const decoded = (root: ValueNode): DecodedValue => ({ format: "php", root, warning: null, error: null });

describe("ValueTree editing", () => {
  it("passes the child index path of an edited leaf when display keys repeat", async () => {
    const onEdit = vi.fn();
    const children: ValueChild[] = [
      { key: "bar", keyKind: "protected", node: str("first") },
      { key: "bar", keyKind: "public", node: str("second") },
    ];
    render(<ValueTree value={decoded({ kind: "object", class: "Foo", children })} onEdit={onEdit} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Edit bar" })[1]);
    await userEvent.type(screen.getByLabelText("New value"), "{Control>}a{/Control}x{Enter}");
    expect(onEdit).toHaveBeenCalledWith([1], { kind: "string", text: "x" });
  });

  it("keeps the field open on an Enter that confirms an input method's composition", async () => {
    const onEdit = vi.fn();
    render(<ValueTree value={decoded({ kind: "array", children: [{ key: "a", keyKind: "string", node: str("v") }] })} onEdit={onEdit} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit a" }));
    const field = screen.getByLabelText("New value");
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(onEdit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("New value")).toBeInTheDocument();
  });

  it("passes the full index path of a nested leaf and labels it by display keys", async () => {
    const onEdit = vi.fn();
    const root: ValueNode = {
      kind: "array",
      children: [
        {
          key: "a",
          keyKind: "string",
          node: {
            kind: "array",
            children: [
              { key: "x", keyKind: "string", node: str("one") },
              { key: "b", keyKind: "string", node: str("two") },
            ],
          },
        },
      ],
    };
    render(<ValueTree value={decoded(root)} onEdit={onEdit} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit a/b" }));
    await userEvent.type(screen.getByLabelText("New value"), "{Control>}a{/Control}y{Enter}");
    expect(onEdit).toHaveBeenCalledWith([0, 1], { kind: "string", text: "y" });
  });

  it("offers no edit buttons without an edit handler", () => {
    render(<ValueTree value={decoded({ kind: "array", children: [{ key: "a", keyKind: "string", node: str("v") }] })} />);
    expect(screen.queryByRole("button", { name: "Edit a" })).not.toBeInTheDocument();
  });
});

describe("ValueTree leaves", () => {
  it("dims the quotes around a string, so it differs from a number", () => {
    render(<ValueTree value={decoded(str("2.04"))} />);
    const quotes = screen.getAllByText('"');
    expect(quotes).toHaveLength(2);
    for (const quote of quotes) expect(quote).toHaveClass("vt-quote");
  });

  it("shows a number without quotes", () => {
    render(<ValueTree value={decoded({ kind: "float", text: "2.04" })} />);
    expect(screen.getByText("2.04")).toBeInTheDocument();
    expect(screen.queryByText('"')).not.toBeInTheDocument();
  });
});

describe("ValueTree small collections", () => {
  const leaf = (key: string, text: string): ValueChild => ({ key, keyKind: "string", node: str(text) });
  const small: ValueNode = { kind: "array", children: [leaf("a", "1"), leaf("b", "2")] };

  it("shows the leaf pairs of a small array on one line", () => {
    render(<ValueTree value={decoded(small)} />);
    expect(screen.getAllByRole("treeitem")).toHaveLength(1);
    expect(screen.getByText("array(2)")).toBeInTheDocument();
    expect(screen.getByText("a")).toBeInTheDocument();
    expect(screen.getByText("b")).toBeInTheDocument();
  });

  it("keeps one row per leaf when the tree is editable", () => {
    render(<ValueTree value={decoded(small)} onEdit={vi.fn()} />);
    expect(screen.getAllByRole("treeitem")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Edit a" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit b" })).toBeInTheDocument();
  });

  it("keeps one row per entry for an array with more than four entries", () => {
    const many: ValueNode = { kind: "array", children: ["a", "b", "c", "d", "e"].map((k) => leaf(k, "x")) };
    render(<ValueTree value={decoded(many)} />);
    expect(screen.getAllByRole("treeitem")).toHaveLength(6);
  });

  describe("objects with two string properties", () => {
    const declaringClass = "Acme\\Shop\\Entity\\StatusCapability";
    const object = (keyKind: ValueChild["keyKind"]): ValueNode => ({
      kind: "object",
      class: "Acme\\Shop\\Entity",
      children: [
        { key: "name", keyKind, declaringClass: keyKind === "private" ? declaringClass : undefined, node: str("CARD") },
        { key: "status", keyKind, declaringClass: keyKind === "private" ? declaringClass : undefined, node: str("ACTIVE") },
      ],
    });

    it("keeps one row per property when the key hints make the line too long", () => {
      render(<ValueTree value={decoded(object("private"))} />);
      expect(screen.getAllByRole("treeitem")).toHaveLength(3);
      expect(screen.getAllByText(`private ${declaringClass}`)).toHaveLength(2);
    });

    it("shows short public properties on one line", () => {
      render(<ValueTree value={decoded(object("public"))} />);
      expect(screen.getAllByRole("treeitem")).toHaveLength(1);
      expect(screen.getByText("name")).toBeInTheDocument();
      expect(screen.getByText("status")).toBeInTheDocument();
    });
  });

  it("keeps rows for an array that holds another array", () => {
    const nested: ValueNode = { kind: "array", children: [{ key: "inner", keyKind: "string", node: small }] };
    render(<ValueTree value={decoded(nested)} />);
    expect(screen.getAllByRole("treeitem")).toHaveLength(2);
  });
});

describe("ValueTree watching", () => {
  const leaf = (key: string, text: string): ValueChild => ({ key, keyKind: "string", node: str(text) });

  beforeEach(() => {
    connectedStore({ tabs: [tableTab()] });
    installCommands();
  });

  it("shows no key on Watch on readout, whose command would watch the selected cell instead", () => {
    useStore.setState({ keybindings: { "value.watch": "Mod+Shift+X" } });
    render(<ValueTree value={decoded(str("v"))} onWatch={vi.fn()} />);
    fireEvent.contextMenu(screen.getByText("v"));
    expect(screen.getByRole("menuitem", { name: "Watch on readout" })).not.toHaveAttribute("aria-keyshortcuts");
  });

  it("offers Watch on readout on an inline pair with the pair's key as the path", async () => {
    const onWatch = vi.fn();
    render(<ValueTree value={decoded({ kind: "array", children: [leaf("a", "1"), leaf("b", "2")] })} onWatch={onWatch} />);
    fireEvent.contextMenu(screen.getByText("b"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Watch on readout" }));
    expect(onWatch).toHaveBeenCalledWith(["b"]);
  });

  it("offers Watch on readout on a nested node with the keys from the root", async () => {
    const onWatch = vi.fn();
    const many: ValueNode = { kind: "array", children: ["a", "b", "c", "d", "e"].map((k) => leaf(k, "x")) };
    render(<ValueTree value={decoded({ kind: "array", children: [{ key: "outer", keyKind: "string", node: many }] })} onWatch={onWatch} />);
    fireEvent.contextMenu(screen.getByText("c"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Watch on readout" }));
    expect(onWatch).toHaveBeenCalledWith(["outer", "c"]);
  });

  it("watches the whole tree from its root with an empty path", async () => {
    const onWatch = vi.fn();
    render(<ValueTree value={decoded({ kind: "array", children: [leaf("a", "1"), leaf("b", "2")] })} onWatch={onWatch} />);
    fireEvent.contextMenu(screen.getByText("array(2)"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Watch on readout" }));
    expect(onWatch).toHaveBeenCalledWith([]);
  });

  it("offers no menu without a watch handler", () => {
    render(<ValueTree value={decoded({ kind: "array", children: [leaf("a", "1"), leaf("b", "2")] })} />);
    fireEvent.contextMenu(screen.getByText("a"));
    expect(screen.queryByRole("menuitem", { name: "Watch on readout" })).not.toBeInTheDocument();
  });
});

describe("ValueTree keys", () => {
  it("shows the declaring class next to a private property", () => {
    const root: ValueNode = { kind: "object", class: "Bar", children: [{ key: "secret", keyKind: "private", declaringClass: "Foo", node: str("v") }] };
    render(<ValueTree value={decoded(root)} />);
    expect(screen.getByText("secret")).toBeInTheDocument();
    expect(screen.getByText("private Foo")).toBeInTheDocument();
  });

  it("shows plain private and protected markers without a class", () => {
    const root: ValueNode = {
      kind: "object",
      class: "Foo",
      children: [
        { key: "a", keyKind: "private", node: str("1") },
        { key: "b", keyKind: "protected", node: str("2") },
      ],
    };
    render(<ValueTree value={decoded(root)} />);
    expect(screen.getByText("private")).toBeInTheDocument();
    expect(screen.getByText("protected")).toBeInTheDocument();
  });

  it("shows the raw key bytes as a hex hint for non-UTF-8 keys", () => {
    const root: ValueNode = { kind: "array", children: [{ key: "�", keyKind: "string", rawHex: "ff", node: str("v") }] };
    render(<ValueTree value={decoded(root)} />);
    expect(screen.getByText("0xff")).toBeInTheDocument();
  });
});
