import { MenuHost, openMenu } from "@burrow/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { LeavingSheet, Modal } from "./Modal";

function Sheet({ onClose = () => {} }: { onClose?: () => void }) {
  return (
    <>
      <button>Before</button>
      <Modal onClose={onClose} label="Sheet">
        <button>First</button>
        <input aria-label="Middle" />
        <button>Last</button>
      </Modal>
      <button>After</button>
    </>
  );
}

function WithTrigger() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      {open && (
        <Modal onClose={() => setOpen(false)} label="Sheet">
          <button onClick={() => setOpen(false)}>Done</button>
        </Modal>
      )}
    </>
  );
}

describe("Modal", () => {
  describe("focus", () => {
    it("focuses the first control when it opens", () => {
      render(<Sheet />);
      expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
    });

    it("keeps the focus of a child that grabs it itself", () => {
      render(
        <Modal onClose={() => {}} label="Sheet">
          <button>First</button>
          <input aria-label="Name" autoFocus />
        </Modal>,
      );
      expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
    });

    it("wraps Tab from the last control to the first without leaving the sheet", async () => {
      render(<Sheet />);
      await userEvent.tab();
      expect(screen.getByRole("textbox", { name: "Middle" })).toHaveFocus();
      await userEvent.tab();
      expect(screen.getByRole("button", { name: "Last" })).toHaveFocus();
      await userEvent.tab();
      expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
    });

    it("wraps Shift+Tab from the first control to the last", async () => {
      render(<Sheet />);
      await userEvent.tab({ shift: true });
      expect(screen.getByRole("button", { name: "Last" })).toHaveFocus();
    });

    it("returns focus to the trigger when it closes", async () => {
      render(<WithTrigger />);
      const trigger = screen.getByRole("button", { name: "Open" });
      await userEvent.click(trigger);
      expect(screen.getByRole("button", { name: "Done" })).toHaveFocus();

      await userEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    });
  });

  describe("Escape", () => {
    it("closes the sheet and stops the key before a bubbling window listener sees it", async () => {
      const onClose = vi.fn();
      const bubbling = vi.fn();
      window.addEventListener("keydown", bubbling);
      try {
        render(<Sheet onClose={onClose} />);
        await userEvent.keyboard("{Escape}");
        expect(onClose).toHaveBeenCalled();
        expect(bubbling).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener("keydown", bubbling);
      }
    });

    it("lets the key through inside a shortcut recorder", async () => {
      const onClose = vi.fn();
      const bubbling = vi.fn();
      window.addEventListener("keydown", bubbling);
      try {
        render(
          <Modal onClose={onClose} label="Sheet">
            <button data-recording>Press keys…</button>
          </Modal>,
        );
        await userEvent.keyboard("{Escape}");
        expect(onClose).not.toHaveBeenCalled();
        expect(bubbling).toHaveBeenCalled();
      } finally {
        window.removeEventListener("keydown", bubbling);
      }
    });
  });

  describe("stacked overlays", () => {
    function Stack({ onCloseOuter, onCloseInner }: { onCloseOuter: () => void; onCloseInner: () => void }) {
      const [inner, setInner] = useState(false);
      return (
        <Modal onClose={onCloseOuter} label="Outer">
          <button onClick={() => setInner(true)}>Open inner</button>
          {inner && (
            <Modal
              onClose={() => {
                onCloseInner();
                setInner(false);
              }}
              label="Inner"
            >
              <button>Inner action</button>
            </Modal>
          )}
        </Modal>
      );
    }

    function SheetWithMenu({ onClose }: { onClose: () => void }) {
      return (
        <>
          <Modal onClose={onClose} label="Sheet">
            <button onClick={(e) => openMenu([{ text: "Rename" }], e.currentTarget, "Options menu")}>Options</button>
          </Modal>
          <MenuHost />
        </>
      );
    }

    it("closes only the inner sheet on the first Escape and the outer on the second", async () => {
      const onCloseOuter = vi.fn();
      const onCloseInner = vi.fn();
      render(<Stack onCloseOuter={onCloseOuter} onCloseInner={onCloseInner} />);
      await userEvent.click(screen.getByRole("button", { name: "Open inner" }));
      expect(await screen.findByRole("dialog", { name: "Inner" })).toBeInTheDocument();

      await userEvent.keyboard("{Escape}");
      expect(onCloseInner).toHaveBeenCalled();
      expect(onCloseOuter).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog", { name: "Inner" })).not.toBeInTheDocument();

      await userEvent.keyboard("{Escape}");
      expect(onCloseOuter).toHaveBeenCalled();
    });

    it("closes a menu opened inside the sheet on Escape and leaves the sheet open", async () => {
      const onClose = vi.fn();
      render(<SheetWithMenu onClose={onClose} />);
      await userEvent.click(screen.getByRole("button", { name: "Options" }));
      expect(await screen.findByRole("menu", { name: "Options menu" })).toBeInTheDocument();

      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog", { name: "Sheet" })).toBeInTheDocument();
    });
  });

  it("ignores Escape that ends an IME composition", () => {
    const onClose = vi.fn();
    render(<Sheet onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "First" }), { key: "Escape", isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("button", { name: "First" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  describe("Stage anchors", () => {
    it("marks the sheet as the dialog window", () => {
      render(<Sheet />);
      expect(screen.getByRole("dialog", { name: "Sheet" })).toHaveAttribute("data-stage", "dialog");
    });

    it("marks the sheet as a sheet of its own window when a stage window is given", () => {
      render(
        <Modal onClose={() => {}} label="Sheet" stageWindow="settings">
          <button>First</button>
        </Modal>,
      );
      const dialog = screen.getByRole("dialog", { name: "Sheet" });
      expect(dialog).toHaveAttribute("data-stage", "settings:sheet");
      expect(dialog).toHaveAttribute("data-stage-window", "settings");
    });

    it("drops the anchors and goes inert while it fades out", () => {
      render(
        <LeavingSheet.Provider value={true}>
          <Modal onClose={() => {}} label="Sheet" stageWindow="settings">
            <button>First</button>
          </Modal>
        </LeavingSheet.Provider>,
      );
      const dialog = screen.getByRole("dialog", { name: "Sheet", hidden: true });
      expect(dialog).not.toHaveAttribute("data-stage");
      expect(dialog).not.toHaveAttribute("data-stage-window");
      expect(dialog.closest("[inert]")).not.toBeNull();
    });
  });

  describe("a press on the backdrop", () => {
    it("leaves the sheet open and keeps the focus inside it", async () => {
      const onClose = vi.fn();
      render(<Sheet onClose={onClose} />);
      await userEvent.click(screen.getByRole("dialog", { name: "Sheet" }).parentElement!);
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
    });

    it("closes a sheet with dismissOnScrim, while a press inside it does not", async () => {
      const onClose = vi.fn();
      render(
        <Modal onClose={onClose} label="Sheet" dismissOnScrim>
          <button>First</button>
        </Modal>,
      );
      await userEvent.click(screen.getByRole("dialog", { name: "Sheet" }));
      expect(onClose).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("dialog", { name: "Sheet" }).parentElement!);
      expect(onClose).toHaveBeenCalled();
    });
  });
});
