/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio, hexToRgb, hexTokens, over, textMixAlpha } from "./contrast";

const stylesDir = resolve(process.cwd(), "src", "styles");
const schemesDir = join(stylesDir, "schemes");

interface Scheme {
  id: string;
  tokens: Record<string, string>;
  secondary: number;
  muted: number;
}

const schemes = readdirSync(schemesDir)
  .filter((f) => f.endsWith(".css"))
  .sort()
  .map((f): Scheme => {
    const css = readFileSync(join(schemesDir, f), "utf8");
    return { id: f.replace(/\.css$/, ""), tokens: hexTokens(css), secondary: textMixAlpha(css, "--text-secondary"), muted: textMixAlpha(css, "--text-muted") };
  });

const BODY = 4.5;
const META = 3;

type Level = "text" | "secondary" | "muted";

function ratio(scheme: Scheme, surface: string, level: Level): number {
  const bg = hexToRgb(scheme.tokens[surface]);
  const alpha = level === "text" ? 1 : scheme[level];
  return contrastRatio(over(hexToRgb(scheme.tokens["--text"]), alpha, bg), bg);
}

function failures(level: Level, min: number): string[] {
  return schemes.flatMap((scheme) =>
    ["--panel-bg", "--window-bg", "--control"]
      .filter((surface) => scheme.tokens[surface])
      .map((surface) => ({ surface, r: ratio(scheme, surface, level) }))
      .filter(({ r }) => r < min)
      .map(({ surface, r }) => `${scheme.id}: ${level === "text" ? "--text" : `--text-${level}`} on ${surface} is ${r.toFixed(2)}:1, needs ${min}:1`),
  );
}

describe("contrast helpers", () => {
  it("rates black on white 21:1 and a color on itself 1:1", () => {
    expect(contrastRatio(hexToRgb("#000000"), hexToRgb("#ffffff"))).toBeCloseTo(21, 5);
    expect(contrastRatio(hexToRgb("#336699"), hexToRgb("#336699"))).toBeCloseTo(1, 5);
  });

  it("blends a half-opaque color halfway toward the background", () => {
    expect(over(hexToRgb("#ffffff"), 0.5, hexToRgb("#000000"))).toEqual([0.5, 0.5, 0.5]);
  });

  it("reads a text level's share from a scheme's own --text-secondary-mix and --text-muted-mix", () => {
    const css = "/* --text-secondary-mix: 10%; */\n:root {\n  --text-secondary-mix: 68%;\n  --text-muted-mix: 52.5%;\n}";
    expect(textMixAlpha(css, "--text-secondary")).toBeCloseTo(0.68, 5);
    expect(textMixAlpha(css, "--text-muted")).toBeCloseTo(0.525, 5);
  });

  it("rejects a scheme that declares no mix for a text level", () => {
    expect(() => textMixAlpha(":root { --text-secondary-mix: 68%; }", "--text-muted")).toThrow("--text-muted-mix");
  });
});

describe("scheme contrast", () => {
  it("covers every scheme file with its surface and text tokens", () => {
    expect(schemes.length).toBeGreaterThan(1);
    for (const { tokens } of schemes) {
      expect(Object.keys(tokens)).toEqual(expect.arrayContaining(["--text", "--panel-bg", "--window-bg"]));
    }
  });

  it("keeps --text-secondary-mix above --text-muted-mix in every scheme", () => {
    const flat = schemes
      .filter(({ secondary, muted }) => secondary <= muted)
      .map(({ id, secondary, muted }) => `${id}: --text-secondary-mix ${secondary * 100}% is not above --text-muted-mix ${muted * 100}%`);
    expect(flat).toEqual([]);
  });

  it("keeps body text readable on every surface it sits on", () => {
    expect(failures("text", BODY)).toEqual([]);
  });

  it("keeps secondary text (--text-secondary) readable on every surface it sits on", () => {
    expect(failures("secondary", META)).toEqual([]);
  });

  it("keeps meta text (--text-muted) readable on every surface it sits on", () => {
    expect(failures("muted", META)).toEqual([]);
  });
});
