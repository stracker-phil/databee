import { beforeEach, describe, expect, it } from "vitest";
import { installCommands } from ".";
import { commandOfAnchor, shortcutRowAnchor, shortcutRows } from "./shortcuts";

describe("shortcutRows", () => {
  beforeEach(() => installCommands());

  it("lists each command once, by its anchor", () => {
    const ids = shortcutRows().map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("shortcut:palette.open");
    expect(ids.every((id) => id.startsWith("shortcut:"))).toBe(true);
  });

  it("finds a command by its id and its group's title", () => {
    const palette = shortcutRows().find((r) => r.id === "shortcut:palette.open");
    expect(palette).toMatchObject({ title: "Command palette", keywords: ["palette.open", "Everywhere"] });
    const run = shortcutRows().find((r) => r.title === "Run statement at cursor");
    expect(run?.keywords).toContain("In the SQL editor");
  });
});

describe("shortcut anchors", () => {
  it("round-trips a command id", () => {
    expect(commandOfAnchor(shortcutRowAnchor("palette.open"))).toBe("palette.open");
  });
});
