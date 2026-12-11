import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Loading } from "./Loading";

describe("Loading", () => {
  it("is a status that says Loading…", () => {
    render(<Loading />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
  });

  it("hides its bars from assistive tech, three by default", () => {
    render(<Loading />);
    const bars = screen.getByRole("status").querySelectorAll("[aria-hidden]");
    expect(bars).toHaveLength(3);
    bars.forEach((bar) => expect(bar).toHaveAttribute("aria-hidden", "true"));
  });

  it("draws as many bars as lines asks for", () => {
    render(<Loading lines={6} />);
    expect(screen.getByRole("status").querySelectorAll("[aria-hidden]")).toHaveLength(6);
  });
});
