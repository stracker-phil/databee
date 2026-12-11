import { useRef, useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useFoldGlide } from "./useFoldGlide";

const GROUPS = ["a", "b"];

function Groups({ initial }: { initial: string[] }) {
  const container = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(initial);
  useFoldGlide(container, open);
  const toggle = (id: string) => setOpen(open.includes(id) ? open.filter((o) => o !== id) : [...open, id]);
  return (
    <>
      {GROUPS.map((id) => (
        <button key={id} onClick={() => toggle(id)}>
          Toggle {id}
        </button>
      ))}
      <div ref={container}>
        {GROUPS.map((id) => (
          <section key={id}>
            <div>Band {id}</div>
            {open.includes(id) && <div>Row {id}1</div>}
            {open.includes(id) && <div>Row {id}2</div>}
          </section>
        ))}
      </div>
    </>
  );
}

describe("useFoldGlide", () => {
  let faded: string[];
  const proto = Element.prototype as unknown as Record<string, unknown>;

  beforeEach(() => {
    faded = [];
    document.documentElement.style.setProperty("--motion-base", "150ms");
    proto.animate = function (this: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      if (keyframes.some((k) => "opacity" in k)) faded.push(`${this.textContent}@${String(options.duration)}`);
      return { cancel() {}, finished: Promise.resolve() };
    };
    proto.getAnimations = () => [];
  });

  afterEach(() => {
    document.documentElement.style.removeProperty("--motion-base");
    delete proto.animate;
    delete proto.getAnimations;
  });

  it("fades in only the rows an expanding group shows, over the base duration", async () => {
    render(<Groups initial={["a"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Toggle b" }));
    expect(faded).toEqual(["Row b1@150", "Row b2@150"]);
  });

  it("fades nothing on the first render", () => {
    render(<Groups initial={["a", "b"]} />);
    expect(faded).toEqual([]);
  });

  it("fades nothing when a group collapses", async () => {
    render(<Groups initial={["a", "b"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Toggle a" }));
    expect(screen.queryByText("Row a1")).toBeNull();
    expect(faded).toEqual([]);
  });

  it("fades nothing without a base motion duration", async () => {
    document.documentElement.style.removeProperty("--motion-base");
    render(<Groups initial={["a"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Toggle b" }));
    expect(screen.getByText("Row b1")).toBeTruthy();
    expect(faded).toEqual([]);
  });
});
